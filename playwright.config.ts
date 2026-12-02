import { defineConfig, devices } from "@playwright/test";

/**
 * E2E contra o build de produção servido por scripts/serve-dist.ts (porta 5183, separada do `vite preview` na 5181), que aplica os cabeçalhos
 * do vercel.json (CSP inclusive), coisa que o `vite preview` não faz.
 * Fora do `npm run verify` de propósito: o build da Vercel não tem navegador.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: [["list"]],
  timeout: 60_000,
  use: {
    baseURL: "http://localhost:5183",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npx tsx scripts/serve-dist.ts 5183",
    url: "http://localhost:5183",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
