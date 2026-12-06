import { PreferenceDetails } from "./PreferenceDetails";
import { usePreference } from "./preferences";
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Dataset, RecordData } from "./types";
import { shipOptions, weaponOptions, weaponCategory } from "./weaponCatalogue";

const names: Record<string, string> = {
  PASS: "Passes",
  ARMOR_BLOCKED: "Armor blocked",
  SHIELD_BLOCKED: "Shield blocked",
  BYPASS: "Bypasses armor",
  CONTINUOUS: "Continuous beam",
  UNKNOWN: "Unknown",
};
const channelNames: Record<string, string> = {
  physical: "Ballistic",
  energy: "Energy",
  distortion: "Distortion",
  thermal: "Thermal",
  biochemical: "Biochemical",
  stun: "Stun",
};
const fmt = (v: unknown) =>
  typeof v === "number"
    ? v.toLocaleString(undefined, { maximumFractionDigits: 2 })
    : "Unknown";
export function ArmorGate({
  data,
  active,
}: {
  data: Dataset;
  active: boolean;
}) {
  const ships = useMemo(() => shipOptions(data.ships), [data.ships]);
  const weapons = useMemo(() => weaponOptions(data.weapons), [data.weapons]);
  const [state, setState] = useState(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("vector.armorGatePreview") ?? "null",
      );
      if (
        saved &&
        ships.some((s) => s.uuid === saved.ship) &&
        [saved.shield, saved.armor].every(
          (v) => typeof v === "number" && v >= 0 && v <= 1,
        )
      )
        return {
          ...saved,
          face: ["FRONT", "AFT", "PORT", "STARBOARD"].includes(saved.face)
            ? saved.face
            : "FRONT",
        };
    } catch {}
    return {
      ship: ships.find((s) => s.name === "Gladius")?.uuid ?? ships[0]?.uuid,
      shield: 1,
      armor: 1,
      face: "FRONT",
    };
  });
  const [size, setSize] = usePreference("armorGate.size", "ALL"),
    [kind, setKind] = usePreference("armorGate.kind", "ALL"),
    [status, setStatus] = usePreference("armorGate.status", "ALL"),
    [search, setSearch] = usePreference("armorGate.search", "");
  const [result, setResult] = useState<RecordData | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const ship = ships.find((s) => s.uuid === state.ship);
  const quad = ship?.shield?.face_type === "Quadrant";
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setBusy(true);
    setError("");
    const timer = setTimeout(() => {
      localStorage.setItem("vector.armorGatePreview", JSON.stringify(state));
      void invoke<RecordData>("armor_gate_overview", {
        shipId: state.ship,
        shield: state.shield,
        armor: state.armor,
        face: quad ? state.face : "BUBBLE",
      })
        .then((r) => {
          if (!cancelled) setResult(r);
        })
        .catch((e) => {
          if (!cancelled) setError(e.message ?? String(e));
        })
        .finally(() => {
          if (!cancelled) setBusy(false);
        });
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, data.build, state, quad]);
  const sizes = [
    ...new Set(
      weapons.map((w) => w.size).filter((v) => typeof v === "number" && v > 0),
    ),
  ].sort((a, b) => a - b);
  const rows = useMemo(() => {
    const results = new Map(
      (result?.rows ?? []).map((r: RecordData) => [r.id, r]),
    );
    return weapons
      .map((w): RecordData => ({
        ...w,
        gate: results.get(w.uuid) as RecordData | undefined,
      }))
      .filter((w) => {
        const damage = w.vehicle_weapon?.damage ?? {};
        const damageKind =
          kind === "ALL" ||
          (damage.alpha?.[kind] ?? 0) > 0 ||
          (damage.dps?.[kind] ?? 0) > 0;
        const category =
          status === "PASS"
            ? ["PASS", "BYPASS"].includes(w.gate?.status)
            : status === "BLOCKED"
              ? ["ARMOR_BLOCKED", "SHIELD_BLOCKED"].includes(w.gate?.status)
              : status === "OTHER"
                ? ["UNKNOWN", "CONTINUOUS"].includes(w.gate?.status)
                : true;
        return (
          (size === "ALL" || String(w.size) === size) &&
          damageKind &&
          category &&
          w.selection_name.toLowerCase().includes(search.toLowerCase())
        );
      });
  }, [weapons, result, size, kind, status, search]);
  const change = (patch: RecordData) =>
    setState((s: RecordData) => ({ ...s, ...patch }));
  return (
    <main className="armor-gate-page" hidden={!active}>
      <section className="gate-weapons">
        <div className="gate-page-title">
          <div>
            <span className="eyebrow">SHIP DEFENSE / WEAPON CHECK</span>
            <h1>Armor Gate</h1>
          </div>
          <span className="gate-count">
            {busy ? "Updating…" : `${rows.length} weapons`}
          </span>
        </div>
        <div className="gate-filters">
          <label>
            Size
            <select
              aria-label="Armor gate weapon size"
              value={size}
              onChange={(e) => setSize(e.target.value)}
            >
              <option value="ALL">All sizes</option>
              {sizes.map((n) => (
                <option key={n} value={n}>
                  S{n}
                </option>
              ))}
            </select>
          </label>
          <label>
            Damage
            <select
              aria-label="Armor gate damage type"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="ALL">All damage</option>
              {["physical", "energy", "distortion", "thermal"].map((k) => (
                <option key={k} value={k}>
                  {channelNames[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Result
            <select
              aria-label="Armor gate result"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="ALL">All results</option>
              <option value="PASS">Pass / bypass</option>
              <option value="BLOCKED">Blocked</option>
              <option value="OTHER">Other / unknown</option>
            </select>
          </label>
          <label>
            Weapon
            <input
              aria-label="Armor gate weapon search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search weapons"
            />
          </label>
        </div>
        <p>
          Each weapon starts against the same shield and armor state. One
          projectile at normal incidence; charged weapons use full charge. Gate
          pass does not confirm component reach or destruction.
        </p>
        {error && (
          <p role="alert" className="fail">
            {error}
          </p>
        )}
        <div className="gate-list" aria-busy={busy}>
          {busy ? (
            <p role="status">Checking current defenses…</p>
          ) : !error && rows.length === 0 ? (
            <p>No weapons match these filters.</p>
          ) : (
            rows.map((w) => (
              <PreferenceDetails preference={`gate.weapon.${w.uuid}`}
                className={`gate-row ${w.gate?.status ?? "UNKNOWN"}`}
                key={w.uuid}
              >
                <summary>
                  <span>
                    <strong>{w.selection_name}</strong>
                    <small>
                      S{w.size ?? "?"} · {weaponCategory(w)}
                    </small>
                  </span>
                  <span className="gate-numbers">
                    <small>Alpha / projectile</small>
                    {fmt(w.gate?.alpha)}
                  </span>
                  <span className="gate-numbers">
                    <small>After shield</small>
                    {fmt(w.gate?.armor_input)}
                  </span>
                  <b>{names[w.gate?.status] ?? "Unknown"}</b>
                </summary>
                <div className="gate-detail">
                  <p>{w.gate?.reason}</p>
                  <p>
                    Shield resisted: {fmt(w.gate?.shield_resisted)} · Shield
                    absorbed: {fmt(w.gate?.shield_absorbed)}
                  </p>
                  <table>
                    <thead>
                      <tr>
                        <th>Channel</th>
                        <th>Raw</th>
                        <th>After shield</th>
                        <th>Armor gate</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {w.gate?.channels?.map((c: RecordData) => (
                        <tr key={c.type}>
                          <td>{channelNames[c.type] ?? c.type}</td>
                          <td>{fmt(c.raw)}</td>
                          <td>{fmt(c.leak)}</td>
                          <td>
                            {c.type === "distortion"
                              ? "Bypassed"
                              : fmt(c.threshold)}
                          </td>
                          <td>
                            {c.leak <= 0 ||
                            (c.type === "distortion" &&
                              w.gate?.status === "SHIELD_BLOCKED")
                              ? "Shield blocked"
                              : c.type === "distortion"
                                ? "Bypass"
                                : c.pass
                                  ? "Pass"
                                  : "Blocked"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </PreferenceDetails>
            ))
          )}
        </div>
      </section>
      <aside className="gate-target">
        <h2>Target state</h2>
        <label>
          Ship
          <select
            aria-label="Armor gate ship"
            value={state.ship}
            onChange={(e) => change({ ship: e.target.value })}
          >
            {ships.map((s) => (
              <option key={s.uuid} value={s.uuid}>
                {s.selection_name ?? s.name}
              </option>
            ))}
          </select>
        </label>
        {quad && (
          <label>
            Attacked shield face
            <select
              aria-label="Armor gate shield face"
              value={state.face}
              onChange={(e) => change({ face: e.target.value })}
            >
              {["FRONT", "AFT", "PORT", "STARBOARD"].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          Shield health <b>{Math.round(state.shield * 100)}%</b>
          <input
            aria-label="Armor gate shield health"
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={state.shield}
            onChange={(e) => change({ shield: Number(e.target.value) })}
          />
        </label>
        <p>
          {quad
            ? "One sourced quadrant, with the default quarter allocation."
            : "Sourced bubble shield layout."}{" "}
          {busy
            ? "Updating…"
            : `${fmt(result?.shield_hp)} / ${fmt(result?.shield_max)} HP`}
        </p>
        <label>
          Armor health <b>{Math.round(state.armor * 100)}%</b>
          <input
            aria-label="Armor gate armor health"
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={state.armor}
            onChange={(e) => change({ armor: Number(e.target.value) })}
          />
        </label>
        <p>
          {busy
            ? "Updating…"
            : `${fmt(result?.armor_hp)} / ${fmt(result?.armor_max)} HP`}
        </p>
        <h3>Armor thresholds</h3>
        <p>
          Shields reduce the incoming alpha, not these thresholds. Armor health
          scales the sourced base gate.
        </p>
        <table>
          <thead>
            <tr>
              <th>Damage</th>
              <th>Base</th>
              <th>Current</th>
            </tr>
          </thead>
          <tbody>
            {result?.gates?.map((g: RecordData) => (
              <tr key={g.type}>
                <td>{channelNames[g.type]}</td>
                <td>{fmt(g.base)}</td>
                <td>{busy ? "…" : fmt(g.current)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="gate-note">
          Passing requires damage after shields to exceed its channel’s
          threshold. Distortion bypasses armor but still meets shields; beams
          use continuous damage. This is a stock-loadout, first-impact
          comparison with no regeneration, geometric obstruction, area-distance
          or runtime incidence checks.
        </p>
      </aside>
    </main>
  );
}
