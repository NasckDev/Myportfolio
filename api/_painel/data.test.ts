import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import type { Statement } from "../_analytics/store.js";
import type { PainelDb, Row } from "../_db.js";
import type { AuthRequest, AuthResponse } from "./auth.js";
import { createDataHandler } from "./data.js";
import { parseFilters, parseNewTag, sessionWhere, slugify, SUMMARY_KEYS, summaryStatements } from "./queries.js";
import { encodeSession, OWNER_GITHUB_ID, SESSION_COOKIE } from "./session.js";

const SECRET = "k".repeat(48);
const VISIT = "22222222-2222-4222-8222-222222222222";
let savedSecret: string | undefined;

beforeEach(() => {
  savedSecret = process.env.PAINEL_SESSION_SECRET;
  process.env.PAINEL_SESSION_SECRET = SECRET;
});

afterEach(() => {
  if (savedSecret === undefined) delete process.env.PAINEL_SESSION_SECRET;
  else process.env.PAINEL_SESSION_SECRET = savedSecret;
});

class MockResponse implements AuthResponse {
  statusCode = 200;
  body: unknown;
  headers = new Map<string, string | string[]>();
  setHeader(name: string, value: string | string[]) {
    this.headers.set(name.toLowerCase(), value);
  }
  status(code: number) {
    this.statusCode = code;
    return this;
  }
  json(body: unknown) {
    this.body = body;
  }
  end() {}
}

const ownerCookie = () =>
  `${SESSION_COOKIE}=${encodeSession({ sub: OWNER_GITHUB_ID, login: "NasckDev", exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)}`;

function fakeDb(answer: (statements: Statement[]) => Row[][] = (statements) => statements.map(() => [])) {
  const reads: Statement[][] = [];
  const runs: Statement[][] = [];
  const db: PainelDb = {
    async run(statements) {
      runs.push(statements);
    },
    async read(statements) {
      reads.push(statements);
      return answer(statements);
    },
  };
  return { db, reads, runs };
}

async function call(db: PainelDb | null, request: AuthRequest) {
  const response = new MockResponse();
  await createDataHandler(() => db)(request, response);
  return response;
}

const get = (url: string, cookie = ownerCookie()): AuthRequest => ({ method: "GET", url, headers: cookie ? { cookie } : {} });

test("sem sessão do dono, responde 401 e não consulta o banco", async () => {
  const { db, reads } = fakeDb();
  const anonymous = await call(db, get("/api/painel/dados", ""));
  assert.equal(anonymous.statusCode, 401);
  const forged = await call(db, get("/api/painel/dados", `${SESSION_COOKIE}=${encodeSession({ sub: OWNER_GITHUB_ID, login: "x", exp: 9e9 }, "outro".repeat(10))}`));
  assert.equal(forged.statusCode, 401);
  const stranger = await call(db, get("/api/painel/dados", `${SESSION_COOKIE}=${encodeSession({ sub: "123", login: "x", exp: 9e9 }, SECRET)}`));
  assert.equal(stranger.statusCode, 401);
  assert.equal(reads.length, 0);
  assert.equal(anonymous.headers.get("cache-control"), "no-store");
});

test("resumo devolve cada consulta pelo nome, numa leitura só", async () => {
  const { db, reads } = fakeDb((statements) => statements.map((_, index) => (index === 0 ? [{ visits: 3, visitors: 2, avg_seconds: 40 }] : [])));
  const response = await call(db, get("/api/painel/dados?de=2026-12-01&ate=2026-12-02&site=portfolio"));
  assert.equal(response.statusCode, 200);
  const body = response.body as Record<string, unknown>;
  for (const key of SUMMARY_KEYS) assert.ok(key in body, key);
  assert.deepEqual(body.kpis, [{ visits: 3, visitors: 2, avg_seconds: 40 }]);
  assert.equal(reads.length, 1);
  assert.equal(reads[0]!.length, SUMMARY_KEYS.length);
});

test("filtros inválidos dão 400 sem consultar", async () => {
  const { db, reads } = fakeDb();
  for (const query of ["de=2026-13-01", "de=2026-12-05&ate=2026-12-01", "de=2024-01-01&ate=2026-12-01", "site=outro", `cidade=${"x".repeat(101)}`, "vista=tudo"]) {
    const response = await call(db, get(`/api/painel/dados?${query}`));
    assert.equal(response.statusCode, 400, query);
  }
  assert.equal(reads.length, 0);
});

test("filtros viram parâmetros, nunca texto da consulta", () => {
  const filters = parseFilters(new URLSearchParams("de=2026-11-01&ate=2026-11-30&pais=BR&cidade=São Paulo'; drop table x;--&origem=direto"))!;
  const { where, params } = sessionWhere(filters);
  assert.deepEqual(params, ["2026-11-01", "2026-11-30", "BR", "São Paulo'; drop table x;--"]);
  assert.ok(!where.includes("drop table"));
  assert.match(where, /s\.referrer_host is null/);
  assert.match(where, /s\.city = \$4/);
  const statements = summaryStatements(filters);
  assert.deepEqual(statements.at(-1)!.params, ["2026-11-01", "2026-11-30"]);
  for (const statement of statements) {
    const used = new Set([...statement.text.matchAll(/\$(\d+)/g)].map((match) => Number(match[1])));
    assert.equal(used.size, statement.params.length, statement.text.slice(0, 60));
  }
});

test("sem período, usa os últimos 7 dias em Brasília", () => {
  const filters = parseFilters(new URLSearchParams(), new Date("2026-12-02T02:00:00Z"))!;
  assert.equal(filters.to, "2026-12-01");
  assert.equal(filters.from, "2026-11-25");
});

test("visita: id inválido dá 400; inexistente dá 404; existente traz a linha do tempo", async () => {
  const empty = fakeDb();
  assert.equal((await call(empty.db, get("/api/painel/dados?vista=visita&id=abc"))).statusCode, 400);
  assert.equal((await call(empty.db, get(`/api/painel/dados?vista=visita&id=${VISIT}`))).statusCode, 404);
  const found = fakeDb(() => [[{ id: VISIT }], [{ path: "/" }], [], []]);
  const response = await call(found.db, get(`/api/painel/dados?vista=visita&id=${VISIT}`));
  assert.equal(response.statusCode, 200);
  assert.deepEqual((response.body as { pages: unknown }).pages, [{ path: "/" }]);
  assert.deepEqual(found.reads[0]![0]!.params, [VISIT]);
});

test("criar etiqueta exige origem do site e JSON", async () => {
  const post = (headers: Record<string, string>, body: unknown): AuthRequest => ({
    method: "POST",
    url: "/api/painel/dados?vista=etiquetas",
    headers: { cookie: ownerCookie(), ...headers },
    body,
  });
  const { db, runs } = fakeDb(() => [[{ slug: "recrutadora-acme", label: "Recrutadora Acme" }]]);
  assert.equal((await call(db, post({ origin: "https://evil.example", "content-type": "application/json" }, { label: "X" }))).statusCode, 403);
  assert.equal((await call(db, post({ origin: "https://nasck.vercel.app", "content-type": "text/plain" }, { label: "X" }))).statusCode, 415);
  assert.equal((await call(db, post({ origin: "https://nasck.vercel.app", "content-type": "application/json" }, { label: "" }))).statusCode, 400);
  assert.equal(runs.length, 0);
  const created = await call(db, post({ origin: "https://nasck.vercel.app", "content-type": "application/json" }, { label: "Recrutadora Acme" }));
  assert.equal(created.statusCode, 201);
  assert.deepEqual(runs[0]![0]!.params, ["recrutadora-acme", "Recrutadora Acme", null]);
  const clash = await call(db, post({ origin: "https://nasck.vercel.app", "content-type": "application/json" }, { label: "Recrutadora  ACME" }));
  assert.equal(clash.statusCode, 409);
});

test("outros métodos dão 405; sem banco, 503", async () => {
  const { db } = fakeDb();
  assert.equal((await call(db, { ...get("/api/painel/dados"), method: "DELETE" })).statusCode, 405);
  assert.equal((await call(null, get("/api/painel/dados"))).statusCode, 503);
  const broken: PainelDb = { run: async () => undefined, read: async () => Promise.reject(new Error("down")) };
  assert.equal((await call(broken, get("/api/painel/dados"))).statusCode, 503);
});

test("slug e etiqueta nova", () => {
  assert.equal(slugify("Recrutadora Ação & Cia"), "recrutadora-acao-cia");
  assert.equal(slugify("   "), "");
  assert.equal(slugify("a".repeat(50)).length, 40);
  assert.deepEqual(parseNewTag({ label: " Tech Lead X ", note: "LinkedIn" }), { slug: "tech-lead-x", label: "Tech Lead X", note: "LinkedIn" });
  assert.equal(parseNewTag({ label: "!!!" }), null);
  assert.equal(parseNewTag({ label: "ok", note: "x".repeat(281) }), null);
  assert.equal(parseNewTag("ok"), null);
});

test("contas do Garrafão: lê a view com o período, e sem a view responde disponível = false", async () => {
  const { db, reads } = fakeDb((statements) => statements.map((_, index) => (index === 0 ? [{ total: 2 }] : [])));
  const response = await call(db, get("/api/painel/dados?vista=contas&de=2026-12-01&ate=2026-12-02"));
  assert.equal(response.statusCode, 200);
  const body = response.body as Record<string, unknown>;
  assert.equal(body.available, true);
  assert.deepEqual(body.totals, [{ total: 2 }]);
  assert.deepEqual(reads[0]![0]!.params, ["2026-12-01", "2026-12-02"]);
  for (const statement of reads[0]!) assert.match(statement.text, /garrafao\.accounts_overview/);

  const missing: PainelDb = { run: async () => undefined, read: async () => Promise.reject(Object.assign(new Error("relation does not exist"), { code: "42P01" })) };
  const empty = await call(missing, get("/api/painel/dados?vista=contas"));
  assert.equal(empty.statusCode, 200);
  assert.deepEqual(empty.body, { ok: true, available: false });

  const broken: PainelDb = { run: async () => undefined, read: async () => Promise.reject(new Error("down")) };
  assert.equal((await call(broken, get("/api/painel/dados?vista=contas"))).statusCode, 503);
  assert.equal((await call(db, get("/api/painel/dados?vista=contas", ""))).statusCode, 401);
});
