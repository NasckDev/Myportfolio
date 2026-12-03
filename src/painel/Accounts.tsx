import { useEffect, useState } from "react";
import { fetchAccounts, type AccountRow, type AccountsData } from "./api";
import { BarList } from "./BarList";
import { dateTime, num } from "./format";

const KIND_LABELS: Readonly<Record<string, string>> = {
  google: "Google",
  passkey: "Passkey",
  recovery: "Código de recuperação",
  anonymous: "Anônima",
};

const METHOD_LABELS: Readonly<Record<string, string>> = {
  google: "Google",
  passkey: "Passkey",
  recovery: "Código",
  anonymous: "Anônima",
};

const kindLabel = (kind: string | null) => (kind ? (KIND_LABELS[kind] ?? kind) : "–");

/** Só fotos https do Google entram na tela; qualquer outra URL vira a inicial do apelido. */
export function safePicture(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname.endsWith(".googleusercontent.com") ? parsed.href : null;
  } catch {
    return null;
  }
}

function Avatar({ account }: { account: AccountRow }) {
  const picture = safePicture(account.google_picture);
  if (picture) return <img className="pn-avatar" src={picture} alt="" width={32} height={32} referrerPolicy="no-referrer" loading="lazy" />;
  return (
    <span className="pn-avatar pn-avatar-letter" aria-hidden="true">
      {account.display.charAt(0).toUpperCase()}
    </span>
  );
}

type State = { status: "loading" } | { status: "error" } | { status: "ready"; data: AccountsData };

/** Contas do Garrafão: quem criou conta, como entra e o que faz no app. */
export function Accounts({ query, reload }: { query: string; reload: number }) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let alive = true;
    fetchAccounts(query).then(
      (data) => alive && setState({ status: "ready", data }),
      () => alive && setState({ status: "error" }),
    );
    return () => {
      alive = false;
    };
  }, [query, reload]);

  return (
    <section className="pn-card pn-wide" aria-labelledby="pn-accounts-title">
      <h2 className="pn-h" id="pn-accounts-title">
        Garrafão: contas
      </h2>
      {state.status === "loading" && <p className="pn-empty">Carregando…</p>}
      {state.status === "error" && <p className="pn-empty">Não deu para carregar as contas. Tente Atualizar.</p>}
      {state.status === "ready" && !state.data.available && <p className="pn-empty">Nenhuma conta ainda: o Garrafão cria a primeira quando alguém joga ou entra.</p>}
      {state.status === "ready" && state.data.available && <AccountsBody data={state.data} />}
    </section>
  );
}

function AccountsBody({ data }: { data: Extract<AccountsData, { available: true }> }) {
  const totals = data.totals[0];
  return (
    <>
      <div className="pn-kpis pn-kpis-inner" role="group" aria-label="Números das contas">
        {(
          [
            ["Contas", totals?.total],
            ["Novas no período", totals?.new_in_period],
            ["Ativas em 7 dias", totals?.active_7d],
            ["Com Google", totals?.google],
            ["Com passkey", totals?.passkey],
            ["Anônimas", totals?.anonymous],
          ] as const
        ).map(([label, value]) => (
          <div className="pn-kpi" key={label}>
            <span className="pn-kpi-label">{label}</span>
            <strong className="pn-kpi-value">{num(value ?? 0)}</strong>
          </div>
        ))}
      </div>
      <BarList title="Como as contas entram" empty="Sem contas." items={data.kinds.map((row) => ({ key: row.value, label: kindLabel(row.value), value: row.visits }))} />
      {data.accounts.length === 0 ? (
        <p className="pn-empty">Nenhuma conta ainda.</p>
      ) : (
        <div className="pn-scroll">
          <table className="pn-table pn-accounts">
            <thead>
              <tr>
                <th scope="col">Conta</th>
                <th scope="col">Tipo</th>
                <th scope="col">Último acesso</th>
                <th scope="col">Cadastro</th>
                <th scope="col">Aparelho</th>
                <th scope="col">Desafios</th>
                <th scope="col">Grupos</th>
              </tr>
            </thead>
            <tbody>
              {data.accounts.map((account) => (
                <tr key={account.id}>
                  <td>
                    <span className="pn-person">
                      <Avatar account={account} />
                      <span>
                        <span className="pn-person-name">{account.google_name ?? account.display}</span>
                        {account.google_name && <span className="pn-site">{account.display}</span>}
                      </span>
                    </span>
                  </td>
                  <td>
                    {kindLabel(account.account_kind)}
                    {account.last_login_method && <span className="pn-site">entrou por {METHOD_LABELS[account.last_login_method] ?? account.last_login_method}</span>}
                  </td>
                  <td>{account.last_seen_at ? dateTime(account.last_seen_at) : "–"}</td>
                  <td>{dateTime(account.created_at)}</td>
                  <td>{account.last_device ?? "–"}</td>
                  <td>
                    {num(account.challenges_solved)}/{num(account.challenges_played)}
                  </td>
                  <td>{num(account.groups)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
