import { Component, type ErrorInfo, type ReactNode } from "react";
import { canReloadForChunk, markAndReload } from "@/lib/recovery";

interface Props {
  children: ReactNode;
  fallback: ReactNode;
  /** Como recarregar a página (padrão: window.location.reload). */
  reload?: () => void;
  /** false para partes acessórias (ex.: analytics): o erro só esconde a parte, sem recarregar a página. */
  reloadOnChunkError?: boolean;
}

interface State {
  failed: boolean;
  /** Erro de chunk que ainda pode ser resolvido recarregando a página. */
  chunk: boolean;
  reloadFailed: boolean;
}

/** Erro de render ou de chunk lazy: em vez de deixar o #root vazio, recarrega uma vez ou mostra o fallback. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, chunk: false, reloadFailed: false };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { failed: true, chunk: canReloadForChunk(error) };
  }

  private willReload(): boolean {
    return this.state.chunk && !this.state.reloadFailed && this.props.reloadOnChunkError !== false;
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    if (this.willReload()) {
      if (!markAndReload(this.props.reload)) this.setState({ reloadFailed: true });
      return;
    }
    console.error("[ErrorBoundary]", error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.willReload()) return <div className="page-loading" aria-busy="true" />;
    return this.props.fallback;
  }
}
