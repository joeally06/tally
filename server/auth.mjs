// Who may use this server, their sessions, and the /auth/ calls.
import {createHash, randomBytes} from 'node:crypto';

export const IDLE_MS = 30 * 60_000;
const EMAIL = /^[^\s@,<>]{1,64}@[^\s@,<>]{1,185}\.[a-z]{2,}$/;

export const parseAdminEmails = (raw) =>
  (raw ?? '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean);

const hash = (value) => createHash('sha256').update(value).digest('hex');
const random = () => randomBytes(32).toString('base64url');

function readCookie(req, name) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

export function createAuth({db, google, admins, origin, now = Date.now}) {
  const secure = origin.startsWith('https:');
  // __Host- cookies can only be set over https, by this exact host.
  const sessionName = (secure ? '__Host-' : '') + 'tally_session';
  const loginName = (secure ? '__Host-' : '') + 'tally_login';
  const redirectUri = origin + '/auth/google/callback';
  const cookie = (name, value, seconds) =>
    `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? '; Secure' : ''}`;
  const run = (sql, ...values) => db.prepare(sql).bind(...values);
  // Tells the page which person's data to show before it draws. It grants nothing.
  const who = (id) => `tally_user=${id}; Path=/; SameSite=Lax; Max-Age=31536000${secure ? '; Secure' : ''}`;
  const isAdmin = (email) => admins.includes(email);
  const allowed = (user) => isAdmin(user.email) || user.invited;

  // The signed-in person, or null. The allow list is read on every request.
  async function session(req) {
    const token = readCookie(req, sessionName);
    if (!token) return null;
    const user = await run(`SELECT u.id,u.email,u.name,u.invited,s.token_hash,s.last_used
      FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.last_used>?`,
      hash(token), now() - IDLE_MS).first();
    return user && allowed(user) ? {...user, token, admin: isAdmin(user.email)} : null;
  }

  // Restart the 30 minutes. Called for page loads and when the person is using the app,
  // not for background sync, so an app left open still signs out.
  async function renew(user, res) {
    await run('UPDATE sessions SET last_used=? WHERE token_hash=?', now(), user.token_hash).run();
    res.setHeader('Set-Cookie', [cookie(sessionName, user.token, IDLE_MS / 1000), who(user.id)]);
  }

  const redirect = (res, to, cookies = []) => {
    res.writeHead(302, {Location: to, 'Cache-Control': 'no-store', ...(cookies.length ? {'Set-Cookie': cookies} : {})}).end();
  };
  const json = (res, status, body) => {
    res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'}).end(JSON.stringify(body));
  };

  function start(res) {
    const login = {state: random(), nonce: random(), verifier: random()};
    redirect(res, google.authorizeUrl({redirectUri, ...login}),
      [cookie(loginName, `${login.state}.${login.nonce}.${login.verifier}`, 600)]);
  }

  async function callback(req, res, query) {
    const clear = cookie(loginName, '', 0);
    const refuse = (why) => redirect(res, '/signin?error=' + why, [clear]);
    const [state, nonce, verifier] = (readCookie(req, loginName) ?? '').split('.');
    const code = query.get('code');
    if (!verifier || !code || query.get('state') !== state) return refuse('failed');
    let claims = null;
    try { claims = await google.exchange({code, redirectUri, verifier}); } catch { /* Google unreachable */ }
    if (!claims || claims.nonce !== nonce || typeof claims.sub !== 'string' || typeof claims.email !== 'string') return refuse('failed');
    if (claims.email_verified !== true && claims.email_verified !== 'true') return refuse('denied');
    const email = claims.email.toLowerCase();
    const known = await run('SELECT id,email,invited,google_sub FROM users WHERE email=?', email).first();
    // A different Google account that now holds the same address does not inherit it.
    if (!allowed(known ?? {email, invited: false}) || (known?.google_sub && known.google_sub !== claims.sub)) return refuse('denied');
    const user = await run(`INSERT INTO users(email,google_sub,name,last_sign_in) VALUES(?,?,?,?)
      ON CONFLICT(email) DO UPDATE SET google_sub=excluded.google_sub,name=excluded.name,last_sign_in=excluded.last_sign_in
      RETURNING id`, email, claims.sub, String(claims.name ?? '').slice(0, 80), now()).first();
    await run('DELETE FROM sessions WHERE last_used<=?', now() - IDLE_MS).run();
    const token = random();
    await run('INSERT INTO sessions(token_hash,user_id,last_used) VALUES(?,?,?)', hash(token), user.id, now()).run();
    redirect(res, '/', [clear, cookie(sessionName, token, IDLE_MS / 1000), who(user.id)]);
  }

  async function people() {
    const {results} = await run(`SELECT u.id,u.email,u.name,u.invited,u.last_sign_in,
      (SELECT COUNT(*) FROM sessions s WHERE s.user_id=u.id AND s.last_used>?) AS sessions
      FROM users u ORDER BY u.email`, now() - IDLE_MS).all();
    const list = results.filter(allowed);
    for (const email of admins) {
      if (!list.some((u) => u.email === email)) list.push({id: null, email, name: null, last_sign_in: null, sessions: 0});
    }
    return list.map((u) => ({id: u.id, email: u.email, name: u.name, admin: isAdmin(u.email), lastSignIn: u.last_sign_in, sessions: u.sessions}));
  }

  // Calls that need a session. `body` is the parsed JSON body, if any.
  async function account(req, res, path, user, body) {
    const {method} = req;
    if (path === '/auth/me' && method === 'GET') return json(res, 200, {id: user.id, email: user.email, name: user.name, admin: user.admin});
    if (path === '/auth/touch' && method === 'POST') { await renew(user, res); res.writeHead(204).end(); return; }
    if (path === '/auth/signout' && method === 'POST') {
      await run('DELETE FROM sessions WHERE token_hash=?', user.token_hash).run();
      res.writeHead(204, {'Set-Cookie': cookie(sessionName, '', 0), 'Cache-Control': 'no-store'}).end();
      return;
    }
    if (!path.startsWith('/auth/users')) return json(res, 404, {error: 'not_found'});
    if (!user.admin) return json(res, 403, {error: 'admin_required'});
    if (path === '/auth/users' && method === 'GET') return json(res, 200, {users: await people()});
    if (path === '/auth/users' && method === 'POST') {
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!EMAIL.test(email)) return json(res, 400, {error: 'invalid_email'});
      // Admins come from ADMIN_EMAILS only, so that taking one out of there ends their access.
      if (!isAdmin(email)) await run('INSERT INTO users(email,invited) VALUES(?,TRUE) ON CONFLICT(email) DO UPDATE SET invited=TRUE', email).run();
      return json(res, 201, {users: await people()});
    }
    const [, id, sessions] = /^\/auth\/users\/([1-9]\d{0,14})(\/sessions)?$/.exec(path) ?? [];
    if (!id || method !== 'DELETE') return json(res, 404, {error: 'not_found'});
    const target = await run('SELECT email FROM users WHERE id=?', Number(id)).first();
    if (!target) return json(res, 404, {error: 'not_found'});
    if (sessions) await run('DELETE FROM sessions WHERE user_id=?', Number(id)).run();
    else if (isAdmin(target.email)) return json(res, 409, {error: 'admin_in_settings'});
    else {
      // The row stays: it holds the only stored copy of the keys to their budgets. So does the
      // Google id, so another account at the same address cannot be added into them.
      await run('UPDATE users SET invited=FALSE WHERE id=?', Number(id)).run();
      await run('DELETE FROM sessions WHERE user_id=?', Number(id)).run();
    }
    return json(res, 200, {users: await people()});
  }

  return {session, renew, start, callback, account};
}
