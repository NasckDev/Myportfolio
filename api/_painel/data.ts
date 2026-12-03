import type { PainelDb, Row } from "../_db.js";
import type { AuthRequest, AuthResponse } from "./auth.js";
import { ACCOUNTS_KEYS, accountsStatements, parseFilters, parseNewTag, SUMMARY_KEYS, summaryStatements, TAGS_STATEMENT, validId, visitStatements } from "./queries.js";
import { currentSession } from "./session.js";

const SITE = "https://nasck.vercel.app";

function headers(response: AuthResponse) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Robots-Tag", "noindex");
}

const header = (request: AuthRequest, name: string) => {
  const value = request.headers?.[name];
  return Array.isArray(value) ? value[0] : value;
};

const named = (rows: Row[][]) => Object.fromEntries(SUMMARY_KEYS.map((key, index) => [key, rows[index] ?? []]));

async function readSummary(db: PainelDb, query: URLSearchParams, response: AuthResponse) {
  const filters = parseFilters(query);
  if (!filters) return response.status(400).json({ ok: false, erro: "filtros" });
  const data = named(await db.read(summaryStatements(filters)));
  response.status(200).json({ ok: true, filters, ...data });
}

async function readVisit(db: PainelDb, query: URLSearchParams, response: AuthResponse) {
  const id = query.get("id");
  if (!validId(id)) return response.status(400).json({ ok: false, erro: "id" });
  const [session, pages, events, others] = await db.read(visitStatements(id));
  if (!session?.length) return response.status(404).json({ ok: false });
  response.status(200).json({ ok: true, visit: session[0], pages, events, others });
}

const MISSING_RELATION = new Set(["42P01", "3F000"]);

/** Contas do Garrafão. Sem a view (Garrafão ainda não criou o esquema), responde disponível = false. */
async function readAccounts(db: PainelDb, query: URLSearchParams, response: AuthResponse) {
  const filters = parseFilters(query);
  if (!filters) return response.status(400).json({ ok: false, erro: "filtros" });
  try {
    const rows = await db.read(accountsStatements(filters));
    const data = Object.fromEntries(ACCOUNTS_KEYS.map((key, index) => [key, rows[index] ?? []]));
    response.status(200).json({ ok: true, available: true, ...data });
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (typeof code === "string" && MISSING_RELATION.has(code)) return response.status(200).json({ ok: true, available: false });
    throw error;
  }
}

async function readTags(db: PainelDb, response: AuthResponse) {
  const [tags] = await db.read([TAGS_STATEMENT]);
  response.status(200).json({ ok: true, tags });
}

/** POST com JSON e vindo do próprio site: um formulário de outro domínio não cria etiqueta em nome do dono. */
async function createTag(db: PainelDb, request: AuthRequest, response: AuthResponse) {
  if (header(request, "origin") !== SITE) return response.status(403).json({ ok: false });
  if (!header(request, "content-type")?.toLowerCase().startsWith("application/json")) return response.status(415).json({ ok: false });
  const tag = parseNewTag(request.body);
  if (!tag) return response.status(400).json({ ok: false, erro: "etiqueta" });
  await db.run([{ text: "insert into analytics.tags (slug, label, note) values ($1, $2, $3) on conflict (slug) do nothing", params: [tag.slug, tag.label, tag.note] }]);
  const [[saved]] = await db.read([{ text: "select slug, label from analytics.tags where slug = $1", params: [tag.slug] }]);
  if (!saved || saved.label !== tag.label) return response.status(409).json({ ok: false, erro: "existe", slug: tag.slug });
  response.status(201).json({ ok: true, slug: tag.slug });
}

/**
 * GET /api/painel/dados?vista=resumo|visita|etiquetas|contas e POST ?vista=etiquetas.
 * Tudo exige a sessão do dono; sem ela, 401 e nenhum dado.
 */
export function createDataHandler(db: () => PainelDb | null) {
  return async function data(request: AuthRequest, response: AuthResponse) {
    headers(response);
    if (!currentSession(request)) return response.status(401).json({ ok: false });
    const query = new URL(request.url ?? "/", SITE).searchParams;
    const view = query.get("vista") ?? "resumo";
    const method = request.method ?? "GET";
    const write = method === "POST" && view === "etiquetas";
    if (method !== "GET" && !write) {
      response.setHeader("Allow", "GET, POST");
      return response.status(405).json({ ok: false });
    }
    if (!["resumo", "visita", "etiquetas", "contas"].includes(view)) return response.status(400).json({ ok: false, erro: "vista" });
    const database = db();
    if (!database) return response.status(503).json({ ok: false, erro: "banco" });
    try {
      if (write) return await createTag(database, request, response);
      if (view === "visita") return await readVisit(database, query, response);
      if (view === "etiquetas") return await readTags(database, response);
      if (view === "contas") return await readAccounts(database, query, response);
      return await readSummary(database, query, response);
    } catch (error) {
      console.error(`[api/painel/dados] db failure: ${error instanceof Error ? error.message : String(error)}`);
      return response.status(503).json({ ok: false, erro: "banco" });
    }
  };
}
