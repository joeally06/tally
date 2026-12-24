// What follows a person's Google account: the keys to their synced budgets, What-If
// budgets, spending history and welcome name. Locked in the database with TALLY_DATA_KEY.
import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';

export const MAX_DATA_BODY = 6_000_000; // spending history can be large
const NAMES = new Set(['link:personal', 'link:household', 'link:shared-personal', 'what-if',
  'spending:personal', 'spending:household', 'profile']);
const PATH = /^\/auth\/store\/([1-9]\d{0,14})(?:\/([a-z:-]{1,32}))?$/;
const IV = 12, TAG = 16;

export async function createAccountData({db, secret}) {
  if (!/^[0-9a-f]{64}$/i.test(secret ?? '')) throw new Error('Set TALLY_DATA_KEY to 64 hex characters (openssl rand -hex 32)');
  const key = Buffer.from(secret, 'hex');
  const run = (sql, ...values) => db.prepare(sql).bind(...values);
  // Tied to its owner and name, so a row cannot be moved to another.
  const context = (user, name) => Buffer.from(`tally-account:v1:${user}:${name}`);

  function seal(user, name, data) {
    const iv = randomBytes(IV);
    const cipher = createCipheriv('aes-256-gcm', key, iv, {authTagLength: TAG}).setAAD(context(user, name));
    const body = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
  }

  function open(user, name, sealed) {
    const bytes = Buffer.from(sealed, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, IV), {authTagLength: TAG})
      .setAAD(context(user, name)).setAuthTag(bytes.subarray(IV, IV + TAG));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(IV + TAG)), decipher.final()]).toString('utf8'));
  }

  // A different key would leave everything saved unreadable, so say so before serving anyone.
  const row = await run('SELECT user_id,name,sealed FROM account_data ORDER BY user_id,name LIMIT 1').first();
  if (row) {
    try { open(row.user_id, row.name, row.sealed); }
    catch { throw new Error('TALLY_DATA_KEY does not match the data already saved. Restore the .env that was used with this database.'); }
  }

  // Calls under /auth/store/, for a signed-in person. `body` is the parsed JSON body, if any.
  async function handle(method, path, userId, body) {
    const [, owner, name] = PATH.exec(path) ?? [];
    if (!owner) return [404, {error: 'not_found'}];
    // The page says whose data it holds, so a tab left open by someone else gets nothing.
    if (Number(owner) !== userId) return [403, {error: 'wrong_account'}];
    if (!name) {
      if (method !== 'GET') return [404, {error: 'not_found'}];
      const {results} = await run('SELECT name,version FROM account_data WHERE user_id=?', userId).all();
      return [200, {items: Object.fromEntries(results.map((r) => [r.name, r.version]))}];
    }
    if (!NAMES.has(name)) return [404, {error: 'not_found'}];
    if (method === 'GET') {
      const item = await run('SELECT version,sealed FROM account_data WHERE user_id=? AND name=?', userId, name).first();
      return [200, item ? {version: item.version, data: open(userId, name, item.sealed)} : {version: 0, data: null}];
    }
    if (method !== 'PUT') return [404, {error: 'not_found'}];
    const {version, data} = body ?? {};
    if (!Number.isSafeInteger(version) || version < 0 || data === undefined) return [400, {error: 'invalid_data'}];
    const sealed = seal(userId, name, data);
    // Only replaces the version the caller read; anything else is told to fetch and merge.
    const saved = version === 0
      ? await run('INSERT INTO account_data(user_id,name,version,sealed) VALUES(?,?,1,?) ON CONFLICT DO NOTHING RETURNING version', userId, name, sealed).first()
      : await run('UPDATE account_data SET version=version+1,sealed=? WHERE user_id=? AND name=? AND version=? RETURNING version', sealed, userId, name, version).first();
    return saved ? [200, {version: saved.version}] : [409, {error: 'conflict'}];
  }

  return {handle};
}
