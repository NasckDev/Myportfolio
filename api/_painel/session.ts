import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { RequestLike } from "../_redis.js";

export const SESSION_COOKIE = "painel";
export const STATE_COOKIE = "painel_state";
export const SESSION_SECONDS = 7 * 24 * 60 * 60;
export const STATE_SECONDS = 10 * 60;
/** Conta NasckDev no GitHub (id numérico público, não muda se o login for renomeado). */
export const OWNER_GITHUB_ID = "179167501";

export interface Session {
  sub: string;
  login: string;
  exp: number;
}

export function sessionSecret(): string | null {
  const secret = process.env.PAINEL_SESSION_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

export function ownerId(): string {
  return process.env.PAINEL_GITHUB_ID || OWNER_GITHUB_ID;
}

const b64 = (text: string) => Buffer.from(text).toString("base64url");
const sign = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest("base64url");

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function encodeSession(session: Session, secret: string): string {
  const data = b64(JSON.stringify(session));
  return `${data}.${sign(data, secret)}`;
}

/** Sessão válida só com assinatura correta, dentro do prazo e do dono do painel. */
export function decodeSession(value: string | undefined, secret: string, now = Date.now()): Session | null {
  if (!value) return null;
  const [data, mac] = value.split(".");
  if (!data || !mac || !sameText(mac, sign(data, secret))) return null;
  try {
    const session = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as Partial<Session>;
    if (typeof session.sub !== "string" || typeof session.login !== "string" || typeof session.exp !== "number") return null;
    if (session.exp * 1000 <= now || session.sub !== ownerId()) return null;
    return { sub: session.sub, login: session.login, exp: session.exp };
  } catch {
    return null;
  }
}

export function readCookie(request: RequestLike, name: string): string | undefined {
  const raw = request.headers?.cookie;
  const header = Array.isArray(raw) ? raw.join("; ") : raw;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

export function cookie(name: string, value: string, maxAge: number, path = "/"): string {
  return `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export const newState = () => randomBytes(24).toString("base64url");
export const statesMatch = (a: string | undefined, b: string | undefined) => !!a && !!b && sameText(a, b);

/** Sessão do pedido ou null (sem segredo configurado, ninguém entra). */
export function currentSession(request: RequestLike): Session | null {
  const secret = sessionSecret();
  return secret ? decodeSession(readCookie(request, SESSION_COOKIE), secret) : null;
}
