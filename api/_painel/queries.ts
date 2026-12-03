import type { Statement } from "../_analytics/store.js";
import { SITE_ORIGINS } from "../_analytics/payload.js";

export const TZ = "America/Sao_Paulo";
export const MAX_RANGE_DAYS = 400;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_FILTER = 100;
const DAY_MS = 86_400_000;

export interface Filters {
  from: string;
  to: string;
  site: string | null;
  country: string | null;
  city: string | null;
  origin: string | null;
  tag: string | null;
  device: string | null;
}

export const todayIn = (now: Date, timeZone = TZ) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

const validDate = (value: string) => DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

function text(value: string | null): string | null | undefined {
  if (value === null || value === "") return null;
  return value.length <= MAX_FILTER ? value : undefined;
}

/** Lê os filtros da URL. Sem período, usa os últimos 7 dias no horário de Brasília. Devolve null se algo for inválido. */
export function parseFilters(query: URLSearchParams, now = new Date()): Filters | null {
  const to = query.get("ate") || todayIn(now);
  const from = query.get("de") || addDays(validDate(to) ? to : todayIn(now), -6);
  if (!validDate(from) || !validDate(to) || from > to) return null;
  if ((Date.parse(to) - Date.parse(from)) / DAY_MS > MAX_RANGE_DAYS) return null;
  const site = text(query.get("site"));
  if (site === undefined || (site !== null && !Object.prototype.hasOwnProperty.call(SITE_ORIGINS, site))) return null;
  const fields = ["pais", "cidade", "origem", "etiqueta", "aparelho"].map((key) => text(query.get(key)));
  if (fields.some((value) => value === undefined)) return null;
  const [country, city, origin, tag, device] = fields as (string | null)[];
  return { from, to, site, country, city, origin, tag, device };
}

export const validId = (value: string | null): value is string => !!value && UUID.test(value);

const PERIOD = `s.started_at >= ($1::date)::timestamp at time zone '${TZ}' and s.started_at < ($2::date + 1)::timestamp at time zone '${TZ}'`;

/** Condição sobre `analytics.sessions s` com os filtros e os parâmetros na mesma ordem. */
export function sessionWhere(filters: Filters): { where: string; params: unknown[] } {
  const params: unknown[] = [filters.from, filters.to];
  const parts = [PERIOD];
  const add = (column: string, value: string | null) => {
    if (value === null) return;
    params.push(value);
    parts.push(`${column} = $${params.length}`);
  };
  add("s.site", filters.site);
  add("s.country", filters.country);
  add("s.city", filters.city);
  if (filters.origin === "direto") parts.push("s.referrer_host is null");
  else add("s.referrer_host", filters.origin);
  add("s.tag", filters.tag);
  add("s.device", filters.device);
  return { where: parts.join(" and "), params };
}

const SESSION_COLUMNS = `s.id, s.site, s.started_at, s.engaged_seconds, s.country, s.region, s.city, s.referrer_host,
  s.utm_source, s.utm_medium, s.utm_campaign, s.tag, t.label as tag_label, s.device, s.os, s.browser, s.entry_path,
  (select count(*) from analytics.sessions o where o.visitor_id = s.visitor_id and o.started_at < s.started_at)::int as earlier_visits,
  array(select p.path from analytics.pageviews p where p.session_id = s.id order by p.at limit 12) as paths`;

export const SUMMARY_KEYS = [
  "kpis",
  "returning",
  "daily",
  "countries",
  "cities",
  "origins",
  "tags",
  "devices",
  "pages",
  "events",
  "visits",
  "options",
] as const;

/** Consultas do resumo, na ordem de SUMMARY_KEYS, todas numa transação só de leitura. */
export function summaryStatements(filters: Filters): Statement[] {
  const { where, params } = sessionWhere(filters);
  const from = `from analytics.sessions s where ${where}`;
  const period = [filters.from, filters.to];
  const option = (field: string, column: string) =>
    `select '${field}' as field, ${column} as value, count(*)::int as visits from analytics.sessions s where ${PERIOD} and ${column} is not null group by 2`;
  const texts = [
    `select count(*)::int as visits, count(distinct s.visitor_id)::int as visitors, coalesce(round(avg(s.engaged_seconds)), 0)::int as avg_seconds ${from}`,
    `select count(*)::int as returning from (select s.visitor_id ${from} group by s.visitor_id having count(*) > 1) r`,
    `select to_char(s.started_at at time zone '${TZ}', 'YYYY-MM-DD') as day, s.site, count(*)::int as visits ${from} group by 1, 2 order by 1, 2`,
    `select s.country as value, count(*)::int as visits ${from} and s.country is not null group by 1 order by 2 desc, 1 limit 15`,
    `select s.city as value, s.region, s.country, count(*)::int as visits ${from} and s.city is not null group by 1, 2, 3 order by 4 desc, 1 limit 15`,
    `select coalesce(s.referrer_host, 'direto') as value, count(*)::int as visits ${from} group by 1 order by 2 desc, 1 limit 15`,
    `select s.tag as value, t.label, count(*)::int as visits from analytics.sessions s left join analytics.tags t on t.slug = s.tag where ${where} and s.tag is not null group by 1, 2 order by 3 desc, 1 limit 15`,
    `select s.device as value, count(*)::int as visits ${from} and s.device is not null group by 1 order by 2 desc, 1 limit 10`,
    `select s.site, p.path, count(*)::int as views, coalesce(round(avg(p.engaged_seconds)), 0)::int as avg_seconds
       from analytics.pageviews p join analytics.sessions s on s.id = p.session_id where ${where} group by 1, 2 order by 3 desc, 2 limit 25`,
    `select s.site, e.name, count(*)::int as times, count(distinct s.visitor_id)::int as visitors
       from analytics.events e join analytics.sessions s on s.id = e.session_id where ${where} group by 1, 2 order by 1, 3 desc`,
    `select ${SESSION_COLUMNS} from analytics.sessions s left join analytics.tags t on t.slug = s.tag where ${where} order by s.started_at desc limit 200`,
    [
      option("site", "s.site"),
      option("pais", "s.country"),
      option("cidade", "s.city"),
      option("origem", "coalesce(s.referrer_host, 'direto')"),
      option("etiqueta", "s.tag"),
      option("aparelho", "s.device"),
    ].join(" union all ") + " order by 1, 3 desc, 2",
  ];
  return texts.map((text, index) => ({ text, params: index === texts.length - 1 ? period : params }));
}

/** Uma visita: a sessão, as páginas, os eventos e as outras visitas da mesma pessoa. */
export function visitStatements(id: string): Statement[] {
  return [
    { text: `select ${SESSION_COLUMNS} from analytics.sessions s left join analytics.tags t on t.slug = s.tag where s.id = $1`, params: [id] },
    { text: "select p.path, p.at, p.engaged_seconds from analytics.pageviews p where p.session_id = $1 order by p.at", params: [id] },
    { text: "select e.name, e.props, e.at from analytics.events e where e.session_id = $1 order by e.at", params: [id] },
    {
      text: `select o.id, o.site, o.started_at, o.engaged_seconds from analytics.sessions o
             where o.visitor_id = (select visitor_id from analytics.sessions where id = $1) and o.id <> $1
             order by o.started_at desc limit 20`,
      params: [id],
    },
  ];
}

export const TAGS_STATEMENT: Statement = {
  text: `select t.slug, t.label, t.note, t.created_at, count(s.id)::int as visits, count(distinct s.visitor_id)::int as visitors, max(s.started_at) as last_visit
         from analytics.tags t left join analytics.sessions s on s.tag = t.slug
         group by t.slug order by t.created_at desc`,
  params: [],
};

/** "Recrutadora Acme" vira "recrutadora-acme" (o formato aceito por ?de=). */
export function slugify(label: string): string {
  return label
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 40)
    .replace(/-+$/, "");
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const result = Array.from(value)
    .filter((char) => char.charCodeAt(0) > 31 && char.charCodeAt(0) !== 127)
    .join("")
    .trim();
  return result && result.length <= max ? result : null;
}

/** Dados de uma etiqueta nova (nome de 1 a 80 caracteres, nota opcional de até 280). */
export function parseNewTag(body: unknown): { slug: string; label: string; note: string | null } | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const raw = body as Record<string, unknown>;
  const label = cleanText(raw.label, 80);
  const slug = label ? slugify(label) : "";
  if (!label || !slug) return null;
  const noteGiven = raw.note !== undefined && raw.note !== null && raw.note !== "";
  const note = noteGiven ? cleanText(raw.note, 280) : null;
  if (noteGiven && note === null) return null;
  return { slug, label, note };
}

export const ACCOUNTS_KEYS = ["totals", "kinds", "accounts"] as const;

/** Contas do Garrafão (view somente leitura no mesmo Postgres), com o período dos filtros para "novas". */
export function accountsStatements(filters: Filters): Statement[] {
  const range = `created_at >= ($1::date)::timestamp at time zone '${TZ}' and created_at < ($2::date + 1)::timestamp at time zone '${TZ}'`;
  const period = [filters.from, filters.to];
  return [
    {
      text: `select count(*)::int as total, count(*) filter (where has_google)::int as google, count(*) filter (where passkeys > 0)::int as passkey,
               count(*) filter (where account_kind = 'anonymous')::int as anonymous, count(*) filter (where ${range})::int as new_in_period,
               count(*) filter (where last_seen_at >= now() - interval '7 days')::int as active_7d
             from garrafao.accounts_overview`,
      params: period,
    },
    { text: "select account_kind as value, count(*)::int as visits from garrafao.accounts_overview group by 1 order by 2 desc, 1", params: [] },
    {
      text: `select id, display, account_kind, google_name, google_picture, created_at, last_seen_at, last_device, last_login_method,
               challenges_played, challenges_solved, groups
             from garrafao.accounts_overview order by last_seen_at desc nulls last, created_at desc limit 300`,
      params: [],
    },
  ];
}
