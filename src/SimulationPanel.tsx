import { PreferenceDetails } from "./PreferenceDetails";
import { usePreference } from "./preferences";
import {
  lastVisibleTime,
  cursorX,
  nearestShot,
  plotX,
  stepPath,
  distortionAt,
  distortionPath,
} from "./timeline";
import { useEffect, useState } from "react";
import type { Calculation, Scenario } from "./types";
const f = (n: any) =>
  typeof n === "number"
    ? n.toLocaleString(undefined, { maximumFractionDigits: 2 })
    : "Unknown";
export function SimulationControls({
  scenario,
  change,
}: {
  scenario: Scenario;
  change: (p: Partial<Scenario>) => void;
}) {
  const config = scenario.simulation ?? {};
  return (
    <PreferenceDetails preference={"simulation.settings"} className="simulation-controls">
      <summary>Simulation Settings</summary>
      <div className="sim-inputs">
        {[
          ["seconds", "Time horizon (s)", 60],
          ["component_hp", "Component HP override", ""],

          ["disable_at_hp", "Disable at remaining HP (optional)", ""],
          ["lab_path", "Weapon Lab penetration path (m)", 0],
        ].map(([key, label, def]) => (
          <label key={key}>
            {label}
            <input
              type="number"
              min="0"
              step="any"
              value={config[key] ?? def}
              onChange={(e) =>
                change({
                  simulation: {
                    ...config,
                    [key]:
                      e.target.value === "" ? null : Number(e.target.value),
                  },
                })
              }
            />
          </label>
        ))}
      </div>
      <div className="regeneration-setting">
        <label>
          <input
            type="checkbox"
            aria-label="Shield regeneration"
            checked={config.shield_regeneration ?? scenario.shield > 0}
            onChange={(e) =>
              change({
                simulation: {
                  ...config,
                  shield_regeneration: e.target.checked,
                },
              })
            }
          />{" "}
          Allow shield regeneration
        </label>
        <p>
          At 0% shields stay off unless regeneration is enabled. Positive
          starting shields regenerate by default.
        </p>
      </div>
      <p>
        Blank HP uses the imported component’s sourced health, if available.
        Disable threshold remains unknown unless you supply it. Heat and
        capacitor state are unknown; events use nominal RPM.
      </p>
    </PreferenceDetails>
  );
}
export function SimulationPanel({
  result,
  onInspectDistortion,
  onReplay,
  impactEffects = false,
  onImpactEffectsChange,
}: {
  result: Calculation | null;
  onReplay?: (shot: Record<string, any>) => void;
  impactEffects?: boolean;
  onImpactEffectsChange?: (enabled: boolean) => void;
  onInspectDistortion?: (
    state: { charge: number; shutdown: boolean } | null,
  ) => void;
}) {
  const [full, setFull] = usePreference("timeline.full", true),
    [page, setPage] = useState(0),
    [hover, setHover] = useState<number | null>(0),
    [axis, setAxis] = usePreference("timeline.axis", "projectile");
  const [hiddenSeries, setHiddenSeries] = usePreference<string[]>("timeline.hiddenSeries", []);
  const [cursor, setCursor] = useState<number | null>(null);
  useEffect(() => {
    setHover(0);
    setCursor(null);
    setPage(0);
    if (result?.simulation?.continuous_beam) setAxis("time");
  }, [result]);
  const s = result?.simulation;
  useEffect(() => {
    if (!s) {
      onInspectDistortion?.(null);
      return;
    }
    const shots = s.shots ?? [];
    const point = shots[hover ?? shots.length - 1];
    if (axis === "time" && cursor != null) {
      const max = lastVisibleTime(
        shots,
        s.distortion_events ?? [],
        [
          { key: "shield_after", initial: s.shield_initial },
          { key: "armor_after", initial: s.armor_initial },
          { key: "component_after", initial: s.component_initial },
          { key: "hull_after", initial: s.hull_initial },
        ].filter((p) => !hiddenSeries.includes(p.key)),
        !hiddenSeries.includes("distortion"),
      );
      onInspectDistortion?.(
        distortionAt(s.distortion_events ?? [], ((cursor - 30) / 650) * max),
      );
    } else
      onInspectDistortion?.(
        point
          ? {
              charge: point.distortion_charge ?? 0,
              shutdown: point.distortion_shutdown ?? false,
            }
          : {
              charge: s.distortion_charge ?? 0,
              shutdown: s.distortion_shutdown ?? false,
            },
      );
  }, [s, hover, axis, cursor, hiddenSeries, onInspectDistortion]);
  if (!s)
    return null;
  const shots: any[] = s.shots ?? [];
  const visible = full ? shots : shots.filter((x) => x.transition);
  const start = Math.min(
    page * 100,
    Math.max(0, Math.floor((visible.length - 1) / 100) * 100),
  );
  const last = shots[shots.length - 1];
  const point = hover === null ? last : shots[hover];
  const series = [
    {
      key: "shield_after",
      initial: s.shield_initial,
      color: "#56d3e2",
      className: "shield-text",
      label: `Shield ${s.shield_face ?? ""}`,
    },
    {
      key: "armor_after",
      initial: s.armor_initial,
      color: "#c4a976",
      className: "armor-text",
      label: "Armor",
    },
    {
      key: "component_after",
      initial: s.component_initial,
      color: "#ff652c",
      className: "component-text",
      label: "Component",
    },
    {
      key: "hull_after",
      initial: s.hull_initial,
      color: "#ff82b2",
      className: "hull-text",
      label: "Entry hull HP",
    },
  ];
  const xmax =
    axis === "time"
      ? lastVisibleTime(
          shots,
          s.distortion_events ?? [],
          series.filter((p) => !hiddenSeries.includes(p.key)),
          !hiddenSeries.includes("distortion"),
        )
      : Math.max(shots.length, 1);
  const toggleSeries = (key: string) => {
    setHiddenSeries((v) =>
      v.includes(key) ? v.filter((k) => k !== key) : [...v, key],
    );
    setCursor(null);
  };
  const softKilled =
    point &&
    s.time_to_structural_softkill != null &&
    point.time >= s.time_to_structural_softkill;
  const partState = softKilled
    ? "STRUCTURAL SOFT KILL"
    : point?.structural_hp_after === 0
      ? "PART DESTROYED"
      : point?.structural_hp_after > 0
        ? "PART SURVIVES"
        : null;
  const x = (p: any) => plotX(axis === "time" ? p.time : p.shot, xmax);
  const path = (key: string, initial: number) =>
    stepPath(shots, key, initial, axis, xmax);
  return (
    <section className="simulation">
      <div className="section-heading">
        <h3>
          {s.continuous_beam
            ? "Continuous fire timeline"
            : "Projectile timeline"}
        </h3>
        <span>
          {s.status} · {s.reason}
        </span>
      </div>
      {s.shield_events?.length > 0 && (
        <div className="shield-system-state">
          <b>
            {s.shield_powered === false
              ? "SHIELDS OFF · ALL POWER PLANTS OFFLINE"
              : "SHIELD SYSTEM STATUS"}
          </b>
          <p>
            End of horizon · Operational capacity: {f(s.shield_operational_max)}{" "}
            HP.
          </p>
          {s.shield_events.map((e: any, i: number) => (
            <p key={i}>
              {f(e.time)} s · {e.port_id} · {e.state} · {e.reason}
            </p>
          ))}
        </div>
      )}
      {shots.some((p) =>
        p.channels?.some((c: any) => c.type === "distortion"),
      ) && (
        <div className="distortion-state">
          <b className="distortion-text">
            {s.distortion_shutdown
              ? "DISTORTION SHUTDOWN"
              : s.distortion_charge > 0
                ? "DISTORTED"
                : "DISTORTION CLEARED"}
          </b>
          <p>
            End of horizon: {f(s.distortion_charge)} /{" "}
            {f(s.distortion_threshold)} shutdown load · Cool-off{" "}
            {f(s.distortion_decay_rate)}/s after {f(s.distortion_decay_delay)} s
            · Minimum shutdown {f(s.distortion_shutdown_time)} s · Recovery
            ratio {f(s.distortion_recovery_ratio)}
          </p>
          {shots.some((p) => p.distortion_data_complete === false) && (
            <p>
              Area reach or shutdown threshold unavailable: electrical shutdown
              cannot be confirmed.
            </p>
          )}
        </div>
      )}
      {s.shield_faces?.length > 1 && (
        <div className="shield-face-summary">
          <b>IMPACT SHIELD · {s.shield_face}</b>
          <p>
            {s.shield_face_selection} · {f(s.shield_face_max)} installed face
            capacity / {f(s.shield_total_max)} installed whole-ship capacity ·
            End-of-horizon face pools
          </p>
          <div>
            {s.shield_faces.map((face: any) => (
              <span
                className={face.selected ? "shield-text" : ""}
                key={face.face}
              >
                {face.face}: {f(face.current_hp)} / {f(face.max_hp)} HP
              </span>
            ))}
          </div>
        </div>
      )}
      {s.shots_to_destroy_part === 1 && (
        <div className="one-shot-result">
          ONE-SHOT STRUCTURAL PART DESTRUCTION{" "}
          {s.shots_to_structural_softkill === 1
            ? " · STRUCTURAL SOFT KILL"
            : ""}
        </div>
      )}
      {s.one_shot_destruction && (
        <div className="one-shot-result">
          ONE-SHOT DESTRUCTION · TARGET DESTROYED — SHOT 1
        </div>
      )}
      <div className="sim-summary">
        <div>
          <span>STRUCTURAL PART DESTROYED</span>
          <strong>{f(s.shots_to_destroy_part)}</strong>
          <small>
            {s.continuous_beam ? "continuous fire" : "projectiles"} ·{" "}
            {f(s.time_to_destroy_part)} s
          </small>
        </div>
        <div>
          <span>STRUCTURAL SOFT KILL</span>
          <strong>{f(s.shots_to_structural_softkill)}</strong>
          <small>
            {s.vehicle_result?.vehicle_state} · {s.vehicle_result?.confidence} ·{" "}
            {f(s.time_to_structural_softkill)} s
          </small>
        </div>
        <div>
          <span>
            {s.shots_required != null
              ? "SHOTS REQUIRED"
              : s.continuous_beam
                ? "INTEGRATION STEPS"
                : "PROJECTILES SIMULATED"}
          </span>
          <strong>{f(s.shots_required ?? s.projectiles)}</strong>
        </div>
        <div>
          <span>
            {s.volleys_required != null
              ? "VOLLEYS REQUIRED"
              : s.continuous_beam
                ? "CONTINUOUS FIRE"
                : "TRIGGER CYCLES"}
          </span>
          <strong>
            {s.continuous_beam
              ? "DPS × time"
              : f(s.volleys_required ?? s.trigger_cycles)}
          </strong>
        </div>
        <div>
          <span>COMPONENT DISABLE</span>
          <strong>
            {f(s.disabled)}
            {s.disabled != null ? " s" : ""}
          </strong>
          <small>
            {s.disabled_projectiles != null
              ? `${s.disabled_projectiles} projectiles / ${s.disabled_cycles} cycles`
              : "Threshold unknown or not reached"}
          </small>
        </div>
        <div>
          <span>COMPONENT DESTRUCTION</span>
          <strong>
            {f(s.destroyed)}
            {s.destroyed != null ? " s" : ""}
          </strong>
          <small>
            {s.destroyed_projectiles != null
              ? `${s.destroyed_projectiles} projectiles / ${s.destroyed_cycles} cycles`
              : "Not reached or HP unknown"}
          </small>
        </div>
      </div>
      <p className="muted">{s.structural_geometry_status}</p>
      <p className="muted">
        {s.component_hp_source} · Last firing at {f(s.elapsed)} s · State
        advanced to {f(s.simulation_horizon)} s · Each gun mutates defense
        before the next projectile.
      </p>
      {shots.length > 0 && (
        <>
          <div className="health-plot">
            <div className="health-legend">
              {series.map((p) => (
                <button
                  key={p.key}
                  className={`series-toggle ${p.className}`}
                  aria-label={`Toggle ${p.label} graph`}
                  aria-pressed={!hiddenSeries.includes(p.key)}
                  onClick={() => toggleSeries(p.key)}
                >
                  ● {p.label}
                </button>
              ))}
              <button
                className="series-toggle distortion-text"
                aria-label="Toggle distortion graph"
                aria-pressed={!hiddenSeries.includes("distortion")}
                onClick={() => toggleSeries("distortion")}
              >
                ● Distortion load (100% = shutdown)
              </button>
              <select
                aria-label="Timeline axis"
                value={axis}
                onChange={(e) => {
                  setAxis(e.target.value);
                  setCursor(null);
                }}
              >
                <option value="time">Time</option>
                <option value="projectile">
                  {s.continuous_beam ? "Integration step" : "Projectile"}
                </option>
              </select>
            </div>
            <svg
              className="health-chart"
              viewBox="0 0 700 140"
              role="img"
              aria-label="Shield armor and component remaining health"
              onMouseLeave={() => setCursor(null)}
              onMouseMove={(e) => {
                const matrix = e.currentTarget.getScreenCTM();
                if (!matrix) return;
                const px = Math.max(
                  30,
                  Math.min(680, cursorX(e.clientX, e.clientY, matrix)),
                );
                setCursor(px);
                setHover(nearestShot(shots, axis, ((px - 30) / 650) * xmax));
              }}
            >
              <path
                d="M30 10H680M30 60H680M30 110H680"
                stroke="#343b3e"
                fill="none"
              />
              <text x="0" y="15">
                100%
              </text>
              <text x="5" y="114">
                0%
              </text>
              {series
                .filter((p) => !hiddenSeries.includes(p.key))
                .map((p) => (
                  <path
                    key={p.key}
                    data-series={p.key}
                    d={path(p.key, p.initial)}
                    fill="none"
                    stroke={p.color}
                    strokeWidth="2"
                  />
                ))}
              {!hiddenSeries.includes("distortion") && (
                <path
                  d={
                    axis === "time"
                      ? distortionPath(
                          s.distortion_events ?? [],
                          xmax,
                          s.distortion_threshold,
                        )
                      : (() => {
                          let p = "M30 110";
                          for (const shot of shots)
                            p += ` H${x(shot)} V${110 - 100 * Math.min(1, (shot.distortion_charge ?? 0) / (s.distortion_threshold || Infinity))}`;
                          return p;
                        })()
                  }
                  fill="none"
                  stroke="#163f8c"
                  strokeWidth="3"
                />
              )}
              {point && (axis !== "time" || point.time <= xmax) && (
                <path
                  d={`M${cursor ?? x(point)} 10V110`}
                  stroke="#fff"
                  strokeDasharray="3 3"
                />
              )}
              <text x="30" y="135">
                0
              </text>
              <text x="615" y="135">
                {f(xmax)} {axis === "time" ? "s" : "shots"}
              </text>
            </svg>
          </div>
          {axis === "time" &&
            cursor != null &&
            !hiddenSeries.includes("distortion") && (
              <p className="distortion-text">
                At {f(((cursor - 30) / 650) * xmax)} s: electrical load{" "}
                {f(
                  distortionAt(
                    s.distortion_events ?? [],
                    ((cursor - 30) / 650) * xmax,
                  ).charge,
                )}{" "}
                ·{" "}
                {distortionAt(
                  s.distortion_events ?? [],
                  ((cursor - 30) / 650) * xmax,
                ).shutdown
                  ? "SHUTDOWN"
                  : "ACTIVE"}
              </p>
            )}
          <div className="log-controls">
            <label className="impact-replay-toggle"><input type="checkbox" aria-label="Impact replay effects" checked={impactEffects} onChange={e => onImpactEffectsChange?.(e.target.checked)} /> Impact replay</label>
            <button className="play-shot" disabled={!impactEffects || !point || !onReplay} title={!impactEffects ? "Enable impact replay here or in Data cosmetics" : "Scroll to the viewer and replay this recorded shot"} onClick={() => point && onReplay?.(point)}>▶ Play selected shot</button>
            <button
              disabled={(hover ?? shots.length - 1) <= 0}
              onClick={() => {
                setCursor(null);
                setHover(Math.max(0, (hover ?? shots.length - 1) - 1));
              }}
            >
              Previous shot
            </button>
            <input
              aria-label="Inspect projectile"
              type="range"
              min="1"
              max={shots.length}
              value={(hover ?? shots.length - 1) + 1}
              onChange={(e) => {
                setCursor(null);
                setHover(Number(e.target.value) - 1);
              }}
            />
            <button
              disabled={(hover ?? shots.length - 1) >= shots.length - 1}
              onClick={() => {
                setCursor(null);
                setHover(
                  Math.min(shots.length - 1, (hover ?? shots.length - 1) + 1),
                );
              }}
            >
              Next shot
            </button>
          </div>
          <div className="shot-summary">
            <b className={point?.pass ? "pass" : "fail"}>
              {point?.channels?.every((c: any) => c.type === "distortion")
                ? `DISTORTION AREA ${point.distortion_reach == null ? "UNKNOWN" : point.distortion_reach ? "IN RANGE" : "OUTSIDE"}`
                : `ARMOR ${point?.pass ? "PASS" : "FAIL"}`}
            </b>
            <span>
              <b>{point?.event_kind === "BEAM" ? "Beam step" : "Shot"}</b>{" "}
              {point?.shot} · <b>G</b>
              {point?.group}/{point?.gun} · {f(point?.time)} <b>s</b>
            </span>
            <span className="shield-text">
              <b>Shield {point?.shield_face ?? ""}</b> {f(point?.shield_after)}
            </span>
            <span className="armor-text">
              <b>Armor</b> {f(point?.armor_after)}
            </span>
            <span className="component-text">
              <b>Component</b> {f(point?.component_after)}
            </span>
            <span className="hull-text">
              <b>Hull HP</b>{" "}
              {f(point?.structural_hp_after ?? point?.hull_after)}
            </span>
            {partState && (
              <b
                className={
                  softKilled || point?.structural_hp_after === 0
                    ? "fail"
                    : "pass"
                }
              >
                {partState}
              </b>
            )}
          </div>
          {point?.channels?.some((c: any) => c.type === "distortion") && (
            <p className="distortion-text">
              Selected event: {point.distortion_state} · Electrical damage{" "}
              {f(point.distortion_damage)} · Load {f(point.distortion_charge)} /{" "}
              {f(point.distortion_threshold)} · Component distance from area
              origin {f(point.distortion_area_distance)}{" "}
              {point?.event_kind === "ORDNANCE" ? "%" : "m"} ·{" "}
              {point.distortion_reach == null
                ? "Area reach unknown"
                : point.distortion_reach
                  ? "Inside distortion area"
                  : "Outside distortion area"}
              . Area multiplier {f((point.distortion_area_factor ?? 0) * 100)}%
              · Full damage radius {f(point.distortion_inner_radius)} m; zero
              damage radius {f(point.distortion_outer_radius)} m. Durability HP
              is unchanged by distortion.
            </p>
          )}
          {point?.in_range === false && (
            <p className="fail" role="status">
              OUT OF RANGE · Weapon range {f(point.weapon_range)} m. Raw alpha
              is the weapon rating; impact damage is zero.
            </p>
          )}
          {!point?.channels?.every((c: any) => c.type === "distortion") && (
            <p className="shot-flow">
              <span>
                <b>
                  {point?.event_kind === "BEAM"
                    ? "Selected beam interval: damage"
                    : "Selected projectile: raw"}
                </b>{" "}
                {f(point?.raw)} → <b>impact</b>{" "}
                {f(point?.impact_alpha ?? point?.raw)}
              </span>{" "}
              →{" "}
              <span className="shield-text">
                <b>shield resisted</b> {f(point?.shield_resisted)},{" "}
                <b>absorbed</b> {f(point?.shield_damage)} ·{" "}
                <b>system collapse</b> {f(point?.shield_collapsed_hp ?? 0)}
              </span>{" "}
              →{" "}
              <span className="armor-text">
                <b>armor input</b> {f(point?.armor_input)} →{" "}
                <b>armor HP loss</b> {f(point?.armor_damage)}
              </span>{" "}
              →{" "}
              <span className="hull-text">
                <b>{point?.event_kind === "ORDNANCE" ? "total hull damage" : "hull damage"}</b> {f(point?.total_hull_damage ?? point?.hull_damage)}{point?.hull_impacts?.length > 0 && <> · <b>hull HP lost</b> {f(point.total_hull_applied)}</>}
              </span>{" "}
              ·{" "}
              <span className="component-text">
                <b>effective target damage</b>{" "}
                {f(point?.effective_target_damage)} · <b>applied</b>{" "}
                {f(point?.selected_target_applied ?? point?.component_damage)} ·{" "}
                <b>overkill</b>{" "}
                {f(point?.selected_target_overkill ?? point?.overkill_damage)}
              </span>
              .{" "}
              <b>
                {point?.event_kind === "ORDNANCE"
                  ? "Blast area multiplier"
                  : "Penetration"}
              </b>{" "}
              {f(
                point?.event_kind === "ORDNANCE"
                  ? (point?.ordnance_area_factor ?? point?.distortion_area_factor ?? 0) * 100
                  : point?.penetration,
              )}{" "}
              <b>
                {point?.event_kind === "ORDNANCE" ? "%" : "m"} ·{" "}
                {point?.reach == null
                  ? "reach unknown"
                  : point.reach
                    ? "reaches target"
                    : "does not reach target"}
              </b>
              .
            </p>
          )}
          {point?.impact_part && (
            <p className="shot-flow hull-text">
              <b>
                Impact:{" "}
                {s.structural_parts?.find(
                  (p: any) => p.id === point.impact_part,
                )?.name ?? point.impact_part}{" "}
                · HP
              </b>{" "}
              {f(point.structural_hp_before)} → {f(point.structural_hp_after)} ·{" "}
              <b>Damage</b> {f(point.structural_damage)} ·{" "}
              <b
                className={
                  softKilled || point.structural_hp_after === 0
                    ? "fail"
                    : "pass"
                }
              >
                {partState ?? "STATE UNKNOWN"}
              </b>
            </p>
          )}
          {point?.hull_impacts?.length > 0 && <details className="blast-hull-log"><summary>Blast hull impacts · {point.hull_impacts.length} parts</summary><table><thead><tr><th>Part</th><th>Distance</th><th>Damage factor</th><th>HP</th><th>Applied damage</th></tr></thead><tbody>{point.hull_impacts.map((part: any) => <tr key={part.id}><td>{part.name ?? part.id}</td><td>{f(part.distance)} m</td><td>{f(part.falloff * 100)}%</td><td>{f(part.hp_before)} → {f(part.hp_after)}</td><td>{f(part.applied)}</td></tr>)}</tbody></table></details>}
          <PreferenceDetails preference={"simulation.shotlog"}>
            <summary>
              {s.continuous_beam ? "Damage log" : "Shot log"} ·{" "}
              {shots.length.toLocaleString()}{" "}
              {s.continuous_beam ? "integration steps" : "projectiles"}
            </summary>
            <div className="log-controls">
              <label>
                <input
                  type="checkbox"
                  checked={full}
                  onChange={(e) => {
                    setFull(e.target.checked);
                    setPage(0);
                  }}
                />{" "}
                {s.continuous_beam
                  ? "Show every integration step"
                  : "Show every projectile"}
              </label>
              <span>
                {visible.length} {full ? "events" : "transition events"}
              </span>
              <button
                disabled={start === 0}
                onClick={() => setPage(Math.max(0, page - 1))}
              >
                Previous
              </button>
              <button
                disabled={start + 100 >= visible.length}
                onClick={() => setPage(page + 1)}
              >
                Next 100
              </button>
            </div>
            <div className="shot-table">
              <table>
                <thead>
                  <tr>
                    {[
                      "Shot / cycle",
                      "Group / gun",
                      "Time",
                      "Raw / shield resisted / armor input",
                      "Shield before / damage / after",
                      "Armor before / damage / after",
                      "Threshold / result",
                      "Pen. base / modified",
                      "Component before / effective / applied / after / overkill",
                      "Structural impact / before / damage / after / state",
                      "Ammo",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.slice(start, start + 100).map((p) => (
                    <tr key={p.shot}>
                      <td>
                        {p.shot} / {p.volley}
                      </td>
                      <td>
                        {p.group} / {p.gun}
                      </td>
                      <td>{f(p.time)}</td>
                      <td>
                        {f(p.raw)} / {f(p.shield_resisted)} / {f(p.armor_input)}
                      </td>
                      <td className="shield-text">
                        {f(p.shield_before)} / {f(p.shield_damage)} /{" "}
                        {f(p.shield_after)}
                      </td>
                      <td>
                        {f(p.armor_before)} / {f(p.armor_damage)} /{" "}
                        {f(p.armor_after)}
                      </td>
                      <td className={p.pass ? "pass" : "fail"}>
                        {f(p.threshold)} · {p.pass ? "PASS" : "FAIL"}
                      </td>
                      <td>
                        {f(p.base_penetration)} / {f(p.penetration)}
                      </td>
                      <td>
                        {f(p.component_before)} / {f(p.effective_target_damage)}{" "}
                        / {f(p.component_damage)} / {f(p.component_after)} /{" "}
                        {f(p.overkill_damage)}
                      </td>
                      <td>
                        {p.impact_part ?? "UNMAPPED"} /{" "}
                        {f(p.structural_hp_before)} / {f(p.structural_damage)} /{" "}
                        {f(p.structural_hp_after)}{" "}
                        {p.part_destroyed ? "DESTROYED" : ""}{" "}
                        {p.vehicle_softkill_triggered ? "SOFT KILL" : ""}
                      </td>
                      <td>{f(p.ammo_remaining)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              Mixed damage channels are tested separately. Displayed threshold
              is the largest active channel threshold. Trigger cycles count each
              group’s firing cycles; simultaneous gun damage is never merged.
            </p>
          </PreferenceDetails>
        </>
      )}
      <PreferenceDetails preference={"simulation.rules"}>
        <summary>Simulation rules & limitations</summary>
        {s.assumptions?.map((a: string) => (
          <p key={a}>{a}</p>
        ))}
      </PreferenceDetails>
    </section>
  );
}
