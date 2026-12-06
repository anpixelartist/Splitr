// A tiny D1 stand-in over node:sqlite, enough for these tests.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

type V = string | number | null;

class Stmt {
  constructor(private db: DatabaseSync, private sql: string, private args: V[] = []) {}
  bind(...args: V[]) { return new Stmt(this.db, this.sql, args); }
  // node:sqlite numbers ?1 parameters by position; repeat values for every ?N it uses
  private params(): V[] {
    const nums = [...this.sql.matchAll(/\?(\d+)/g)].map((m) => Number(m[1]));
    if (!nums.length) return this.args;
    return Array.from({ length: Math.max(...nums) }, (_, i) => this.args[i] ?? null);
  }
  async run() { this.db.prepare(this.sql).run(...this.params()); return { success: true, results: [] as unknown[] }; }
  async all<T>() { return { success: true, results: this.db.prepare(this.sql).all(...this.params()) as T[] }; }
  async first<T>() { return (this.db.prepare(this.sql).get(...this.params()) as T) ?? null; }
}

export function memoryD1(): D1Database {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'schema.sql'), 'utf8'));
  const d1 = {
    prepare: (sql: string) => new Stmt(db, sql),
    async batch(stmts: Stmt[]) {
      const out = [];
      db.exec('BEGIN');
      try { for (const s of stmts) out.push(await s.all()); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
      return out;
    },
  };
  return d1 as unknown as D1Database;
}
