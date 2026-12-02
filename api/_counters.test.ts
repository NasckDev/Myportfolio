import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import visitsHandler, { type VisitsApiResponse } from "./visits.js";
import { visitorId } from "./_redis.js";

class MockResponse<T> {
  statusCode = 200;
  body: T | undefined;
  headers = new Map<string, string>();

  setHeader(name: string, value: string) {
    this.headers.set(name.toLowerCase(), value);
  }

  status(code: number) {
    this.statusCode = code;
    return this;
  }

  json(body: T) {
    this.body = body;
  }
}

const originalFetch = globalThis.fetch;
const envNames = ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "COUNTER_SALT"] as const;
const originalEnv = Object.fromEntries(envNames.map((n) => [n, process.env[n]]));
const headers = { "x-forwarded-for": "203.0.113.7, 10.0.0.1", "user-agent": "test-agent" };

let calls: { url: string; auth: string | null; command: unknown[] }[] = [];

/** Simula a API REST da Upstash devolvendo `results` na ordem das chamadas. */
function mockRedis(...results: unknown[]) {
  calls = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    calls.push({ url: String(input), auth: h.get("authorization"), command: JSON.parse(String(init?.body)) });
    const result = results.shift();
    if (result instanceof Error) throw result;
    return new Response(JSON.stringify({ result }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

beforeEach(() => {
  for (const n of envNames) delete process.env[n];
  process.env.KV_REST_API_URL = "https://redis.example.com/";
  process.env.KV_REST_API_TOKEN = "secret-token";
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const n of envNames) {
    if (originalEnv[n] === undefined) delete process.env[n];
    else process.env[n] = originalEnv[n];
  }
});

test("visits: rejects unsupported methods", async () => {
  const res = new MockResponse<VisitsApiResponse>();
  await visitsHandler({ method: "DELETE", headers }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.get("allow"), "GET, POST");
  assert.deepEqual(res.body, { available: false });
});

test("visits: reports unavailable when Redis is not configured", async () => {
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  mockRedis();
  const res = new MockResponse<VisitsApiResponse>();
  await visitsHandler({ method: "POST", headers }, res);
  assert.deepEqual(res.body, { available: false });
  assert.equal(calls.length, 0);
});

test("visits: POST counts the visit with a hashed visitor key", async () => {
  mockRedis(42);
  const res = new MockResponse<VisitsApiResponse>();
  await visitsHandler({ method: "POST", headers }, res);
  assert.deepEqual(res.body, { available: true, visits: 42 });
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(calls[0].url, "https://redis.example.com");
  assert.equal(calls[0].auth, "Bearer secret-token");
  const [cmd, , numKeys, seenKey, visitsKey] = calls[0].command;
  assert.equal(cmd, "EVAL");
  assert.equal(numKeys, 2);
  assert.equal(seenKey, `adn:seen:${visitorId({ headers })}`);
  assert.equal(visitsKey, "adn:visits");
  assert.ok(!JSON.stringify(calls[0].command).includes("203.0.113.7"), "IP must not be stored in plain text");
});

test("visits: GET reads the total without counting", async () => {
  mockRedis("17");
  const res = new MockResponse<VisitsApiResponse>();
  await visitsHandler({ method: "GET", headers }, res);
  assert.deepEqual(res.body, { available: true, visits: 17 });
  assert.deepEqual(calls[0].command, ["GET", "adn:visits"]);
});

test("visits: answers 503 and logs when Redis fails", async (t) => {
  const log = t.mock.method(console, "error", () => undefined);
  mockRedis(new Error("network down"));
  const res = new MockResponse<VisitsApiResponse>();
  await visitsHandler({ method: "POST", headers }, res);
  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.body, { available: false });
  assert.equal(log.mock.callCount(), 1);
  assert.match(String(log.mock.calls[0].arguments[0]), /network down/);
  assert.ok(!String(log.mock.calls[0].arguments[0]).includes("203.0.113.7"), "log must not contain the visitor IP");
});

test("visits: accepts Upstash-native environment variable names", async () => {
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  process.env.UPSTASH_REDIS_REST_URL = "https://upstash.example.com";
  process.env.UPSTASH_REDIS_REST_TOKEN = "upstash-token";
  mockRedis("0");
  const res = new MockResponse<VisitsApiResponse>();
  await visitsHandler({ method: "GET", headers }, res);
  assert.deepEqual(res.body, { available: true, visits: 0 });
  assert.equal(calls[0].auth, "Bearer upstash-token");
});

test("visitorId: same IP with another browser is the same visitor (user-agent is ignored)", () => {
  const a = visitorId({ headers: { "x-real-ip": "198.51.100.4", "user-agent": "Chrome" } });
  const b = visitorId({ headers: { "x-real-ip": "198.51.100.4", "user-agent": "Firefox" } });
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{32}$/);
});

test("visitorId: trusts Vercel headers over a client-forged x-forwarded-for", () => {
  const real = visitorId({ headers: { "x-vercel-forwarded-for": "198.51.100.4" } });
  const forged = visitorId({ headers: { "x-vercel-forwarded-for": "198.51.100.4", "x-forwarded-for": "1.2.3.4" } });
  const otherForged = visitorId({ headers: { "x-vercel-forwarded-for": "198.51.100.4", "x-forwarded-for": "5.6.7.8" } });
  assert.equal(forged, real);
  assert.equal(otherForged, real);
  assert.equal(visitorId({ headers: { "x-real-ip": "198.51.100.4", "x-forwarded-for": "1.2.3.4" } }), real);
});

test("visitorId: keyed by a server secret, so changing COUNTER_SALT changes every id", () => {
  const h = { "x-real-ip": "198.51.100.4" };
  const withToken = visitorId({ headers: h });
  process.env.COUNTER_SALT = "a-long-random-secret-for-tests-0001";
  const withSalt = visitorId({ headers: h });
  process.env.COUNTER_SALT = "a-long-random-secret-for-tests-0002";
  assert.notEqual(withSalt, withToken);
  assert.notEqual(visitorId({ headers: h }), withSalt);
});

test("visits: an Upstash error payload is treated as a failure", async (t) => {
  t.mock.method(console, "error", () => undefined);
  calls = [];
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: "ERR wrong number of arguments" }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
  const res = new MockResponse<VisitsApiResponse>();
  await visitsHandler({ method: "GET", headers }, res);
  assert.equal(res.statusCode, 503);
});

test("visits: sends no-store and nosniff, including on errors", async () => {
  const res = new MockResponse<VisitsApiResponse>();
  await visitsHandler({ method: "PUT", headers }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
});
