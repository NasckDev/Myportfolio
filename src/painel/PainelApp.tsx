import { useCallback, useEffect, useState } from "react";
import { fetchMe, logout } from "./api";
import { Dashboard } from "./Dashboard";

const ERRORS: Record<string, string> = {
  config: "O login ainda não está configurado na Vercel.",
  estado: "O login expirou ou foi aberto em outra aba. Tente de novo.",
  github: "O GitHub não respondeu. Tente de novo.",
  acesso: "Essa conta do GitHub não tem acesso a este painel.",
};

type Auth = { status: "checking" } | { status: "out" } | { status: "in"; login: string };

function Login() {
  const reason = new URLSearchParams(window.location.search).get("erro");
  const message = reason ? ERRORS[reason] : null;
  return (
    <main className="pn-login" id="conteudo">
      <div className="pn-login-card">
        <p className="pn-eyebrow">nasck.vercel.app</p>
        <h1 className="pn-title">Painel de visitas</h1>
        <p className="muted">Área privada. Só a conta do dono no GitHub entra.</p>
        {message && (
          <p className="pn-alert" role="alert">
            {message}
          </p>
        )}
        <a className="btn btn-ink" href="/api/painel/login">
          Entrar com GitHub
        </a>
        <a className="small muted pn-back" href="/">
          Voltar ao portfólio
        </a>
      </div>
    </main>
  );
}

export default function PainelApp() {
  const [auth, setAuth] = useState<Auth>({ status: "checking" });

  useEffect(() => {
    fetchMe().then(
      (login) => setAuth(login === null ? { status: "out" } : { status: "in", login }),
      () => setAuth({ status: "out" }),
    );
  }, []);

  const signOut = useCallback(() => {
    logout().finally(() => {
      window.history.replaceState(null, "", window.location.pathname);
      setAuth({ status: "out" });
    });
  }, []);

  if (auth.status === "checking") return <main className="pn-login" id="conteudo" aria-busy="true" />;
  if (auth.status === "out") return <Login />;
  return <Dashboard login={auth.login} onLogout={signOut} />;
}
