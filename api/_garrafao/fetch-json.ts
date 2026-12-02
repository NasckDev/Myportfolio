import { ORIGIN_HOSTS } from "./origin.js";

export type FetchLike = (input: string, init?: { signal?: AbortSignal; headers?: Record<string, string>; redirect?: "manual" }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  body?: ReadableStream<Uint8Array> | null;
  json(): Promise<unknown>;
}>;

/** Falha de origem: vira 502 no handler, sem repassar detalhe ao cliente. */
export class OriginError extends Error {
  readonly reason: "timeout" | "status" | "network" | "payload" | "host";
  readonly status: number | null;

  constructor(reason: OriginError["reason"], status: number | null = null) {
    super(`origin ${reason}${status ? ` ${status}` : ""}`);
    this.name = "OriginError";
    this.reason = reason;
    this.status = status;
  }
}

export const ORIGIN_TIMEOUT_MS = 6_000;
/** Maior resposta aceita, declarada ou lida (o maior JSON usado, o placar do mês, fica perto de 1,4 MB). */
export const MAX_ORIGIN_BYTES = 4 * 1024 * 1024;
/** Redirecionamentos seguidos, sempre dentro de ORIGIN_HOSTS. */
export const MAX_REDIRECTS = 3;

type OriginResponse = Awaited<ReturnType<FetchLike>>;

function allowedUrl(raw: string, base?: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw, base);
    return url.protocol === "https:" && ORIGIN_HOSTS.has(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Lê o corpo parando no limite (o Content-Length pode faltar ou mentir) e devolve o JSON. */
async function readJsonLimited(response: OriginResponse, limit: number): Promise<unknown> {
  if (!response.body) return response.json();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      throw new OriginError("payload");
    }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

export async function fetchJson(fetcher: FetchLike, url: string, timeoutMs = ORIGIN_TIMEOUT_MS): Promise<unknown> {
  let current = allowedUrl(url);
  if (!current) throw new OriginError("host");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response: OriginResponse | undefined;
    for (let hop = 0; ; hop++) {
      try {
        response = await fetcher(current, { signal: controller.signal, redirect: "manual", headers: { Accept: "application/json" } });
      } catch {
        throw new OriginError(controller.signal.aborted ? "timeout" : "network");
      }
      if (response.status < 300 || response.status >= 400) break;
      const next = allowedUrl(response.headers.get("location") ?? "", current);
      if (!next || hop >= MAX_REDIRECTS) throw new OriginError("host");
      current = next;
    }
    if (!response.ok) throw new OriginError("status", response.status);
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (Number.isFinite(declared) && declared > MAX_ORIGIN_BYTES) throw new OriginError("payload");
    try {
      return await readJsonLimited(response, MAX_ORIGIN_BYTES);
    } catch (error) {
      if (error instanceof OriginError) throw error;
      throw new OriginError(controller.signal.aborted ? "timeout" : "payload");
    }
  } finally {
    clearTimeout(timer);
  }
}
