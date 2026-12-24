// Google sign-in: the authorization code flow with PKCE, and the ID token check.
import {createHash, createPublicKey, verify} from 'node:crypto';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const RETRY_MS = 60_000;      // never ask for keys more often than this
const REFRESH_MS = 3_600_000; // drop withdrawn keys hourly, if Google is reachable

// Returns the claims of a genuine, current ID token for this app, or null.
export function createTokenCheck({clientId, fetchKeys, now = Date.now}) {
  const load = fetchKeys ?? (async () => {
    const res = await fetch(KEYS_URL, {signal: AbortSignal.timeout(5000)});
    if (!res.ok) throw new Error('keys unavailable');
    return (await res.json()).keys;
  });
  let keys = new Map(), tried = -Infinity, loaded = -Infinity, pending = null;

  async function keyFor(kid) {
    const stale = !keys.has(kid) || now() - loaded >= REFRESH_MS;
    if (stale && !pending && now() - tried >= RETRY_MS) {
      tried = now();
      pending = load()
        .then((list) => {
          keys = new Map(list.map((jwk) => [jwk.kid, createPublicKey({key: jwk, format: 'jwk'})]));
          loaded = now();
        })
        .catch(() => console.error('could not load Google sign-in keys'))
        .finally(() => { pending = null; });
    }
    if (stale) await pending;
    return keys.get(kid);
  }

  return async function claimsOf(token) {
    try {
      const [head, body, signature, extra] = String(token ?? '').split('.');
      if (!signature || extra !== undefined) return null;
      const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
      const {alg, kid} = decode(head);
      if (alg !== 'RS256' || typeof kid !== 'string') return null;
      const key = await keyFor(kid);
      if (!key || !verify('RSA-SHA256', Buffer.from(`${head}.${body}`), key, Buffer.from(signature, 'base64url'))) return null;
      const claims = decode(body);
      const seconds = now() / 1000;
      return ISSUERS.includes(claims.iss) && claims.aud === clientId &&
        Number.isFinite(claims.exp) && claims.exp > seconds ? claims : null;
    } catch {
      return null;
    }
  };
}

export function createGoogle({clientId, clientSecret, fetchKeys, fetcher = fetch, authUrl = AUTH_URL}) {
  const claimsOf = createTokenCheck({clientId, fetchKeys});
  return {
    authorizeUrl({redirectUri, state, nonce, verifier}) {
      return authUrl + '?' + new URLSearchParams({
        client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile',
        state, nonce, prompt: 'select_account',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
      });
    },
    // The access token Google also returns is not needed and is dropped here.
    async exchange({code, redirectUri, verifier}) {
      const res = await fetcher(TOKEN_URL, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
        body: new URLSearchParams({
          code, redirect_uri: redirectUri, client_id: clientId, client_secret: clientSecret,
          code_verifier: verifier, grant_type: 'authorization_code',
        }),
      });
      return res.ok ? claimsOf((await res.json()).id_token) : null;
    },
  };
}
