export interface Kpis {
  visits: number;
  visitors: number;
  avg_seconds: number;
}

export interface Count {
  value: string;
  visits: number;
}

export interface CityCount extends Count {
  region: string | null;
  country: string | null;
}

export interface TagCount extends Count {
  label: string | null;
}

export interface DailyRow {
  day: string;
  site: string;
  visits: number;
}

export interface PageRow {
  site: string;
  path: string;
  views: number;
  avg_seconds: number;
}

export interface EventRow {
  site: string;
  name: string;
  times: number;
  visitors: number;
}

export interface Visit {
  id: string;
  site: string;
  started_at: string;
  engaged_seconds: number;
  country: string | null;
  region: string | null;
  city: string | null;
  referrer_host: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  tag: string | null;
  tag_label: string | null;
  device: string | null;
  os: string | null;
  browser: string | null;
  entry_path: string | null;
  earlier_visits: number;
  paths: string[];
}

export interface OptionRow {
  field: string;
  value: string;
  visits: number;
}

export interface Summary {
  kpis: Kpis[];
  returning: { returning: number }[];
  daily: DailyRow[];
  countries: Count[];
  cities: CityCount[];
  origins: Count[];
  tags: TagCount[];
  devices: Count[];
  pages: PageRow[];
  events: EventRow[];
  visits: Visit[];
  options: OptionRow[];
}

export interface VisitDetail {
  visit: Visit;
  pages: { path: string; at: string; engaged_seconds: number }[];
  events: { name: string; props: Record<string, unknown> | null; at: string }[];
  others: { id: string; site: string; started_at: string; engaged_seconds: number }[];
}

export interface TagRow {
  slug: string;
  label: string;
  note: string | null;
  created_at: string;
  visits: number;
  visitors: number;
  last_visit: string | null;
}

export class Unauthorized extends Error {}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`painel ${status}${code ? ` ${code}` : ""}`);
  }
}

const DATA = "/api/painel/dados";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...init });
  if (response.status === 401) throw new Unauthorized();
  const body = (await response.json().catch(() => null)) as ({ ok?: boolean; erro?: string } & T) | null;
  if (!response.ok || !body?.ok) throw new ApiError(response.status, body?.erro ?? null);
  return body;
}

/** Login da sessão atual ou null (a API responde 200 com ok false para quem não está logado). */
export async function fetchMe(): Promise<string | null> {
  const response = await fetch("/api/painel/me", { credentials: "same-origin" });
  if (!response.ok) return null;
  const body = (await response.json().catch(() => null)) as { ok?: boolean; login?: string } | null;
  if (body?.ok !== true) return null;
  return typeof body.login === "string" ? body.login : "";
}

export const fetchSummary = (query: string) => request<Summary>(`${DATA}?vista=resumo&${query}`);
export const fetchVisit = (id: string) => request<VisitDetail>(`${DATA}?vista=visita&id=${encodeURIComponent(id)}`);
export const fetchTags = () => request<{ tags: TagRow[] }>(`${DATA}?vista=etiquetas`);

export const createTag = (label: string, note: string) =>
  request<{ slug: string }>(`${DATA}?vista=etiquetas`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ label, note }),
  });

export const logout = () => fetch("/api/painel/logout", { method: "POST", credentials: "same-origin" });

export interface AccountRow {
  id: string;
  display: string;
  account_kind: string;
  google_name: string | null;
  google_picture: string | null;
  created_at: string;
  last_seen_at: string | null;
  last_device: string | null;
  last_login_method: string | null;
  challenges_played: number;
  challenges_solved: number;
  groups: number;
}

export interface AccountsTotals {
  total: number;
  google: number;
  passkey: number;
  anonymous: number;
  new_in_period: number;
  active_7d: number;
}

export type AccountsData =
  | { available: false }
  | { available: true; totals: AccountsTotals[]; kinds: Count[]; accounts: AccountRow[] };

export const fetchAccounts = (query: string) => request<AccountsData>(`${DATA}?vista=contas&${query}`);
