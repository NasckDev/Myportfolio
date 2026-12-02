import { Fragment, useState } from "react";
import { fetchVisit, type Visit, type VisitDetail } from "./api";
import { dateTime, deviceText, duration, EVENT_LABELS, originName, place, propsText, siteName, time } from "./format";

type Detail = VisitDetail | "loading" | "error";

function Timeline({ detail }: { detail: Detail }) {
  if (detail === "loading") return <p className="pn-empty">Carregando a visita…</p>;
  if (detail === "error") return <p className="pn-empty">Não deu para abrir esta visita. Tente de novo.</p>;
  const steps = [
    ...detail.pages.map((page) => ({ at: page.at, text: page.path, extra: page.engaged_seconds ? duration(page.engaged_seconds) : "" })),
    ...detail.events.map((event) => ({ at: event.at, text: EVENT_LABELS[event.name] ?? event.name, extra: propsText(event.props) })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const { visit } = detail;
  const utm = [visit.utm_source, visit.utm_medium, visit.utm_campaign].filter(Boolean).join(" / ");
  return (
    <div className="pn-timeline">
      <p className="small muted">
        {deviceText(visit) || "Aparelho desconhecido"}
        {utm && ` · utm ${utm}`}
        {visit.earlier_visits > 0 ? ` · ${visit.earlier_visits + 1}ª visita desta pessoa` : " · primeira visita"}
      </p>
      <ol>
        {steps.map((step, index) => (
          <li key={index}>
            <span className="pn-time">{time(step.at)}</span>
            <span>{step.text}</span>
            {step.extra && <span className="muted"> · {step.extra}</span>}
          </li>
        ))}
      </ol>
      {detail.others.length > 0 && (
        <>
          <h3 className="pn-h3">Outras visitas desta pessoa</h3>
          <ul className="pn-others">
            {detail.others.map((other) => (
              <li key={other.id}>
                {dateTime(other.started_at)} · {siteName(other.site)} · {duration(other.engaged_seconds)}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Uma linha por visita; abrir mostra a linha do tempo (páginas e eventos). */
export function VisitList({ visits }: { visits: Visit[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, Detail>>({});

  const toggle = (id: string) => {
    const next = open === id ? null : id;
    setOpen(next);
    if (!next || (details[next] && details[next] !== "error")) return;
    setDetails((current) => ({ ...current, [next]: "loading" }));
    fetchVisit(next).then(
      (detail) => setDetails((current) => ({ ...current, [next]: detail })),
      () => setDetails((current) => ({ ...current, [next]: "error" })),
    );
  };

  if (!visits.length) return <p className="pn-empty">Nenhuma visita com esses filtros.</p>;

  return (
    <div className="pn-scroll">
      <table className="pn-table pn-visits">
        <thead>
          <tr>
            <th scope="col">Quando</th>
            <th scope="col">Onde</th>
            <th scope="col">Origem</th>
            <th scope="col">Quem</th>
            <th scope="col">Tempo</th>
            <th scope="col">Caminho</th>
          </tr>
        </thead>
        <tbody>
          {visits.map((visit) => (
            <Fragment key={visit.id}>
              <tr className={open === visit.id ? "is-open" : undefined}>
                <td>
                  <button type="button" className="pn-link" aria-expanded={open === visit.id} onClick={() => toggle(visit.id)}>
                    {dateTime(visit.started_at)}
                  </button>
                  <span className="pn-site">{siteName(visit.site)}</span>
                </td>
                <td>{place(visit.city, visit.region, visit.country)}</td>
                <td>{originName(visit.referrer_host)}</td>
                <td>
                  {visit.tag_label ?? visit.tag ?? <span className="muted">{visit.earlier_visits > 0 ? "Voltou" : "Anônimo"}</span>}
                </td>
                <td>{duration(visit.engaged_seconds)}</td>
                <td className="pn-path">{visit.paths.join(" → ") || visit.entry_path}</td>
              </tr>
              {open === visit.id && (
                <tr className="pn-detail">
                  <td colSpan={6}>
                    <Timeline detail={details[visit.id] ?? "loading"} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
