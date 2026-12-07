import { useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Dataset } from "./types";
import type { ImportStatus } from "./ImportPanel";
import { SetupSteps } from "./SetupSteps";

export function FirstRun({ onLoaded, progress }: { onLoaded: (data: Dataset) => void; progress: ImportStatus | null }) {
  const [path, setPath] = useState(() => localStorage.getItem("vector.installationPath") ?? "");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <main className="first-run">
    <img src="/vector-logo.png" alt="VECTOR" />
    <h1>Read your installed game data</h1>
    <p>VECTOR starts empty. No ship, weapon or component catalogue is bundled. Scan your installation to enable the calculators, then import the ship models you need.</p>
    <SetupSteps current={path.trim() ? 2 : 1} />
    <label>Step 1 · Installation / Data.p4k<input value={path} disabled={busy} placeholder="C:\StarCitizen\LIVE\Data.p4k" onChange={e => { setPath(e.target.value); localStorage.setItem("vector.installationPath", e.target.value); }} /></label>
    <div className="queue-controls">
      <button disabled={busy || !isTauri()} onClick={async () => {
        try { const paths = await invoke<string[]>("detect_installation"); const p = paths[0] ?? ""; setPath(p); localStorage.setItem("vector.installationPath", p); if (!p) setError("No installation found. Enter Data.p4k manually."); } catch (e: any) { setError(e.message ?? String(e)); }
      }}>Detect installation</button>
      <button className="primary" disabled={busy || !path.trim() || !isTauri()} onClick={async () => {
        setBusy(true); setError("");
        try { onLoaded(await invoke<Dataset>("refresh_data", { p4k: path })); }
        catch (e: any) { setError(e.message ?? String(e)); }
        finally { setBusy(false); }
      }}>{busy ? "Step 2 · Reading local data…" : "Step 2 · Read local data & start"}</button>
    </div>
    {busy && <p role="status">{progress?.message ?? "Preparing local scan…"}</p>}
    {error && <p role="alert">{error}</p>}
    {!isTauri() && <p>Use the Windows application to read Data.p4k. The browser has no bundled preview catalogue.</p>}
    <small>Your data and preferences stay in the persistent VECTOR cache, independently of this app folder.</small>
  </main>;
}
