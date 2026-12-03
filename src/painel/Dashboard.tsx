import { useCallback, useEffect, useState } from "react";
import { Accounts } from "./Accounts";
import { fetchSummary, Unauthorized, type Summary } from "./api";
import { BarList } from "./BarList";
import { DailyChart } from "./DailyChart";
import { apiQuery, pageQuery, readFilters, type Field, type PanelFilters } from "./filters";
import { FiltersBar } from "./FiltersBar";
import { countryName, dayLabel, duration, EVENT_LABELS, num, originName, place, siteName } from "./format";
import { TagLinks } from "./TagLinks";
import { VisitList } from "./VisitList";

type State = { status: "loading" } | { status: "error" } | { status: "ready"; data: Summary };

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="pn-kpi">
      <span className="pn-kpi-label">{label}</span>
      <strong className="pn-kpi-value">{value}</strong>
      {hint && <span className="pn-kpi-hint">{hint}</span>}
    </div>
  );
}

function Events({ data }: { data: Summary }) {
  return (
    <section className="pn-card pn-wide" aria-labelledby="pn-events-title">
      <h2 className="pn-h" id="pn-events-title">
        Eventos dos apps
      </h2>
      {data.events.length === 0 ? (
        <p className="pn-empty">Nenhum evento no período. O Garrafão manda os seus quando estiver no ar com o script.</p>
      ) : (
        <div className="pn-scroll">
          <table className="pn-table">
            <thead>
              <tr>
                <th scope="col">App</th>
                <th scope="col">Evento</th>
                <th scope="col">Vezes</th>
                <th scope="col">Pessoas</th>
              </tr>
            </thead>
            <tbody>
              {data.events.map((event) => (
                <tr key={`${event.site}-${event.name}`}>
                  <td>{siteName(event.site)}</td>
                  <td>{EVENT_LABELS[event.name] ?? event.name}</td>
                  <td>{num(event.times)}</td>
                  <td>{num(event.visitors)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Pages({ data }: { data: Summary }) {
  return (
    <section className="pn-card pn-wide" aria-labelledby="pn-pages-title">
      <h2 className="pn-h" id="pn-pages-title">
        O que viram
      </h2>
      {data.pages.length === 0 ? (
        <p className="pn-empty">Nenhuma página vista no período.</p>
      ) : (
        <div className="pn-scroll">
          <table className="pn-table">
            <thead>
              <tr>
                <th scope="col">Página</th>
                <th scope="col">Site</th>
                <th scope="col">Vistas</th>
                <th scope="col">Tempo médio</th>
              </tr>
            </thead>
            <tbody>
              {data.pages.map((page) => (
                <tr key={`${page.site}-${page.path}`}>
                  <td className="pn-path">{page.path}</td>
                  <td>{siteName(page.site)}</td>
                  <td>{num(page.views)}</td>
                  <td>{duration(page.avg_seconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function Dashboard({ login, onLogout }: { login: string; onLogout: () => void }) {
  const [filters, setFilters] = useState<PanelFilters>(() => readFilters(window.location.search));
  const [state, setState] = useState<State>({ status: "loading" });
  const [reload, setReload] = useState(0);

  const change = (next: PanelFilters) => {
    window.history.replaceState(null, "", `${window.location.pathname}?${pageQuery(next)}`);
    setFilters(next);
  };
  const pick = (field: Field) => (value: string) => change({ ...filters, [field]: value });
  const refresh = useCallback(() => setReload((value) => value + 1), []);

  useEffect(() => {
    let alive = true;
    setState((current) => (current.status === "ready" ? current : { status: "loading" }));
    fetchSummary(apiQuery(filters)).then(
      (data) => alive && setState({ status: "ready", data }),
      (error) => {
        if (!alive) return;
        if (error instanceof Unauthorized) onLogout();
        else setState({ status: "error" });
      },
    );
    return () => {
      alive = false;
    };
  }, [filters, reload, onLogout]);

  const data = state.status === "ready" ? state.data : null;
  const kpis = data?.kpis[0];
  const portfolioClicks = data?.events.filter((event) => event.name === "abriu_portfolio").reduce((sum, event) => sum + event.times, 0) ?? 0;

  return (
    <main className="pn-main" id="conteudo">
      <header className="pn-header">
        <div>
          <p className="pn-eyebrow">nasck.vercel.app</p>
          <h1 className="pn-title">Painel de visitas</h1>
          <p className="small muted">
            {dayLabel(filters.from)} a {dayLabel(filters.to)} · horário de Brasília
          </p>
        </div>
        <div className="pn-user">
          <span className="small muted">{login ? `Entrou como ${login}` : "Sessão ativa"}</span>
          <button type="button" className="btn btn-line" onClick={refresh}>
            Atualizar
          </button>
          <button type="button" className="btn btn-line" onClick={onLogout}>
            Sair
          </button>
        </div>
      </header>

      <FiltersBar filters={filters} options={data?.options ?? []} onChange={change} />

      {state.status === "error" && (
        <p className="pn-alert" role="alert">
          Não deu para carregar os dados. <button type="button" className="pn-link" onClick={refresh}>Tentar de novo</button>
        </p>
      )}

      <div className={`pn-body${state.status === "loading" ? " is-loading" : ""}`} aria-busy={state.status === "loading"}>
        <section className="pn-kpis" aria-label="Números do período">
          <Kpi label="Visitas" value={kpis ? num(kpis.visits) : "–"} />
          <Kpi label="Pessoas" value={kpis ? num(kpis.visitors) : "–"} hint="aparelhos diferentes" />
          <Kpi label="Tempo médio" value={kpis ? duration(kpis.avg_seconds) : "–"} hint="com a aba visível" />
          <Kpi label="Voltaram" value={data ? num(data.returning[0]?.returning ?? 0) : "–"} hint="mais de uma visita" />
          <Kpi label="Apps → portfólio" value={data ? num(portfolioClicks) : "–"} hint="cliques vindos dos apps" />
        </section>

        <section className="pn-card pn-wide" aria-labelledby="pn-daily-title">
          <h2 className="pn-h" id="pn-daily-title">
            Visitas por dia
          </h2>
          {data && <DailyChart rows={data.daily} from={filters.from} to={filters.to} />}
        </section>

        {data && (
          <div className="pn-grid">
            <BarList title="Países" empty="Sem país no período." items={data.countries.map((row) => ({ key: row.value, label: countryName(row.value), value: row.visits }))} onPick={pick("pais")} />
            <BarList
              title="Cidades"
              empty="Sem cidade no período."
              items={data.cities.map((row) => ({ key: `${row.value}|${row.country}`, label: place(row.value, row.region, row.country), value: row.visits }))}
              onPick={(key) => change({ ...filters, cidade: key.split("|")[0] ?? "" })}
            />
            <BarList title="De onde vieram" empty="Sem origem no período." items={data.origins.map((row) => ({ key: row.value, label: originName(row.value), value: row.visits }))} onPick={pick("origem")} />
            <BarList title="Etiquetas" empty="Nenhum link com etiqueta aberto no período." items={data.tags.map((row) => ({ key: row.value, label: row.label ?? row.value, value: row.visits }))} onPick={pick("etiqueta")} />
            <BarList title="Aparelhos" empty="Sem aparelho no período." items={data.devices.map((row) => ({ key: row.value, label: row.value, value: row.visits }))} onPick={pick("aparelho")} />
            <BarList
              title="Sites e apps"
              empty="Sem visitas no período."
              items={Object.entries(
                data.daily.reduce<Record<string, number>>((acc, row) => ({ ...acc, [row.site]: (acc[row.site] ?? 0) + row.visits }), {}),
              )
                .sort((a, b) => b[1] - a[1])
                .map(([site, visits]) => ({ key: site, label: siteName(site), value: visits }))}
              onPick={pick("site")}
            />
          </div>
        )}

        {data && <Pages data={data} />}
        {data && <Events data={data} />}
        <Accounts query={apiQuery(filters)} reload={reload} />

        <section className="pn-card pn-wide" aria-labelledby="pn-visits-title">
          <h2 className="pn-h" id="pn-visits-title">
            Visitas {data && <span className="pn-count">({num(data.visits.length)}{data.visits.length === 200 ? "+, as mais recentes" : ""})</span>}
          </h2>
          {data && <VisitList visits={data.visits} />}
        </section>

        <TagLinks onChange={refresh} />
      </div>
    </main>
  );
}
