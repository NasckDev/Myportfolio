/** Sites que podem mandar visitas e as origens de onde cada um é servido. */
const PORTFOLIO_ORIGIN = "https://nasck.vercel.app";

export const SITE_ORIGINS: Readonly<Record<string, readonly string[]>> = {
  portfolio: [PORTFOLIO_ORIGIN],
  juntos: [PORTFOLIO_ORIGIN, "https://juntos-phi.vercel.app"],
  insighthub: [PORTFOLIO_ORIGIN],
  opsflow: [PORTFOLIO_ORIGIN],
  fiscotrack: [PORTFOLIO_ORIGIN],
  nasckui: [PORTFOLIO_ORIGIN],
  coverlist: [PORTFOLIO_ORIGIN],
  garrafao: [PORTFOLIO_ORIGIN, "https://garrafao-app.vercel.app"],
};

/** Eventos aceitos por site. Nome fora da lista é recusado, para o painel não acumular nomes soltos. */
const COMMON_EVENTS = ["abriu_portfolio"] as const;
export const SITE_EVENTS: Readonly<Record<string, readonly string[]>> = {
  garrafao: [...COMMON_EVENTS, "abriu", "escolheu_time", "comparou", "compartilhou", "instalou", "jogou_desafio"],
};

export const MAX_BODY_BYTES = 2048;
export const MAX_ENGAGED_DELTA = 1800;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TAG = /^[a-z0-9-]{1,40}$/;
const PROP_KEY = /^[a-z][a-z0-9_]{0,31}$/;
const UTM = /[^\w .:-]/g;
const LONG_ID = /^(?:[0-9a-f-]{16,}|[^/]{33,})$/i;
const MAX_PATH = 200;
const MAX_PROPS = 5;
const MAX_PROP_TEXT = 60;
const MAX_UTM = 60;

const allowedEvent = (site: string, name: unknown): name is string =>
  typeof name === "string" && (SITE_EVENTS[site] ?? COMMON_EVENTS).includes(name);

export interface Utm {
  source: string | null;
  medium: string | null;
  campaign: string | null;
}

interface Base {
  site: string;
  visitor: string;
  session: string;
}

export type Payload =
  | (Base & { type: "pageview"; pageview: string; path: string; referrer: string | null; tag: string | null; utm: Utm })
  | (Base & { type: "ping"; pageview: string; seconds: number })
  | (Base & { type: "event"; name: string; props: Record<string, string | number | boolean> });

/** Remove caracteres de controle (NUL quebra texto e jsonb no Postgres; os outros só sujam o painel). */
const stripControl = (value: string) =>
  Array.from(value)
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code > 31 && code !== 127;
    })
    .join("");

const uuid = (value: unknown): string | null => (typeof value === "string" && UUID.test(value) ? value.toLowerCase() : null);

/** Segmentos que parecem id longo ou token viram ":id": o painel agrupa a rota e nada sensível fica guardado. */
const normalizeSegments = (path: string) =>
  path
    .split("/")
    .map((segment) => (LONG_ID.test(segment) ? ":id" : segment))
    .join("/");

/** Caminho da página sem query (o hash de rota é mantido para apps com roteamento por hash). */
function cleanPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return null;
  const clean = stripControl(value);
  const [beforeHash, hash = ""] = clean.split("#", 2);
  const path = normalizeSegments((beforeHash ?? "").split("?")[0] ?? "");
  const route = hash.startsWith("/") ? `#${normalizeSegments(hash.split("?")[0] ?? "")}` : "";
  return `${path}${route}`.slice(0, MAX_PATH);
}

function cleanProps(value: unknown): Record<string, string | number | boolean> | null {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > MAX_PROPS) return null;
  const props: Record<string, string | number | boolean> = {};
  for (const [key, raw] of entries) {
    if (!PROP_KEY.test(key)) return null;
    if (typeof raw === "string") props[key] = stripControl(raw).slice(0, MAX_PROP_TEXT);
    else if (typeof raw === "boolean" || (typeof raw === "number" && Number.isFinite(raw))) props[key] = raw;
    else return null;
  }
  return props;
}

function utmText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(UTM, "").trim().slice(0, MAX_UTM);
  return clean || null;
}

function cleanUtm(value: unknown): Utm {
  const utm = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return { source: utmText(utm.source), medium: utmText(utm.medium), campaign: utmText(utm.campaign) };
}

function cleanReferrer(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  return stripControl(value).slice(0, 300);
}

/** Lê o corpo (string de `sendBeacon` ou objeto já interpretado) e devolve um envio válido ou `null`. */
export function parsePayload(body: unknown): Payload | null {
  let data = body;
  if (typeof data === "string") {
    if (data.length > MAX_BODY_BYTES) return null;
    try {
      data = JSON.parse(data);
    } catch {
      return null;
    }
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const raw = data as Record<string, unknown>;

  const site = typeof raw.site === "string" && Object.prototype.hasOwnProperty.call(SITE_ORIGINS, raw.site) ? raw.site : null;
  const visitor = uuid(raw.v);
  const session = uuid(raw.s);
  if (!site || !visitor || !session) return null;
  const base: Base = { site, visitor, session };

  if (raw.t === "pv") {
    const pageview = uuid(raw.id);
    const path = cleanPath(raw.p);
    if (!pageview || !path) return null;
    const tag = typeof raw.de === "string" && TAG.test(raw.de) ? raw.de : null;
    return { ...base, type: "pageview", pageview, path, referrer: cleanReferrer(raw.r), tag, utm: cleanUtm(raw.u) };
  }
  if (raw.t === "ping") {
    const pageview = uuid(raw.id);
    const seconds = typeof raw.e === "number" && Number.isInteger(raw.e) ? raw.e : -1;
    if (!pageview || seconds < 1 || seconds > MAX_ENGAGED_DELTA) return null;
    return { ...base, type: "ping", pageview, seconds };
  }
  if (raw.t === "ev") {
    const props = cleanProps(raw.d);
    if (!allowedEvent(site, raw.n) || !props) return null;
    return { ...base, type: "event", name: raw.n, props };
  }
  return null;
}

/** A origem do pedido precisa ser uma das origens do site informado. */
export function originAllowed(site: string, origin: string | undefined): boolean {
  return !!origin && (SITE_ORIGINS[site] ?? []).includes(origin);
}

/** Todas as origens conhecidas, para responder o CORS. */
export function knownOrigin(origin: string | undefined): boolean {
  return !!origin && Object.values(SITE_ORIGINS).some((origins) => origins.includes(origin));
}
