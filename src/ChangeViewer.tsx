import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { usePreference } from "./preferences";
type Summary = { id: string; created: string; from_build: string; to_build: string; note: string; count: number; types: string[]; text_file: string };
type Change = { category: string; component_type: string; name: string; record: string; field: string; kind: string; before: unknown; after: unknown };
const value = (v: unknown) => v == null ? "—" : typeof v === "number" ? v.toLocaleString(undefined, { maximumSignificantDigits: 15 }) : typeof v === "string" ? v : JSON.stringify(v);
export function ChangeViewer({ revision, active }: { revision: string; active: boolean }) {
  const [reports, setReports] = useState<Summary[]>([]), [path, setPath] = useState("");
  const [id, setId] = useState(""), [category, setCategory] = usePreference("changes.category", ""), [type, setType] = usePreference("changes.type", ""), [search, setSearch] = usePreference("changes.search", "");
  const [offset, setOffset] = useState(0), [result, setResult] = useState<{ total: number; changes: Change[] }>({ total: 0, changes: [] });
  const [error, setError] = useState(""), [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!active || !isTauri()) return;
    let cancelled = false;
    void invoke<{ cache_path: string; reports: Summary[] }>("change_history").then(r => {
      if (cancelled) return; setReports(r.reports); setPath(r.cache_path); setId(old => r.reports.some(v => v.id === old) ? old : r.reports[0]?.id ?? "");
    }).catch(e => !cancelled && setError(e.message ?? String(e)));
    return () => { cancelled = true; };
  }, [revision, active]);
  useEffect(() => { setOffset(0); }, [id, category, type, search]);
  useEffect(() => {
    if (!active || !id || !isTauri()) return;
    let cancelled = false; setLoading(true);
    const timer = setTimeout(() => {
      void invoke<{ total: number; changes: Change[] }>("stat_changes", { id, category, componentType: type, search, offset }).then(r => { if (!cancelled) { setResult(r); setError(""); } }).catch(e => !cancelled && setError(e.message ?? String(e))).finally(() => !cancelled && setLoading(false));
    }, 150);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [id, category, type, search, offset, active]);
  const selected = reports.find(r => r.id === id);
  return <section className="change-viewer">
    <h2>Stat changes</h2>
    <p>Snapshots compare weapons, vehicles and components. Component/equipment mass changes are excluded.</p>
    <p className="cache-path">Persistent cache: <code>{path || "Loading…"}</code></p>
    {error && <p role="alert">{error}</p>}
    {!reports.length ? <p>No changes recorded yet. Read and activate local data to create a comparison.</p> : <>
      <div className="change-filters">
        <label>Update<select value={id} onChange={e => setId(e.target.value)}>{reports.map(r => <option key={r.id} value={r.id}>{new Date(r.created).toLocaleString()} · {r.from_build} → {r.to_build} · {r.count.toLocaleString()} changes</option>)}</select></label>
        <label>Category<select value={category} onChange={e => { setCategory(e.target.value); setType(""); }}><option value="">All categories</option>{["Vehicle", "Weapon", "Component"].map(v => <option key={v}>{v}</option>)}</select></label>
        <label>Equipment type<select value={type} onChange={e => setType(e.target.value)}><option value="">All types</option>{selected?.types.map(v => <option key={v}>{v}</option>)}</select></label>
        <label>Search<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Name, class or stat" /></label>
      </div>
      <p>{selected?.note}</p><p className="cache-path">Text report: <code>{selected?.text_file}</code></p>
      <div className="change-table-wrap" aria-busy={loading}><table className="change-table"><thead><tr><th>Record</th><th>Stat</th><th>Previous</th><th>Current</th></tr></thead><tbody>{result.changes.map((c, i) => <tr key={`${offset}-${i}`}><td><strong>{c.name}</strong><small>{c.category} · {c.component_type} · {c.kind}</small><small>{c.record}</small></td><td>{c.field}</td><td>{value(c.before)}</td><td>{value(c.after)}</td></tr>)}</tbody></table></div>
      <div className="change-pagination"><button disabled={!offset || loading} onClick={() => setOffset(v => Math.max(0, v - 150))}>Previous</button><span>{loading ? "Loading…" : result.total ? `${offset + 1}–${Math.min(offset + 150, result.total)} of ${result.total.toLocaleString()}` : "No matching changes"}</span><button disabled={offset + 150 >= result.total || loading} onClick={() => setOffset(v => v + 150)}>Next</button></div>
    </>}
  </section>;
}
