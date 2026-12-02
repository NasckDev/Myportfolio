import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { neon } from "@neondatabase/serverless";

/**
 * Aplica db/migrations/*.sql em ordem, cada arquivo uma vez e numa transação.
 * Roda no build de produção da Vercel (as variáveis do banco são sensíveis e não saem pela CLI).
 * Em build de Preview não faz nada: uma branch em teste não altera o banco de produção.
 * Local: DATABASE_URL_UNPOOLED=... npm run db:migrate
 */
const DIR = join(import.meta.dirname, "..", "db", "migrations");

/** Separa os comandos de um arquivo (os SQL do projeto não usam ";" dentro de funções ou textos). */
export function splitStatements(source: string): string[] {
  return source
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(/;\s*(?:\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);
}

async function main() {
  if (process.env.VERCEL && process.env.VERCEL_ENV !== "production") {
    console.log(`migrações puladas: build de ${process.env.VERCEL_ENV ?? "ambiente desconhecido"}`);
    return;
  }
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL_UNPOOLED ou DATABASE_URL não definida");
  const sql = neon(url);
  await sql.query("create schema if not exists analytics");
  await sql.query("create table if not exists analytics.schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  const applied = new Set((await sql.query("select name from analytics.schema_migrations")).map((row) => String(row.name)));
  const files = readdirSync(DIR).filter((file) => /^\d{3}_[a-z0-9_]+\.sql$/.test(file)).sort();
  for (const file of files) {
    if (applied.has(file)) {
      console.log(`= ${file}`);
      continue;
    }
    const statements = splitStatements(readFileSync(join(DIR, file), "utf8"));
    await sql.transaction([...statements.map((text) => sql.query(text)), sql.query("insert into analytics.schema_migrations (name) values ($1)", [file])]);
    console.log(`+ ${file} (${statements.length} comandos)`);
  }
}

if (process.argv[1]?.endsWith("migrate.ts")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
