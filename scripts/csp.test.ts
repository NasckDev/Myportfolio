// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formSubmitUrl } from "../src/lib/contact.ts";
import { cspRulesFor, directive, headersFor, inlineContent, parseCsp, readVercelConfig, ROOT, sha256, sourceToRegExp, uncoveredInline } from "./csp.ts";
import { SNAPSHOT_CSS } from "./seo.ts";

const config = readVercelConfig();
const SITE = "https://nasck.vercel.app";
const DEMOS = ["coverlist", "fiscotrack", "garrafao", "insighthub", "nasck-ui", "opsflow"] as const;
const MAIN_PATHS = ["/", "/projetos", "/projetos/", "/projeto/juntos", "/contato", "/nao-existe", "/404.html", "/projetos/outra-coisa/", "/a.js", "/assets/main.js"];
const cspOf = (path: string) => parseCsp(headersFor(config, path)["content-security-policy"] ?? "");

describe("CSP no vercel.json", () => {
  it("é aplicada (não report-only) e cada caminho recebe exatamente uma", () => {
    const samples = [
      ...MAIN_PATHS,
      "/painel",
      "/painel/",
      "/api/visits",
      "/api/painel/dados",
      "/vespera/",
      "/web-design/bluebird/index.html",
      ...DEMOS.flatMap((d) => [`/projetos/${d}`, `/projetos/${d}/`, `/projetos/${d}/assets/x.js`]),
    ];
    for (const path of samples) expect(cspRulesFor(config, path).length, path).toBe(1);
    const keys = (config.headers ?? []).flatMap((r) => r.headers.map((h) => h.key.toLowerCase()));
    expect(keys).not.toContain("content-security-policy-report-only");
  });

  it("site principal: script só do próprio site e o hash do script de tema do index.html", () => {
    const theme = inlineContent(readFileSync(join(ROOT, "index.html"), "utf8")).scripts;
    expect(theme).toHaveLength(1);
    for (const path of MAIN_PATHS) {
      const csp = cspOf(path);
      expect(directive(csp, "script-src"), path).toEqual(["'self'", theme[0]]);
      expect(directive(csp, "style-src"), path).toEqual(["'self'", sha256(SNAPSHOT_CSS)]);
      expect(csp.get("default-src")).toEqual(["'self'"]);
      expect(csp.get("object-src")).toEqual(["'none'"]);
      expect(csp.get("base-uri")).toEqual(["'self'"]);
      expect(csp.get("frame-ancestors")).toEqual(["'self'"]);
      expect(csp.get("font-src")).toEqual(["'self'", "data:"]);
      expect(csp.get("img-src")).toEqual(["'self'", "data:"]);
    }
  });

  it("site principal: contato pelo FormSubmit e coleta de visitas liberados, nada além", () => {
    const formsubmit = new URL(formSubmitUrl("x@y.z")).origin;
    const csp = cspOf("/contato");
    expect(csp.get("connect-src")).toEqual(["'self'", formsubmit, `${SITE}/api/a/collect`]);
    expect(csp.get("form-action")).toEqual(["'self'", formsubmit]);
  });

  it("o retrato em texto do pré-render e o script de tema batem com a CSP", () => {
    const template = readFileSync(join(ROOT, "index.html"), "utf8").replace('<div id="root"></div>', `<div id="root"></div><style>${SNAPSHOT_CSS}</style>`);
    expect(uncoveredInline(headersFor(config, "/")["content-security-policy"]!, template)).toEqual([]);
    expect(uncoveredInline(headersFor(config, "/")["content-security-policy"]!, `${template}<script>alert(1)</script>`)).toHaveLength(1);
  });

  it("painel: sem script inline, sem ser emoldurado e isolado de quem o abre", () => {
    for (const path of ["/painel", "/painel/"]) {
      const headers = headersFor(config, path);
      const csp = parseCsp(headers["content-security-policy"] ?? "");
      expect(directive(csp, "script-src")).toEqual(["'self'"]);
      expect(directive(csp, "style-src")).toEqual(["'self'"]);
      expect(csp.get("connect-src")).toEqual(["'self'"]);
      expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
      expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
      expect(headers["x-robots-tag"]).toBe("noindex, nofollow");
    }
    expect(headersFor(config, "/api/painel/dados")["cross-origin-opener-policy"]).toBe("same-origin");
  });

  it("API: respostas JSON não carregam nada nem podem ser emolduradas", () => {
    const csp = cspOf("/api/painel/dados");
    expect(csp.get("default-src")).toEqual(["'none'"]);
    expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
  });

  it.each(DEMOS)("demo %s: connect-src limitado por caminho, sem o painel, sem 'self' nem curinga", (demo) => {
    const csp = cspOf(`/projetos/${demo}/`);
    const connect = csp.get("connect-src") ?? [];
    expect(connect).toContain(`${SITE}/projetos/${demo}/`);
    for (const source of connect) {
      expect(source.startsWith(`${SITE}/`), source).toBe(true);
      expect(source).not.toMatch(/\*|\/api\/painel|\/api\/?$/);
    }
    expect(connect).not.toContain("'self'");
    expect(directive(csp, "frame-src")).toEqual(demo === "nasck-ui" ? [`${SITE}/projetos/nasck-ui/`] : ["'none'"]);
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.get("base-uri")).toEqual(["'self'"]);
    expect(directive(csp, "script-src")).not.toContain("'unsafe-inline'");
  });

  it("demos chamam só a própria API", () => {
    expect(cspOf("/projetos/garrafao/").get("connect-src")).toEqual([`${SITE}/projetos/garrafao/`, `${SITE}/api/nba`, `${SITE}/api/a/collect`]);
    expect(cspOf("/projetos/coverlist/").get("connect-src")).toEqual([`${SITE}/projetos/coverlist/`, `${SITE}/api/coverlist`]);
  });

  it("sites estáticos (Véspera, web design) também não alcançam a API", () => {
    for (const path of ["/vespera/", "/web-design/bluebird/index.html"]) {
      const connect = cspOf(path).get("connect-src") ?? [];
      expect(connect.some((s) => s === "'self'" || s.includes("/api/") || s === "*"), path).toBe(false);
    }
  });

  it("o conversor de source segue a sintaxe usada no vercel.json", () => {
    expect(sourceToRegExp("/painel(.*)").test("/painel/x")).toBe(true);
    expect(sourceToRegExp("/api/(.*)").test("/apix")).toBe(false);
    expect(sourceToRegExp("/a.b").test("/aXb")).toBe(false);
    expect(() => sourceToRegExp("/blog/:slug")).toThrow();
  });
});
