import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createCallback, login, logout, me, REDIRECT_URI, type AuthRequest, type AuthResponse } from "./auth.js";
import { decodeSession, encodeSession, OWNER_GITHUB_ID, SESSION_COOKIE, STATE_COOKIE } from "./session.js";

const SECRET = "s".repeat(48);
const ENV = { GITHUB_CLIENT_ID: "client-id-teste", GITHUB_CLIENT_SECRET: "client-secret-teste", PAINEL_SESSION_SECRET: SECRET } as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const [key, value] of Object.entries({ ...ENV, PAINEL_GITHUB_ID: undefined })) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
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
  cookies(): string[] {
    const value = this.headers.get("set-cookie");
    return Array.isArray(value) ? value : value ? [value] : [];
  }
}

function github(user: { id: number; login: string } | "down") {
  const calls: { url: string; body?: unknown }[] = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (user === "down") throw new Error("ECONNRESET");
    if (url.includes("access_token")) return new Response(JSON.stringify({ access_token: "gho_teste" }), { status: 200 });
    return new Response(JSON.stringify(user), { status: 200 });
  };
  return { calls, fetcher };
}

const callbackRequest = (state = "abc", cookieState = "abc", code = "codigo"): AuthRequest => ({
  method: "GET",
  url: `/api/painel/callback?code=${code}&state=${state}`,
  headers: { cookie: `${STATE_COOKIE}=${cookieState}` },
});

test("login manda para o GitHub com state e grava o state em cookie seguro", () => {
  const response = new MockResponse();
  login({ method: "GET" }, response);
  assert.equal(response.statusCode, 302);
  const location = new URL(String(response.headers.get("location")));
  assert.equal(location.origin + location.pathname, "https://github.com/login/oauth/authorize");
  assert.equal(location.searchParams.get("client_id"), "client-id-teste");
  assert.equal(location.searchParams.get("redirect_uri"), REDIRECT_URI);
  const state = location.searchParams.get("state")!;
  assert.ok(state.length >= 32);
  assert.match(response.cookies()[0]!, new RegExp(`^${STATE_COOKIE}=${state}; Path=/api/painel; Max-Age=600; HttpOnly; Secure; SameSite=Lax$`));
});

test("sem configuração, login não sai do site", () => {
  delete process.env.GITHUB_CLIENT_SECRET;
  const response = new MockResponse();
  login({ method: "GET" }, response);
  assert.equal(response.headers.get("location"), "/painel?erro=config");
});

test("callback do dono abre sessão de 7 dias e descarta o state", async () => {
  const { calls, fetcher } = github({ id: Number(OWNER_GITHUB_ID), login: "NasckDev" });
  const response = new MockResponse();
  await createCallback(fetcher)(callbackRequest(), response);
  assert.equal(response.headers.get("location"), "/painel");
  assert.deepEqual(calls[0]!.body, { client_id: "client-id-teste", client_secret: "client-secret-teste", code: "codigo", redirect_uri: REDIRECT_URI });
  const [clearState, session] = response.cookies();
  assert.match(clearState!, new RegExp(`^${STATE_COOKIE}=; Path=/api/painel; Max-Age=0`));
  const value = session!.match(new RegExp(`^${SESSION_COOKIE}=([^;]+); Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax$`))![1];
  assert.equal(decodeSession(value, SECRET)?.login, "NasckDev");
  assert.ok(!session!.includes("gho_teste"), "o token do GitHub não vai para o cookie");
});

test("outra conta do GitHub não entra", async () => {
  const { fetcher } = github({ id: 1, login: "outra-pessoa" });
  const response = new MockResponse();
  await createCallback(fetcher)(callbackRequest(), response);
  assert.equal(response.headers.get("location"), "/painel?erro=acesso");
  assert.equal(response.cookies().some((c) => c.startsWith(`${SESSION_COOKIE}=`)), false);
});

test("state diferente ou ausente é recusado sem chamar o GitHub", async () => {
  for (const request of [callbackRequest("abc", "outro"), callbackRequest("abc", ""), { method: "GET", url: "/api/painel/callback?code=x", headers: {} }]) {
    const { calls, fetcher } = github({ id: Number(OWNER_GITHUB_ID), login: "NasckDev" });
    const response = new MockResponse();
    await createCallback(fetcher)(request, response);
    assert.equal(response.headers.get("location"), "/painel?erro=estado");
    assert.equal(calls.length, 0);
  }
});

test("GitHub fora do ar vira erro sem sessão", async () => {
  const { fetcher } = github("down");
  const response = new MockResponse();
  const original = console.error;
  console.error = () => {};
  try {
    await createCallback(fetcher)(callbackRequest(), response);
  } finally {
    console.error = original;
  }
  assert.equal(response.headers.get("location"), "/painel?erro=github");
});

test("me aceita só cookie assinado, dentro do prazo e do dono", () => {
  const future = Math.floor(Date.now() / 1000) + 3600;
  const valid = encodeSession({ sub: OWNER_GITHUB_ID, login: "NasckDev", exp: future }, SECRET);
  const cases: [string | undefined, unknown][] = [
    [valid, { ok: true, login: "NasckDev" }],
    [undefined, { ok: false }],
    [`${valid.split(".")[0]}.assinatura-falsa`, { ok: false }],
    [encodeSession({ sub: OWNER_GITHUB_ID, login: "NasckDev", exp: future }, "x".repeat(48)), { ok: false }],
    [encodeSession({ sub: OWNER_GITHUB_ID, login: "NasckDev", exp: 1 }, SECRET), { ok: false }],
    [encodeSession({ sub: "1", login: "outra", exp: future }, SECRET), { ok: false }],
  ];
  for (const [value, body] of cases) {
    const response = new MockResponse();
    me({ method: "GET", headers: value ? { cookie: `x=1; ${SESSION_COOKIE}=${value}` } : {} }, response);
    assert.equal(response.statusCode, 200, "deslogado não é erro: sem 401 sujando o console");
    assert.deepEqual(response.body, body, String(value));
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});

test("sem PAINEL_SESSION_SECRET ninguém entra", () => {
  const valid = encodeSession({ sub: OWNER_GITHUB_ID, login: "NasckDev", exp: Math.floor(Date.now() / 1000) + 3600 }, SECRET);
  delete process.env.PAINEL_SESSION_SECRET;
  const response = new MockResponse();
  me({ method: "GET", headers: { cookie: `${SESSION_COOKIE}=${valid}` } }, response);
  assert.deepEqual(response.body, { ok: false });
});

test("logout só por POST e apaga o cookie", () => {
  const get = new MockResponse();
  logout({ method: "GET" }, get);
  assert.equal(get.statusCode, 405);
  const post = new MockResponse();
  logout({ method: "POST" }, post);
  assert.equal(post.statusCode, 204);
  assert.match(post.cookies()[0]!, new RegExp(`^${SESSION_COOKIE}=; Path=/; Max-Age=0`));
});
