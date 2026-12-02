import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it } from "vitest";

const CODE = readFileSync(resolve(__dirname, "../../public/a.js"), "utf8");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MINUTE = 60_000;

interface Sent {
  url: string;
  body: Record<string, unknown>;
}

const opened: { close(): void }[] = [];

/** Cada teste roda o script numa janela jsdom própria: nada vaza para os outros testes (isolate: false). */
function boot(url = "https://nasck.vercel.app/?de=recrutadora-acme&utm_source=linkedin", referrer = "https://www.linkedin.com/") {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url, ...(referrer ? { referrer } : {}), runScripts: "outside-only", pretendToBeVisual: true });
  const win = dom.window;
  opened.push(win);
  let now = 1_700_000_000_000;
  let visibility: "visible" | "hidden" = "visible";
  const sent: Sent[] = [];
  win.eval("Date.now = function () { return window.__now; };");
  const setNow = (value: number) => {
    now = value;
    (win as unknown as { __now: number }).__now = now;
  };
  setNow(now);
  Object.defineProperty(win.document, "visibilityState", { configurable: true, get: () => visibility });
  (win as unknown as { Blob: unknown }).Blob = class {
    data: string;
    constructor(parts: string[]) {
      this.data = parts.join("");
    }
  };
  Object.defineProperty(win.navigator, "sendBeacon", {
    configurable: true,
    value: (target: string, blob: { data: string }) => {
      sent.push({ url: target, body: JSON.parse(blob.data) as Record<string, unknown> });
      return true;
    },
  });
  return {
    win,
    sent,
    run: () => win.eval(CODE),
    advance: (ms: number) => setNow(now + ms),
    hide: () => {
      visibility = "hidden";
      win.document.dispatchEvent(new win.Event("visibilitychange"));
    },
    show: () => {
      visibility = "visible";
      win.document.dispatchEvent(new win.Event("visibilitychange"));
    },
    tick: () => new Promise((done) => win.setTimeout(done, 5)),
  };
}

afterEach(() => {
  while (opened.length) opened.pop()!.close();
});

describe("nasck-analytics (public/a.js)", () => {
  it("manda a visita da entrada com origem, utm e etiqueta, e guarda só ids aleatórios", () => {
    const t = boot();
    t.run();
    expect(t.sent).toHaveLength(1);
    const [first] = t.sent;
    expect(first!.url).toBe("https://nasck.vercel.app/api/a/collect");
    expect(first!.body).toMatchObject({ t: "pv", site: "portfolio", p: "/", r: "https://www.linkedin.com/", de: "recrutadora-acme", u: { source: "linkedin" } });
    expect(first!.body.v).toMatch(UUID);
    expect(first!.body.s).toMatch(UUID);
    expect(first!.body.id).toMatch(UUID);
    expect(t.win.localStorage.getItem("nasck:a:v")).toBe(first!.body.v);
    expect(t.win.localStorage.getItem("nasck:a:de")).toBe("recrutadora-acme");
  });

  it("troca de rota manda o tempo da página anterior e uma nova visita, sem repetir a origem", async () => {
    const t = boot();
    t.run();
    t.advance(7_400);
    t.win.history.pushState(null, "", "/projetos");
    await t.tick();
    expect(t.sent.map((s) => s.body.t)).toEqual(["pv", "ping", "pv"]);
    expect(t.sent[1]!.body).toMatchObject({ t: "ping", id: t.sent[0]!.body.id, e: 7 });
    expect(t.sent[2]!.body).toMatchObject({ t: "pv", p: "/projetos", s: t.sent[0]!.body.s, de: "recrutadora-acme" });
    expect(t.sent[2]!.body).not.toHaveProperty("r");
  });

  it("mesma rota (replaceState de filtro) não conta outra visita", async () => {
    const t = boot();
    t.run();
    t.win.history.replaceState(null, "", "/?filtro=react");
    await t.tick();
    expect(t.sent).toHaveLength(1);
  });

  it("aba escondida manda o tempo visível; tempo escondido não conta", () => {
    const t = boot();
    t.run();
    t.advance(12_000);
    t.hide();
    t.advance(5 * MINUTE);
    t.show();
    t.advance(3_000);
    t.hide();
    const pings = t.sent.filter((s) => s.body.t === "ping").map((s) => s.body.e);
    expect(pings).toEqual([12, 3]);
  });

  it("volta depois de 30 min parado abre outra sessão", () => {
    const t = boot();
    t.run();
    const firstSession = t.sent[0]!.body.s;
    t.hide();
    t.advance(31 * MINUTE);
    t.show();
    const last = t.sent.at(-1)!.body;
    expect(last).toMatchObject({ t: "pv", p: "/" });
    expect(last.s).not.toBe(firstSession);
  });

  it("track manda evento da sessão atual", () => {
    const t = boot();
    t.run();
    (t.win as unknown as { nasck: { track(n: string, d?: object): void } }).nasck.track("abriu_portfolio", { de: "garrafao" });
    expect(t.sent.at(-1)!.body).toMatchObject({ t: "ev", n: "abriu_portfolio", d: { de: "garrafao" }, s: t.sent[0]!.body.s });
  });

  it("evento depois de 30 min parado abre uma visita nova antes, para o evento não se perder", () => {
    const t = boot();
    t.run();
    const firstSession = t.sent[0]!.body.s;
    t.advance(31 * MINUTE);
    (t.win as unknown as { nasck: { track(n: string): void } }).nasck.track("abriu_portfolio");
    const [pv, ev] = t.sent.slice(-2).map((s) => s.body);
    expect(pv).toMatchObject({ t: "pv", p: "/" });
    expect(ev).toMatchObject({ t: "ev", n: "abriu_portfolio", s: pv!.s });
    expect(pv!.s).not.toBe(firstSession);
  });

  it("?nasck-off=1 desliga a medição neste aparelho, e ?nasck-off=0 religa", () => {
    const off = boot("https://nasck.vercel.app/?nasck-off=1");
    off.run();
    expect(off.sent).toHaveLength(0);
    expect(off.win.localStorage.getItem("nasck:a:off")).toBe("1");
    expect(() => (off.win as unknown as { nasck: { track(n: string): void } }).nasck.track("abriu")).not.toThrow();

    const on = boot("https://nasck.vercel.app/?nasck-off=0");
    on.win.localStorage.setItem("nasck:a:off", "1");
    on.run();
    expect(on.sent).toHaveLength(1);
  });

  it("etiqueta fora do formato não é guardada nem enviada", () => {
    const t = boot("https://nasck.vercel.app/?de=%3Cscript%3E", "");
    t.run();
    expect(t.sent[0]!.body).not.toHaveProperty("de");
    expect(t.sent[0]!.body).not.toHaveProperty("r");
    expect(t.win.localStorage.getItem("nasck:a:de")).toBeNull();
  });
});
