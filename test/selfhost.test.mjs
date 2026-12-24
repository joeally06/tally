import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/server.mjs';

const origin = 'https://tally.example.test';
const token = (bytes) => randomBytes(bytes).toString('base64url');

async function start(t) {
  const dataDir = mkdtempSync(join(tmpdir(), 'tally-'));
  const app = createApp({origin, dataDir});
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done));
  t.after(async () => { app.server.closeAllConnections(); await app.close(); rmSync(dataDir, {recursive: true, force: true}); });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (path, {method = 'GET', auth, data, headers = {}} = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: {Origin: origin, ...(auth ? {Authorization: 'Bearer ' + auth} : {}), ...(data ? {'Content-Type': 'application/json'} : {}), ...headers},
      body: data ? JSON.stringify(data) : undefined,
    });
    const text = await res.text();
    return {status: res.status, headers: res.headers, text, body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null};
  };
  return {app, base, call};
}

const sealed = () => ({format: 1, nonce: token(12), sealed: token(48)});

async function newSpace(call, kind = 'personal') {
  const id = token(16), owner = token(32);
  const res = await call('/v1/spaces', {method: 'POST', data: {id, owner, kind}});
  assert.equal(res.status, 201);
  return {id, owner, path: '/v1/spaces/' + id};
}

test('serves the app with this server as its backend and a matching manifest', async (t) => {
  const {call, base} = await start(t);
  const page = await call('/');
  assert.equal(page.status, 200);
  assert.ok(page.text.includes(`content="${origin}"`));
  assert.ok(!page.text.includes('__TALLY_ORIGIN__') && !page.text.includes('workers.dev'));
  const manifest = (await call('/phone-release.json')).body;
  assert.equal(manifest.shell, page.text);
  for (const asset of manifest.assets) {
    const bytes = Buffer.from(await (await fetch(base + asset.path)).arrayBuffer());
    assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256, asset.path);
  }
  assert.equal((await call('/../server/server.mjs')).status, 404);
  assert.equal((await call('/%2e%2e/.gitignore')).status, 404);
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
  const {call, base} = await start(t);
  for (const path of ['/config', '/ask-tally', '/v1/spaces']) {
    assert.equal((await call(path, {headers: {Origin: 'https://tally-app.ashtonboomer123.workers.dev'}})).status, 403, path);
  }
  const config = await fetch(base + '/config', {headers: {'Sec-Fetch-Site': 'same-origin'}});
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
  app.runScheduled();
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
