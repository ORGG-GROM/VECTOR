import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { RecordData } from "./types";
import type { ImportQueue } from "./importQueue";
import { usePreference } from "./preferences";
export type ImportStatus = {
  state: "running" | "complete" | "failed";
  ship: string;
  message: string;
};
export function ImportPanel({
  ships,
  build,
  queue,
  blocked,
}: {
  ships: RecordData[];
  build: string;
  queue: ImportQueue;
  blocked: boolean;
}) {
  const [path, setPath] = useState(() => localStorage.getItem("vector.installationPath") ?? ""),
    [message, setMessage] = useState("");
  const [selected, setSelected] = usePreference<string[]>("importSelection", []);
  const [search, setSearch] = usePreference("importSearch", "");
  const query = search.trim().toLocaleLowerCase();
  const filteredShips = ships.filter(s => `${s.name} ${s.selection_name ?? ""} ${s.class_name ?? ""} ${s.manufacturer?.name ?? ""}`.toLocaleLowerCase().includes(query));
  const busy = queue.running;
  useEffect(() => {
    setSelected(ids => {
      const valid = ids.filter(id => ships.some(s => s.uuid === id));
      if (valid.length === ids.length && valid.length) return ids;
      return valid.length ? valid : [ships.find(s => s.class_name === "AEGS_Gladius")?.uuid ?? ships[0]?.uuid].filter(Boolean);
    });
  }, [ships, setSelected]);
  const fail = (e: any) => setMessage(e.message ?? String(e));
  const [installation, setInstallation] = useState<RecordData | null>(null);
  const [inspectionError, setInspectionError] = useState("");
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    localStorage.setItem("vector.installationPath", path);
    setInstallation(null);
    setInspectionError("");
    if (!path.trim() || !isTauri()) { setChecking(false); return; }
    let cancelled = false;
    setChecking(true);
    const timer = setTimeout(() => {
      void invoke<RecordData>("inspect_installation", { p4k: path })
        .then((value) => { if (!cancelled) setInstallation(value); })
        .catch((e) => { if (!cancelled) setInspectionError(e.message ?? String(e)); })
        .finally(() => { if (!cancelled) setChecking(false); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [path, build]);
  return (
    <section className="import-panel">
      <h2>Import From Star Citizen Installation</h2>
      <p>
        Generate local tactical meshes and component volumes from your installed
        game. Once imported, VECTOR works offline without the installation. Game
        assets stay in the persistent VECTOR cache and are excluded from
        distribution archives.
      </p>
      <label>
        Data.p4k
        <input
          disabled={busy}
          value={path}
          placeholder="C:\StarCitizen\LIVE\Data.p4k"
          onChange={(e) => setPath(e.target.value)}
        />
      </label>
      {(checking || installation || inspectionError) && (
        <p className={`installation-check ${installation?.exact ? "compatible" : "mismatch"}`} role="status">
          {checking ? "Checking installation build…" : inspectionError || installation?.message}
        </p>
      )}
      <button
        disabled={busy || !isTauri()}
        onClick={async () => {
          try {
            const paths = await invoke<string[]>("detect_installation");
            setPath(paths[0] ?? "");
            setMessage(
              paths.length
                ? `Found ${paths.length} installation(s). Edit the path to select another.`
                : "No common installation found. Enter your Data.p4k path.",
            );
          } catch (e) {
            fail(e);
          }
        }}
      >
        Detect installation
      </button>
      <label>Search ships<input type="search" aria-label="Search ship imports" value={search} onChange={e => setSearch(e.target.value)} placeholder="Ship name, manufacturer or class" /></label>
      <p className="muted">Showing {filteredShips.length} of {ships.length} ships · {selected.length} selected</p>
      <label>
        Ships · Ctrl/Shift to select several
        <select
          disabled={busy}
          multiple
          size={8}
          value={selected}
          onChange={(e) => {
            const visible = new Set(filteredShips.map(s => s.uuid));
            const picked = [...e.target.selectedOptions].map(o => o.value);
            setSelected(ids => [...ids.filter(id => !visible.has(id)), ...picked]);
          }}
        >
          {filteredShips.map((s) => (
            <option key={s.uuid} value={s.uuid}>
              {s.selection_name??s.name}
            </option>
          ))}
        </select>
      </label>
      <button className="primary" disabled={!selected.length || !path || checking || !installation?.compatible || !isTauri() || blocked}
        onClick={() => queue.enqueue(ships.filter(s => selected.includes(s.uuid)).map(s => ({ id: s.uuid, name: s.name, build, p4k: path })))}>
        Queue {selected.length || "selected"} ship{selected.length === 1 ? "" : "s"}
      </button>
      <div className="queue-controls">
        <button disabled={busy || !selected.length} onClick={() => setSelected([])}>Clear selection</button>
        <button disabled={!queue.jobs.some(j => j.state === "pending") || blocked} onClick={queue.active ? queue.pause : queue.resume}>{queue.active ? "Pause after current ship" : "Resume queue"}</button>
        <button onClick={queue.clearFinished}>Clear finished</button>
      </div>
      <p role="status">{message}</p>
      <ol className="import-queue">{queue.jobs.map(job => <li key={`${job.build}:${job.id}`}>
        <div><strong>{job.name}</strong><small>{job.state.toUpperCase()} · {job.build}</small><p>{job.message ?? "Waiting in queue"}</p></div>
        {job.state === "failed" && <button disabled={blocked} onClick={() => queue.retry(job.id)}>Retry</button>}
        {job.state !== "running" && <button onClick={() => queue.remove(job.id)}>Remove</button>}
      </li>)}</ol>
    </section>
  );
}
