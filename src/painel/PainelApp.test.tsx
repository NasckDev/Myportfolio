import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Summary } from "./api";
import { apiQuery, pageQuery, readFilters } from "./filters";
import PainelApp from "./PainelApp";

const VISIT = "22222222-2222-4222-8222-222222222222";
const RANGE = "/painel?periodo=livre&de=2026-11-26&ate=2026-12-02";

const summary: Summary = {
  kpis: [{ visits: 12, visitors: 9, avg_seconds: 135 }],
  returning: [{ returning: 2 }],
  daily: [
    { day: "2026-12-01", site: "portfolio", visits: 7 },
    { day: "2026-12-02", site: "portfolio", visits: 4 },
    { day: "2026-12-02", site: "garrafao", visits: 1 },
  ],
  countries: [{ value: "BR", visits: 11 }],
  cities: [{ value: "São Paulo", region: "SP", country: "BR", visits: 6 }],
  origins: [{ value: "linkedin.com", visits: 5 }],
  tags: [{ value: "recrutadora-acme", label: "Recrutadora Acme", visits: 1 }],
  devices: [{ value: "Celular", visits: 8 }],
  pages: [{ site: "portfolio", path: "/projetos", views: 9, avg_seconds: 50 }],
  events: [{ site: "garrafao", name: "abriu_portfolio", times: 3, visitors: 2 }],
  visits: [
    {
      id: VISIT,
      site: "portfolio",
      started_at: "2026-12-02T17:31:00Z",
      engaged_seconds: 360,
      country: "BR",
      region: "SP",
      city: "São Paulo",
      referrer_host: "linkedin.com",
      utm_source: null,
      utm_medium: null,
      utm_campaign: null,
      tag: "recrutadora-acme",
      tag_label: "<img src=x onerror=alert(1)>",
      device: "Celular",
      os: "iOS",
      browser: "Safari",
      entry_path: "/",
      earlier_visits: 0,
      paths: ["/", "/projetos"],
    },
  ],
  options: [{ field: "pais", value: "BR", visits: 11 }],
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function mockApi(loggedIn: boolean, meStatus = 200) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      calls.push(input);
      if (input.startsWith("/api/painel/me")) return loggedIn ? json({ ok: true, login: "NasckDev" }) : json({ ok: false }, meStatus);
      if (input.includes("vista=resumo")) return json({ ok: true, ...summary });
      if (input.includes("vista=etiquetas")) return json({ ok: true, tags: [] });
      if (input.includes("vista=contas"))
        return json({
          ok: true,
          available: true,
          totals: [{ total: 2, google: 1, passkey: 0, anonymous: 1, new_in_period: 2, active_7d: 2 }],
          kinds: [{ value: "google", visits: 1 }, { value: "anonymous", visits: 1 }],
          accounts: [
            { id: "a1", display: "MaoQuente#0042", account_kind: "google", google_name: "<b>Ana</b>", google_picture: "https://lh3.googleusercontent.com/a/foto", created_at: "2026-12-02T10:00:00Z", last_seen_at: "2026-12-02T12:00:00Z", last_device: "iPhone", last_login_method: "google", challenges_played: 3, challenges_solved: 2, groups: 1 },
            { id: "a2", display: "TocoSeco#1234", account_kind: "anonymous", google_name: null, google_picture: "https://evil.example/x.png", created_at: "2026-12-02T11:00:00Z", last_seen_at: null, last_device: null, last_login_method: null, challenges_played: 0, challenges_solved: 0, groups: 0 },
          ],
        });
      if (input.includes("vista=visita"))
        return json({ ok: true, visit: summary.visits[0], pages: [{ path: "/projetos", at: "2026-12-02T17:33:00Z", engaged_seconds: 120 }], events: [], others: [] });
      return json({ ok: false }, 404);
    }),
  );
  return calls;
}

beforeEach(() => window.history.replaceState(null, "", RANGE));
afterEach(() => vi.unstubAllGlobals());

describe("painel", () => {
  it("sem sessão mostra só o botão de entrar com GitHub e o motivo do erro", async () => {
    window.history.replaceState(null, "", "/painel?erro=acesso");
    const calls = mockApi(false);
    render(<PainelApp />);
    expect(await screen.findByRole("link", { name: "Entrar com GitHub" })).toHaveAttribute("href", "/api/painel/login");
    expect(screen.getByRole("alert")).toHaveTextContent("não tem acesso");
    expect(calls.some((url) => url.includes("/dados"))).toBe(false);
  });

  it("deslogado (200 com ok false) e resposta antiga com 401 levam à tela de login", async () => {
    for (const status of [200, 401]) {
      const calls = mockApi(false, status);
      const { unmount } = render(<PainelApp />);
      expect(await screen.findByRole("link", { name: "Entrar com GitHub" })).toBeInTheDocument();
      expect(calls.some((url) => url.includes("/dados"))).toBe(false);
      unmount();
    }
  });

  it("logado mostra os números, o gráfico e as visitas, com texto de fora sempre como texto", async () => {
    mockApi(true);
    render(<PainelApp />);
    expect(await screen.findByRole("heading", { level: 1, name: "Painel de visitas" })).toBeInTheDocument();
    const kpis = await screen.findByRole("region", { name: "Números do período" });
    expect(await within(kpis).findByText("12")).toBeInTheDocument();
    expect(within(kpis).getByText("2 min")).toBeInTheDocument();
    expect(within(kpis).getByText("3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^02\/12: 5 visitas \(Portfólio 4, Garrafão 1\)/ })).toBeInTheDocument();
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(screen.getByText("/ → /projetos")).toBeInTheDocument();
  });

  it("filtro tocado no ranking vai para a URL e para a consulta", async () => {
    const calls = mockApi(true);
    const user = userEvent.setup();
    render(<PainelApp />);
    const origins = await screen.findByRole("region", { name: "De onde vieram" });
    await user.click(within(origins).getByRole("button", { name: /linkedin\.com/ }));
    expect(window.location.search).toContain("origem=linkedin.com");
    await vi.waitFor(() => expect(calls.some((url) => url.includes("vista=resumo") && url.includes("origem=linkedin.com"))).toBe(true));
  });

  it("abrir uma visita carrega a linha do tempo", async () => {
    mockApi(true);
    const user = userEvent.setup();
    render(<PainelApp />);
    const open = await screen.findByRole("button", { expanded: false, name: /\d{2}\/12/ });
    await user.click(open);
    expect(await screen.findByText("primeira visita", { exact: false })).toBeInTheDocument();
    expect(open).toHaveAttribute("aria-expanded", "true");
  });
});

describe("contas do Garrafão no painel", () => {
  it("mostra nome do Google como texto e só foto de googleusercontent", async () => {
    mockApi(true);
    render(<PainelApp />);
    const section = await screen.findByRole("region", { name: "Garrafão: contas" });
    expect(await within(section).findByText("<b>Ana</b>")).toBeInTheDocument();
    expect(within(section).getByText("MaoQuente#0042")).toBeInTheDocument();
    expect(within(section).getByText("TocoSeco#1234")).toBeInTheDocument();
    const imgs = section.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0]).toHaveAttribute("src", "https://lh3.googleusercontent.com/a/foto");
    expect(section.querySelector("b")).toBeNull();
  });
});

describe("filtros do painel", () => {
  it("período padrão de 7 dias, intervalo livre e campos na URL", () => {
    const now = new Date("2026-12-02T15:00:00Z");
    const base = readFilters("", now);
    expect([base.period, base.from, base.to]).toEqual(["7d", "2026-11-26", "2026-12-02"]);
    const free = readFilters("?periodo=livre&de=2026-10-01&ate=2026-10-31&pais=BR", now);
    expect(apiQuery(free)).toBe("de=2026-10-01&ate=2026-10-31&pais=BR");
    expect(pageQuery(free)).toBe("periodo=livre&de=2026-10-01&ate=2026-10-31&pais=BR");
    expect(readFilters("?periodo=xyz", now).period).toBe("7d");
  });
});
