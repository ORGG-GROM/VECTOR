import { afterEach, beforeEach, expect, it, vi } from "vitest";
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => true }));
import { restorePreferences } from "./preferences";
class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, String(value)); Object.defineProperty(this, key, { value: String(value), enumerable: true, configurable: true }); }
  removeItem(key: string) { this.values.delete(key); delete (this as any)[key]; }
}
const originalSet = MemoryStorage.prototype.setItem, originalRemove = MemoryStorage.prototype.removeItem;
beforeEach(() => {
  vi.useFakeTimers(); invoke.mockReset();
  vi.stubGlobal("Storage", MemoryStorage); vi.stubGlobal("localStorage", new MemoryStorage()); vi.stubGlobal("window", new EventTarget());
});
afterEach(() => { MemoryStorage.prototype.setItem = originalSet; MemoryStorage.prototype.removeItem = originalRemove; vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });
it("restores preferences into a fresh app folder and mirrors subsequent edits", async () => {
  invoke.mockImplementation(async (command: string) => command === "load_preferences" ? { "vector.viewer.opacity": "0.31", "vector.preferenceStamp": "100" } : undefined);
  await restorePreferences(); expect(localStorage.getItem("vector.viewer.opacity")).toBe("0.31");
  localStorage.setItem("vector.viewer.opacity", "0.42"); await vi.advanceTimersByTimeAsync(250);
  expect(invoke).toHaveBeenCalledWith("save_preferences", { preferences: expect.objectContaining({ "vector.viewer.opacity": "0.42" }) });
});
it("preserves a newer display edit if the app closed before its JSON mirror flushed", async () => {
  localStorage.setItem("vector.viewer.opacity", "0.42"); localStorage.setItem("vector.preferenceStamp", "200");
  invoke.mockResolvedValue({ "vector.viewer.opacity": "0.31", "vector.preferenceStamp": "100" });
  await restorePreferences(); expect(localStorage.getItem("vector.viewer.opacity")).toBe("0.42");
});
