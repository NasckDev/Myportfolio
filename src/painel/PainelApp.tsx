import { useCallback, useEffect, useState } from "react";
import { Logo } from "../components/Icon";
import { fetchMe, logout } from "./api";
import { Dashboard } from "./Dashboard";

const ERRORS: Record<string, string> = {
  config: "O login ainda não está configurado na Vercel.",
  estado: "O login expirou ou foi aberto em outra aba. Tente de novo.",
  github: "O GitHub não respondeu. Tente de novo.",
  acesso: "Essa conta do GitHub não tem acesso a este painel.",
};

type Auth = { status: "checking" } | { status: "out" } | { status: "in"; login: string };

const BARS = [38, 52, 44, 61, 35, 70, 58, 47, 66, 82, 54, 73, 49, 64, 88, 57, 69, 46, 77, 92, 63, 71, 55, 84, 68, 96, 74, 86];

function GitHubMark() {
  return (
    <svg className="pn-gh-mark" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
    </svg>
  );
}

function Login() {
  const reason = new URLSearchParams(window.location.search).get("erro");
  const message = reason ? ERRORS[reason] : null;
  const [leaving, setLeaving] = useState(false);
  return (
    <main className="pn-login" id="conteudo">
      <div className="pn-login-card">
        <div className="pn-login-art" aria-hidden="true">
          <Logo className="logo pn-login-logo" />
          <div className="pn-login-bars">
            {BARS.map((height, index) => (
              <span key={index} style={{ height: `${height}%`, animationDelay: `${index * 28}ms` }} />
            ))}
          </div>
        </div>
        <div className="pn-login-body">
          <h1 className="pn-login-title">Painel de visitas</h1>
          <p className="pn-login-lead">Quem passou pelo portfólio e pelos apps, de onde veio, o que viu e quanto tempo ficou.</p>
          {message && (
            <p className="pn-alert" role="alert">
              {message}
            </p>
          )}
          <a className="pn-gh" href="/api/painel/login" aria-busy={leaving} onClick={() => setLeaving(true)}>
            <GitHubMark />
            {leaving ? "Abrindo o GitHub…" : "Entrar com GitHub"}
          </a>
          <p className="pn-login-note">Só a conta NasckDev entra. A sessão dura 7 dias neste aparelho.</p>
        </div>
        <a className="pn-back" href="/">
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
