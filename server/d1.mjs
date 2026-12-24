// The subset of Cloudflare D1 that backend/worker.mjs uses, over node:sqlite.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

export function openDatabase(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

  const statement = (sql, params = []) => ({
    bind: (...values) => statement(sql, values),
    rows: () => db.prepare(sql).all(...params),
    async first() { return this.rows()[0] ?? null; },
    async all() { return {results: this.rows()}; },
    async run() { return {meta: {changes: Number(db.prepare(sql).run(...params).changes)}}; },
  });

  return {
    prepare: (sql) => statement(sql),
    // Synchronous between BEGIN and COMMIT, so no other request can interleave.
    async batch(statements) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map((s) => ({results: s.rows()}));
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => db.close(),
  };
}
