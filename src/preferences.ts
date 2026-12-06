import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

export function usePreference<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(`vector.${key}`);
      if (saved == null) return fallback;
      const parsed = JSON.parse(saved);
      return parsed != null && typeof parsed === typeof fallback && Array.isArray(parsed) === Array.isArray(fallback) ? parsed as T : fallback;
    }
    catch { return fallback; }
  });
  useEffect(() => { localStorage.setItem(`vector.${key}`, JSON.stringify(value)); }, [key, value]);
  return [value, setValue] as const;
}
export async function restorePreferences() {
  if (!isTauri()) return;
  const saved = await invoke<Record<string, string>>("load_preferences");
  const localStamp = Number(localStorage.getItem("vector.preferenceStamp") ?? 0);
  const fileStamp = Number(saved["vector.preferenceStamp"] ?? 0);
  if (!localStamp || fileStamp > localStamp) {
    for (const [key, value] of Object.entries(saved)) if (key.startsWith("vector.") && typeof value === "string") localStorage.setItem(key, value);
  }
  const snapshot = () => Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith("vector.")).map(k => [k, localStorage.getItem(k)]));
  let timer: ReturnType<typeof setTimeout>;
  let saving = Promise.resolve();
  const persist = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const preferences = snapshot();
      saving = saving.then(() => invoke<void>("save_preferences", { preferences })).catch(error => {
        window.dispatchEvent(new CustomEvent("vector-preference-error", { detail: String(error?.message ?? error) }));
      });
    }, 200);
  };
  const originalSet = Storage.prototype.setItem, originalRemove = Storage.prototype.removeItem;
  Storage.prototype.setItem = function(key, value) {
    if (this.getItem(key) === String(value)) return;
    originalSet.call(this, key, value);
    if (this === localStorage && key.startsWith("vector.")) { originalSet.call(this, "vector.preferenceStamp", String(Date.now())); persist(); }
  };
  Storage.prototype.removeItem = function(key) { originalRemove.call(this, key); if (this === localStorage && key.startsWith("vector.")) { originalSet.call(this, "vector.preferenceStamp", String(Date.now())); persist(); } };
  persist();
}
