import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RELOAD_MARK } from "@/lib/recovery";
import { PainelError } from "@/painel/PainelError";
import { PageError } from "@/shell/PageError";
import { ErrorBoundary } from "./ErrorBoundary";

function Boom({ error }: { error: Error }): never {
  throw error;
}

const chunk = new TypeError("Failed to fetch dynamically imported module: /assets/ContactPage-x.js");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ErrorBoundary", () => {
  it("erro de render mostra a tela de erro com recarregar e início", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const reload = vi.fn();
    render(
      <ErrorBoundary fallback={<PageError />} reload={reload}>
        <Boom error={new Error("render quebrou")} />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Não deu para abrir esta página" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recarregar" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ir para o início/ })).toHaveAttribute("href", "/");
    expect(reload).not.toHaveBeenCalled();
  });

  it("erro de chunk recarrega a página uma vez, sem mostrar a tela", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const reload = vi.fn();
    render(
      <ErrorBoundary fallback={<PageError />} reload={reload}>
        <Boom error={chunk} />
      </ErrorBoundary>,
    );
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(RELOAD_MARK)).not.toBeNull();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("erro de chunk logo depois de recarregar mostra a tela em vez de recarregar de novo", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    sessionStorage.setItem(RELOAD_MARK, String(Date.now()));
    const reload = vi.fn();
    render(
      <ErrorBoundary fallback={<PageError />} reload={reload}>
        <Boom error={chunk} />
      </ErrorBoundary>,
    );
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1, name: "Não deu para abrir esta página" })).toBeInTheDocument();
  });

  it("sem conexão: diz que está offline e oferece tentar de novo", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const reload = vi.fn();
    render(
      <ErrorBoundary fallback={<PageError standalone />} reload={reload}>
        <Boom error={chunk} />
      </ErrorBoundary>,
    );
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Sem conexão" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  });

  it("parte acessória (analytics) só some, sem recarregar a página", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const reload = vi.fn();
    const { container } = render(
      <ErrorBoundary fallback={null} reload={reload} reloadOnChunkError={false}>
        <Boom error={chunk} />
      </ErrorBoundary>,
    );
    expect(reload).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });

  it("no painel, a mesma recuperação usa o cartão do painel", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <ErrorBoundary fallback={<PainelError />}>
        <Boom error={new Error("dashboard quebrou")} />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Não deu para abrir esta página" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recarregar" })).toBeInTheDocument();
  });
});
