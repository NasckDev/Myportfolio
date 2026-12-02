import { useMemo, useState } from "react";
import type { DailyRow } from "./api";
import { daysBetween } from "./filters";
import { dayLabel, num, SITE_ORDER, siteColor, siteName } from "./format";

interface Day {
  day: string;
  total: number;
  bySite: { site: string; visits: number }[];
}

function buildDays(rows: DailyRow[], from: string, to: string): Day[] {
  const map = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const sites = map.get(row.day) ?? new Map<string, number>();
    sites.set(row.site, (sites.get(row.site) ?? 0) + row.visits);
    map.set(row.day, sites);
  }
  return daysBetween(from, to).map((day) => {
    const sites = map.get(day) ?? new Map<string, number>();
    const bySite = [...sites.entries()]
      .map(([site, visits]) => ({ site, visits }))
      .sort((a, b) => SITE_ORDER.indexOf(a.site) - SITE_ORDER.indexOf(b.site));
    return { day, total: bySite.reduce((sum, item) => sum + item.visits, 0), bySite };
  });
}

const describe = (day: Day) =>
  `${dayLabel(day.day)}: ${num(day.total)} ${day.total === 1 ? "visita" : "visitas"}` +
  (day.bySite.length ? ` (${day.bySite.map((item) => `${siteName(item.site)} ${num(item.visits)}`).join(", ")})` : "");

/** Visitas por dia, em colunas empilhadas por site. */
export function DailyChart({ rows, from, to }: { rows: DailyRow[]; from: string; to: string }) {
  const days = useMemo(() => buildDays(rows, from, to), [rows, from, to]);
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...days.map((day) => day.total));
  const sites = SITE_ORDER.filter((site) => rows.some((row) => row.site === site));
  const current = active === null ? null : days[active];

  return (
    <figure className="pn-chart">
      {sites.length > 1 && (
        <ul className="pn-legend" aria-label="Legenda">
          {sites.map((site) => (
            <li key={site}>
              <span className="pn-swatch" style={{ background: siteColor(site) }} aria-hidden="true" />
              {siteName(site)}
            </li>
          ))}
        </ul>
      )}
      <div className="pn-plot" onMouseLeave={() => setActive(null)}>
        <span className="pn-ymax">{num(max)}</span>
        <div className="pn-cols">
          {days.map((day, index) => (
            <button
              key={day.day}
              type="button"
              className="pn-col"
              aria-label={describe(day)}
              onMouseEnter={() => setActive(index)}
              onFocus={() => setActive(index)}
              onBlur={() => setActive(null)}
            >
              <span className="pn-stack" style={{ height: `${(day.total / max) * 100}%` }}>
                {day.bySite.map((item) => (
                  <span key={item.site} className="pn-seg" style={{ flexGrow: item.visits, background: siteColor(item.site) }} />
                ))}
              </span>
            </button>
          ))}
        </div>
        {current && (
          <div className="pn-tip" role="status" style={{ left: `${((active! + 0.5) / days.length) * 100}%` }}>
            <strong>{dayLabel(current.day)}</strong>
            <span>
              {num(current.total)} {current.total === 1 ? "visita" : "visitas"}
            </span>
            {sites.length > 1 &&
              current.bySite.map((item) => (
                <span key={item.site} className="pn-tip-row">
                  <span className="pn-swatch" style={{ background: siteColor(item.site) }} aria-hidden="true" />
                  {siteName(item.site)} {num(item.visits)}
                </span>
              ))}
          </div>
        )}
      </div>
      <div className="pn-xaxis" aria-hidden="true">
        <span>{dayLabel(from)}</span>
        {days.length > 2 && <span>{dayLabel(days[Math.floor(days.length / 2)]!.day)}</span>}
        <span>{dayLabel(to)}</span>
      </div>
      <details className="pn-table-view">
        <summary>Ver como tabela</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Dia</th>
              <th scope="col">Visitas</th>
              {sites.length > 1 && <th scope="col">Por site</th>}
            </tr>
          </thead>
          <tbody>
            {days
              .filter((day) => day.total > 0)
              .map((day) => (
                <tr key={day.day}>
                  <td>{dayLabel(day.day)}</td>
                  <td>{num(day.total)}</td>
                  {sites.length > 1 && <td>{day.bySite.map((item) => `${siteName(item.site)} ${num(item.visits)}`).join(", ")}</td>}
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
