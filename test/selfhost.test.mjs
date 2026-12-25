import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash, generateKeyPairSync, randomBytes, sign} from 'node:crypto';
import postgres from 'postgres';
import {createApp} from '../server/server.mjs';
import {IDLE_MS, parseAdminEmails} from '../server/auth.mjs';
import {createTokenCheck} from '../server/google.mjs';
import {createOllama} from '../server/ollama.mjs';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import '../web/account-sync.js';
import '../web/spending-core.js';
import '../web/model.js';

const origin = 'https://tally.example.test';
const dataKey = 'a1'.repeat(32);
const token = (bytes) => randomBytes(bytes).toString('base64url');
// A PostgreSQL server the tests may create and drop databases on: `npm run test:db`.
const server = process.env.TEST_DATABASE_URL || 'postgres://postgres:test@127.0.0.1:55432/postgres';

const pair = () => generateKeyPairSync('rsa', {modulusLength: 2048});
const signer = pair(), other = pair();
const jwk = {...signer.publicKey.export({format: 'jwk'}), kid: 'k1'};
const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function jwt({claims = {}, header = {}, key = signer.privateKey} = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = part({alg: 'RS256', kid: 'k1', ...header}) + '.' +
    part({iss: 'https://accounts.google.com', aud: 'client-id', exp: now + 600, ...claims});
  return body + '.' + sign('RSA-SHA256', Buffer.from(body), key).toString('base64url');
}

// Stands in for Google: `codes` maps an authorization code to what the ID token says.
function fakeGoogle() {
  const codes = new Map(), challenges = new Map();
  return {
    codes, challenges,
    settings: {
      clientId: 'client-id', clientSecret: 'client-secret', fetchKeys: async () => [jwk],
      async fetcher(url, {body}) {
        const code = body.get('code');
        const given = createHash('sha256').update(body.get('code_verifier')).digest('base64url');
        if (!codes.has(code) || challenges.get(code) !== given || body.get('client_secret') !== 'client-secret') {
          return new Response('{}', {status: 400});
        }
        return Response.json({id_token: jwt(codes.get(code))});
      },
    },
  };
}

async function start(t, options = {}) {
  const admin = postgres(server, {max: 1, onnotice: () => {}});
  const name = 'tally_test_' + randomBytes(8).toString('hex');
  await admin.unsafe('CREATE DATABASE ' + name);
  const databaseUrl = Object.assign(new URL(server), {pathname: '/' + name}).href;
  const google = fakeGoogle();
  const app = await createApp({origin, databaseUrl, google: google.settings, admins: ['admin@example.test'], trustProxy: true, dataKey, ...options});
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done));
  t.after(async () => {
    app.server.closeAllConnections();
    await app.close();
    await admin.unsafe('DROP DATABASE ' + name + ' WITH (FORCE)');
    await admin.end();
  });
  const base = `http://127.0.0.1:${app.server.address().port}`;

  // Goes through the whole Google sign-in. Returns the session cookie, or where it was sent.
  async function signIn(email, {claims = {}, state, key, address = token(6)} = {}) {
    const from = {'CF-Connecting-IP': address};
    const first = await fetch(base + '/auth/google', {redirect: 'manual', headers: from});
    const sent = new URL(first.headers.get('location'));
    const code = token(12);
    google.codes.set(code, {key, claims: {sub: 'sub-' + email, email, email_verified: true, nonce: sent.searchParams.get('nonce'), ...claims}});
    google.challenges.set(code, sent.searchParams.get('code_challenge'));
    const query = new URLSearchParams({code, state: state ?? sent.searchParams.get('state')});
    const res = await fetch(base + '/auth/google/callback?' + query, {
      redirect: 'manual', headers: {...from, Cookie: first.headers.getSetCookie()[0].split(';')[0]},
    });
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith('__Host-tally_session='));
    return {cookie: cookie?.split(';')[0] ?? null, setCookie: cookie, location: res.headers.get('location')};
  }

  const mine = (await signIn('admin@example.test')).cookie;
  const call = async (path, {method = 'GET', auth, data, headers = {}, cookie = mine} = {}) => {
    const res = await fetch(base + path, {
      method, redirect: 'manual',
      headers: {Origin: origin, ...(cookie ? {Cookie: cookie} : {}), ...(auth ? {Authorization: 'Bearer ' + auth} : {}), ...(data ? {'Content-Type': 'application/json'} : {}), ...headers},
      body: data ? JSON.stringify(data) : undefined,
    });
    const text = await res.text();
    return {status: res.status, headers: res.headers, text, body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null};
  };
  return {app, base, call, signIn, mine, databaseUrl, google};
}

const sealed = () => ({format: 1, nonce: token(12), sealed: token(48)});

async function newSpace(call, kind = 'personal') {
  const id = token(16), owner = token(32);
  const res = await call('/v1/spaces', {method: 'POST', data: {id, owner, kind}});
  assert.equal(res.status, 201);
  return {id, owner, path: '/v1/spaces/' + id};
}

test('serves the app with this server as its backend and a matching manifest', async (t) => {
  const {call, base, mine} = await start(t);
  const page = await call('/');
  assert.equal(page.status, 200);
  assert.ok(page.text.includes(`content="${origin}"`));
  assert.ok(!page.text.includes('__TALLY_ORIGIN__') && !page.text.includes('workers.dev'));
  const manifest = (await call('/phone-release.json')).body;
  assert.equal(manifest.shell, page.text);
  for (const asset of manifest.assets) {
    const bytes = Buffer.from(await (await fetch(base + asset.path, {headers: {Cookie: mine}})).arrayBuffer());
    assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256, asset.path);
  }
  assert.equal((await call('/../server/server.mjs')).status, 404);
  assert.equal((await call('/%2e%2e/.gitignore')).status, 404);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  assert.ok(page.headers.get('strict-transport-security'));
});

test('sync: save, conflict, history, pruning and delete', async (t) => {
  const {call, app} = await start(t);
  const s = await newSpace(call);
  for (let expected = 0; expected < 32; expected++) {
    const res = await call(s.path, {method: 'PUT', auth: s.owner, data: {expected, envelope: sealed()}});
    assert.deepEqual([res.status, res.body.revision], [200, expected + 1]);
  }
  assert.equal((await call(s.path, {method: 'PUT', auth: s.owner, data: {expected: 3, envelope: sealed()}})).status, 409);
  assert.equal((await call(s.path, {auth: s.owner})).body.revision, 32);
  assert.equal((await call(s.path + '/history', {auth: s.owner})).body.versions.length, 30);
  assert.equal((await call(s.path, {auth: token(32)})).status, 404);
  assert.equal((await call(s.path, {method: 'DELETE', auth: s.owner})).status, 204);
  assert.equal((await app.db.prepare('SELECT COUNT(*) AS n FROM space_revisions').first()).n, 0);
});

test('devices: register, issue, revoke and replace the primary', async (t) => {
  const {call} = await start(t);
  const s = await newSpace(call);
  const primary = token(32), second = token(32), secondId = token(16);
  let res = await call(s.path + '/owner-device', {method: 'POST', auth: s.owner, data: {id: token(16), token: primary, label: 'Phone'}});
  assert.equal(res.status, 200);
  res = await call(s.path + '/devices', {method: 'POST', auth: primary, data: {id: secondId, token: second, label: 'Laptop'}});
  assert.equal(res.status, 201);
  assert.equal((await call(s.path, {auth: second})).status, 200);
  assert.equal((await call(`${s.path}/devices/${secondId}`, {method: 'DELETE', auth: primary})).status, 204);
  assert.equal((await call(s.path, {auth: second})).status, 404);
  const next = token(32);
  res = await call(s.path + '/owner-device/replace', {method: 'POST', auth: primary, data: {id: token(16), token: next, label: 'New phone'}});
  assert.equal(res.status, 200);
  assert.equal((await call(s.path, {auth: primary})).status, 404);
  assert.equal((await call(s.path + '/devices', {auth: next})).body.devices.length, 1);
});

test('sharing: invite, claim, view only, then remove', async (t) => {
  const {call} = await start(t);
  const s = await newSpace(call, 'household');
  await call(s.path, {method: 'PUT', auth: s.owner, data: {expected: 0, envelope: sealed()}});
  const memberId = token(16), invite = token(32), mine = token(32);
  let res = await call(s.path + '/members', {method: 'POST', auth: s.owner, data: {id: memberId, token: invite, label: 'Partner', role: 'viewer'}});
  assert.equal(res.status, 201);
  res = await call(s.path + '/members/claim', {method: 'POST', auth: invite, data: {id: memberId, token: mine}});
  assert.deepEqual([res.status, res.body.permission], [200, 'viewer']);
  assert.equal((await call(s.path, {auth: mine})).status, 200);
  assert.equal((await call(s.path, {method: 'PUT', auth: mine, data: {expected: 1, envelope: sealed()}})).status, 403);
  assert.equal((await call(`${s.path}/members/${memberId}`, {method: 'DELETE', auth: s.owner})).status, 204);
  assert.equal((await call(s.path, {auth: mine})).status, 404);
});

test('other origins are refused and same-origin GETs without Origin work', async (t) => {
  const {call, base, mine} = await start(t);
  for (const path of ['/config', '/ask-tally', '/v1/spaces']) {
    assert.equal((await call(path, {headers: {Origin: 'https://other.example.test'}})).status, 403, path);
  }
  const config = await fetch(base + '/config', {headers: {'Sec-Fetch-Site': 'same-origin', Cookie: mine}});
  assert.equal(config.status, 200);
  assert.ok((await config.json()).publicKey);
});

test('reminders: store a schedule and run the timer', async (t) => {
  const {call, app} = await start(t);
  const auth = randomBytes(32).toString('hex');
  const at = Math.ceil((Date.now() + 3_600_000) / 60_000) * 60_000;
  const subscription = {endpoint: 'https://web.push.apple.com/abc', keys: {p256dh: 'B' + 'A'.repeat(86), auth: 'A'.repeat(22)}};
  assert.equal((await call('/schedule', {method: 'PUT', auth, data: {subscription, at: [at]}})).status, 204);
  assert.equal((await app.db.prepare('SELECT COUNT(*) AS n FROM reminders').first()).n, 1);
  // The timer's job runs in the background: it should drop day-old reminders.
  await app.db.prepare('INSERT INTO reminders(device,at) SELECT id,? FROM devices').bind(Date.now() - 2 * 86_400_000).run();
  await app.runScheduled();
  const count = async () => (await app.db.prepare('SELECT COUNT(*) AS n FROM reminders').first()).n;
  for (let i = 0; i < 50 && await count() > 1; i++) await new Promise((done) => setTimeout(done, 20));
  assert.equal(await count(), 1);
  assert.equal((await call('/schedule', {method: 'DELETE', auth})).status, 204);
  assert.equal((await app.db.prepare('SELECT COUNT(*) AS n FROM reminders').first()).n, 0);
});

test('oversized bodies are rejected', async (t) => {
  const {call} = await start(t);
  const res = await call('/v1/spaces', {method: 'POST', data: {junk: 'x'.repeat(800_000)}});
  assert.equal(res.status, 413);
});

test('two saves at once: one wins, the other is told to sync', async (t) => {
  const {call} = await start(t);
  const s = await newSpace(call);
  const save = () => call(s.path, {method: 'PUT', auth: s.owner, data: {expected: 0, envelope: sealed()}});
  assert.deepEqual((await Promise.all([save(), save()])).map((r) => r.status).sort(), [200, 409]);
});

test('sharing: the single collaborator credential', async (t) => {
  const {call} = await start(t);
  const s = await newSpace(call, 'household');
  const member = token(32);
  assert.equal((await call(s.path + '/member', {method: 'POST', auth: s.owner, data: {token: member}})).status, 200);
  assert.equal((await call(s.path + '/members', {auth: s.owner})).body.members[0].id, 'legacy');
  assert.equal((await call(s.path, {auth: member})).status, 200);
  assert.equal((await call(s.path + '/member', {method: 'DELETE', auth: s.owner})).status, 200);
  assert.equal((await call(s.path, {auth: member})).status, 404);
});

async function fakeOllama(t, reply) {
  const seen = [];
  const ai = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    seen.push({path: req.url, body: JSON.parse(body)});
    if (reply === null) return;
    res.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({message: {content: reply(JSON.parse(body))}}));
  });
  await new Promise((done) => ai.listen(0, '127.0.0.1', done));
  t.after(() => { ai.closeAllConnections(); ai.close(); });
  return {url: `http://127.0.0.1:${ai.address().port}`, seen};
}

const ask = (call, data) => call('/ask-tally', {method: data ? 'POST' : 'GET', data, headers: {'X-Tally-Device': 'A'.repeat(22)}});
const help = {topic: 'help', status: 'question', facts: {question: 'How do goals work?'}};

test('Ask Tally: answers from Ollama, with no daily stop', async (t) => {
  const ai = await fakeOllama(t, () => 'Goals can use a fixed amount.');
  const {call} = await start(t, {ollama: {url: ai.url, model: 'test-model'}});
  for (let i = 0; i < 9; i++) {
    const res = await ask(call, help);
    assert.deepEqual([res.status, res.body.text], [200, 'Goals can use a fixed amount.']);
  }
  const [first] = ai.seen;
  assert.deepEqual([first.path, first.body.model, first.body.stream, first.body.options.num_predict], ['/api/chat', 'test-model', false, 165]);
});

test('Ask Tally: a drafted scenario asks Ollama for JSON', async (t) => {
  const ai = await fakeOllama(t, () => JSON.stringify({type: 'expense', values: {label: 'Camp', amount: '200'}}));
  const {call} = await start(t, {ollama: {url: ai.url}});
  const res = await ask(call, {topic: 'life', status: 'draft', facts: {question: 'Add 200 for camp', type: 'expense'}});
  assert.deepEqual([res.status, res.body.draft], [200, {type: 'expense', values: {label: 'Camp', amount: '200'}}]);
  assert.equal(ai.seen[0].body.format.type, 'object');
});

test('Ask Tally: off without Ollama, and a silent Ollama times out', async (t) => {
  const {call} = await start(t);
  assert.equal((await ask(call, help)).status, 503);
  const ai = await fakeOllama(t, null);
  const slow = createOllama({url: ai.url, timeoutMs: 100});
  await assert.rejects(slow.run('any', {messages: [], max_tokens: 1, temperature: 0}));
  assert.throws(() => createOllama({url: 'ftp://example.test'}));
});

test('sign-in: nothing but the sign-in page is served without a session', async (t) => {
  const {call, app} = await start(t);
  for (const path of ['/signin', '/signin.js', '/app.css', '/icon.png', '/manifest.webmanifest']) {
    assert.equal((await call(path, {cookie: null})).status, 200, path);
  }
  for (const path of ['/', '/index.html', '/account']) {
    const res = await call(path, {cookie: null});
    assert.deepEqual([res.status, res.headers.get('location')], [302, '/signin'], path);
  }
  const id = token(16);
  const paths = ['/app.js', '/account.js', '/phone-release.json', '/config', '/schedule', '/test', '/ask-tally', '/v1/spaces',
    `/v1/spaces/${id}`, `/v1/spaces/${id}/devices`, `/v1/spaces/${id}/members/claim`, '/auth/me', '/auth/users', '/auth/users/1', '/nothing'];
  for (const path of paths) {
    for (const method of ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
      for (const cookie of [null, '__Host-tally_session=' + token(32)]) {
        const res = await call(path, {method, cookie});
        assert.deepEqual([res.status, res.headers.get('tally-sign-in')], [401, 'required'], method + ' ' + path);
      }
    }
  }
  assert.equal((await app.db.prepare('SELECT COUNT(*) AS n FROM spaces').first()).n, 0);
});

test('sign-in: only listed, verified Google accounts get a session', async (t) => {
  const {call, signIn} = await start(t);
  const refused = async (email, options, error) => {
    const res = await signIn(email, options);
    assert.deepEqual([res.cookie, res.location], [null, '/signin?error=' + error], email + ' ' + JSON.stringify(options));
  };
  await refused('stranger@example.test', {}, 'denied');
  await refused('admin@example.test', {claims: {email_verified: false}}, 'denied');
  await refused('admin@example.test', {claims: {sub: 'someone-else'}}, 'denied');
  await refused('admin@example.test', {claims: {nonce: 'other'}}, 'failed');
  await refused('admin@example.test', {claims: {aud: 'another-app'}}, 'failed');
  await refused('admin@example.test', {claims: {iss: 'https://evil.example.test'}}, 'failed');
  await refused('admin@example.test', {claims: {exp: 1}}, 'failed');
  await refused('admin@example.test', {key: other.privateKey}, 'failed');
  await refused('admin@example.test', {state: 'forged'}, 'failed');
  // A callback without the cookie from /auth/google is refused too.
  assert.equal((await call('/auth/google/callback?code=x&state=y', {cookie: null})).headers.get('location'), '/signin?error=failed');
  const ok = await signIn('ADMIN@Example.test', {claims: {sub: 'sub-admin@example.test'}});
  assert.equal(ok.location, '/');
  assert.match(ok.setCookie, /; Path=\/; HttpOnly; SameSite=Lax; Max-Age=1800; Secure$/);
});

test('people: the admin adds, signs out and removes family', async (t) => {
  const {call, signIn, app} = await start(t);
  const email = 'kid@example.test';
  assert.equal((await call('/auth/users', {method: 'POST', data: {email: 'not an address'}})).status, 400);
  assert.equal((await call('/auth/users', {method: 'POST', data: {email: ' Kid@Example.test '}})).status, 201);
  let kid = (await signIn(email)).cookie;
  const me = (await call('/auth/me', {cookie: kid})).body;
  assert.deepEqual(me, {id: me.id, email, name: '', admin: false});
  assert.ok(Number.isSafeInteger(me.id));
  assert.equal((await call('/', {cookie: kid})).status, 200);
  for (const [path, method] of [['/auth/users', 'GET'], ['/auth/users', 'POST'], ['/auth/users/1', 'DELETE']]) {
    assert.equal((await call(path, {method, cookie: kid, data: method === 'POST' ? {email: 'x@example.test'} : undefined})).status, 403);
  }
  await call('/auth/users', {method: 'POST', data: {email: 'admin@example.test'}});
  assert.equal((await app.db.prepare('SELECT invited FROM users WHERE email=?').bind('admin@example.test').first()).invited, false);
  const {users} = (await call('/auth/users')).body;
  const id = users.find((u) => u.email === email).id;
  const adminId = users.find((u) => u.admin).id;
  assert.equal((await call(`/auth/users/${id}/sessions`, {method: 'DELETE'})).status, 200);
  assert.equal((await call('/auth/me', {cookie: kid})).status, 401);
  kid = (await signIn(email)).cookie;
  assert.equal((await call(`/auth/users/${adminId}`, {method: 'DELETE'})).status, 409);
  assert.equal((await call(`/auth/users/${id}`, {method: 'DELETE'})).status, 200);
  assert.equal((await call('/auth/me', {cookie: kid})).status, 401);
  assert.equal((await signIn(email)).cookie, null);
});

test('sessions: 30 minutes without use, sign-out, and other origins', async (t) => {
  let clock = Date.now();
  const {call, signIn, mine} = await start(t, {now: () => clock});
  clock += IDLE_MS - 1000;
  // Background sync does not restart the clock; using the app does.
  assert.equal((await call('/config')).status, 200);
  assert.equal((await call('/auth/touch', {method: 'POST', headers: {Origin: 'https://other.example.test'}})).status, 403);
  const touched = await call('/auth/touch', {method: 'POST'});
  assert.equal(touched.status, 204);
  assert.ok(touched.headers.get('set-cookie').startsWith(mine));
  clock += IDLE_MS - 1000;
  assert.equal((await call('/config')).status, 200);
  clock += 2000;
  assert.equal((await call('/config')).status, 401);
  assert.equal((await call('/auth/touch', {method: 'POST'})).status, 401);
  const cookie = (await signIn('admin@example.test')).cookie;
  assert.equal((await call('/auth/signout', {method: 'POST', cookie})).status, 204);
  assert.equal((await call('/config', {cookie})).status, 401);
});

test('sign-in calls are rate limited for each address', async (t) => {
  const {base} = await start(t);
  const go = async (address) => (await fetch(base + '/auth/google', {redirect: 'manual', headers: {'CF-Connecting-IP': address}})).status;
  for (let i = 0; i < 20; i++) assert.equal(await go('203.0.113.1'), 302);
  assert.equal(await go('203.0.113.1'), 429);
  assert.equal(await go('203.0.113.2'), 302);
});

test('Google keys: shared between requests, throttled, and refreshed', async () => {
  let clock = Date.now(), fetches = 0, list = [jwk];
  const check = createTokenCheck({clientId: 'client-id', now: () => clock, fetchKeys: async () => { fetches++; return list; }});
  assert.ok((await Promise.all([check(jwt()), check(jwt()), check(jwt())])).every(Boolean));
  assert.equal(fetches, 1);
  assert.equal(await check(jwt({header: {kid: 'k2'}})), null);
  assert.equal(await check(jwt({header: {alg: 'none'}})), null);
  assert.equal(fetches, 1);
  // A withdrawn key stops working after the hourly refresh.
  list = [];
  clock += 3_600_000;
  assert.equal(await check(jwt({claims: {exp: clock / 1000 + 600}})), null);
  assert.equal(fetches, 2);
});

// The signed-in person's own store.
async function store(call, cookie) {
  const {id} = (await call('/auth/me', {cookie})).body;
  const at = (name = '') => `/auth/store/${id}` + (name && '/' + name);
  return {
    id, at,
    list: () => call(at(), {cookie}),
    get: (name) => call(at(name), {cookie}),
    put: (name, version, data) => call(at(name), {method: 'PUT', cookie, data: {version, data}}),
  };
}

test('account data: saved per person, versioned and locked', async (t) => {
  const {call, signIn, app, mine} = await start(t);
  const me = await store(call, mine);
  assert.deepEqual((await me.list()).body, {items: {}});
  assert.deepEqual((await me.get('what-if')).body, {version: 0, data: null});
  const record = {entries: [{id: 'abcdefgh', note: 'very private words'}]};
  assert.deepEqual((await me.put('what-if', 0, record)).body, {version: 1});
  assert.deepEqual((await me.get('what-if')).body, {version: 1, data: record});
  // Writing over a version you have not seen is refused.
  assert.equal((await me.put('what-if', 0, {entries: []})).status, 409);
  assert.equal((await me.put('what-if', 7, {entries: []})).status, 409);
  assert.deepEqual((await me.put('what-if', 1, null)).body, {version: 2});
  assert.deepEqual((await me.get('what-if')).body, {version: 2, data: null});
  await me.put('link:personal', 0, record);
  assert.deepEqual((await me.list()).body, {items: {'link:personal': 1, 'what-if': 2}});
  const {sealed} = await app.db.prepare('SELECT sealed FROM account_data WHERE name=?').bind('link:personal').first();
  assert.ok(!Buffer.from(sealed, 'base64').toString('latin1').includes('private'));
  // A copied row does not open as another item or for another person.
  await app.db.prepare('UPDATE account_data SET sealed=? WHERE name=?').bind(sealed, 'what-if').run();
  assert.equal((await me.get('what-if')).status, 500);

  assert.equal((await me.put('secrets', 0, record)).status, 404);
  assert.equal((await call(me.at('profile'), {method: 'PUT', data: {data: record}})).status, 400);
  assert.equal((await call(me.at('profile'), {method: 'DELETE'})).status, 404);
  assert.equal((await call(me.at('profile'), {method: 'PUT', data: {version: 0, data: {}}, headers: {Origin: 'https://other.example.test'}})).status, 403);
  assert.equal((await call(me.at(), {cookie: null})).status, 401);

  await call('/auth/users', {method: 'POST', data: {email: 'kid@example.test'}});
  const kid = (await signIn('kid@example.test')).cookie;
  const theirs = await store(call, kid);
  assert.deepEqual((await theirs.list()).body, {items: {}});
  // A tab left open by someone else neither reads nor writes.
  for (const method of ['GET', 'PUT']) {
    const res = await call(me.at('link:personal'), {method, cookie: kid, data: method === 'PUT' ? {version: 1, data: {}} : undefined});
    assert.deepEqual([res.status, res.body.error], [403, 'wrong_account'], method);
  }
});

test('account data: large spending history fits, other calls stay small', async (t) => {
  const {call, mine} = await start(t);
  const me = await store(call, mine);
  const big = {entries: Array.from({length: 6000}, (_, i) => ({id: 'row-' + i, description: 'x'.repeat(120), importKey: 'k'.repeat(300)}))};
  assert.equal((await me.put('spending:personal', 0, big)).status, 200);
  assert.equal((await me.get('spending:personal')).body.data.entries.length, 6000);
  assert.equal((await me.put('spending:household', 0, {junk: 'x'.repeat(6_100_000)})).status, 413);
});

test('account data: removing a person keeps it, and the key is checked at startup', async (t) => {
  const {call, signIn, app, databaseUrl, google} = await start(t);
  const email = 'kid@example.test';
  await call('/auth/users', {method: 'POST', data: {email}});
  let kid = (await signIn(email)).cookie;
  const before = await store(call, kid);
  await before.put('profile', 0, {name: 'Kid'});
  assert.equal((await call(`/auth/users/${before.id}`, {method: 'DELETE'})).status, 200);
  assert.equal((await call('/auth/me', {cookie: kid})).status, 401);
  assert.equal((await signIn(email)).cookie, null);
  assert.ok(!(await call('/auth/users')).body.users.some((u) => u.email === email));
  await call('/auth/users', {method: 'POST', data: {email}});
  // Another Google account that now has the address does not get the saved budgets.
  assert.equal((await signIn(email, {claims: {sub: 'new-sub'}})).cookie, null);
  kid = (await signIn(email)).cookie;
  const after = await store(call, kid);
  assert.equal(after.id, before.id);
  assert.deepEqual((await after.get('profile')).body.data, {name: 'Kid'});
  assert.equal((await app.db.prepare('SELECT COUNT(*) AS n FROM users').first()).n, 2);

  const settings = {origin, databaseUrl, google: google.settings, admins: ['admin@example.test']};
  await assert.rejects(createApp({...settings}), /TALLY_DATA_KEY/);
  await assert.rejects(createApp({...settings, dataKey: 'short'}), /TALLY_DATA_KEY/);
  await assert.rejects(createApp({...settings, dataKey: 'b2'.repeat(32)}), /does not match/);
});

test('sign-in names the person to the browser', async (t) => {
  const {call, signIn} = await start(t);
  const res = await signIn('admin@example.test');
  const {id} = (await call('/auth/me', {cookie: res.cookie})).body;
  const wanted = `tally_user=${id}; Path=/; SameSite=Lax; Max-Age=31536000; Secure`;
  assert.ok((await call('/', {cookie: res.cookie})).headers.getSetCookie().includes(wanted));
});

const {merge, baseOf} = globalThis.TallyAccountMerge;
const row = (id, cents, extra) => ({id, cents, ...extra});
const spent = (...entries) => ({enabled: true, entries});
const ids = (record) => record.entries.map((e) => e.id + ':' + e.cents);

test('merging spending: adds, edits and deletions from both devices', () => {
  const base = baseOf('spending:personal', spent(row('keep', 1), row('gone', 2), row('mine', 3), row('yours', 4), row('both', 5)));
  const local = spent(row('keep', 1), row('mine', 30), row('yours', 4), row('both', 50), row('new-here', 6));
  const remote = spent(row('keep', 1), row('gone', 2), row('mine', 3), row('yours', 40), row('both', 51), row('new-there', 7));
  // "gone" was deleted here. "both" was edited twice: the device syncing now wins.
  assert.deepEqual(ids(merge('spending:personal', base, local, remote)),
    ['keep:1', 'mine:30', 'yours:40', 'both:50', 'new-there:7', 'new-here:6']);
  // An edit beats a deletion, and a first sync only adds.
  assert.deepEqual(ids(merge('spending:personal', base, spent(), spent(row('keep', 9)))), ['keep:9']);
  assert.deepEqual(ids(merge('spending:personal', null, spent(row('a', 1)), spent(row('b', 2)))), ['b:2', 'a:1']);
  const bank = {importKey: 'csv-1'};
  assert.deepEqual(ids(merge('spending:personal', null, spent(row('a', 1, bank)), spent(row('b', 1, bank)))), ['b:1']);
  // Turning the card off carries over.
  assert.equal(merge('spending:personal', base, {enabled: false, entries: []}, spent()).enabled, false);
  assert.equal(merge('spending:personal', base, spent(), {enabled: false, entries: []}).enabled, false);
});

test('two merged spending histories can still be read', () => {
  const entries = Array.from({length: 6001}, (_, i) => ({id: 'entry-id-' + i, year: '2027', date: '2027-01-05', cents: 1, kind: 'expense', category: '', description: 'x'}));
  assert.equal(globalThis.TallySpendingCore.normalizeRecord({version: 1, rev: 'revision1', enabled: true, entries}).entries.length, 6001);
});

test('merging What-Ifs keeps both versions of one edited twice', () => {
  const what = (amount, active = '2026') => ({id: 'scenario-1', book: {active, amount, appearance: {name: 'Move house'}}});
  const base = baseOf('what-if', {entries: [what(1)]});
  const {entries} = merge('what-if', base, {entries: [what(2)]}, {entries: [what(3)]});
  assert.deepEqual(entries.map((e) => [e.book.amount, e.book.appearance.name]), [[2, 'Move house'], [3, 'Move house (other device)']]);
  assert.notEqual(entries[1].id, 'scenario-1');
  // Only looking at another year is not an edit.
  assert.equal(merge('what-if', base, {entries: [what(1, '2027')]}, {entries: [what(3)]}).entries[0].book.amount, 3);
  assert.equal(merge('what-if', base, {entries: []}, {entries: [what(1)]}).entries.length, 0);
});

test('merging the welcome name: the account wins on a new device', () => {
  const account = {name: 'Sam', enabled: true, intro: true};
  assert.deepEqual(merge('profile', null, {name: '', enabled: true, intro: false}, account), account);
  const base = baseOf('profile', account);
  assert.equal(merge('profile', base, {...account, name: 'Alex'}, account).name, 'Alex');
  assert.equal(merge('profile', base, account, {...account, name: 'Alex'}).name, 'Alex');
});

test('a different person on the same browser gets their own data', () => {
  const saved = new Map([['tally-phone-budget-v1', 'first'], ['tally-spending-v1:personal', 'spent'], ['tally-ask-device-v1', 'device']]);
  const storage = {getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, String(v)), removeItem: (k) => saved.delete(k)};
  const script = readFileSync(new URL('../web/session.js', import.meta.url), 'utf8');
  const open = (id) => {
    const window = {};
    runInNewContext(script, {window, document: {cookie: 'tally_user=' + id, addEventListener() {}}, addEventListener() {},
      localStorage: new Proxy(storage, {ownKeys: () => [...saved.keys()], getOwnPropertyDescriptor: () => ({enumerable: true, configurable: true})}),
      location: {search: '', hash: ''}, history: {}, navigator: {}});
    assert.ok(!window.TallyWrongPerson);
  };
  open(1); // the data already here goes to the first person to sign in
  assert.equal(saved.get('tally-phone-budget-v1'), 'first');
  open(2);
  assert.equal(saved.get('tally-phone-budget-v1'), undefined);
  assert.equal(saved.get('tally-spending-v1:personal'), undefined);
  assert.equal(saved.get('tally-ask-device-v1'), 'device');
  saved.set('tally-phone-budget-v1', 'second');
  open(1);
  assert.deepEqual([saved.get('tally-phone-budget-v1'), saved.get('tally-spending-v1:personal')], ['first', 'spent']);
  open(2);
  assert.equal(saved.get('tally-phone-budget-v1'), 'second');
});

test('a page stops syncing once someone else signs in', async () => {
  const saved = new Map([['tally-owner-v1', '1']]);
  const document = {cookie: 'tally_user=1', body: {dataset: {}}};
  let answer;
  const context = {document, AbortSignal, localStorage: {getItem: (k) => saved.get(k) ?? null}, fetch: () => new Promise((done) => { answer = done; })};
  runInNewContext(readFileSync(new URL('../web/account-sync.js', import.meta.url), 'utf8'), context);
  const pending = context.TallyAccount.get('link:personal');
  document.cookie = 'tally_user=2';
  saved.set('tally-owner-v1', '2');
  answer(Response.json({version: 1, data: {c: 'first person'}}));
  await assert.rejects(pending, /Sign in again/);
  assert.equal(context.TallyAccount.active(), false);
});

test('startup refuses unsafe settings', async () => {
  const google = {clientId: 'a', clientSecret: 'b'}, admins = ['a@example.test'], databaseUrl = server;
  await assert.rejects(createApp({origin: 'http://tally.example.test', databaseUrl, google, admins}), /https/);
  await assert.rejects(createApp({origin, databaseUrl, google: {clientId: 'a'}, admins}), /GOOGLE/);
  await assert.rejects(createApp({origin, databaseUrl, google, admins: []}), /ADMIN_EMAILS/);
  await assert.rejects(createApp({origin, google, admins}), /DATABASE_URL/);
  assert.deepEqual(parseAdminEmails(' A@x.test, ,b@x.test'), ['a@x.test', 'b@x.test']);
});

test('the Home timeline runs from undated income to what is left', () => {
  const M = globalThis.BudgetModel;
  const state = {...M.blank(), start: '2027-01-01',
    custom_pay: 1000.01, custom_side: 100, custom_food: 200, custom_fun: 50,
    fields: [
      {id: 'custom_pay', name: 'Paycheck', kind: 'income', pay: {mode: 'weekly', first: '2027-01-04'}},
      {id: 'custom_side', name: 'Side work', kind: 'income', pay: {mode: 'period'}},
      {id: 'custom_food', name: 'Food', kind: 'needs'},
      {id: 'custom_fun', name: 'Fun', kind: 'disc'},
    ],
    bills: [{id: 'b', name: 'Rent', day: 4, amount: 900}],
    goals: [{id: 'g', name: 'Trip', target: 5000, mode: 'fixed', fixed: 25, include: true}],
  };
  const calc = M.calculate(state, '2027-01-01');
  const first = M.timeline(calc, [calc.periods[0]]);
  assert.deepEqual(first.entries.map((e) => [e.name, e.cents, e.running]), [
    ['Side work', 10000, 10000],
    ['Paycheck', 100001, 110001], // a payday comes before a bill on the same day
    ['Rent', -90000, 20001],
    ['Paycheck', 100001, 120002],
    ['Food', -20000, 100002],
    ['Fun', -5000, 95002],
    ['Trip', -2500, 92502],
  ]);
  assert.equal(first.entries[2].key, 'b:2027-01-04');
  assert.deepEqual(M.rangeTotals([calc.periods[0]]), {income: 210002, outflows: 117500, left: 92502, unpaid: 90000});
  // Coming up looks past the dates on screen: the next payday and unpaid bill from today.
  const {payday, bill} = M.comingUp(calc, '2027-01-12');
  assert.deepEqual([M.iso(payday.t), payday.cents], ['2027-01-18', 100001]);
  assert.deepEqual([M.iso(bill.t), bill.name, bill.paid], ['2027-02-04', 'Rent', 90000]);
  assert.deepEqual(first.entries.map((e) => e.t === null), [true, false, false, false, true, true, true]);
  // Every view ends at the same figure the totals show: a period, two periods and a week.
  for (const rows of [[calc.periods[0]], calc.periods.slice(2, 4), [calc.weeks[1]]]) {
    const {entries, left} = M.timeline(calc, rows);
    assert.equal(left, rows.reduce((sum, p) => sum + p.net, 0));
    assert.equal(entries.at(-1)?.running ?? 0, left);
  }
});
