import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, createTag, fetchTags, type TagRow } from "./api";
import { dateTime, num } from "./format";

const SITE = "https://nasck.vercel.app";
export const tagLink = (slug: string) => `${SITE}/?de=${slug}`;

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Gera links com etiqueta (?de=) e mostra quantas visitas cada um trouxe. */
export function TagLinks({ onChange }: { onChange: () => void }) {
  const [tags, setTags] = useState<TagRow[] | null>(null);
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetchTags().then(
      (body) => setTags(body.tags),
      () => setTags([]),
    );
  }, []);

  useEffect(load, [load]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!label.trim()) return;
    setBusy(true);
    try {
      const { slug } = await createTag(label.trim(), note.trim());
      const copied = await copy(tagLink(slug));
      setMessage(copied ? `Link criado e copiado: ${tagLink(slug)}` : `Link criado: ${tagLink(slug)}`);
      setLabel("");
      setNote("");
      load();
      onChange();
    } catch (error) {
      setMessage(error instanceof ApiError && error.code === "existe" ? "Já existe uma etiqueta com esse nome." : "Não deu para criar a etiqueta. Tente de novo.");
    } finally {
      setBusy(false);
    }
  };

  const copyRow = async (slug: string) => {
    setMessage((await copy(tagLink(slug))) ? `Copiado: ${tagLink(slug)}` : `Copie à mão: ${tagLink(slug)}`);
  };

  return (
    <section className="pn-card pn-wide" aria-labelledby="pn-tags-title">
      <h2 className="pn-h" id="pn-tags-title">
        Links com etiqueta
      </h2>
      <p className="small muted">Mande um link marcado para cada pessoa ou vaga e veja aqui quando ela abrir.</p>
      <form className="pn-tag-form" onSubmit={submit}>
        <label>
          <span>Para quem</span>
          <input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={80} placeholder="Recrutadora Acme" required />
        </label>
        <label>
          <span>Nota (opcional)</span>
          <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={280} placeholder="Vaga de front sênior, LinkedIn" />
        </label>
        <button type="submit" className="btn btn-ink" disabled={busy}>
          Criar link
        </button>
      </form>
      <p className="pn-message" role="status">
        {message}
      </p>
      {tags === null ? (
        <p className="pn-empty">Carregando…</p>
      ) : tags.length === 0 ? (
        <p className="pn-empty">Nenhum link criado ainda.</p>
      ) : (
        <div className="pn-scroll">
          <table className="pn-table">
            <thead>
              <tr>
                <th scope="col">Para quem</th>
                <th scope="col">Link</th>
                <th scope="col">Visitas</th>
                <th scope="col">Última</th>
              </tr>
            </thead>
            <tbody>
              {tags.map((tag) => (
                <tr key={tag.slug}>
                  <td>
                    {tag.label}
                    {tag.note && <span className="pn-bar-detail"> · {tag.note}</span>}
                  </td>
                  <td>
                    <span className="pn-code">{tagLink(tag.slug)}</span>{" "}
                    <button type="button" className="pn-link" onClick={() => copyRow(tag.slug)} aria-label={`Copiar link de ${tag.label}`}>
                      Copiar
                    </button>
                  </td>
                  <td>
                    {num(tag.visits)}
                    {tag.visitors > 1 && <span className="pn-bar-detail"> · {num(tag.visitors)} pessoas</span>}
                  </td>
                  <td>{tag.last_visit ? dateTime(tag.last_visit) : <span className="muted">Ainda não abriu</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
