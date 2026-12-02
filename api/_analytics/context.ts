type Headers = Record<string, string | string[] | undefined>;

const one = (headers: Headers, name: string): string | undefined => {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
};

/** A Vercel codifica a cidade (ex.: S%C3%A3o%20Paulo). Valor estranho vira null, nunca erro. */
function decoded(value: string | undefined, max: number): string | null {
  if (!value) return null;
  try {
    const text = decodeURIComponent(value).trim();
    return text ? text.slice(0, max) : null;
  } catch {
    return null;
  }
}

export interface Geo {
  country: string | null;
  region: string | null;
  city: string | null;
}

/** Localização pelos cabeçalhos que a Vercel escreve em cada pedido. O IP não é lido nem guardado. */
export function geoFrom(headers: Headers): Geo {
  const country = one(headers, "x-vercel-ip-country");
  return {
    country: country && /^[A-Z]{2}$/.test(country) ? country : null,
    region: decoded(one(headers, "x-vercel-ip-country-region"), 8),
    city: decoded(one(headers, "x-vercel-ip-city"), 80),
  };
}

const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|monitor|uptime|curl|wget|python|axios|node-fetch|go-http|java\//i;

export function isBot(userAgent: string | undefined): boolean {
  return !userAgent || BOT.test(userAgent);
}

export interface Device {
  device: "mobile" | "tablet" | "desktop";
  os: string;
  browser: string;
}

/** Reduz o user agent a três rótulos. O texto completo não é guardado. */
export function deviceFrom(userAgent: string): Device {
  const ua = userAgent;
  const device = /iPad|Tablet/i.test(ua) ? "tablet" : /Mobi|iPhone|Android/i.test(ua) ? "mobile" : "desktop";
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /CrOS/.test(ua)
          ? "ChromeOS"
          : /Mac OS X|Macintosh/.test(ua)
            ? "macOS"
            : /Linux/.test(ua)
              ? "Linux"
              : "Outro";
  const browser = /LinkedInApp/i.test(ua)
    ? "LinkedIn (app)"
    : /Instagram/i.test(ua)
      ? "Instagram (app)"
      : /FBAN|FBAV/.test(ua)
        ? "Facebook (app)"
        : /Edg\//.test(ua)
          ? "Edge"
          : /OPR\//.test(ua)
            ? "Opera"
            : /SamsungBrowser/.test(ua)
              ? "Samsung Internet"
              : /Firefox\/|FxiOS/.test(ua)
                ? "Firefox"
                : /Chrome\/|CriOS/.test(ua)
                  ? "Chrome"
                  : /Safari\//.test(ua)
                    ? "Safari"
                    : "Outro";
  return { device, os, browser };
}

/** Domínio de onde a pessoa veio. Navegação dentro do próprio site não conta como origem. */
export function referrerHost(referrer: string | null, origin: string): string | null {
  if (!referrer) return null;
  if (referrer.startsWith("android-app://")) {
    const app = referrer.slice("android-app://".length).split("/")[0] ?? "";
    return /^[a-z0-9.]{3,80}$/i.test(app) ? `app:${app.toLowerCase()}` : null;
  }
  try {
    const url = new URL(referrer);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.origin === origin) return null;
    return url.hostname.replace(/^www\./, "").toLowerCase().slice(0, 80);
  } catch {
    return null;
  }
}
