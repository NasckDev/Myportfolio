import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import notFound, { type NotFoundBody } from "./404.js";

const ROOT = join(import.meta.dirname, "..");

class MockResponse {
  statusCode = 200;
  body: NotFoundBody | undefined;
  headers = new Map<string, string>();
  setHeader(name: string, value: string) {
    this.headers.set(name.toLowerCase(), value);
  }
  status(code: number) {
    this.statusCode = code;
    return this;
  }
  json(body: NotFoundBody) {
    this.body = body;
  }
}

/** Functions publicadas: arquivos .ts em api/ que não começam com "_" e não são teste. */
function functionRoutes(dir = join(ROOT, "api")): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name.startsWith("_") || name.includes(".test.")) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return functionRoutes(path);
    return name.endsWith(".ts") ? ["/" + relative(ROOT, path).replace(/\\/g, "/").replace(/\.ts$/, "")] : [];
  });
}

test("api/404 responde JSON not_found com 404 e sem cache", () => {
  const response = new MockResponse();
  notFound({ method: "GET" }, response);
  assert.equal(response.statusCode, 404);
  assert.deepEqual(response.body, { error: "not_found" });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("o rewrite de /api desconhecida é o último e aponta para uma Function que existe", () => {
  const config = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")) as { rewrites?: { source: string; destination: string }[] };
  const rewrites = config.rewrites ?? [];
  const last = rewrites.at(-1);
  assert.deepEqual(last, { source: "/api/(.*)", destination: "/api/404" });
  assert.ok(functionRoutes().includes("/api/404"));
  for (const rule of rewrites.slice(0, -1)) assert.ok(!rule.source.startsWith("/api"), `rewrite ${rule.source} antes do 404 de API`);
});

test("as rotas de API existentes continuam como Functions (o rewrite só pega o que sobra)", () => {
  const routes = functionRoutes();
  for (const route of ["/api/visits", "/api/nba", "/api/coverlist", "/api/a/collect", "/api/a/purge", "/api/painel/me", "/api/painel/dados"]) {
    assert.ok(routes.includes(route), route);
  }
  assert.ok(!routes.includes("/api/votes"), "/api/votes foi removida");
});
