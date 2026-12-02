/**
 * Content-Security-Policy do vercel.json: leitura das regras de cabeçalho, hash dos scripts e estilos inline
 * de um HTML e conferência de que a CSP de cada página do dist/ cobre o que ela tem inline.
 * Usado pelo check-csp.ts (fim do build), pelo serve-dist.ts (E2E) e pelos testes.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

export interface HeaderRule {
  source: string;
  headers: { key: string; value: string }[];
}

export interface VercelConfig {
  headers?: HeaderRule[];
  rewrites?: { source: string; destination: string }[];
}

export const ROOT = resolve(import.meta.dirname, "..");

export function readVercelConfig(root = ROOT): VercelConfig {
  return JSON.parse(readFileSync(join(root, "vercel.json"), "utf8")) as VercelConfig;
}

/**
 * Converte o `source` do vercel.json (sintaxe do path-to-regexp) em RegExp. Cobre o que este projeto usa:
 * texto literal e grupos entre parênteses com expressão regular. Parâmetros nomeados (`:x`) não são aceitos.
 */
export function sourceToRegExp(source: string): RegExp {
  let out = "";
  let depth = 0;
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (c === "\\" && depth > 0) {
      out += c + (source[++i] ?? "");
      continue;
    }
    if (c === "(") depth += 1;
    if (c === ")") depth -= 1;
    if (depth === 0 && c !== ")" && c !== "?") {
      if (c === ":" || c === "*") throw new Error(`csp: source sem suporte no conversor: ${source}`);
      out += c.replace(/[.+^${}|[\]\\]/g, "\\$&");
    } else out += c;
  }
  if (depth !== 0) throw new Error(`csp: parênteses desbalanceados em ${source}`);
  return new RegExp(`^${out}$`, "i");
}

/** Cabeçalhos que o vercel.json aplica a um caminho (regras na ordem; a última vence no mesmo nome). */
export function headersFor(config: VercelConfig, path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of config.headers ?? []) {
    if (!sourceToRegExp(rule.source).test(path)) continue;
    for (const h of rule.headers) out[h.key.toLowerCase()] = h.value;
  }
  return out;
}

/** Quantas regras definem a CSP para um caminho: tem de ser exatamente uma, para não depender da ordem. */
export function cspRulesFor(config: VercelConfig, path: string): HeaderRule[] {
  return (config.headers ?? []).filter(
    (rule) => sourceToRegExp(rule.source).test(path) && rule.headers.some((h) => h.key.toLowerCase() === "content-security-policy"),
  );
}

export type Csp = Map<string, string[]>;

export function parseCsp(value: string): Csp {
  const csp: Csp = new Map();
  for (const part of value.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) csp.set(name.toLowerCase(), sources);
  }
  return csp;
}

/** Fonte efetiva de uma diretiva, com o fallback do CSP Level 3 (script-src-elem → script-src → default-src). */
export function directive(csp: Csp, name: string): string[] {
  const chain: Record<string, string[]> = {
    "script-src": ["script-src", "default-src"],
    "style-src": ["style-src", "default-src"],
    "connect-src": ["connect-src", "default-src"],
    "frame-src": ["frame-src", "child-src", "default-src"],
    "img-src": ["img-src", "default-src"],
  };
  for (const n of chain[name] ?? [name]) {
    const v = csp.get(n);
    if (v) return v;
  }
  return [];
}

export const sha256 = (text: string): string => `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;

const EXECUTABLE = /^(|text\/javascript|application\/javascript|module)$/i;

/** Scripts e estilos inline de um HTML, com o hash de cada um; atributos style contados à parte. */
export function inlineContent(source: string): { scripts: string[]; styles: string[]; styleAttributes: number } {
  const html = source.replace(/\r\n?/g, "\n");
  const scripts: string[] = [];
  const styles: string[] = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = m[1] ?? "";
    if (/\ssrc\s*=/i.test(attrs)) continue;
    const type = /\stype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1] ?? "";
    if (!EXECUTABLE.test(type)) continue;
    scripts.push(sha256(m[2] ?? ""));
  }
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) styles.push(sha256(m[1] ?? ""));
  const withoutScripts = html.replace(/<script\b[\s\S]*?<\/script>/gi, "").replace(/<style\b[\s\S]*?<\/style>/gi, "");
  const styleAttributes = [...withoutScripts.matchAll(/<[a-z][^>]*\sstyle\s*=/gi)].length;
  return { scripts, styles, styleAttributes };
}

/** O que a CSP do caminho não cobre no HTML (vazio = tudo certo). */
export function uncoveredInline(cspValue: string, html: string): string[] {
  const csp = parseCsp(cspValue);
  const { scripts, styles, styleAttributes } = inlineContent(html);
  const problems: string[] = [];
  const scriptSrc = directive(csp, "script-src");
  const scriptInline = scriptSrc.includes("'unsafe-inline'") && !scriptSrc.some((s) => s.startsWith("'sha") || s.startsWith("'nonce"));
  if (!scriptInline) for (const h of scripts) if (!scriptSrc.includes(h)) problems.push(`script-src sem ${h}`);
  const styleSrc = directive(csp, "style-src");
  const styleInline = styleSrc.includes("'unsafe-inline'") && !styleSrc.some((s) => s.startsWith("'sha") || s.startsWith("'nonce"));
  if (!styleInline) {
    for (const h of styles) if (!styleSrc.includes(h)) problems.push(`style-src sem ${h}`);
    if (styleAttributes > 0) problems.push(`${styleAttributes} atributo(s) style exigem 'unsafe-inline' em style-src`);
  }
  return problems;
}

/** Caminho público de um HTML do dist/ ("projetos/coverlist/index.html" → "/projetos/coverlist/"). */
export function urlPathOf(relativeFile: string): string {
  const file = relativeFile.replace(/\\/g, "/");
  if (file === "index.html") return "/";
  return "/" + file.replace(/(^|\/)index\.html$/, "$1");
}

function htmlFiles(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return htmlFiles(path, base);
    return name.endsWith(".html") ? [relative(base, path)] : [];
  });
}

/** Confere cada HTML do dist/: uma única CSP por caminho, cobrindo os scripts e estilos inline dele. */
export function checkDist(dist: string, config: VercelConfig = readVercelConfig()): string[] {
  const problems: string[] = [];
  for (const file of htmlFiles(dist)) {
    const path = urlPathOf(file);
    const rules = cspRulesFor(config, path);
    if (rules.length !== 1) {
      problems.push(`${path}: ${rules.length} regras de CSP (precisa ser 1)`);
      continue;
    }
    const value = rules[0]!.headers.find((h) => h.key.toLowerCase() === "content-security-policy")!.value;
    for (const p of uncoveredInline(value, readFileSync(join(dist, file), "utf8"))) problems.push(`${path}: ${p}`);
  }
  return problems;
}
