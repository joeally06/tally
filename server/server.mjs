// Serves web/ and runs backend/worker.mjs on this machine.
import http from 'node:http';
import {createHash} from 'node:crypto';
import {mkdirSync, readdirSync, readFileSync} from 'node:fs';
import {dirname, extname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import worker from '../backend/worker.mjs';
import {openDatabase} from './d1.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
};
const SECURITY = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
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

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function createApp({origin, dataDir, trustProxy = false}) {
  const url = new URL(origin);
  if (url.origin !== origin) throw new Error('PUBLIC_ORIGIN must look like https://tally.example.com (no path or trailing slash)');
  mkdirSync(dataDir, {recursive: true});
  const db = openDatabase(resolve(dataDir, 'tally.sqlite'));
  const env = {
    DB: db, BUDGET_DB: db, TALLY_ORIGIN: origin,
    BUDGET_CREATE_LIMITER: limiter(5), BUDGET_API_LIMITER: limiter(120), ASK_LIMITER: limiter(10),
    // TALLY_AI is deliberately unset: Ask Tally's cloud answers report "unavailable".
  };
  const site = loadSite(origin);
  const ctx = {waitUntil: (p) => { p.catch(() => console.error('background task failed')); }};

  async function handle(req, res) {
    const path = req.url.split('?')[0];
    if (!API.test(path)) {
      const file = site.get(path);
      if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) {
        res.writeHead(404, SECURITY).end('Not found');
        return;
      }
      res.writeHead(200, {...SECURITY, 'Content-Type': file.type, 'Content-Length': file.body.length, 'Cache-Control': 'no-cache'});
      res.end(req.method === 'HEAD' ? undefined : file.body);
      return;
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    // Browsers omit Origin on same-origin GETs, but the worker requires it.
    if (!headers.has('origin') && headers.get('sec-fetch-site') === 'same-origin') headers.set('origin', origin);
    // Only believe the client address header when a proxy we control sets it.
    if (!trustProxy || !headers.has('cf-connecting-ip')) headers.set('cf-connecting-ip', req.socket.remoteAddress);
    let body;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      body = await readBody(req);
      if (body === null) {
        res.writeHead(413, {...SECURITY, Connection: 'close'}).end();
        return;
      }
      if (body.length === 0) body = undefined;
    }
    const response = await worker.fetch(new Request(origin + req.url, {method: req.method, headers, body}), env, ctx);
    res.writeHead(response.status, {...SECURITY, ...Object.fromEntries(response.headers)});
    res.end(Buffer.from(await response.arrayBuffer()));
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((error) => {
      // Name only: messages could carry request data.
      console.error('request failed:', error.name);
      if (!res.headersSent) res.writeHead(500, SECURITY);
      res.end();
    });
  });
  const runScheduled = () => worker.scheduled({}, env, ctx);
  return {
    server, db, runScheduled,
    close: () => new Promise((done) => server.close(() => { db.close(); done(); })),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.PORT || 8787);
  const app = createApp({
    origin: process.env.PUBLIC_ORIGIN || `http://localhost:${port}`,
    dataDir: resolve(process.env.DATA_DIR || resolve(root, 'data')),
    trustProxy: process.env.TRUST_PROXY === 'true',
  });
  const timer = setInterval(app.runScheduled, 60_000);
  app.server.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Tally on ${process.env.PUBLIC_ORIGIN || `http://localhost:${port}`}`));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => { clearInterval(timer); app.server.closeIdleConnections(); app.close().then(() => process.exit(0)); });
  }
}
