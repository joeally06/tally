// The subset of Cloudflare D1 that backend/worker.mjs uses, over PostgreSQL.
import postgres from 'postgres';
import {readFileSync} from 'node:fs';

// The worker writes `?` placeholders. None of its SQL has a `?` inside a string.
const numbered = (sql) => { let n = 0; return sql.replace(/\?/g, () => '$' + ++n); };

export async function openDatabase(url) {
  // One connection: the worker's quota and conflict checks assume writes happen one at a time.
  const sql = postgres(url, {
    max: 1,
    onnotice: () => {},
    // Times and counts are BIGINT, and all fit in a Number.
    types: {bigint: {to: 20, from: [20], serialize: String, parse: Number}},
  });
  const query = async (client, text, params) => {
    try {
      return await client.unsafe(numbered(text), params);
    } catch (error) {
      // SQLSTATE only: messages and details can carry request data.
      console.error('database error:', error.code ?? error.name);
      throw error;
    }
  };
  await query(sql, readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'), []);

  const statement = (text, params = []) => ({
    bind: (...values) => statement(text, values),
    run_in: (client) => query(client, text, params),
    async first() { return (await query(sql, text, params))[0] ?? null; },
    async all() { return {results: [...await query(sql, text, params)]}; },
    async run() { return {meta: {changes: (await query(sql, text, params)).count}}; },
  });

  return {
    prepare: (text) => statement(text),
    batch: (statements) => sql.begin(async (tx) => {
      const results = [];
      for (const s of statements) results.push({results: [...await s.run_in(tx)]});
      return results;
    }),
    close: () => sql.end({timeout: 5}),
  };
}
