import { timingSafeEqual } from "node:crypto";
import type { Db, Statement } from "../_analytics/store.js";
import { getDb } from "../_db.js";
import type { RequestLike } from "../_redis.js";

export interface PurgeResponse {
  setHeader(name: string, value: string): void;
  status(code: number): PurgeResponse;
  end(): void;
}

/** Prazo de guarda das visitas do painel (aviso de privacidade e docs/painel-de-visitas.md). */
export const RETENTION = "13 months";

export const PURGE_STATEMENTS: Statement[] = [
  { text: `delete from analytics.sessions where last_seen_at < now() - interval '${RETENTION}'`, params: [] },
  {
    text: `delete from analytics.visitors v where v.last_seen < now() - interval '${RETENTION}'
           and not exists (select 1 from analytics.sessions s where s.visitor_id = v.id)`,
    params: [],
  },
];

function authorized(request: RequestLike, secret: string | undefined): boolean {
  const raw = request.headers?.authorization;
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!secret || !value) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(value);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function createPurgeHandler(db: () => Db | null) {
  return async function purge(request: RequestLike, response: PurgeResponse) {
    response.setHeader("Cache-Control", "no-store");
    const secret = process.env.CRON_SECRET;
    if (!secret) console.warn("[api/a/purge] CRON_SECRET not configured: the retention purge cannot run");
    if (!authorized(request, secret)) return response.status(401).end();
    const database = db();
    if (!database) return response.status(204).end();
    try {
      await database.run(PURGE_STATEMENTS);
      return response.status(204).end();
    } catch (error) {
      console.error(`[api/a/purge] db failure: ${error instanceof Error ? error.message : String(error)}`);
      return response.status(503).end();
    }
  };
}

/** GET /api/a/purge: chamada diária pelo cron da Vercel (Authorization: Bearer CRON_SECRET). */
export default createPurgeHandler(getDb);
