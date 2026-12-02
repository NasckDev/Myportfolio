import { readStorage, writeStorage } from "./storage";

/** Marca, na sessão, quando a página foi recarregada sozinha depois de um chunk que não carregou. */
export const RELOAD_MARK = "nasck-chunk-reload";
/** Dentro deste intervalo, um novo erro de chunk mostra a tela de erro em vez de recarregar de novo. */
export const RELOAD_WINDOW_MS = 60_000;

const CHUNK_ERROR = /Failed to fetch dynamically imported module|ChunkLoadError|Importing a module script failed|error loading dynamically imported module|Loading chunk [\w-]+ failed/i;

export function isChunkError(error: unknown): boolean {
  if (!error) return false;
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : String(error);
  return name === "ChunkLoadError" || CHUNK_ERROR.test(message);
}

export const isOffline = (): boolean => typeof navigator !== "undefined" && navigator.onLine === false;

/**
 * Chunk que não carregou costuma ser deploy novo (o HTML antigo aponta para arquivos que não existem mais):
 * recarregar resolve. Vale uma vez por janela; offline, recarregar só trocaria a página pela do navegador.
 */
export function canReloadForChunk(error: unknown, now = Date.now()): boolean {
  if (!isChunkError(error) || isOffline()) return false;
  const last = Number(readStorage(RELOAD_MARK, "session"));
  return !(Number.isFinite(last) && last > 0 && now - last < RELOAD_WINDOW_MS);
}

/** Grava a marca e recarrega. Sem sessionStorage não recarrega (evita laço) e devolve false. */
export function markAndReload(reload: () => void = () => window.location.reload(), now = Date.now()): boolean {
  writeStorage(RELOAD_MARK, String(now), "session");
  if (readStorage(RELOAD_MARK, "session") !== String(now)) return false;
  reload();
  return true;
}
