import { neon } from "@neondatabase/serverless";
import type { Db, Statement } from "./_analytics/store.js";

export type Row = Record<string, unknown>;

/** O painel também lê: várias consultas numa transação só de leitura, uma lista de linhas por consulta. */
export interface PainelDb extends Db {
  read(statements: Statement[]): Promise<Row[][]>;
}

let cached: PainelDb | null | undefined;

/** Banco do painel (Postgres da Marketplace da Vercel). Sem DATABASE_URL, devolve null e a coleta só descarta. */
export function getDb(): PainelDb | null {
  if (cached !== undefined) return cached;
  const url = process.env.DATABASE_URL;
  if (!url) {
    cached = null;
    return cached;
  }
  const sql = neon(url);
  const queries = (statements: Statement[]) => statements.map((statement) => sql.query(statement.text, statement.params));
  cached = {
    async run(statements) {
      await sql.transaction(queries(statements));
    },
    async read(statements) {
      return (await sql.transaction(queries(statements), { readOnly: true })) as Row[][];
    },
  };
  return cached;
}
