export const TZ = "America/Sao_Paulo";

/** Cada site tem uma cor fixa (slot da paleta categórica), que não muda quando o filtro esconde outros. */
export const SITES: Readonly<Record<string, { name: string; slot: number }>> = {
  portfolio: { name: "Portfólio", slot: 1 },
  garrafao: { name: "Garrafão", slot: 2 },
  coverlist: { name: "Coverlist", slot: 3 },
  juntos: { name: "Juntos", slot: 4 },
  insighthub: { name: "InsightHub", slot: 5 },
  opsflow: { name: "OpsFlow", slot: 6 },
  fiscotrack: { name: "FiscoTrack", slot: 7 },
  nasckui: { name: "Nasck UI", slot: 8 },
};

export const SITE_ORDER = Object.keys(SITES);

export const siteName = (id: string) => SITES[id]?.name ?? id;
export const siteColor = (id: string) => `var(--s${SITES[id]?.slot ?? 1})`;

export const EVENT_LABELS: Readonly<Record<string, string>> = {
  abriu_portfolio: "Abriu o portfólio a partir do app",
  abriu: "Abriu o app",
  escolheu_time: "Escolheu um time",
  comparou: "Comparou jogadores",
  compartilhou: "Compartilhou",
  instalou: "Instalou o app",
  jogou_desafio: "Jogou o desafio",
};

const numberFormat = new Intl.NumberFormat("pt-BR");
export const num = (value: number) => numberFormat.format(value);

export function duration(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

const dateTimeFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const timeFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

export const dateTime = (iso: string) => dateTimeFormat.format(new Date(iso));
export const time = (iso: string) => timeFormat.format(new Date(iso));

/** "2026-12-02" vira "02/12". */
export const dayLabel = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

let regions: Intl.DisplayNames | null | undefined;
export function countryName(code: string | null): string {
  if (!code) return "";
  if (regions === undefined) {
    try {
      regions = new Intl.DisplayNames(["pt-BR"], { type: "region" });
    } catch {
      regions = null;
    }
  }
  try {
    return regions?.of(code) ?? code;
  } catch {
    return code;
  }
}

export function place(city: string | null, region: string | null, country: string | null): string {
  const local = [city, region].filter(Boolean).join(", ");
  const nation = countryName(country);
  if (!local) return nation || "Local desconhecido";
  return nation ? `${local} · ${nation}` : local;
}

export const originName = (value: string | null) => (!value || value === "direto" ? "Direto" : value);

export function deviceText(visit: { device: string | null; os: string | null; browser: string | null }): string {
  return [visit.device, visit.os, visit.browser].filter(Boolean).join(" · ");
}

export function propsText(props: Record<string, unknown> | null): string {
  if (!props) return "";
  return Object.entries(props)
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(", ");
}
