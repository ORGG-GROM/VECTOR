import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { GeometryData } from "./types";
import type { ImportStatus } from "./ImportPanel";
import { usePreference } from "./preferences";

export type ImportJob = { id: string; build: string; name: string; p4k: string; state: "pending" | "running" | "complete" | "failed"; message?: string };
export type ImportQueue = ReturnType<typeof useImportQueue>;
export function useImportQueue(build: string | undefined, onProgress: (s: ImportStatus) => void, onImported: (g: GeometryData) => void) {
  const [saved, setJobs] = usePreference<ImportJob[]>("importQueue", []);
  const [active, setActive] = useState(false);
  const running = useRef(false), recovered = useRef(false);
  const callbacks = useRef({ onProgress, onImported }); callbacks.current = { onProgress, onImported };
  // Interrupted jobs are retained for an explicit Resume, not silently discarded.
  useEffect(() => { if (!recovered.current) { recovered.current = true; setJobs(q => q.map(j => j.state === "running" ? { ...j, state: "pending", message: "Interrupted; ready to resume" } : j)); } }, [setJobs]);
  useEffect(() => {
    if (!active || running.current || !build || !isTauri()) return;
    const job = saved.find(j => j.state === "pending");
    if (!job) { setActive(false); return; }
    running.current = true;
    const update = (state: ImportJob["state"], message: string) => setJobs(q => q.map(j => j.id === job.id && j.build === job.build ? { ...j, state, message } : j));
    update("running", "Preparing import…");
    callbacks.current.onProgress({ state: "running", ship: job.name, message: "Preparing import…" });
    void (async () => {
      let unlisten: (() => void) | undefined;
      try {
        if (job.build !== build) throw Error("Catalogue changed. Remove this job and queue it for the current build.");
        unlisten = await listen<{ ship_id: string; message: string; elapsed_seconds: number }>("import-progress", ({ payload }) => {
          if (payload.ship_id === job.id) {
            const message = `${payload.message} · ${payload.elapsed_seconds}s`;
            update("running", message); callbacks.current.onProgress({ state: "running", ship: job.name, message });
          }
        });
        const g = await invoke<GeometryData>("import_ship", { p4k: job.p4k, shipId: job.id });
        update("complete", "Imported"); callbacks.current.onImported(g);
        callbacks.current.onProgress({ state: "complete", ship: job.name, message: "Local import complete" });
      } catch (error: any) {
        const message = error.message ?? String(error); update("failed", message);
        callbacks.current.onProgress({ state: "failed", ship: job.name, message });
      } finally { unlisten?.(); running.current = false; setJobs(q => [...q]); }
    })();
  }, [active, saved, build, setJobs]);
  return {
    jobs: saved, active, running: saved.some(j => j.state === "running"),
    enqueue(jobs: Pick<ImportJob, "id" | "build" | "name" | "p4k">[]) {
      setJobs(q => {
        const live = q.filter(j => j.state === "pending" || j.state === "running");
        const additions: ImportJob[] = [];
        for (const job of jobs) if (![...live, ...additions].some(j => j.id === job.id && j.build === job.build)) additions.push({ ...job, state: "pending" });
        return [...q.filter(j => !additions.some(a => a.id === j.id && a.build === j.build)), ...additions];
      }); setActive(true);
    },
    resume() { setActive(true); }, pause() { setActive(false); },
    retry(id: string) { setJobs(q => q.map(j => j.id === id && j.state === "failed" ? { ...j, state: "pending" } : j)); setActive(true); },
    remove(id: string) { setJobs(q => q.filter(j => j.id !== id || j.state === "running")); },
    clearFinished() { setJobs(q => q.filter(j => j.state === "pending" || j.state === "running")); },
  };
}
