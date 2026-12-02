import { Logo } from "../components/Icon";
import { useOffline } from "../hooks/useOffline";

const reloadPage = () => window.location.reload();

/** Falha de render ou de chunk no painel: mesmo cartão da tela de login. */
export function PainelError() {
  const offline = useOffline();
  return (
    <main className="pn-login" id="conteudo">
      <div className="pn-login-card">
        <div className="pn-login-art" aria-hidden="true">
          <Logo className="logo pn-login-logo" />
        </div>
        <div className="pn-login-body">
          <h1 className="pn-login-title">{offline ? "Sem conexão" : "Não deu para abrir esta página"}</h1>
          <p className="pn-login-lead">
            {offline
              ? "Este aparelho está sem internet. Confira a conexão e tente de novo."
              : "Pode ter sido uma atualização do painel ou uma falha de rede. Recarregue a página; se continuar, volte ao início."}
          </p>
          <button type="button" className="pn-gh" onClick={reloadPage}>
            {offline ? "Tentar de novo" : "Recarregar"}
          </button>
        </div>
        {offline ? null : (
          <a className="pn-back" href="/">
            Ir para o início
          </a>
        )}
      </div>
    </main>
  );
}
