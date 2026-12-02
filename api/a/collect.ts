import { deviceFrom, geoFrom, isBot, referrerHost } from "../_analytics/context.js";
import { knownOrigin, MAX_BODY_BYTES, originAllowed, parsePayload } from "../_analytics/payload.js";
import { statementsFor, type Db } from "../_analytics/store.js";
import { getDb } from "../_db.js";
import { redis, redisConfig, visitorId, type RequestLike } from "../_redis.js";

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
/** Teto de envios gravados por dia somando todos os sites: segura o banco gratuito contra abuso. */
const DAILY_LIMIT = 20_000;
const RATE_SCRIPT = `
local ip = redis.call('INCR', KEYS[1])
if ip == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
local day = redis.call('INCR', KEYS[2])
if day == 1 then redis.call('EXPIRE', KEYS[2], ARGV[2]) end
return {ip, day}
`;
const MEMORY_KEYS = 5_000;

function header(request: RequestLike, name: string): string | undefined {
  const value = request.headers?.[name];
  return Array.isArray(value) ? value[0] : value;
}

/** Segunda barreira, por instância, para quando o Redis está fora. */
const memory = new Map<string, { hits: number; reset: number }>();
export function allowInMemory(key: string, now = Date.now()): boolean {
  if (memory.size > MEMORY_KEYS) memory.clear();
  const entry = memory.get(key);
  if (!entry || entry.reset <= now) {
    memory.set(key, { hits: 1, reset: now + RATE_WINDOW_SECONDS * 1000 });
    return true;
  }
  entry.hits += 1;
  return entry.hits <= RATE_LIMIT;
}

const today = () => new Date().toISOString().slice(0, 10).replace(/-/g, "");

/** Limite por IP (só o hash) e teto diário global. Com Redis fora, vale o limite em memória da instância. */
async function allowByIp(request: RequestLike): Promise<boolean> {
  if (!redisConfig()) return true;
  let key: string;
  try {
    key = visitorId(request);
  } catch {
    return true;
  }
  try {
    const [ip, day] = (await redis(["EVAL", RATE_SCRIPT, 2, `adn:a:rl:${key}`, `adn:a:day:${today()}`, RATE_WINDOW_SECONDS, 2 * 86_400])) as [number, number];
    return Number(ip) <= RATE_LIMIT && Number(day) <= DAILY_LIMIT;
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
