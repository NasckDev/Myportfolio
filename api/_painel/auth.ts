import type { RequestLike } from "../_redis.js";
import {
  cookie,
  currentSession,
  encodeSession,
  newState,
  ownerId,
  readCookie,
  SESSION_COOKIE,
  SESSION_SECONDS,
  sessionSecret,
  STATE_COOKIE,
  STATE_SECONDS,
  statesMatch,
} from "./session.js";

export interface AuthRequest extends RequestLike {
  url?: string;
}

export interface AuthResponse {
  setHeader(name: string, value: string | string[]): void;
  status(code: number): AuthResponse;
  json(body: unknown): void;
  end(): void;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const SITE = "https://nasck.vercel.app";
export const REDIRECT_URI = `${SITE}/api/painel/callback`;
const STATE_PATH = "/api/painel";
const GITHUB_TIMEOUT_MS = 8_000;

function noStore(response: AuthResponse) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
}

function redirect(response: AuthResponse, location: string, cookies: string[] = []) {
  if (cookies.length) response.setHeader("Set-Cookie", cookies);
  response.setHeader("Location", location);
  response.status(302).end();
}

const fail = (response: AuthResponse, reason: string, cookies: string[] = []) => redirect(response, `/painel?erro=${reason}`, cookies);

function clientConfig() {
  const id = process.env.GITHUB_CLIENT_ID;
  const secret = process.env.GITHUB_CLIENT_SECRET;
  return id && secret && sessionSecret() ? { id, secret } : null;
}

/** GET /api/painel/login: manda para o GitHub com um state guardado em cookie de 10 minutos. */
export function login(_request: AuthRequest, response: AuthResponse) {
  noStore(response);
  const config = clientConfig();
  if (!config) return fail(response, "config");
  const state = newState();
  const params = new URLSearchParams({ client_id: config.id, redirect_uri: REDIRECT_URI, state, allow_signup: "false" });
  redirect(response, `https://github.com/login/oauth/authorize?${params}`, [cookie(STATE_COOKIE, state, STATE_SECONDS, STATE_PATH)]);
}

/** GET /api/painel/callback: confere o state, identifica a conta no GitHub e só abre sessão para o dono. */
export function createCallback(fetcher: FetchLike = (input, init) => fetch(input, init)) {
  return async function callback(request: AuthRequest, response: AuthResponse) {
    noStore(response);
    const clearState = cookie(STATE_COOKIE, "", 0, STATE_PATH);
    const config = clientConfig();
    const secret = sessionSecret();
    if (!config || !secret) return fail(response, "config", [clearState]);

    const query = new URL(request.url ?? "/", SITE).searchParams;
    const code = query.get("code");
    if (!code || !statesMatch(query.get("state") ?? undefined, readCookie(request, STATE_COOKIE))) return fail(response, "estado", [clearState]);

    let user: { id?: unknown; login?: unknown };
    try {
      const tokenResponse = await fetcher("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: config.id, client_secret: config.secret, code, redirect_uri: REDIRECT_URI }),
        signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
      });
      const token = (await tokenResponse.json()) as { access_token?: unknown };
      if (!tokenResponse.ok || typeof token.access_token !== "string") throw new Error(`token http ${tokenResponse.status}`);
      const userResponse = await fetcher("https://api.github.com/user", {
        headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/vnd.github+json", "User-Agent": "nasck-painel" },
        signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
      });
      if (!userResponse.ok) throw new Error(`user http ${userResponse.status}`);
      user = (await userResponse.json()) as { id?: unknown; login?: unknown };
    } catch (error) {
      console.error(`[api/painel/callback] github failure: ${error instanceof Error ? error.message : String(error)}`);
      return fail(response, "github", [clearState]);
    }

    if (String(user.id) !== ownerId()) return fail(response, "acesso", [clearState]);
    const session = encodeSession({ sub: ownerId(), login: typeof user.login === "string" ? user.login : "", exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS }, secret);
    redirect(response, "/painel", [clearState, cookie(SESSION_COOKIE, session, SESSION_SECONDS)]);
  };
}

/** GET /api/painel/me: quem está logado. Deslogado é um estado normal da tela de login: 200 com ok false. */
export function me(request: AuthRequest, response: AuthResponse) {
  noStore(response);
  const session = currentSession(request);
  if (!session) return response.status(200).json({ ok: false });
  response.status(200).json({ ok: true, login: session.login });
}

/** POST /api/painel/logout: apaga a sessão. */
export function logout(request: AuthRequest, response: AuthResponse) {
  noStore(response);
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return response.status(405).end();
  }
  response.setHeader("Set-Cookie", [cookie(SESSION_COOKIE, "", 0)]);
  response.status(204).end();
}
