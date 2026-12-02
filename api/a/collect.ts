import { createHash } from "node:crypto";
import { deviceFrom, geoFrom, isBot, referrerHost } from "../_analytics/context.js";
import { knownOrigin, MAX_BODY_BYTES, originAllowed, parsePayload } from "../_analytics/payload.js";
import { statementsFor, type Db } from "../_analytics/store.js";
import { getDb } from "../_db.js";
import { clientIp, redis, redisConfig, visitorId, type RequestLike } from "../_redis.js";

export interface CollectResponse {
  setHeader(name: string, value: string): void;
  status(code: number): CollectResponse;
  end(): void;
}

export interface CollectDeps {
  db: () => Db | null;
  /** true = dentro do limite. */
  allow: (request: RequestLike) => Promise<boolean>;
}

const RATE_LIMIT = 240;
const RATE_WINDOW_SECONDS = 600;
/** Teto por IP no dia: um visitante real não chega perto; segura um único IP insistente. */
const IP_DAILY_LIMIT = 2_000;
/** Teto de envios gravados por dia somando todos os sites: segura o banco gratuito contra abuso. */
const DAILY_LIMIT = 20_000;
const DAY_SECONDS = 86_400;
/**
 * KEYS: janela do IP, dia do IP, dia global. ARGV: janela, validade das chaves do dia, limite da janela,
 * limite diário por IP, teto global. O teto global só conta envios aceitos: IP bloqueado não o consome.
 */
export const RATE_SCRIPT = `
local ip = redis.call('INCR', KEYS[1])
if ip == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
local ipDay = redis.call('INCR', KEYS[2])
if ipDay == 1 then redis.call('EXPIRE', KEYS[2], ARGV[2]) end
if ip > tonumber(ARGV[3]) or ipDay > tonumber(ARGV[4]) then return 0 end
local day = tonumber(redis.call('GET', KEYS[3]) or '0')
if day >= tonumber(ARGV[5]) then return 0 end
if redis.call('INCR', KEYS[3]) == 1 then redis.call('EXPIRE', KEYS[3], ARGV[2]) end
return 1
`;
const MEMORY_KEYS = 5_000;

function header(request: RequestLike, name: string): string | undefined {
  const value = request.headers?.[name];
  return Array.isArray(value) ? value[0] : value;
}

/** Segunda barreira, por instância, para quando o Redis está fora ou não está configurado. */
const memory = new Map<string, { hits: number; reset: number; dayHits: number; dayReset: number }>();
export function allowInMemory(key: string, now = Date.now()): boolean {
  if (memory.size > MEMORY_KEYS) memory.clear();
  const entry = memory.get(key) ?? { hits: 0, reset: 0, dayHits: 0, dayReset: 0 };
  if (entry.reset <= now) {
    entry.hits = 0;
    entry.reset = now + RATE_WINDOW_SECONDS * 1000;
  }
  if (entry.dayReset <= now) {
    entry.dayHits = 0;
    entry.dayReset = now + DAY_SECONDS * 1000;
  }
  entry.hits += 1;
  entry.dayHits += 1;
  memory.set(key, entry);
  return entry.hits <= RATE_LIMIT && entry.dayHits <= IP_DAILY_LIMIT;
}

const today = () => new Date().toISOString().slice(0, 10).replace(/-/g, "");

/** Chave do limite: o hash HMAC do IP; sem segredo configurado, um SHA-256 que só vive na memória da instância. */
function rateKey(request: RequestLike): string {
  try {
    return visitorId(request);
  } catch {
    return createHash("sha256").update(clientIp(request)).digest("hex").slice(0, 32);
  }
}

/** Limite por IP (janela e dia) e teto diário global. Sem Redis, ou com ele fora, vale o limite em memória. */
export async function allowByIp(request: RequestLike): Promise<boolean> {
  const key = rateKey(request);
  if (!redisConfig()) return allowInMemory(key);
  try {
    const allowed = await redis([
      "EVAL",
      RATE_SCRIPT,
      3,
      `adn:a:rl:${key}`,
      `adn:a:ipday:${key}:${today()}`,
      `adn:a:day:${today()}`,
      RATE_WINDOW_SECONDS,
      2 * DAY_SECONDS,
      RATE_LIMIT,
      IP_DAILY_LIMIT,
      DAILY_LIMIT,
    ]);
    return Number(allowed) === 1;
  } catch (error) {
    console.error(`[api/a/collect] rate limit unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return allowInMemory(key);
  }
}

let warnedNoDb = false;

export function createCollectHandler(deps: CollectDeps) {
  return async function collect(request: RequestLike, response: CollectResponse) {
    const origin = header(request, "origin");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Vary", "Origin");
    if (knownOrigin(origin)) response.setHeader("Access-Control-Allow-Origin", origin!);

    if (request.method === "OPTIONS") {
      response.setHeader("Access-Control-Allow-Methods", "POST");
      response.setHeader("Access-Control-Allow-Headers", "Content-Type");
      response.setHeader("Access-Control-Max-Age", "86400");
      return response.status(204).end();
    }
    if (request.method !== "POST") {
      response.setHeader("Allow", "POST, OPTIONS");
      return response.status(405).end();
    }
    if (!(header(request, "content-type") ?? "").toLowerCase().startsWith("text/plain")) return response.status(415).end();
    const length = Number(header(request, "content-length") || 0);
    if (Number.isFinite(length) && length > MAX_BODY_BYTES) return response.status(413).end();

    const payload = parsePayload(request.body);
    if (!payload) return response.status(400).end();
    if (!originAllowed(payload.site, origin)) return response.status(403).end();

    const userAgent = header(request, "user-agent");
    if (isBot(userAgent)) return response.status(204).end();

    const db = deps.db();
    if (!db) {
      if (!warnedNoDb) console.error("[api/a/collect] DATABASE_URL not configured: visits are dropped");
      warnedNoDb = true;
      return response.status(204).end();
    }
    if (!(await deps.allow(request))) return response.status(429).end();

    const context = {
      geo: geoFrom(request.headers ?? {}),
      device: deviceFrom(userAgent ?? ""),
      referrerHost: payload.type === "pageview" ? referrerHost(payload.referrer, origin!) : null,
    };
    try {
      await db.run(statementsFor(payload, context));
      return response.status(204).end();
    } catch (error) {
      console.error(`[api/a/collect] db failure: ${error instanceof Error ? error.message : String(error)}`);
      return response.status(503).end();
    }
  };
}

/** POST /api/a/collect: recebe visitas, tempo de uso e eventos do portfólio e dos apps. */
export default createCollectHandler({ db: getDb, allow: allowByIp });
