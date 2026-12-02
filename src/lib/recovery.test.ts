import { afterEach, describe, expect, it, vi } from "vitest";
import { canReloadForChunk, isChunkError, markAndReload, RELOAD_MARK, RELOAD_WINDOW_MS } from "./recovery";

const chunk = new TypeError("Failed to fetch dynamically imported module: https://nasck.vercel.app/assets/HomePage-abc.js");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("recuperação de chunk", () => {
  it("reconhece as mensagens de import dinâmico dos navegadores", () => {
    expect(isChunkError(chunk)).toBe(true);
    expect(isChunkError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkError(Object.assign(new Error("Loading chunk 12 failed."), { name: "ChunkLoadError" }))).toBe(true);
    expect(isChunkError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isChunkError(null)).toBe(false);
  });

  it("recarrega uma vez e grava a marca na sessão", () => {
    const reload = vi.fn();
    expect(canReloadForChunk(chunk, 1_000_000)).toBe(true);
    expect(markAndReload(reload, 1_000_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(RELOAD_MARK)).toBe("1000000");
  });

  it("não recarrega de novo dentro da janela, mas volta a poder depois dela", () => {
    sessionStorage.setItem(RELOAD_MARK, "1000000");
    expect(canReloadForChunk(chunk, 1_000_000 + 5_000)).toBe(false);
    expect(canReloadForChunk(chunk, 1_000_000 + RELOAD_WINDOW_MS + 1)).toBe(true);
  });

  it("não recarrega erro comum nem sem conexão", () => {
    expect(canReloadForChunk(new Error("render quebrou"))).toBe(false);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(canReloadForChunk(chunk)).toBe(false);
  });

  it("sem sessionStorage não recarrega, para não entrar em laço", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    const reload = vi.fn();
    expect(markAndReload(reload, 2_000_000)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
