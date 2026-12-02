import { TZ } from "./format";

export const PERIODS = [
  ["hoje", "Hoje"],
  ["7d", "7 dias"],
  ["30d", "30 dias"],
  ["90d", "90 dias"],
  ["livre", "Escolher datas"],
] as const;

export type Period = (typeof PERIODS)[number][0];

export const FIELDS = [
  ["site", "Site ou app"],
  ["pais", "País"],
  ["cidade", "Cidade"],
  ["origem", "Origem"],
  ["etiqueta", "Etiqueta"],
  ["aparelho", "Aparelho"],
] as const;

export type Field = (typeof FIELDS)[number][0];

export interface PanelFilters extends Record<Field, string> {
  period: Period;
  from: string;
  to: string;
}

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SPAN: Record<Exclude<Period, "livre">, number> = { hoje: 0, "7d": 6, "30d": 29, "90d": 89 };

export const today = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now);
export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** Todos os dias do intervalo, inclusive os sem visita. */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to && days.length <= 400; day = addDays(day, 1)) days.push(day);
  return days;
}

export function readFilters(search: string, now = new Date()): PanelFilters {
  const query = new URLSearchParams(search);
  const asked = query.get("periodo");
  const period: Period = PERIODS.some(([key]) => key === asked) ? (asked as Period) : "7d";
  const end = today(now);
  let from = addDays(end, -(period === "livre" ? 6 : SPAN[period]));
  let to = end;
  if (period === "livre") {
    const de = query.get("de") ?? "";
    const ate = query.get("ate") ?? "";
    if (DATE.test(de) && DATE.test(ate) && de <= ate) {
      from = de;
      to = ate;
    }
  }
  const fields = Object.fromEntries(FIELDS.map(([key]) => [key, query.get(key) ?? ""])) as Record<Field, string>;
  return { period, from, to, ...fields };
}

export function withPeriod(filters: PanelFilters, period: Period, now = new Date()): PanelFilters {
  if (period === "livre") return { ...filters, period };
  const end = today(now);
  return { ...filters, period, from: addDays(end, -SPAN[period]), to: end };
}

const fieldParams = (filters: PanelFilters) => FIELDS.filter(([key]) => filters[key]).map(([key]) => [key, filters[key]]);

/** Query da página (o que fica na barra de endereço). */
export function pageQuery(filters: PanelFilters): string {
  const pairs: string[][] = [["periodo", filters.period]];
  if (filters.period === "livre") pairs.push(["de", filters.from], ["ate", filters.to]);
  return new URLSearchParams([...pairs, ...fieldParams(filters)]).toString();
}

/** Query da API: sempre com as datas. */
export function apiQuery(filters: PanelFilters): string {
  return new URLSearchParams([["de", filters.from], ["ate", filters.to], ...fieldParams(filters)]).toString();
}
