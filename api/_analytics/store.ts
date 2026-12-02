import type { Device, Geo } from "./context.js";
import type { Payload } from "./payload.js";

export interface Statement {
  text: string;
  params: unknown[];
}

/** O que a coleta precisa do banco: rodar comandos numa transação. */
export interface Db {
  run(statements: Statement[]): Promise<void>;
}

export interface VisitContext {
  geo: Geo;
  device: Device;
  referrerHost: string | null;
}

const MAX_ENGAGED_TOTAL = 86_400;
/** Tempo de uso nunca passa do tempo real desde o início (com 60 s de folga para relógio e rede). */
const ELAPSED_SECONDS = (column: string) => `ceil(extract(epoch from now() - ${column}))::int + 60`;

/**
 * Comandos de cada tipo de envio. Toda alteração de sessão, página ou evento exige que a sessão
 * pertença ao visitante informado: um id de sessão de outra pessoa não altera nada.
 */
export function statementsFor(payload: Payload, ctx: VisitContext): Statement[] {
  if (payload.type === "pageview") {
    return [
      {
        text: `insert into analytics.visitors (id, tag) values ($1, $2)
               on conflict (id) do update set last_seen = now(), tag = coalesce(excluded.tag, analytics.visitors.tag)`,
        params: [payload.visitor, payload.tag],
      },
      {
        text: `insert into analytics.sessions
                 (id, visitor_id, site, country, region, city, referrer_host, utm_source, utm_medium, utm_campaign, tag, device, os, browser, entry_path)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
               on conflict (id) do update set last_seen_at = now(), tag = coalesce(analytics.sessions.tag, excluded.tag)
               where analytics.sessions.visitor_id = excluded.visitor_id and analytics.sessions.site = excluded.site`,
        params: [
          payload.session,
          payload.visitor,
          payload.site,
          ctx.geo.country,
          ctx.geo.region,
          ctx.geo.city,
          ctx.referrerHost,
          payload.utm.source,
          payload.utm.medium,
          payload.utm.campaign,
          payload.tag,
          ctx.device.device,
          ctx.device.os,
          ctx.device.browser,
          payload.path,
        ],
      },
      {
        text: `insert into analytics.pageviews (id, session_id, path)
               select $1, $2, $3 where exists (select 1 from analytics.sessions where id = $2 and visitor_id = $4 and site = $5)
               on conflict (id) do nothing`,
        params: [payload.pageview, payload.session, payload.path, payload.visitor, payload.site],
      },
    ];
  }
  if (payload.type === "ping") {
    return [
      {
        text: `update analytics.pageviews p
               set engaged_seconds = least(p.engaged_seconds + $1, ${MAX_ENGAGED_TOTAL}, ${ELAPSED_SECONDS("p.at")})
               from analytics.sessions s
               where p.id = $2 and p.session_id = s.id and s.id = $3 and s.visitor_id = $4 and s.site = $5`,
        params: [payload.seconds, payload.pageview, payload.session, payload.visitor, payload.site],
      },
      {
        text: `update analytics.sessions
               set engaged_seconds = least(engaged_seconds + $1, ${MAX_ENGAGED_TOTAL}, ${ELAPSED_SECONDS("started_at")}), last_seen_at = now()
               where id = $2 and visitor_id = $3 and site = $4`,
        params: [payload.seconds, payload.session, payload.visitor, payload.site],
      },
    ];
  }
  return [
    {
      text: `insert into analytics.events (session_id, name, props)
             select $1, $2, $3::jsonb where exists (select 1 from analytics.sessions where id = $1 and visitor_id = $4 and site = $5)`,
      params: [payload.session, payload.name, JSON.stringify(payload.props), payload.visitor, payload.site],
    },
    {
      text: `update analytics.sessions set last_seen_at = now() where id = $1 and visitor_id = $2 and site = $3`,
      params: [payload.session, payload.visitor, payload.site],
    },
  ];
}
