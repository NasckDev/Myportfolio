import { neon } from "@neondatabase/serverless";
import type { Db } from "./_analytics/store.js";

let cached: Db | null | undefined;

/** Banco do painel (Postgres da Marketplace da Vercel). Sem DATABASE_URL, devolve null e a coleta só descarta. */
export function getDb(): Db | null {
  if (cached !== undefined) return cached;
  const url = process.env.DATABASE_URL;
  if (!url) {
    cached = null;
    return cached;
  }
  const sql = neon(url);
  cached = {
    async run(statements) {
      await sql.transaction(statements.map((statement) => sql.query(statement.text, statement.params)));
    },
  };
  return cached;
}
