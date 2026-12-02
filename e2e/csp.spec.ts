import { expect, test, type Page } from "@playwright/test";
import { prepare, ROUTES, scrollThrough } from "./helpers";

/** Páginas servidas com CSP própria: as demos, os sites estáticos e as telas de entrada dos Storybooks. */
const STATIC_PAGES = [
  "/projetos/coverlist/",
  "/projetos/fiscotrack/",
  "/projetos/garrafao/",
  "/projetos/insighthub/",
  "/projetos/nasck-ui/",
  "/projetos/nasck-ui/react/",
  "/projetos/nasck-ui/angular/",
  "/projetos/nasck-ui/react/iframe.html?id=componentes-appalert--padrao&viewMode=story",
  "/projetos/nasck-ui/angular/iframe.html?id=componentes-appalert--padrao&viewMode=story",
  "/projetos/nasck-ui/angular/iframe.html?id=vis%C3%A3o-geral-introdu%C3%A7%C3%A3o--docs&viewMode=docs",
  "/projetos/opsflow/",
  "/vespera/",
  "/web-design/bluebird/index.html",
  "/web-design/traco-construtora/index.html",
] as const;

/** Mensagens que o Chrome escreve no console quando a CSP bloqueia algo (na página ou em iframes). */
function collectCspViolations(page: Page): string[] {
  const violations: string[] = [];
  page.on("console", (m) => {
    const text = m.text().replace(/data:[^'"]{40,}/g, "data:…");
    if (!/Content Security Policy|Refused to (load|execute|apply|connect|frame|create)/i.test(text)) return;
    const hash = /'sha256-[^']+'\)/.exec(text)?.[0] ?? "";
    const short = `${text.slice(0, 90)} … ${text.match(/directive:? "?'?([a-z-]+)/i)?.[1] ?? ""} ${hash} ${m.location().url}`;
    if (!violations.includes(short)) violations.push(short);
  });
  return violations;
}

/**
 * Com CSP_LIVE_API=https://nasck.vercel.app, as chamadas de /api das demos vão para a API publicada
 * (dados reais exercitam imagens e áudio de fora); sem ela, o servidor local responde 404 em JSON.
 */
async function liveApi(page: Page) {
  const live = process.env.CSP_LIVE_API;
  if (!live) return;
  await page.route(/\/api\/(nba|coverlist)\b/, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: live + url.pathname + url.search });
    await route.fulfill({ response });
  });
}

test.describe("CSP aplicada", () => {
  for (const route of [...ROUTES, "/painel"]) {
    test(`${route}: cabeçalho presente e nenhuma violação no console`, async ({ page, context }) => {
      await prepare(context);
      const violations = collectCspViolations(page);
      const res = await page.goto(route);
      expect(res?.headers()["content-security-policy"], "CSP aplicada (não report-only)").toContain("default-src 'self'");
      await expect(page.locator("main h1").first()).toBeVisible();
      await scrollThrough(page);
      await page.waitForTimeout(300);
      expect(violations).toEqual([]);
    });
  }

  for (const path of STATIC_PAGES) {
    test(`${path}: CSP própria, sem acesso ao painel e sem violações`, async ({ page }) => {
      test.slow();
      await liveApi(page);
      const violations = collectCspViolations(page);
      const res = await page.goto(path, { waitUntil: "load" });
      const csp = res?.headers()["content-security-policy"] ?? "";
      const connect = /connect-src ([^;]+)/.exec(csp)?.[1] ?? "";
      expect(connect, "connect-src limitado por caminho").not.toMatch(/'self'|\/api\/painel|\*/);
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
      await scrollThrough(page);
      await page.waitForTimeout(800);
      expect(violations).toEqual([]);
    });
  }

  test("demo não consegue ler o painel nem pela API, nem por iframe", async ({ page }) => {
    const violations = collectCspViolations(page);
    await page.goto("/projetos/garrafao/");
    const result = await page.evaluate(async () => {
      const outcome: string[] = [];
      try {
        await fetch("/api/painel/dados?vista=resumo", { credentials: "include" });
        outcome.push("fetch passou");
      } catch {
        outcome.push("fetch bloqueado");
      }
      const frame = document.createElement("iframe");
      frame.src = "/painel";
      document.body.append(frame);
      await new Promise((r) => setTimeout(r, 1500));
      try {
        outcome.push(frame.contentDocument?.querySelector("h1") ? "iframe lido" : "iframe vazio");
      } catch {
        outcome.push("iframe bloqueado");
      }
      return outcome;
    });
    expect(result[0]).toBe("fetch bloqueado");
    expect(result[1]).not.toBe("iframe lido");
    expect(violations.some((v) => /connect-src/.test(v))).toBe(true);
  });
});
