// Serves web/ and runs backend/worker.mjs on this machine.
import http from 'node:http';
import {createHash} from 'node:crypto';
import {readdirSync, readFileSync} from 'node:fs';
import {dirname, extname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import worker from '../backend/worker.mjs';
import {openDatabase} from './db.mjs';
import {createAuth, parseAdminEmails} from './auth.mjs';
import {createAccountData, MAX_DATA_BODY} from './account-data.mjs';
import {createGoogle} from './google.mjs';
import {createOllama} from './ollama.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
};
const SECURITY = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  // The app sets some inline styles; every script is a file from this server.
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};
// Everything else needs a signed-in person.
const PUBLIC_FILES = new Set(['/signin', '/signin.js', '/app.css', '/icon.png', '/manifest.webmanifest']);
const PAGES = new Set(['/', '/index.html', '/account']);
const API = /^\/(?:config|schedule|test|ask-tally|v1\/.*)$/;
const MAX_BODY = 700_000; // the worker's largest limit is a little over 640,000

// Read once at startup. The release manifest is built from the exact bytes
// served, because the offline shell rejects any file whose hash differs.
function loadSite(origin) {
  const files = new Map();
  for (const name of readdirSync(resolve(root, 'web'))) {
    let body = readFileSync(resolve(root, 'web', name));
    if (name === 'index.html') body = Buffer.from(body.toString('utf8').replaceAll('__TALLY_ORIGIN__', origin));
    files.set('/' + name, {body, type: TYPES[extname(name)] ?? 'application/octet-stream'});
  }
  files.set('/', files.get('/index.html'));
  files.set('/signin', files.get('/signin.html'));
  files.set('/account', files.get('/account.html'));
  const shell = files.get('/').body.toString('utf8');
  const [, name, build] = shell.match(/<meta name="tally-phone-release" content="(Tally [0-9.]+)" data-build="(\d+)">/);
  const paths = new Set(['/', '/icon.png', ...[...shell.matchAll(/(?:src|href)="([\w.?=-]+)"/g)].map((m) => '/' + m[1])]);
  const assets = [...paths].map((path) => ({
    path, sha256: createHash('sha256').update(files.get(path.split('?')[0]).body).digest('hex'),
  }));
  files.set('/phone-release.json', {
    body: Buffer.from(JSON.stringify({build: Number(build), name, shell, assets})), type: TYPES['.json'],
  });
  return files;
}

// Fixed one-minute windows, standing in for Cloudflare's rate limit bindings.
function limiter(perMinute) {
  let minute = 0;
  const hits = new Map();
  return {
    async limit({key}) {
      const now = Math.floor(Date.now() / 60_000);
      if (now !== minute) { minute = now; hits.clear(); }
      hits.set(key, (hits.get(key) ?? 0) + 1);
      return {success: hits.get(key) <= perMinute};
    },
  };
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function createApp({origin, databaseUrl, google, admins, dataKey, ollama = null, trustProxy = false, now}) {
  const url = new URL(origin);
  if (url.origin !== origin) throw new Error('PUBLIC_ORIGIN must look like https://tally.example.com (no path or trailing slash)');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw new Error('PUBLIC_ORIGIN must use https, except on localhost');
  if (!google?.clientId || !google.clientSecret) throw new Error('Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET');
  if (!admins?.length) throw new Error('Set ADMIN_EMAILS to at least one Google address');
  if (!databaseUrl) throw new Error('Set DATABASE_URL');
  const db = await openDatabase(databaseUrl);
  let accountData;
  try { accountData = await createAccountData({db, secret: dataKey}); }
  catch (error) { await db.close(); throw error; }
  const auth = createAuth({db, google: createGoogle(google), admins, origin, now});
  const env = {
    DB: db, BUDGET_DB: db, TALLY_ORIGIN: origin,
    BUDGET_CREATE_LIMITER: limiter(5), BUDGET_API_LIMITER: limiter(120), ASK_LIMITER: limiter(10),
    // Unset: Ask Tally's AI answers report "unavailable".
    TALLY_AI: ollama ? createOllama(ollama) : undefined,
  };
  const authLimiter = limiter(20);
  const site = loadSite(origin);
  const ctx = {waitUntil: (p) => { p.catch(() => console.error('background task failed')); }};
  const headersFor = url.protocol === 'https:' ? {...SECURITY, 'Strict-Transport-Security': 'max-age=31536000'} : SECURITY;

  const refuse = (res, status, error, extra = {}) => {
    res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close', ...extra})
      .end(JSON.stringify({error}));
  };

  function sendFile(req, res, file) {
    res.writeHead(200, {'Content-Type': file.type, 'Content-Length': file.body.length, 'Cache-Control': 'no-cache'});
    res.end(req.method === 'HEAD' ? undefined : file.body);
  }

  async function handle(req, res) {
    for (const [name, value] of Object.entries(headersFor)) res.setHeader(name, value);
    const [path, ...rest] = req.url.split('?');
    const read = req.method === 'GET' || req.method === 'HEAD';
    // Only believe the client address header when a proxy we control sets it.
    const address = (trustProxy && req.headers['cf-connecting-ip']) || req.socket.remoteAddress;

    if (read && PUBLIC_FILES.has(path)) return sendFile(req, res, site.get(path));
    if (read && (path === '/auth/google' || path === '/auth/google/callback')) {
      if (!(await authLimiter.limit({key: address})).success) return refuse(res, 429, 'rate_limited', {'Retry-After': '60'});
      if (path === '/auth/google') return auth.start(res);
      return auth.callback(req, res, new URLSearchParams(rest.join('?')));
    }

    const user = await auth.session(req);
    if (!user) {
      if (read && PAGES.has(path)) {
        // Keep a household link's query, so the sign-in page can return to it.
        const query = path === '/' && rest.length ? '?' + rest.join('?') : '';
        return void res.writeHead(302, {Location: '/signin' + query, 'Cache-Control': 'no-store'}).end();
      }
      return refuse(res, 401, 'signin_required', {'Tally-Sign-In': 'required'});
    }
    // Browsers always send Origin on requests that change something.
    if (!read && req.method !== 'OPTIONS' && req.headers.origin !== origin) return refuse(res, 403, 'origin_denied');

    const authCall = path.startsWith('/auth/');
    if (!authCall && !API.test(path)) {
      const file = site.get(path);
      if (!file || !read) return void res.writeHead(404).end('Not found');
      if (PAGES.has(path)) await auth.renew(user, res);
      return sendFile(req, res, file);
    }

    let body;
    if (!read) {
      body = await readBody(req, path.startsWith('/auth/store/') ? MAX_DATA_BODY : MAX_BODY);
      if (body === null) return void res.writeHead(413, {Connection: 'close'}).end();
      if (body.length === 0) body = undefined;
    }
    if (authCall) {
      let data;
      try { data = body ? JSON.parse(body.toString('utf8')) : undefined; } catch { return refuse(res, 400, 'invalid_json'); }
      if (path.startsWith('/auth/store/')) {
        const [status, result] = await accountData.handle(req.method, path, user.id, data);
        return void res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'}).end(JSON.stringify(result));
      }
      return auth.account(req, res, path, user, data);
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    // The sign-in cookie is this server's business, not the worker's.
    headers.delete('cookie');
    // Browsers omit Origin on same-origin GETs, but the worker requires it.
    if (!headers.has('origin') && headers.get('sec-fetch-site') === 'same-origin') headers.set('origin', origin);
    headers.set('cf-connecting-ip', address);
    const response = await worker.fetch(new Request(origin + req.url, {method: req.method, headers, body}), env, ctx);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((error) => {
      // Name only: messages could carry request data.
      console.error('request failed:', error.name);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  const runScheduled = () => worker.scheduled({}, env, ctx);
  return {
    server, db, runScheduled,
    close: () => new Promise((done) => server.close(() => db.close().then(done))),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const env = process.env;
  const port = Number(env.PORT || 8787);
  const origin = env.PUBLIC_ORIGIN || `http://localhost:${port}`;
  const app = await createApp({
    origin,
    databaseUrl: env.DATABASE_URL,
    google: {clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET},
    admins: parseAdminEmails(env.ADMIN_EMAILS),
    dataKey: env.TALLY_DATA_KEY,
    ollama: env.OLLAMA_URL ? {url: env.OLLAMA_URL, model: env.OLLAMA_MODEL || undefined} : null,
    trustProxy: env.TRUST_PROXY === 'true',
  });
  const timer = setInterval(() => app.runScheduled().catch(() => console.error('timer job failed')), 60_000);
  app.server.listen(port, env.HOST || '127.0.0.1', () => console.log(`Tally on ${origin}`));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => { clearInterval(timer); app.server.closeIdleConnections(); app.close().then(() => process.exit(0)); });
  }
}
