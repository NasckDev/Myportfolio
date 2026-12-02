import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { collectErrors, prepare } from "./helpers";

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });

const CONTACT_CHUNK = /\/assets\/ContactPage-[\w-]+\.js$/;
const contactLink = (page: Page) => page.getByRole("navigation", { name: "Páginas", exact: true }).getByRole("link", { name: "Contato" });

test.describe("falha ao carregar uma página", () => {
  test("chunk que não carrega: recarrega uma vez sozinho e depois mostra a tela de erro", async ({ page, context }) => {
    await prepare(context);
    await page.goto("/");
    await expect(page.locator("main h1").first()).toBeVisible();

    let loads = 0;
    page.on("load", () => (loads += 1));
    await page.route(CONTACT_CHUNK, (route) => route.abort("failed"));
    await contactLink(page).click();

    await expect(page.getByRole("heading", { level: 1, name: "Não deu para abrir esta página" })).toBeVisible();
    expect(loads, "um recarregamento automático, não um laço").toBe(1);
    expect(new URL(page.url()).pathname).toBe("/contato");
    expect(await page.evaluate(() => sessionStorage.getItem("nasck-chunk-reload"))).not.toBeNull();
    await expect(page.getByRole("link", { name: /Ir para o início/ })).toHaveAttribute("href", "/");

    await page.unroute(CONTACT_CHUNK);
    await page.getByRole("button", { name: "Recarregar" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Contato" })).toBeVisible();
  });

  test("tela de erro sem violações de acessibilidade sérias", async ({ page, context }) => {
    await prepare(context);
    await context.addInitScript(() => sessionStorage.setItem("nasck-chunk-reload", String(Date.now())));
    await page.route(CONTACT_CHUNK, (route) => route.abort("failed"));
    await page.goto("/contato");
    await expect(page.getByRole("heading", { level: 1, name: "Não deu para abrir esta página" })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });

  test("sem conexão: não recarrega e oferece tentar de novo", async ({ page, context }) => {
    await prepare(context);
    await page.goto("/");
    await expect(page.locator("main h1").first()).toBeVisible();
    let loads = 0;
    page.on("load", () => (loads += 1));

    await context.setOffline(true);
    await contactLink(page).click();
    await expect(page.getByRole("heading", { level: 1, name: "Sem conexão" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Tentar de novo" })).toBeVisible();
    expect(loads).toBe(0);

    await context.setOffline(false);
    await expect(page.getByRole("heading", { level: 1, name: "Não deu para abrir esta página" })).toBeVisible();
    await page.getByRole("button", { name: "Recarregar" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Contato" })).toBeVisible();
  });
});

test.describe("painel deslogado", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`tela de login (tema ${scheme === "light" ? "claro" : "escuro"}) sem violações axe e sem erros no console`, async ({ page, context }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await context.route("**/api/painel/me", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":false}' }));
      const errors = collectErrors(page);
      await page.goto("/painel");
      await expect(page.getByRole("heading", { level: 1, name: "Painel de visitas" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Entrar com GitHub" })).toHaveAttribute("href", "/api/painel/login");
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

});

test.describe("painel sem JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("explica o que fazer em vez de ficar em branco", async ({ page }) => {
    await page.goto("/painel");
    await expect(page.locator(".pn-noscript h1")).toHaveText("Painel de visitas");
    await expect(page.locator(".pn-noscript p").first()).toContainText("precisa de JavaScript");
    await expect(page.locator(".pn-noscript a")).toHaveAttribute("href", "/");
  });
});
