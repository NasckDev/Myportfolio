import { Icon } from "@/components/Icon";
import { useOffline } from "@/hooks/useOffline";
import { withBase } from "@/router/router";

const reloadPage = () => window.location.reload();

/** Tela de erro no visual da 404: dentro da casca (página que falhou) ou sozinha (a casca inteira falhou). */
export function PageError({ standalone = false }: { standalone?: boolean }) {
  const offline = useOffline();
  const content = (
    <div className="stack">
      <div className="sheet nf">
        <div className="view-head">
          <p className="chap-k">
            <b>{offline ? "Offline" : "Erro"}</b>
            {offline ? "Sem internet" : "Falha ao carregar"}
          </p>
          <h1 className="display">{offline ? "Sem conexão" : "Não deu para abrir esta página"}</h1>
          <p className="lead muted">
            {offline
              ? "Este aparelho está sem internet. Confira a conexão e tente de novo."
              : "Pode ter sido uma atualização do site ou uma falha de rede. Recarregue a página; se continuar, volte ao início."}
          </p>
          <div className="links">
            <button type="button" className="btn btn-ink" onClick={reloadPage}>
              {offline ? "Tentar de novo" : "Recarregar"}
            </button>
            {offline ? null : (
              <a className="btn btn-line" href={withBase("/")}>
                Ir para o início
                <span className="ar">
                  <Icon name="arrow" />
                </span>
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
  if (!standalone) return content;
  return (
    <main id="conteudo" className="wrap" tabIndex={-1}>
      {content}
    </main>
  );
}
