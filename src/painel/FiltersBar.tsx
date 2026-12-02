import type { OptionRow } from "./api";
import { FIELDS, PERIODS, withPeriod, type Field, type PanelFilters, type Period } from "./filters";
import { countryName, num, originName, siteName } from "./format";

const optionLabel = (field: Field, value: string) => {
  if (field === "site") return siteName(value);
  if (field === "pais") return countryName(value);
  if (field === "origem") return originName(value);
  return value;
};

/** Filtros numa linha só, acima dos gráficos; o estado fica na URL. */
export function FiltersBar({ filters, options, onChange }: { filters: PanelFilters; options: OptionRow[]; onChange: (next: PanelFilters) => void }) {
  const active = FIELDS.filter(([key]) => filters[key]);
  return (
    <form className="pn-filters" aria-label="Filtros" onSubmit={(event) => event.preventDefault()}>
      <label>
        <span>Período</span>
        <select value={filters.period} onChange={(event) => onChange(withPeriod(filters, event.target.value as Period))}>
          {PERIODS.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {filters.period === "livre" && (
        <>
          <label>
            <span>De</span>
            <input type="date" value={filters.from} max={filters.to} onChange={(event) => event.target.value && onChange({ ...filters, from: event.target.value })} />
          </label>
          <label>
            <span>Até</span>
            <input type="date" value={filters.to} min={filters.from} onChange={(event) => event.target.value && onChange({ ...filters, to: event.target.value })} />
          </label>
        </>
      )}
      {FIELDS.map(([key, label]) => {
        const values = options.filter((option) => option.field === key);
        const known = !filters[key] || values.some((option) => option.value === filters[key]);
        return (
          <label key={key}>
            <span>{label}</span>
            <select value={filters[key]} onChange={(event) => onChange({ ...filters, [key]: event.target.value })}>
              <option value="">Todos</option>
              {!known && <option value={filters[key]}>{optionLabel(key, filters[key])}</option>}
              {values.map((option) => (
                <option key={option.value} value={option.value}>
                  {optionLabel(key, option.value)} ({num(option.visits)})
                </option>
              ))}
            </select>
          </label>
        );
      })}
      {active.length > 0 && (
        <button type="button" className="btn btn-line pn-clear" onClick={() => onChange({ ...filters, ...Object.fromEntries(FIELDS.map(([key]) => [key, ""])) })}>
          Limpar filtros
        </button>
      )}
    </form>
  );
}
