import { num } from "./format";

export interface BarItem {
  key: string;
  label: string;
  value: number;
  detail?: string;
}

/** Ranking em barras horizontais; tocar num item aplica o filtro correspondente. */
export function BarList({ title, items, empty, onPick }: { title: string; items: BarItem[]; empty: string; onPick?: (key: string) => void }) {
  const max = Math.max(1, ...items.map((item) => item.value));
  return (
    <section className="pn-card" aria-label={title}>
      <h2 className="pn-h">{title}</h2>
      {items.length === 0 ? (
        <p className="pn-empty">{empty}</p>
      ) : (
        <ol className="pn-bars">
          {items.map((item) => {
            const body = (
              <>
                <span className="pn-bar-label">
                  {item.label}
                  {item.detail && <span className="pn-bar-detail"> {item.detail}</span>}
                </span>
                <span className="pn-bar-value">{num(item.value)}</span>
                <span className="pn-bar-track" aria-hidden="true">
                  <span className="pn-bar-fill" style={{ width: `${(item.value / max) * 100}%` }} />
                </span>
              </>
            );
            return (
              <li key={item.key}>
                {onPick ? (
                  <button type="button" className="pn-bar" onClick={() => onPick(item.key)} title={`Filtrar por ${item.label}`}>
                    {body}
                  </button>
                ) : (
                  <div className="pn-bar">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
