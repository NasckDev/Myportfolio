import assert from "node:assert/strict";
import { test } from "node:test";
import { allowByIp, allowInMemory, createCollectHandler, RATE_SCRIPT, type CollectResponse } from "../a/collect.js";
import { createPurgeHandler } from "../a/purge.js";
import type { RequestLike } from "../_redis.js";
import { deviceFrom, geoFrom, isBot, referrerHost } from "./context.js";
import { MAX_BODY_BYTES, parsePayload } from "./payload.js";
import { statementsFor, type Statement } from "./store.js";

const V = "11111111-1111-4111-8111-111111111111";
const S = "22222222-2222-4222-8222-222222222222";
const P = "33333333-3333-4333-8333-333333333333";
const SITE_ORIGIN = "https://nasck.vercel.app";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const WINDOWS_EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0";

const pageview = (extra: Record<string, unknown> = {}) => ({ t: "pv", site: "portfolio", v: V, s: S, id: P, p: "/projetos", ...extra });

class MockResponse implements CollectResponse {
  statusCode = 200;
  ended = false;
  headers = new Map<string, string>();
  setHeader(name: string, value: string) {
    this.headers.set(name.toLowerCase(), value);
  }
  status(code: number) {
    this.statusCode = code;
    return this;
  }
  end() {
    this.ended = true;
  }
}

function setup(options: { db?: boolean; allow?: boolean; fail?: boolean } = {}) {
  const runs: Statement[][] = [];
  const db = options.db === false
    ? null
    : {
        async run(statements: Statement[]) {
          if (options.fail) throw new Error("connection refused");
          runs.push(statements);
        },
      };
  const handler = createCollectHandler({ db: () => db, allow: async () => options.allow ?? true });
  const call = async (request: RequestLike) => {
    const response = new MockResponse();
    await handler(request, response);
    return response;
  };
  return { runs, call };
}

const post = (body: unknown, headers: Record<string, string> = {}): RequestLike => ({
  method: "POST",
  headers: {
    origin: SITE_ORIGIN,
    "content-type": "text/plain;charset=UTF-8",
    "user-agent": IPHONE,
    "x-vercel-ip-country": "BR",
    "x-vercel-ip-country-region": "SP",
    "x-vercel-ip-city": "S%C3%A3o%20Paulo",
    ...headers,
  },
  body: typeof body === "string" ? body : JSON.stringify(body),
});

test("parsePayload aceita pageview, ping e evento válidos", () => {
  assert.deepEqual(parsePayload(JSON.stringify(pageview({ de: "recrutadora-acme", r: "https://www.linkedin.com/feed/", u: { source: "linkedin" } }))), {
    site: "portfolio",
    visitor: V,
    session: S,
    type: "pageview",
    pageview: P,
    path: "/projetos",
    referrer: "https://www.linkedin.com/feed/",
    tag: "recrutadora-acme",
    utm: { source: "linkedin", medium: null, campaign: null },
  });
  assert.deepEqual(parsePayload({ t: "ping", site: "garrafao", v: V, s: S, id: P, e: 42 }), { site: "garrafao", visitor: V, session: S, type: "ping", pageview: P, seconds: 42 });
  assert.deepEqual(parsePayload({ t: "ev", site: "garrafao", v: V, s: S, n: "escolheu_time", d: { team: "LAL", count: 2, first: true } }), {
    site: "garrafao",
    visitor: V,
    session: S,
    type: "event",
    name: "escolheu_time",
    props: { team: "LAL", count: 2, first: true },
  });
});

test("parsePayload limpa o caminho: tira a query e mantém a rota por hash", () => {
  assert.equal((parsePayload(pageview({ p: "/contato?email=a@b.com" })) as { path: string }).path, "/contato");
  assert.equal((parsePayload(pageview({ p: "/projetos/garrafao/#/premios/2026?x=1" })) as { path: string }).path, "/projetos/garrafao/#/premios/2026");
  assert.equal((parsePayload(pageview({ p: "/x#secao" })) as { path: string }).path, "/x");
});

test("parsePayload recusa o que não é válido", () => {
  const invalid: unknown[] = [
    "nao é json",
    "x".repeat(MAX_BODY_BYTES + 1),
    [],
    pageview({ site: "outro-site" }),
    pageview({ site: "toString" }),
    pageview({ v: "123" }),
    pageview({ p: "https://evil.example/" }),
    pageview({ id: undefined }),
    { t: "ping", site: "portfolio", v: V, s: S, id: P, e: 0 },
    { t: "ping", site: "portfolio", v: V, s: S, id: P, e: 99999 },
    { t: "ping", site: "portfolio", v: V, s: S, id: P, e: 1.5 },
    { t: "ev", site: "portfolio", v: V, s: S, n: "Nome Ruim" },
    { t: "ev", site: "portfolio", v: V, s: S, n: "ok", d: { nested: { a: 1 } } },
    { t: "ev", site: "portfolio", v: V, s: S, n: "ok", d: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, i])) },
    { t: "outro", site: "portfolio", v: V, s: S },
  ];
  for (const body of invalid) assert.equal(parsePayload(body), null, JSON.stringify(body)?.slice(0, 80));
});

test("eventos só da lista do site", () => {
  assert.equal(parsePayload({ t: "ev", site: "garrafao", v: V, s: S, n: "compartilhou" })?.type, "event");
  assert.equal(parsePayload({ t: "ev", site: "portfolio", v: V, s: S, n: "abriu_portfolio" })?.type, "event");
  assert.equal(parsePayload({ t: "ev", site: "portfolio", v: V, s: S, n: "compartilhou" }), null);
  assert.equal(parsePayload({ t: "ev", site: "garrafao", v: V, s: S, n: "qualquer_coisa" }), null);
});

test("caminho com id longo ou token vira :id, e caminho de outro domínio é recusado", () => {
  const path = (p: string) => (parsePayload(pageview({ p })) as { path: string } | null)?.path ?? null;
  assert.equal(path("/convite/3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f"), "/convite/:id");
  assert.equal(path(`/projetos/garrafao/#/convite/${"x".repeat(40)}`), "/projetos/garrafao/#/convite/:id");
  assert.equal(path("/projetos/garrafao/#/jogadores/4278073"), "/projetos/garrafao/#/jogadores/4278073");
  assert.equal(path("//evil.example/x"), null);
});

test("caracteres de controle somem de caminho, utm e propriedades", () => {
  const pv = parsePayload(pageview({ p: "/a\u0000b", u: { source: "linked\u0000in<script>" } })) as { path: string; utm: { source: string } };
  assert.equal(pv.path, "/ab");
  assert.equal(pv.utm.source, "linkedinscript");
  const ev = parsePayload({ t: "ev", site: "garrafao", v: V, s: S, n: "compartilhou", d: { tipo: "card\u0000" } }) as unknown as { props: { tipo: string } };
  assert.equal(ev.props.tipo, "card");
});

test("limite em memória segura o abuso quando o Redis cai", () => {
  const now = 1_000;
  let allowed = 0;
  for (let i = 0; i < 300; i++) if (allowInMemory("ip-hash-teste", now)) allowed += 1;
  assert.equal(allowed, 240);
  assert.equal(allowInMemory("ip-hash-teste", now + 601_000), true);
});

test("limite em memória também tem teto diário por IP", () => {
  let allowed = 0;
  for (let window = 0; window < 12; window++) {
    const now = 5_000_000 + window * 601_000;
    for (let i = 0; i < 240; i++) if (allowInMemory("ip-hash-dia", now)) allowed += 1;
  }
  assert.equal(allowed, 2_000);
  assert.equal(allowInMemory("ip-hash-dia", 5_000_000 + 86_400_000 + 1), true);
});

test("o teto global do dia só conta envio de IP dentro do limite", () => {
  const ipCheck = RATE_SCRIPT.indexOf("if ip > tonumber(ARGV[3]) or ipDay > tonumber(ARGV[4]) then return 0 end");
  const globalIncr = RATE_SCRIPT.indexOf("redis.call('INCR', KEYS[3])");
  assert.ok(ipCheck > 0, "o script confere os limites do IP");
  assert.ok(globalIncr > ipCheck, "o contador global só é incrementado depois de conferir o IP");
  assert.ok(RATE_SCRIPT.indexOf("if day >= tonumber(ARGV[5]) then return 0 end") < globalIncr, "teto global conferido antes de contar");
});

function withRedisEnv(t: { after: (fn: () => void) => void }, values: Record<string, string | undefined>) {
  const names = ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "COUNTER_SALT"] as const;
  const original = Object.fromEntries(names.map((n) => [n, process.env[n]]));
  const originalFetch = globalThis.fetch;
  for (const n of names) delete process.env[n];
  Object.assign(process.env, Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)));
  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const n of names) {
      if (original[n] === undefined) delete process.env[n];
      else process.env[n] = original[n];
    }
  });
}

test("allowByIp manda janela, dia do IP e dia global ao Redis e respeita a resposta", async (t) => {
  withRedisEnv(t, { KV_REST_API_URL: "https://redis.example.com", KV_REST_API_TOKEN: "token-de-teste" });
  const commands: unknown[][] = [];
  const replies = [1, 0];
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    commands.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ result: replies.shift() }), { status: 200 });
  }) as typeof fetch;
  const request = { headers: { "x-real-ip": "198.51.100.9" } };
  assert.equal(await allowByIp(request), true);
  assert.equal(await allowByIp(request), false);
  const [cmd, script, numKeys, windowKey, ipDayKey, dayKey, windowSeconds, ttl, limit, ipDaily, global] = commands[0]!;
  assert.equal(cmd, "EVAL");
  assert.equal(script, RATE_SCRIPT);
  assert.equal(numKeys, 3);
  assert.match(String(windowKey), /^adn:a:rl:[0-9a-f]{32}$/);
  assert.match(String(ipDayKey), /^adn:a:ipday:[0-9a-f]{32}:\d{8}$/);
  assert.match(String(dayKey), /^adn:a:day:\d{8}$/);
  assert.deepEqual([windowSeconds, ttl, limit, ipDaily, global], [600, 172_800, 240, 2_000, 20_000]);
  assert.ok(!JSON.stringify(commands).includes("198.51.100.9"), "o IP não vai em texto puro");
});

test("sem Redis configurado, allowByIp aplica o limite em memória", async (t) => {
  withRedisEnv(t, {});
  globalThis.fetch = (async () => {
    throw new Error("não deveria chamar o Redis");
  }) as typeof fetch;
  const request = { headers: { "x-real-ip": "198.51.100.77" } };
  let allowed = 0;
  for (let i = 0; i < 260; i++) if (await allowByIp(request)) allowed += 1;
  assert.equal(allowed, 240);
});

test("com o Redis fora, allowByIp cai no limite em memória e registra a falha", async (t) => {
  withRedisEnv(t, { KV_REST_API_URL: "https://redis.example.com", KV_REST_API_TOKEN: "token-de-teste" });
  const log = t.mock.method(console, "error", () => undefined);
  globalThis.fetch = (async () => {
    throw new Error("network down");
  }) as typeof fetch;
  assert.equal(await allowByIp({ headers: { "x-real-ip": "198.51.100.78" } }), true);
  assert.equal(log.mock.callCount(), 1);
  assert.ok(!String(log.mock.calls[0]!.arguments[0]).includes("198.51.100.78"));
});

test("limpeza só roda com o segredo do cron e apaga o que passou do prazo", async () => {
  const runs: Statement[][] = [];
  const handler = createPurgeHandler(() => ({ run: async (statements) => void runs.push(statements) }));
  const original = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "segredo-de-teste-com-tamanho-ok";
  try {
    const denied = new MockResponse();
    await handler({ method: "GET", headers: { authorization: "Bearer errado" } }, denied);
    assert.equal(denied.statusCode, 401);
    const ok = new MockResponse();
    await handler({ method: "GET", headers: { authorization: "Bearer segredo-de-teste-com-tamanho-ok" } }, ok);
    assert.equal(ok.statusCode, 204);
    assert.equal(runs.length, 1);
    assert.match(runs[0]![0]!.text, /delete from analytics.sessions .*13 months/s);
  } finally {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  }
});

test("limpeza sem CRON_SECRET avisa no log, sem vazar nada, e continua 401", async (t) => {
  const original = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;
  t.after(() => {
    if (original !== undefined) process.env.CRON_SECRET = original;
  });
  const warn = t.mock.method(console, "warn", () => undefined);
  const runs: Statement[][] = [];
  const handler = createPurgeHandler(() => ({ run: async (statements) => void runs.push(statements) }));
  const response = new MockResponse();
  await handler({ method: "GET", headers: { authorization: "Bearer qualquer-coisa" } }, response);
  assert.equal(response.statusCode, 401);
  assert.equal(runs.length, 0);
  assert.equal(warn.mock.callCount(), 1);
  const message = String(warn.mock.calls[0]!.arguments[0]);
  assert.match(message, /CRON_SECRET not configured/);
  assert.ok(!message.includes("qualquer-coisa"));
});

test("etiqueta fora do formato é ignorada, não recusada", () => {
  assert.equal((parsePayload(pageview({ de: "<script>" })) as { tag: string | null }).tag, null);
});

test("geoFrom decodifica a cidade e descarta valores estranhos", () => {
  assert.deepEqual(geoFrom({ "x-vercel-ip-country": "BR", "x-vercel-ip-country-region": "SP", "x-vercel-ip-city": "S%C3%A3o%20Paulo" }), { country: "BR", region: "SP", city: "São Paulo" });
  assert.deepEqual(geoFrom({ "x-vercel-ip-country": "brasil", "x-vercel-ip-city": "%E0%A4%A" }), { country: null, region: null, city: null });
  assert.deepEqual(geoFrom({}), { country: null, region: null, city: null });
});

test("deviceFrom reduz o user agent a aparelho, sistema e navegador", () => {
  assert.deepEqual(deviceFrom(IPHONE), { device: "mobile", os: "iOS", browser: "Safari" });
  assert.deepEqual(deviceFrom(WINDOWS_EDGE), { device: "desktop", os: "Windows", browser: "Edge" });
  assert.equal(deviceFrom(`${IPHONE} LinkedInApp`).browser, "LinkedIn (app)");
  assert.deepEqual(deviceFrom("Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36"), {
    device: "mobile",
    os: "Android",
    browser: "Chrome",
  });
});

test("isBot pega robôs, ferramentas e user agent vazio", () => {
  for (const ua of [undefined, "", "Googlebot/2.1", "Mozilla/5.0 HeadlessChrome/140", "curl/8.0", "Chrome-Lighthouse"]) assert.equal(isBot(ua), true, String(ua));
  assert.equal(isBot(IPHONE), false);
});

test("referrerHost guarda só o domínio externo", () => {
  assert.equal(referrerHost("https://www.linkedin.com/feed/?trk=x", SITE_ORIGIN), "linkedin.com");
  assert.equal(referrerHost(`${SITE_ORIGIN}/projetos`, SITE_ORIGIN), null);
  assert.equal(referrerHost("android-app://com.linkedin.android/", SITE_ORIGIN), "app:com.linkedin.android");
  assert.equal(referrerHost("javascript:alert(1)", SITE_ORIGIN), null);
  assert.equal(referrerHost(null, SITE_ORIGIN), null);
});

test("toda alteração exige que a sessão seja do visitante informado", () => {
  const ctx = { geo: { country: "BR", region: "SP", city: "São Paulo" }, device: deviceFrom(IPHONE), referrerHost: "linkedin.com" };
  const all = [
    ...statementsFor(parsePayload(pageview())!, ctx),
    ...statementsFor(parsePayload({ t: "ping", site: "portfolio", v: V, s: S, id: P, e: 5 })!, ctx),
    ...statementsFor(parsePayload({ t: "ev", site: "portfolio", v: V, s: S, n: "abriu_portfolio" })!, ctx),
  ];
  for (const statement of all.filter((s) => !s.text.includes("analytics.visitors"))) {
    assert.match(statement.text, /visitor_id/, statement.text);
    assert.match(statement.text, /site/, statement.text);
  }
  const pings = all.filter((s) => s.text.includes("engaged_seconds +"));
  assert.equal(pings.length, 2);
  for (const ping of pings) assert.match(ping.text, /extract\(epoch from now\(\)/, "tempo de uso limitado ao tempo real");
  const session = all[1]!;
  assert.deepEqual(session.params.slice(0, 7), [S, V, "portfolio", "BR", "SP", "São Paulo", "linkedin.com"]);
});

test("coleta grava a visita com cidade, país e aparelho e responde 204 com CORS", async () => {
  const { runs, call } = setup();
  const response = await call(post(pageview({ r: "https://www.linkedin.com/" })));
  assert.equal(response.statusCode, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), SITE_ORIGIN);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(runs.length, 1);
  const session = runs[0]![1]!;
  assert.deepEqual(session.params, [S, V, "portfolio", "BR", "SP", "São Paulo", "linkedin.com", null, null, null, null, "mobile", "iOS", "Safari", "/projetos"]);
});

test("preflight responde só para origens conhecidas", async () => {
  const { call } = setup();
  const known = await call({ method: "OPTIONS", headers: { origin: "https://garrafao-app.vercel.app" } });
  assert.equal(known.statusCode, 204);
  assert.equal(known.headers.get("access-control-allow-origin"), "https://garrafao-app.vercel.app");
  const unknown = await call({ method: "OPTIONS", headers: { origin: "https://evil.example" } });
  assert.equal(unknown.headers.has("access-control-allow-origin"), false);
});

test("coleta recusa método, tamanho, corpo inválido e origem que não é do site", async () => {
  const { runs, call } = setup();
  assert.equal((await call({ method: "GET", headers: { origin: SITE_ORIGIN } })).statusCode, 405);
  assert.equal((await call(post(pageview(), { "content-type": "application/json" }))).statusCode, 415);
  assert.equal((await call(post(pageview(), { "content-length": String(MAX_BODY_BYTES + 1) }))).statusCode, 413);
  assert.equal((await call(post("{}"))).statusCode, 400);
  assert.equal((await call(post(pageview(), { origin: "https://garrafao-app.vercel.app" }))).statusCode, 403);
  assert.equal((await call(post(pageview(), { origin: "https://evil.example" }))).statusCode, 403);
  const noOrigin = post(pageview());
  delete noOrigin.headers!.origin;
  assert.equal((await call(noOrigin)).statusCode, 403);
  assert.equal(runs.length, 0);
});

test("robô é descartado em silêncio, sem tocar no banco", async () => {
  const { runs, call } = setup();
  assert.equal((await call(post(pageview(), { "user-agent": "Googlebot/2.1" }))).statusCode, 204);
  assert.equal(runs.length, 0);
});

test("sem banco configurado, descarta sem quebrar o site", async () => {
  const { call } = setup({ db: false });
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal((await call(post(pageview()))).statusCode, 204);
  } finally {
    console.error = original;
  }
});

test("acima do limite responde 429 sem gravar", async () => {
  const { runs, call } = setup({ allow: false });
  assert.equal((await call(post(pageview()))).statusCode, 429);
  assert.equal(runs.length, 0);
});

test("falha do banco vira 503 sem vazar detalhe", async () => {
  const { call } = setup({ fail: true });
  const original = console.error;
  console.error = () => {};
  try {
    const response = await call(post(pageview()));
    assert.equal(response.statusCode, 503);
    assert.equal(response.ended, true);
  } finally {
    console.error = original;
  }
});
