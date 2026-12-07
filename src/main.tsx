import { replayStructuralState, type ImpactRequest } from "./impactStages";
import { SetupSteps } from "./SetupSteps";
import { FirstRun } from "./FirstRun";
import { PreferenceDetails } from "./PreferenceDetails";
import { ArmorGate } from "./ArmorGate";
import { SparkEmitter } from "./sparks";
import {
  weaponOptions,
  weaponName,
  shipWeaponSizes,
  shipOptions,
  weaponCategory as classifyWeapon,
} from "./weaponCatalogue";
import { ShieldControls } from "./ShieldControls";
import { structuralParts } from "./structure";
import { isCoreComponent, targetClass } from "./components";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  activeGeometry,
  compatible,
  installedItem,
  shipSlots,
  hoverFields,
  type Overrides,
} from "./loadout";
import { createRoot } from "react-dom/client";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Viewer, type ViewerHandle } from "./Viewer";
import { validateGeometry, validateScale } from "./geometry";
import type {
  Dataset,
  Scenario,
  Calculation,
  GeometryData,
  Metric,
  RecordData,
  Solution,
} from "./types";
import "./style.css";
import { SimulationPanel, SimulationControls } from "./SimulationPanel";
import { ChangeViewer } from "./ChangeViewer";
import { useImportQueue } from "./importQueue";
import { usePreference, restorePreferences } from "./preferences";
import { ImportPanel, type ImportStatus } from "./ImportPanel";
const fmt = (n: number | null | undefined, d = 1) =>
  n == null
    ? "Unknown"
    : n.toLocaleString(undefined, { maximumFractionDigits: d });
function errorText(e: unknown) {
  return typeof e === "object" && e && "message" in e
    ? String(e.message)
    : String(e);
}
function SearchSelect({
  label,
  items,
  value,
  currentName,
  onChange,
}: {
  label: string;
  items: { id: string; name: string; group?: string }[];
  value: string;
  currentName?: string;
  onChange: (id: string) => void;
}) {
  const [q, setQ] = useState(""),
    [open, setOpen] = useState(false);
  const found = items.find((i) => i.id === value);
  return (
    <div className="combo">
      <label>{label}</label>
      <input
        aria-label={label}
        value={open ? q : (found?.name ?? currentName ?? "")}
        placeholder="Search…"
        onClick={() => {
          if (!open) setQ("");
          setOpen(true);
        }}
        onFocus={() => {
          setQ("");
          setOpen(true);
        }}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (e.key === "Enter") {
            const i = items.find((i) =>
              i.name.toLowerCase().includes(q.toLowerCase()),
            );
            if (i) {
              onChange(i.id);
              setOpen(false);
              e.currentTarget.blur();
            }
          }
        }}
      />
      {open && (
        <div className="choices" role="listbox">
          {items
            .filter((i) => i.name.toLowerCase().includes(q.toLowerCase()))
            .slice(0, 100)
            .map((i, index, visible) => (
              <React.Fragment key={i.id}>
                {i.group && i.group !== visible[index - 1]?.group && (
                  <div className="choice-group">{i.group}</div>
                )}
                <button
                  role="option"
                  aria-selected={value === i.id}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange(i.id);
                    setOpen(false);
                  }}
                >
                  {i.name}
                </button>
              </React.Fragment>
            ))}
        </div>
      )}
    </div>
  );
}
function Stat({
  label,
  m,
  unit = "",
}: {
  label: string;
  m?: Metric;
  unit?: string;
}) {
  return (
    <div className="stat" title={m?.note}>
      <span>{label}</span>
      <strong>
        {fmt(m?.value)} <small>{m?.value != null ? unit : ""}</small>
      </strong>
      <em>{m?.status ?? "NOT CALCULATED"}</em>
    </div>
  );
}
function App() {
  const [viewerExpanded, setViewerExpanded] = useState(
    () => localStorage.getItem("vector.viewerExpanded") === "true",
  );
  const [attackerCollapsed, setAttackerCollapsed] = usePreference("attackerCollapsed", false);
  const [targetCollapsed, setTargetCollapsed] = usePreference("targetCollapsed", false);
  const [impactEffects, setImpactEffects] = usePreference("impactEffects", true);
  const [replay, setReplay] = useState<ImpactRequest | null>(null);
  const [aimPicking, setAimPicking] = useState(false);
  const [aimPending, setAimPending] = useState(false);
  useEffect(() => {
    if (!aimPicking) return;
    const cancel = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAimPicking(false);
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [aimPicking]);
  const [inspectedDistortion, setInspectedDistortion] = useState<{
    charge: number;
    shutdown: boolean;
  } | null>(null);
  const [importRevision, setImportRevision] = useState(0);
  const [data, setData] = useState<Dataset | null>(null),
    [scenario, setScenario] = useState<Scenario | null>(null),
    [tab, setTab] = usePreference("activeTab", "FIRE SOLUTION"),
    [stockGeometry, setGeometry] = useState<GeometryData | null>(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [ready, setReady] = useState(false),
    [update, setUpdate] = useState<string | null>(null);
  const [setupStage, setSetupStage] = usePreference("setupStage", 0);
  const [importStatus, setImportStatus] = useState<ImportStatus | null>(null);
  const queue = useImportQueue(data?.build, setImportStatus, g => {
    if (g.ship_id === scenario?.ship_id) setImportRevision(x => x + 1);
    if (setupStage === 3) setSetupStage(4);
  });
  useEffect(() => { if (!impactEffects || tab !== "FIRE SOLUTION") setReplay(null); }, [impactEffects, tab]);
  useEffect(() => { setReplay(null); }, [scenario?.ship_id, data?.build]);
  const launchReplay = (shot: RecordData, source: string, path: Solution | null, recorded: RecordData | undefined | null) => {
    const group = scenario?.groups[Math.max(0, Number(shot.group ?? 1) - 1)];
    const weapon = data?.weapons.find(w => w.uuid === group?.weapon_id);
    const ammo = weapon?.ammunition ?? weapon?.vehicle_weapon?.ammunition;
    setReplay(previous => ({ id: (previous?.id ?? 0) + 1, shot: { ...structuredClone(shot), explosion_inner_radius: shot.explosion_inner_radius ?? weapon?.ordnance?.explosion_radius?.min, explosion_outer_radius: shot.explosion_outer_radius ?? weapon?.ordnance?.explosion_radius?.max }, source, area: (() => { const outer = shot.distortion_outer_radius ?? weapon?.emp?.emp_radius ?? ammo?.explosion_radius?.max; const electrical = weapon?.type === "EMP" || shot.channels?.some((channel: RecordData) => channel.type === "distortion"); return electrical && typeof outer === "number" && outer > 0 ? { kind: weapon?.type === "EMP" ? "emp" as const : "distortion" as const, inner: shot.distortion_inner_radius ?? weapon?.emp?.min_emp_radius ?? ammo?.explosion_radius?.min ?? null, outer, engagement: scenario?.distance ?? 0 } : null; })(), speed: ammo?.speed ?? null, pulse: weapon?.type === "EMP" || shot.event_kind === "BEAM", componentMaxHp: recorded?.component_initial ?? null, structuralState: replayStructuralState(recorded?.structural_parts, recorded?.shots, shot.shot), path: path?.path ?? (source === "WEAPON LAB" ? scenario?.simulation?.lab_path ?? 0 : null), solution: path ? { entry: [...path.entry], end: [...path.end], direction: [...path.direction], near: path.near, far: path.far } : null }));
    setTab("FIRE SOLUTION");
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector(".viewport-wrap")?.scrollIntoView({ block: "start", behavior: "smooth" })));
  };
  const playShot = (shot: RecordData, source: string) => {
    launchReplay(shot, source, source === "FIRE SOLUTION" ? fireView.solutions[fireView.selected] ?? null : null, source === "FIRE SOLUTION" ? fireView.result?.simulation : calculationViews["WEAPON LAB"]?.result?.simulation);
  };
  const catalogueImporting = importStatus?.state === "running" && importStatus.ship === "Local catalogue";
  const [geometryPending, setGeometryPending] = useState(false);
  useEffect(() => {
    const error = (e: Event) => setNotice(`Preferences could not be saved: ${(e as CustomEvent).detail}`);
    window.addEventListener("vector-preference-error", error);
    return () => window.removeEventListener("vector-preference-error", error);
  }, []);
  useEffect(() => {
    if (!scenario || !isTauri()) return;
    const timer = setTimeout(() => void invoke("save_scenario", { scenario: { ...scenario, simulation: { ...scenario.simulation, custom_aim: false, custom_ray: null } } }).catch(e => setNotice(errorText(e))), 300);
    return () => clearTimeout(timer);
  }, [scenario]);
  const [updateLocal, setUpdateLocal] = useState(false);
  useEffect(() => {
    if (!isTauri()) return;
    const off = listen<{message:string}>("catalogue-progress", ({payload}) => {
      setImportStatus({state:"running",ship:"Local catalogue",message:payload.message});
    });
    return () => { void off.then((f) => f()); };
  }, []);
  type CalculationView = {
    result: Calculation | null;
    solutions: Solution[];
    selected: number;
  };
  const emptyView: CalculationView = {
    result: null,
    solutions: [],
    selected: 0,
  };
  const [calculationViews, setCalculationViews] = useState<
    Record<string, CalculationView>
  >({});
  const calculationMode = tab === "WEAPON LAB" ? "WEAPON LAB" : "FIRE SOLUTION";
  const currentView = calculationViews[calculationMode] ?? emptyView;
  const { result, solutions, selected } = currentView;
  const setResult = (result: Calculation | null) =>
    setCalculationViews((v) => ({
      ...v,
      [calculationMode]: { ...(v[calculationMode] ?? emptyView), result },
    }));
  const setSolutions = (solutions: Solution[]) =>
    setCalculationViews((v) => ({
      ...v,
      [calculationMode]: { ...(v[calculationMode] ?? emptyView), solutions },
    }));
  const setSelected = (selected: number) =>
    setCalculationViews((v) => ({
      ...v,
      [calculationMode]: { ...(v[calculationMode] ?? emptyView), selected },
    }));
  const fireView = calculationViews["FIRE SOLUTION"] ?? emptyView;
  const viewerResult = fireView.result;
  const viewerSolution = fireView.solutions[fireView.selected] ?? null;
  const [googlyEyes, setGooglyEyes] = useState(
    () => localStorage.getItem("vector.googlyEyes") === "true",
  );
  const [calculationSparks, setCalculationSparks] = useState(
    () => localStorage.getItem("vector.calculationSparks") === "true",
  );
  const sparkEmitter = useRef<SparkEmitter | null>(null);
  useEffect(() => {
    if (!calculationSparks) sparkEmitter.current?.dispose();
    return () => sparkEmitter.current?.dispose();
  }, [calculationSparks]);
  const [ordnanceSize, setOrdnanceSize] = usePreference("ordnanceSize", "All sizes");
  const [weaponSize, setWeaponSize] = usePreference("weaponSize", "All sizes");
  const [mappedStructures, setMappedStructures] = useState<string[]>([]);
  const [weaponCategory, setWeaponCategory] = usePreference("weaponCategory", "All weapons");
  const weaponList = useMemo(() => weaponOptions(data?.weapons ?? []), [data]);
  const availableWeaponSizes = useMemo(
    () => shipWeaponSizes(weaponList, weaponCategory),
    [weaponList, weaponCategory],
  );
  const shipList = useMemo(() => shipOptions(data?.ships ?? []), [data]);
  const [items, setItems] = useState<RecordData[]>([]);
  const viewer = useRef<ViewerHandle>(null),
    generation = useRef(0);
  const initialize = (d: Dataset, saved?: Scenario) => {
    setData(d);
    if (!d.weapons.length || !d.ships.length) { setScenario(null); return; }
    const selectableShips = shipOptions(d.ships);
    const previous = saved ?? scenario;
    if (previous && data) {
      const remap = (oldRows: RecordData[], newRows: RecordData[], id: string) => newRows.find(r => r.uuid === id)?.uuid ?? newRows.find(r => r.class_name && r.class_name === oldRows.find(v => v.uuid === id)?.class_name)?.uuid;
      const shipId = remap(data.ships, selectableShips, previous.ship_id);
      const groups = previous.groups.map(g => ({ ...g, weapon_id: remap(data.weapons, d.weapons, g.weapon_id) }));
      if (shipId && groups.every(g => g.weapon_id)) saved = { ...previous, build: d.build, ship_id: shipId, groups: groups as Scenario["groups"], path: null };
    }
    const ship = selectableShips.find((s) => s.class_name === "AEGS_Gladius") ?? selectableShips.find((s) => s.name === "Gladius") ?? selectableShips[0];
    const weapon =
      d.weapons.find((w) => w.class_name === "GATS_BallisticGatling_S3") ?? d.weapons.find((w) => w.name.includes("Mantis GT-220")) ?? weaponOptions(d.weapons)[0] ?? d.weapons[0];
    setScenario(
      saved?.build === d.build &&
        selectableShips.some((s) => s.uuid === saved.ship_id) &&
        saved.groups.every((g) => d.weapons.some((w) => w.uuid === g.weapon_id))
        ? saved
        : {
            build: d.build,
            groups: [
              {
                weapon_id: weapon.uuid,
                quantity: 4,
                mode: "continuous",
                ammo_limit: null,
              },
            ],
            ship_id: ship.uuid,
            component_id:
              ship.ports?.find((p: RecordData) => p.type === "PowerPlant")
                ?.name ?? null,
            shield: 1,
            armor: 1,
            distance: 500,
            path: null,
          },
    );
    setCalculationViews({});
    generation.current++;
  };
  useEffect(() => {
    (async () => {
      try {
        const d = isTauri()
          ? await invoke<Dataset>("dataset")
          : { build: "", channel: "live", refreshed: "", weapons: [], ships: [] };
        const saved = isTauri()
          ? await invoke<Scenario>("load_scenario")
          : null;
        initialize(d, saved ?? undefined);
        if (!isTauri())
          setNotice(
            "Browser preview: catalogue and geometry are live. Combat calculations require the Windows application.",
          );
      } catch (e) {
        setNotice(errorText(e));
      }
    })();
  }, []);
  const ship = data?.ships.find((s) => s.uuid === scenario?.ship_id);
  const structures = useMemo(() => structuralParts(ship), [ship]);
  const slots = useMemo(() => shipSlots(ship), [ship]);
  const overrides: Overrides = scenario?.simulation?.loadout ?? {};
  const geometry = useMemo(
    () => activeGeometry(stockGeometry, slots, overrides, items),
    [stockGeometry, slots, scenario?.simulation?.loadout, items],
  );
  useEffect(() => {
    setReady(false);
    setMappedStructures([]);
  }, [geometry]);
  useEffect(() => {
    let cancelled = false;
    setItems([]);
    if (!data?.build) return;
    (async () => {
      const catalogue: RecordData[] = isTauri()
        ? await invoke("component_catalogue")
        : [];
      if (cancelled) return;
      const current = [...catalogue, ...data.weapons].filter(
        (i) => i.version === data.build,
      );
      setItems(current);
      const invalid = Object.entries(overrides).filter(([id, uuid]) => {
        const slot = slots.find((p) => p.id === id),
          item = current.find((i) => i.uuid === uuid);
        const dimensions =
          item?.dimension?.true_dimension ?? item?.dimension?.dimensions;
        return (
          !slot ||
          !item ||
          !compatible(slot, item, data.build) ||
          !dimensions ||
          ![dimensions.width, dimensions.height, dimensions.length].every(
            (x) => typeof x === "number" && x > 0,
          )
        );
      });
      if (invalid.length) {
        const valid = { ...overrides };
        invalid.forEach(([id]) => delete valid[id]);
        setScenario((s) =>
          s
            ? {
                ...s,
                simulation: { ...s.simulation, loadout: valid },
                path: null,
              }
            : s,
        );
        setCalculationViews({});
        generation.current++;
        setNotice(
          "LOADOUT ITEM UNAVAILABLE IN CURRENT BUILD — incompatible overrides restored to stock.",
        );
      }
    })().catch((e) => !cancelled && setNotice(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [data?.build, ship?.uuid]);
  const ports: RecordData[] = [];
  function flatten(ps: RecordData[] | undefined, prefix = "") {
    for (const p of ps ?? []) {
      if (p.equipped_item_uuid && isCoreComponent(p as { type: string }))
        ports.push({ ...p, id: prefix + p.name });
      flatten(p.ports, `${prefix}${p.name}/`);
    }
  }
  flatten(ship?.ports);
  for (const port of ports)
    port.equipped_item = installedItem(port, overrides, items);
  for (const c of geometry?.components ?? []) {
    if (!isCoreComponent(c)) continue;
    const existing = ports.find((p) => p.id === c.id);
    if (existing) Object.assign(existing, c);
    else ports.push({ ...c, name: c.display_name ?? c.id });
  }
  for (const p of structures)
    ports.push({
      ...p,
      type: "StructuralPart",
      health: p.max_hp,
      target_class: "HULL",
    });
  ports.sort(
    (a, b) =>
      targetClass(a).localeCompare(targetClass(b)) || a.id.localeCompare(b.id),
  );
  useEffect(() => {
    if (
      !scenario ||
      !ports.length ||
      ports.some((p) => p.id === scenario.component_id)
    )
      return;
    const preferred = ports.find((p) => p.type === "PowerPlant") ?? ports[0];
    setScenario((s) =>
      s ? { ...s, component_id: preferred.id, path: null } : s,
    );
    setCalculationViews({});
  }, [ship?.uuid, geometry, scenario?.component_id]);
  useEffect(() => {
    let cancelled = false;
    setGeometry(null);
    setGeometryPending(true);
    setReady(false);
    setCalculationViews({});
    if (!ship || !data) { setGeometryPending(false); return; }
    const urls: string[] = [];
    (async () => {
      if (isTauri()) {
        const imported = await invoke<GeometryData | null>("local_geometry", {
          build: data.build,
          class: ship.class_name,
        });
        if (imported) {
          validateGeometry(imported, ship.uuid, data.build);
          const get = async (file: string) => {
            const bytes = await invoke<ArrayBuffer>("geometry_asset", {
              build: data.build,
              class: ship.class_name,
              file,
            });
            const url = URL.createObjectURL(
              new Blob([bytes], { type: "model/gltf-binary" }),
            );
            urls.push(url);
            return url;
          };
          const [lods, collision] = await Promise.all([
            Promise.all(
              ["visual_lod0.glb", "visual_lod1.glb", "visual_lod2.glb"].map(
                get,
              ),
            ),
            get(imported.collision ?? "collision.glb"),
          ]);
          if (cancelled) {
            urls.forEach(URL.revokeObjectURL);
            return;
          }
          setGeometry({ ...imported, model: lods[0], lods, collision });
          return;
        }
      }
    })().catch((e) => {
      if (!cancelled) setNotice(errorText(e));
    }).finally(() => { if (!cancelled) setGeometryPending(false); });
    return () => {
      cancelled = true;
      urls.forEach(URL.revokeObjectURL);
    };
  }, [ship?.uuid, data?.build, importRevision]);
  const change = (patch: Partial<Scenario>) => {
    setReplay(null);
    generation.current++;
    setInspectedDistortion(null);
    setScenario((s) =>
      s
        ? {
            ...s,
            ...patch,
            path: null,
            ...(patch.ship_id
              ? {
                  simulation: {
                    ...(patch.simulation ?? s.simulation),
                    custom_ray: null,
                  },
                }
              : {}),
          }
        : s,
    );
    setCalculationViews({});
  };
  const selectComponent = (id: string) =>
    change({
      component_id: id,
      path: null,
      simulation: {
        ...(scenario?.simulation ?? {}),
        component_hp: null,
        hp_source: null,
        target_classification: id.startsWith("structure:")
          ? "STRUCTURAL_PART"
          : null,
        impact_part: null,
      },
    });
  const calculate = async () => {
    setReplay(null);
    if (!data || !scenario) return;
    if (tab === "FIRE SOLUTION" && geometry && !ready) {
      setNotice("Preparing updated component geometry…");
      return;
    }
    if (
      tab === "FIRE SOLUTION" &&
      aimPending &&
      !scenario.simulation?.custom_ray
    ) {
      setNotice("Click a point on the hull to set the custom shot angle.");
      return;
    }
    const requestScenario: Scenario = {
      ...scenario,
      simulation: {
        ...scenario.simulation,
        custom_aim: tab === "FIRE SOLUTION" && aimPending,
        custom_ray:
          tab === "FIRE SOLUTION" && aimPending
            ? scenario.simulation?.custom_ray
            : null,
      },
    };
    setBusy(true);
    setNotice("");
    const run = ++generation.current;
    try {
      let r: Calculation | null = isTauri()
        ? await invoke("calculate", {
            scenario: { ...requestScenario, path: null },
          })
        : null;
      const primary = data.weapons.find(
        (w) => w.uuid === requestScenario.groups[0].weapon_id,
      );
      const pen =
        primary?.ammunition?.penetration ??
        primary?.vehicle_weapon?.ammunition?.penetration;
      const depth =
        r?.groups[0]?.penetration.value ??
        (data.build.startsWith("4.10.") &&
        typeof pen?.base_distance === "number"
          ? pen.base_distance * (1 - requestScenario.armor)
          : null);
      const ammo = primary?.ammunition ?? primary?.vehicle_weapon?.ammunition;
      const isDistortion =
        (primary?.vehicle_weapon?.damage?.alpha?.distortion ?? 0) > 0;
      const radius = primary?.emp?.emp_radius ?? ammo?.explosion_radius?.max;
      const area =
        (isDistortion || primary?.ordnance) && typeof radius === "number"
          ? {
              inner:
                primary?.emp?.min_emp_radius ??
                ammo?.explosion_radius?.min ??
                radius,
              outer: radius,
              emp: primary?.type === "EMP",
              engagement: requestScenario.distance,
            }
          : undefined;
      let ss =
        tab === "FIRE SOLUTION"
          ? ((await viewer.current?.solve(
              requestScenario.component_id ?? "",
              depth,
              pen?.near_radius ?? 0,
              pen?.far_radius ?? 0,
              area,
              requestScenario.simulation?.custom_aim
                ? requestScenario.simulation?.custom_ray
                : undefined,
              Math.max(0, ...requestScenario.groups.map(group => data.weapons.find(weapon => weapon.uuid === group.weapon_id)?.ordnance?.explosion_radius?.max ?? 0)),
            )) ?? [])
          : [];
      if (primary?.ordnance) ss = ss.map(path => ({ ...path, depth: 0, reach: path.target_class === "EXTERIOR_COMPONENT" && path.geometric_result === "EXTERIOR_DIRECT" && !path.obstructions && path.distortion_reach === true }));
      if (isTauri()) {
        r = await invoke("calculate", {
          scenario: {
            ...requestScenario,
            simulation: {
              ...requestScenario.simulation,
              geometric_miss:
                requestScenario.simulation?.custom_aim && ss[0]
                  ? !ss[0].ray_intersects_target
                  : !!ss[0] &&
                    !["COMPONENT_INTERSECTED", "EXTERIOR_DIRECT"].includes(
                      ss[0].geometric_result,
                    ),
              direct_exterior_hit: ss[0]
                ? ss[0].geometric_result === "EXTERIOR_DIRECT"
                : null,
              path_obstructed: ss[0]?.obstructions ? true : false,
              shield_direction: ss[0]?.direction ?? null,
              shield_impact: ss[0]?.entry ?? null,
              distortion_surface_distance:
                ss[0]?.distortion_surface_distance ??
                (tab === "WEAPON LAB"
                  ? (requestScenario.simulation?.lab_path ?? 0)
                  : null),
              emp_component_distance:
                ss[0]?.emp_component_distance ??
                (tab === "WEAPON LAB"
                  ? requestScenario.distance +
                    (requestScenario.simulation?.lab_path ?? 0)
                  : null),
              blast_hull_parts: ss[0]?.blast_hull_parts ?? null,
              impact_part:
                tab === "WEAPON LAB" &&
                requestScenario.component_id?.startsWith("structure:")
                  ? requestScenario.component_id
                  : tab === "WEAPON LAB"
                    ? (requestScenario.simulation?.lab_impact_part ?? null)
                    : (ss[0]?.structural_part_id ?? null),
              impact_geometry: ss[0]?.structural_part_id
                ? {
                    mesh_id: ss[0].mesh_id,
                    triangle_id: ss[0].triangle_id,
                    confidence: "DERIVED",
                  }
                : null,
            },
            path:
              tab === "WEAPON LAB"
                ? (requestScenario.simulation?.lab_path ?? 0)
                : ss[0] &&
                    (requestScenario.simulation?.custom_aim
                      ? ss[0].ray_intersects_target
                      : ["COMPONENT_INTERSECTED", "EXTERIOR_DIRECT"].includes(
                          ss[0].geometric_result,
                        ))
                  ? ss[0].path
                  : null,
          },
        });
        await invoke("save_scenario", {
          scenario: {
            ...requestScenario,
            simulation: {
              ...requestScenario.simulation,
              custom_aim: false,
              custom_ray: null,
            },
          },
        });
      }
      if (run !== generation.current) return;
      setAimPending(false);
      setScenario((s) =>
        s
          ? {
              ...s,
              simulation: {
                ...s.simulation,
                custom_aim: requestScenario.simulation?.custom_aim,
                custom_ray: requestScenario.simulation?.custom_ray,
              },
            }
          : s,
      );
      setSolutions(ss);
      setSelected(0);
      setResult(r);
      if (impactEffects && r?.simulation?.shots?.length) launchReplay(r.simulation.shots[0], tab, ss[0] ?? null, r.simulation);
      if (!isTauri())
        setNotice(
          "Geometry solved. Launch VECTOR.exe for Rust combat calculations.",
        );
      else if (tab === "FIRE SOLUTION" && !ss.length)
        setNotice(
          "No supported geometric route. Defense calculations are available below.",
        );
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const selectSolution = async (i: number) => {
    if (!scenario) return;
    setSelected(i);
    viewer.current?.bearing(solutions[i]);
    if (isTauri()) {
      const run = ++generation.current;
      try {
        const r = await invoke<Calculation>("calculate", {
          scenario: {
            ...scenario,
            simulation: {
              ...scenario.simulation,
              shield_direction: solutions[i].direction,
              shield_impact: solutions[i].entry,
              distortion_surface_distance:
                solutions[i].distortion_surface_distance,
              emp_component_distance: solutions[i].emp_component_distance,
              blast_hull_parts: solutions[i].blast_hull_parts ?? null,
              impact_part: solutions[i].structural_part_id ?? null,
              impact_geometry: solutions[i].structural_part_id
                ? {
                    mesh_id: solutions[i].mesh_id,
                    triangle_id: solutions[i].triangle_id,
                    confidence: "DERIVED",
                  }
                : null,
            },
            path: ["COMPONENT_INTERSECTED", "EXTERIOR_DIRECT"].includes(
              solutions[i].geometric_result,
            )
              ? solutions[i].path
              : null,
          },
        });
        if (run === generation.current) setResult(r);
      } catch (e) {
        setNotice(errorText(e));
      }
    }
  };
  if (data && !scenario && (!data.weapons.length || !data.ships.length)) return <FirstRun onLoaded={d => { initialize(d); setSetupStage(3); setTab("IMPORT"); }} progress={importStatus} />;
  if (!data || !scenario)
    return (
      <div className="loading">
        <div className="brand loading-brand">
          <img src="/vector-logo.png" alt="VECTOR" />
          <span>COMBAT ANALYSIS</span>
        </div>
        <p>{notice || "Initializing portable data store…"}</p>
      </div>
    );
  const solution = solutions[selected],
    group = result?.groups[0],
    weapon = data.weapons.find((w) => w.uuid === scenario.groups[0].weapon_id),
    ammo = weapon?.ammunition ?? weapon?.vehicle_weapon?.ammunition;
  const shieldCapacities = slots
    .filter((p) => p.type === "Shield")
    .map((p) => installedItem(p, overrides, items)?.shield?.max_health);
  const activeShieldHp =
    shieldCapacities.length &&
    shieldCapacities.every((v) => typeof v === "number")
      ? shieldCapacities.reduce((a, b) => a + b, 0)
      : undefined;
  const selectedComponent = geometry?.components.find(
    (c) => c.id === scenario.component_id,
  );
  const selectedSlot = slots.find(
    (p) => p.id.toLowerCase() === scenario.component_id?.toLowerCase(),
  );
  const installed = selectedSlot
    ? installedItem(selectedSlot, overrides, items)
    : selectedComponent?.installed;
  const selectedStructure = structures.find(
    (p) => p.id === scenario.component_id,
  );
  const installedInfo = hoverFields(installed, selectedComponent);
  const candidates = selectedSlot
    ? items
        .filter((i) => compatible(selectedSlot, i, data.build))
        .filter((i) => {
          const d = i.dimension?.true_dimension ?? i.dimension?.dimensions;
          return (
            d &&
            [d.width, d.height, d.length].every(
              (x) => typeof x === "number" && x > 0,
            )
          );
        })
        .filter(
          (i, index, all) => all.findIndex((x) => x.uuid === i.uuid) === index,
        )
    : [];
  const swap = (uuid: string) => {
    if (!selectedSlot) return;
    const item = items.find((i) => i.uuid === uuid);
    if (
      uuid !== selectedSlot.equipped_item_uuid &&
      (!item || !compatible(selectedSlot, item, data.build))
    )
      return;
    const next = { ...overrides };
    if (uuid === selectedSlot.equipped_item_uuid) delete next[selectedSlot.id];
    else next[selectedSlot.id] = uuid;
    change({
      simulation: {
        ...scenario.simulation,
        loadout: next,
        component_hp: item?.durability?.health ?? null,
        disable_at_hp: null,
        hp_source: null,
      },
    });
  };
  const scale = validateScale(geometry?.bounds, ship?.dimension);
  return (
    <>
      <header>
        <div className="brand">
          <img src="/vector-logo.png" alt="VECTOR" />
          <span>COMBAT ANALYSIS</span>
        </div>
        <nav aria-label="Main navigation">
          {["FIRE SOLUTION", "WEAPON LAB", "ARMOR GATE", "IMPORT", "DATA"].map((t) => (
            <button
              key={t}
              className={tab === t ? "active" : ""}
              aria-pressed={tab === t}
              onClick={() => {
                setTab(t);
              }}
            >
              {t}
            </button>
          ))}
        </nav>
        <div className="version">
          <i /> SC {data.build}
          <small className="app-version">VECTOR 5.0</small>
          <small>Data refreshed {data.refreshed.slice(0, 10)}</small>
        </div>
      </header>
      {notice && (
        <div className="notice" role="status">
          {notice}
          <button aria-label="Dismiss message" onClick={() => setNotice("")}>
            ×
          </button>
        </div>
      )}
      <ArmorGate data={data} active={tab === "ARMOR GATE"} />
      <main className="data-page import-page" hidden={tab !== "IMPORT"}>
        <div className="eyebrow">LOCAL INSTALLATION / MODELS</div>
        <h1>Import your game data.</h1>
        <div className="data-cards dataset-first">
          <article className="active-dataset" aria-label="Active dataset">
            <span>ACTIVE DATASET</span>
            <h2>{data.build}</h2>
            <p>
              {data.weapons.length} weapons (ship + personal + EMP + ordnance) ·{" "}
              {data.ships.length} vehicles
            </p>
            <p>Channel: {data.channel.toUpperCase()} · SQLite schema 1</p>
            <button
              disabled={busy || queue.active || queue.running || !isTauri()}
              onClick={async () => {
                setBusy(true);
                try {
                  const v = await invoke<RecordData>("check_updates", { p4k: localStorage.getItem("vector.installationPath") || null });
                  setUpdate(v.data.code);
                  setUpdateLocal(v.source_kind === "LOCAL_DATACORE");
                  setNotice(
                    v.source_kind === "LOCAL_DATACORE" ? `Installed build ${v.data.code}: local combat data can be read without a catalogue download.` : v.data.code === data.build
                      ? "You have the current source build."
                      : `Available: ${v.data.code}`,
                  );
                } catch (e) {
                  setNotice(
                    `Data source unreachable — using cached ${data.build}. ${errorText(e)}`,
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              Check installed build
            </button>
            {update && (update !== data.build || updateLocal) && (
              <button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    if (updateLocal && !localStorage.getItem("vector.installationPath")) throw Error("Select the game installation before reading local data.");
                    initialize(await invoke("refresh_data", { p4k: localStorage.getItem("vector.installationPath") || null }));
                    setUpdate(null);
                    if (updateLocal) setImportStatus({state:"complete",ship:"Local catalogue",message:"Current installation statistics activated"});
                    setNotice(
                      "Validated dataset activated. Previous snapshot retained.",
                    );
                  } catch (e) {
                    if (updateLocal) setImportStatus({state:"failed",ship:"Local catalogue",message:errorText(e)});
                    setNotice(
                      `Import rejected; cached dataset retained. ${errorText(e)}`,
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? "Updating data…" : updateLocal ? `Read local data & activate ${update}` : `Download & activate ${update}`}
              </button>
            )}
            <button
              disabled={busy || queue.active || queue.running || !isTauri()}
              onClick={async () => {
                setBusy(true);
                try {
                  initialize(await invoke("rollback_data"));
                  setNotice("Previous successful database snapshot restored.");
                } catch (e) {
                  setNotice(errorText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Restore previous snapshot
            </button>
          </article>
        </div>
        {setupStage >= 3 && <section className="setup-guide" aria-label="Continue first startup">
          <h2>Finish your first setup</h2>
          <SetupSteps current={setupStage} />
          <div className="queue-controls">
            {setupStage === 3 ? <button className="primary" onClick={() => document.querySelector(".import-panel")?.scrollIntoView({ block: "start" })}>Step 3 · Choose ships to import</button> : <button className="primary" onClick={() => { setTab("FIRE SOLUTION"); setSetupStage(0); }}>Step 4 · Open Fire Solution</button>}
            <button onClick={() => setSetupStage(0)}>Dismiss guide</button>
          </div>
        </section>}
        <div className="data-jumps" role="navigation" aria-label="Data sections">
          <button onClick={() => document.querySelector(".import-panel")?.scrollIntoView({ block: "start" })}>Import ships</button>
          <button onClick={() => setTab("DATA")}>Stat changes & cosmetics</button>
        </div>
        <ImportPanel
          build={data.build}
          ships={shipList}
          queue={queue}
          blocked={catalogueImporting}
        />
        <p>
          {data.weapons[0]?.source_kind === "LOCAL_DATACORE"
            ? "Build-isolated combat data from your selected Star Citizen installation."
            : "Build-isolated records from Star Citizen Wiki. Select an installation to rebuild statistics from local files."} Missing fields remain unknown.
        </p>
      </main>
      <main className="data-page" hidden={tab !== "DATA"}>
        <div className="eyebrow">HISTORY / PERSONALIZATION / INSPECT</div>
        <h1>Data & customization.</h1>
        <ChangeViewer revision={`${data.build}:${data.refreshed}`} active={tab === "DATA"} />
        <div className="data-cards">

          <article>
            <span>COSMETICS</span>
            <p>Googly Eyes</p>
            <button
              title="Enhances targeting accuracy."
              aria-pressed={googlyEyes}
              onClick={() => {
                const next = !googlyEyes;
                setGooglyEyes(next);
                localStorage.setItem("vector.googlyEyes", String(next));
              }}
            >
              GOOGLY EYES · {googlyEyes ? "ON" : "OFF"}
            </button>
            <p>Impact replay</p>
            <button aria-pressed={impactEffects} onClick={() => setImpactEffects(value => !value)}>IMPACT NUMBERS & WAKES · {impactEffects ? "ON" : "OFF"}</button>
            <p className="muted">Automatically animate the first shot after calculation, or play a selected timeline shot. Default slow motion separates each damaging stage.</p>
            <p>Calculation Sparks</p>
            <button
              aria-pressed={calculationSparks}
              onClick={() => {
                const next = !calculationSparks;
                setCalculationSparks(next);
                localStorage.setItem("vector.calculationSparks", String(next));
              }}
            >
              CALCULATION SPARKS · {calculationSparks ? "ON" : "OFF"}
            </button>
          </article>

        </div>
        <PreferenceDetails preference={"data.source"}>
          <summary>
            Inspect selected weapon source record — {weapon?.name}
          </summary>
          <pre>
            {JSON.stringify(
              {
                game_version: data.build.split("-")[0],
                game_build: data.build,
                source: weapon?.source ?? (data.weapons[0]?.source_kind === "LOCAL_DATACORE" ? "Local Data.p4k / DataCore" : "Cached dataset"),
                last_updated: data.refreshed,
                record: weapon,
              },
              null,
              2,
            )}
          </pre>
        </PreferenceDetails>
        <PreferenceDetails preference={"data.target"}>
          <summary>Inspect selected target — {ship?.name}</summary>
          <pre>
            {JSON.stringify(
              {
                game_version: data.build.split("-")[0],
                game_build: data.build,
                source: "https://api.star-citizen.wiki/api",
                last_updated: data.refreshed,
                record: ship,
              },
              null,
              2,
            )}
          </pre>
        </PreferenceDetails>
        <PreferenceDetails preference={"data.geometry"}>
          <summary>Import component geometry metadata</summary>
          <p>
            Version 1 geometry JSON must match the selected ship UUID and build.
            Coordinates are metres, +Y up, −Z forward. Uses this ship’s existing
            hull. Convex volumes are retained as metadata; this version queries
            oriented boxes.
          </p>
          <input
            aria-label="Import geometry"
            type="file"
            accept=".json"
            onChange={async (e) => {
              try {
                const f = e.target.files?.[0];
                if (!f) return;
                if (f.size > 2e6) throw Error("Geometry file exceeds 2 MB");
                const g = JSON.parse(await f.text());
                validateGeometry(g, scenario.ship_id, data.build);
                if (!geometry)
                  throw Error(
                    "A supported hull is required for component-only import",
                  );
                setGeometry({
                  ...g,
                  model: geometry.model,
                  bulkheads: g.bulkheads ?? [],
                });
                setNotice("Geometry imported for this session.");
                setResult(null);
                setSolutions([]);
              } catch (e) {
                setNotice(errorText(e));
              }
            }}
          />
        </PreferenceDetails>
        <article className="about">
          <h3>Unofficial community project</h3>
          <p>
            Not affiliated with Cloud Imperium Games or Roberts Space
            Industries. Star Citizen and its game data belong to their
            respective owners. No client access, memory reading, injection, or
            gameplay automation.
          </p>
          <p>
            Sources:{" "}
            <a
              href="https://api.star-citizen.wiki/developers"
              target="_blank"
              rel="noreferrer"
            >
              Star Citizen Wiki API
            </a>{" "}
            ·{" "}
            <a
              href="https://github.com/octfx/ScDataDumper"
              target="_blank"
              rel="noreferrer"
            >
              ScDataDumper
            </a>{" "}
            ·{" "}
            <a
              href="https://github.com/StarCitizenWiki/scunpacked-data"
              target="_blank"
              rel="noreferrer"
            >
              scunpacked-data
            </a>
          </p>
          <p>
            All state, raw caches and WebView profile are stored in the persistent
            VECTOR cache outside the app folder. No proprietary production meshes are bundled.
          </p>
        </article>
      </main>
      <main className={`workspace${attackerCollapsed ? " attacker-collapsed" : ""}${targetCollapsed ? " target-collapsed" : ""}`} hidden={tab === "DATA" || tab === "IMPORT" || tab === "ARMOR GATE"}>
        <aside className={`attacker${attackerCollapsed ? " is-collapsed" : ""}`}>
          <button className="panel-collapse" aria-label={attackerCollapsed ? "Expand attacker panel" : "Collapse attacker panel"} aria-expanded={!attackerCollapsed} onClick={() => setAttackerCollapsed(value => !value)}>{attackerCollapsed ? "ATTACKER ›" : "‹"}</button>
          <div className="panel-title">
            <h2>ATTACKER</h2>
            <small>WEAPON CONFIGURATION</small>
          </div>
          <h2>Fire groups</h2>
          <div className="weapon-source-filters">
            <label>
              Weapon source
              <select
                aria-label="Weapon source"
                value={weaponCategory}
                onChange={(e) => setWeaponCategory(e.target.value)}
              >
                <option>All weapons</option>
                <option>Ship Weapons</option>
                <option>Personal / Anti-Vehicle</option>
                <option>EMP Devices</option>
                <option>Ordnance</option>
              </select>
            </label>
            {["Ship Weapons", "Ordnance"].includes(weaponCategory) && (
              <label>
                Size
                <select
                  aria-label={weaponCategory === "Ordnance" ? "Ordnance size" : "Ship weapon size"}
                  value={weaponCategory === "Ordnance" ? ordnanceSize : weaponSize}
                  onChange={(e) => weaponCategory === "Ordnance" ? setOrdnanceSize(e.target.value) : setWeaponSize(e.target.value)}
                >
                  <option>All sizes</option>
                  {availableWeaponSizes.map((size) => (
                    <option key={size} value={String(size)}>
                      S{size}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {scenario.groups.map((g, i) => {
            const w = data.weapons.find((w) => w.uuid === g.weapon_id);
            return (
              <section className="group" key={i}>
                <div className="group-title">
                  GROUP {String(i + 1).padStart(2, "0")}{" "}
                  {i === 0 && <small>PATH WEAPON</small>}
                  {scenario.groups.length > 1 && (
                    <button
                      title="Remove group"
                      onClick={() =>
                        change({
                          groups: scenario.groups.filter((_, j) => i !== j),
                        })
                      }
                    >
                      ×
                    </button>
                  )}
                </div>
                <SearchSelect
                  label="Weapon"
                  currentName={
                    weaponList.find((w) => w.uuid === g.weapon_id)
                      ?.selection_name ?? (w ? weaponName(w) : undefined)
                  }
                  items={weaponList
                    .filter(
                      (w) =>
                        weaponCategory === "All weapons" ||
                        (classifyWeapon(w) === weaponCategory &&
                          (!["Ship Weapons", "Ordnance"].includes(weaponCategory) ||
                            (weaponCategory === "Ordnance" ? ordnanceSize : weaponSize) === "All sizes" ||
                            w.size === Number(weaponCategory === "Ordnance" ? ordnanceSize : weaponSize))),
                    )
                    .map((w) => ({
                      id: w.uuid,
                      name:
                        w.type === "EMP"
                          ? `${w.selection_name} · ${(w.source_ships ?? []).join(", ")}`
                          : w.selection_name,
                      group: classifyWeapon(w),
                    }))}
                  value={g.weapon_id}
                  onChange={(id) => {
                    const selectedWeapon = data.weapons.find(
                      (w) => w.uuid === id,
                    );
                    const personal =
                      selectedWeapon?.type === "WeaponPersonal" ||
                      selectedWeapon?.type === "EMP";
                    const range = selectedWeapon?.vehicle_weapon?.range;
                    const distance =
                      personal && typeof range === "number"
                        ? Math.min(scenario.distance, range)
                        : scenario.distance;
                    if (distance !== scenario.distance)
                      setNotice(
                        `Engagement distance set to ${distance} m to match ${selectedWeapon?.name}'s sourced range.`,
                      );
                    change({
                      distance,
                      groups: scenario.groups.map((g, j) =>
                        i === j
                          ? {
                              ...g,
                              weapon_id: id,
                              quantity: personal ? 1 : g.quantity,
                              mode:
                                selectedWeapon?.personal_weapon?.charge ||
                                selectedWeapon?.type === "EMP"
                                  ? "full"
                                  : "continuous",
                              ammo_limit: null,
                            }
                          : g,
                      ),
                    });
                  }}
                />
                <div className="row">
                  <label>
                    Quantity
                    <input
                      aria-label={`Group ${i + 1} quantity`}
                      type="number"
                      min={1}
                      max={100}
                      value={g.quantity}
                      onChange={(e) =>
                        change({
                          groups: scenario.groups.map((g, j) =>
                            i === j
                              ? { ...g, quantity: Number(e.target.value) }
                              : g,
                          ),
                        })
                      }
                    />
                  </label>
                  <div className="weapon-meta">
                    SIZE {w?.size ?? "—"}
                    <strong>{w?.vehicle_weapon?.type ?? "Unknown type"}</strong>
                  </div>
                </div>
                <div className="mini-stats">
                  <span>
                    {w?.beam ? "BEAM DPS" : w?.ordnance ? "PAYLOADS" : "RPM"}{" "}
                    <b>
                      {fmt(
                        w?.beam
                          ? Object.values(w.beam.dps ?? {}).reduce(
                              (a: number, b: any) => a + Number(b),
                              0,
                            )
                          : w?.ordnance
                            ? w.ordnance.capacity
                            : w?.vehicle_weapon?.rpm,
                        0,
                      )}
                    </b>
                  </span>
                  <span>
                    {w?.beam ? "CONTINUOUS" : (w?.vehicle_weapon?.pellets_per_shot ?? 1) > 1 ? "ALPHA / PROJECTILE" : "ALPHA"}{" "}
                    <b>
                      {w?.beam
                        ? "DPS × time"
                        : fmt(
                            w?.type === "WeaponPersonal" &&
                              !w?.ordnance &&
                              g.mode === "minimum"
                              ? w.personal_weapon.damage.alpha_total /
                                  w.personal_weapon.charge_modifier.damage
                              : w?.vehicle_weapon?.damage?.alpha_total,
                          )}
                    </b>
                  </span>
                  <span>
                    {w?.ordnance ? "BLAST OUTER" : "BASE PENETRATION"}{" "}
                    <b>
                      {fmt(
                        w?.ordnance
                          ? w.ordnance.explosion_radius?.max
                          : (w?.ammunition ?? w?.vehicle_weapon?.ammunition)
                              ?.penetration?.base_distance,
                        3,
                      )}{" "}
                      m
                    </b>
                  </span>
                  <span>
                    {w?.ordnance ? "BLAST INNER" : "CORE RADIUS"}{" "}
                    <b>
                      {fmt(
                        w?.ordnance
                          ? w.ordnance.explosion_radius?.min
                          : (w?.ammunition ?? w?.vehicle_weapon?.ammunition)
                              ?.penetration?.near_radius,
                        3,
                      )}{" "}
                      m
                    </b>
                  </span>
                </div>
                {scenario.distance > (w?.vehicle_weapon?.range ?? Infinity) && (
                  <p className="fail">
                    OUT OF RANGE · This weapon reaches{" "}
                    {fmt(w?.vehicle_weapon?.range)} m. Its projectiles deliver
                    no impact damage at {fmt(scenario.distance)} m.
                  </p>
                )}
                {w?.personal_weapon?.charge && (
                  <label>
                    Charge level
                    <select
                      aria-label="Charge level"
                      value={g.mode}
                      onChange={(e) =>
                        change({
                          groups: scenario.groups.map((g, j) =>
                            i === j ? { ...g, mode: e.target.value } : g,
                          ),
                        })
                      }
                    >
                      <option value="minimum">Minimum</option>
                      <option
                        value="partial"
                        disabled={
                          w.personal_weapon?.charge?.interpolate_bonus !== 1
                        }
                      >
                        Partial · source interpolation unavailable
                      </option>
                      <option value="full">Full charge</option>
                      <option value="overcharge">
                        Overcharge · same sourced maximum alpha
                      </option>
                    </select>
                    <small>
                      Charge {fmt(w.personal_weapon?.charge?.time)} s · Cooldown{" "}
                      {fmt(w.personal_weapon?.charge?.cooldown_time)} s ·
                      Magazine {w.personal_weapon?.capacity}
                    </small>
                  </label>
                )}
                {w?.emp && (
                  <p>
                    EMP · {(w.source_ships ?? []).join(", ")}
                    <br />
                    Radius {fmt(w.emp.min_emp_radius)}–{fmt(w.emp.emp_radius)} m
                    · Charge {fmt(w.emp.charge_duration)} s · Unleash{" "}
                    {fmt(w.emp.unleash_duration)} s · Cooldown{" "}
                    {fmt(w.emp.cooldown_duration)} s
                  </p>
                )}
                {w?.ammunition?.explosion_radius &&
                  (w?.vehicle_weapon?.damage?.alpha?.distortion ?? 0) > 0 && (
                    <p className="distortion-text">
                      Distortion area: {fmt(w.ammunition.explosion_radius.min)}–
                      {fmt(w.ammunition.explosion_radius.max)} m from impact.
                      Shield blocked; bypasses hull and armor.
                    </p>
                  )}
                <PreferenceDetails preference={`weapon.advanced.${i}`}>
                  <summary>Advanced</summary>
                  <label>
                    Firing model
                    <select
                      disabled={w?.type === "WeaponPersonal"}
                      value={g.mode}
                      onChange={(e) =>
                        change({
                          groups: scenario.groups.map((g, j) =>
                            i === j ? { ...g, mode: e.target.value } : g,
                          ),
                        })
                      }
                    >
                      {w?.type === "WeaponPersonal" && (
                        <option value={g.mode}>Charged · {g.mode}</option>
                      )}
                      <option value="continuous">Continuous nominal</option>
                      <option value="burst">Burst nominal</option>
                      <option value="sustained">
                        Source 60-second sustained
                      </option>
                    </select>
                  </label>
                  <label>
                    Ammunition per weapon (optional)
                    <input
                      type="number"
                      min={0}
                      value={g.ammo_limit ?? ""}
                      onChange={(e) =>
                        change({
                          groups: scenario.groups.map((g, j) =>
                            i === j
                              ? {
                                  ...g,
                                  ammo_limit:
                                    e.target.value === ""
                                      ? null
                                      : Number(e.target.value),
                                }
                              : g,
                          ),
                        })
                      }
                    />
                  </label>
                  <p>
                    Ammo limits report nominal firing duration. Depletion times
                    do not simulate ammunition exhaustion. Capacitor allocation
                    is unavailable without an attacker loadout.
                  </p>
                </PreferenceDetails>
              </section>
            );
          })}
          <button
            className="add"
            disabled={scenario.groups.length >= 16}
            onClick={() =>
              change({
                groups: [
                  ...scenario.groups,
                  { ...scenario.groups[0], quantity: 1 },
                ],
              })
            }
          >
            + Add fire group
          </button>
          <div className="distance">
            <label>
              Engagement distance <b>{scenario.distance} m</b>
              <input
                type="number"
                min={0}
                max={100000}
                value={scenario.distance}
                onChange={(e) => change({ distance: Number(e.target.value) })}
              />
            </label>
            <p>
              Range limit applied. Distortion area falloff is calculated;
              projectile-flight falloff and spread are not simulated.
            </p>
          </div>
        </aside>
        <section className="center">
          <div className="viewer-heading" hidden={tab !== "WEAPON LAB"}>
            <div>
              <div className="eyebrow">
                {tab === "FIRE SOLUTION"
                  ? "TARGET GEOMETRY / LOCAL MODEL"
                  : "DEFENSE ANALYSIS / CURRENT STATE"}
              </div>
              <h1>{ship?.name}</h1>
              <p>
                {ship?.manufacturer?.name ?? "Unknown manufacturer"}{" "}
                <span>
                  {" "}
                  /{" "}
                  {tab === "FIRE SOLUTION"
                    ? "COMPONENT / STRUCTURE STUDY"
                    : "WEAPON LAB"}
                </span>
              </p>
            </div>
          </div>
          <div className="fire-view" hidden={tab !== "FIRE SOLUTION"}>
            <div
              className={`viewport-wrap${viewerExpanded ? " expanded" : ""}`}
            >
              <div className="ship-view-label">
                <h1>{ship?.name}</h1>
                <p>
                  {ship?.manufacturer?.name ?? "Unknown manufacturer"} · Local
                  model
                  {geometry?.source_game_build && geometry.source_game_build !== data.build && (
                    <span title={`Geometry: ${geometry.source_game_build}. Statistics: ${data.build}.`}> · Geometry build {geometry.source_game_build.split('.').pop()}</span>
                  )}
                </p>
              </div>
              <button
                className="expand-viewer"
                aria-label={
                  viewerExpanded
                    ? "Restore compact ship view"
                    : "Expand ship view"
                }
                aria-pressed={viewerExpanded}
                onClick={() =>
                  setViewerExpanded((previous) => {
                    const next = !previous;
                    localStorage.setItem("vector.viewerExpanded", String(next));
                    return next;
                  })
                }
              >
                {viewerExpanded ? "↙ Compact view" : "↗ Expand view"}
              </button>
              <Viewer
                ref={viewer}
                geometry={geometry}
                active={tab === "FIRE SOLUTION"}
                googlyEyes={googlyEyes}
                replay={replay}
                onCloseReplay={() => setReplay(null)}
                areaInner={
                  weapon?.emp?.min_emp_radius ??
                  ammo?.explosion_radius?.min ??
                  ammo?.explosion_radius?.max
                }
                areaOuter={
                  weapon?.emp?.emp_radius ?? ammo?.explosion_radius?.max
                }
                areaEmp={weapon?.type === "EMP"}
                engagementDistance={scenario.distance}
                structuralParts={structures}
                onStructureReady={setMappedStructures}
                structuralState={replay?.structuralState ?? viewerResult?.simulation?.structural_parts}
                componentHp={
                  replay ? replay.shot.component_after : viewerResult?.simulation?.shots?.at(-1)?.component_after
                }
                componentMaxHp={replay ? replay.componentMaxHp : viewerResult?.simulation?.component_initial}
                distortionCharge={
                  replay?.shot.distortion_charge ?? inspectedDistortion?.charge ??
                  viewerResult?.simulation?.distortion_charge ??
                  0
                }
                distortionShutdown={
                  replay?.shot.distortion_shutdown ?? inspectedDistortion?.shutdown ??
                  viewerResult?.simulation?.distortion_shutdown ??
                  false
                }
                component={scenario.component_id ?? ""}
                solution={viewerSolution}
                disabled={replay ? replay.shot.target_state === "DESTROYED" || replay.shot.component_after <= scenario.simulation?.disable_at_hp :
                  viewerResult?.simulation?.shots?.at(-1)?.component_after <=
                    scenario.simulation?.disable_at_hp ||
                  viewerResult?.simulation?.destroyed != null
                }
                onSelect={selectComponent}
                customAim={aimPicking}
                aimRay={
                  scenario.simulation?.custom_aim
                    ? scenario.simulation?.custom_ray
                    : null
                }
                onAim={(ray) => {
                  setAimPicking(false);
                  setAimPending(true);
                  change({
                    component_id:
                      scenario.component_id?.startsWith("structure:") &&
                      ray.part
                        ? ray.part
                        : scenario.component_id,
                    simulation: {
                      ...scenario.simulation,
                      custom_aim: true,
                      custom_ray: ray,
                    },
                  });
                  setNotice(
                    "Custom angle set. Calculate to resolve this hull impact.",
                  );
                }}
                onReady={() => setReady(true)}
              />
              {aimPicking && (
                <div className="aim-prompt" role="status">
                  Click the hull to set one shot angle · Esc to cancel
                </div>
              )}
              {!geometry && <div className="geometry-badge">Import a ship model in IMPORT to view geometry.</div>}
            </div>
            <div className="solution-strip">
              <div>
                <span>
                  {scenario.simulation?.custom_aim
                    ? "CUSTOM SHOT BEARING"
                    : "RECOMMENDED BEARING"}
                </span>
                <strong>{solution?.bearing ?? "Awaiting calculation"}</strong>
              </div>
              <div>
                <span>HULL → COMPONENT</span>
                <strong>
                  {solution &&
                  scenario.simulation?.custom_aim &&
                  !solution.ray_intersects_target
                    ? "Ray misses selected target"
                    : solution
                      ? scenario.simulation?.custom_aim
                        ? `Ray intersects target · ${fmt(solution.path, 2)} m`
                        : `${fmt(solution.path, 2)} m`
                      : "—"}
                </strong>
              </div>
              <div>
                <span>INCIDENCE FROM NORMAL</span>
                <strong>{solution ? `${fmt(solution.angle)}°` : "—"}</strong>
              </div>
            </div>
          </div>
          <div className="lab-intro" hidden={tab !== "WEAPON LAB"}>
            <div className="crosshair">⊕</div>
            <h2>Weapon vs. defense</h2>
            <p>
              Evaluate every fire group independently and as a combined volley.
              Use shield and armor state to explore the model’s assumptions.
            </p>
            <p>
              Component targeting and time to disable require additional
              geometry and verified health data. They are distinct from ship
              destruction.
            </p>
          </div>
          <div className="solution-card">
            {scenario.component_id?.startsWith("structure:") && (
              <p>
                {structures.find((p) => p.id === scenario.component_id)?.class}{" "}
                ·{" "}
                {fmt(
                  structures.find((p) => p.id === scenario.component_id)
                    ?.max_hp,
                  0,
                )}{" "}
                HP ·{" "}
                {solution?.structural_part_id
                  ? "DERIVED REGION"
                  : "STRUCTURAL PART GEOMETRY UNAVAILABLE"}
              </p>
            )}
            <dl>
              <dt>Entry structural part</dt>
              <dd>
                {structures.find((p) => p.id === solution?.structural_part_id)
                  ?.name ?? "STRUCTURAL PART GEOMETRY UNAVAILABLE"}
              </dd>
              <dt>Entry structural HP</dt>
              <dd>
                {fmt(
                  structures.find((p) => p.id === solution?.structural_part_id)
                    ?.max_hp,
                  0,
                )}
              </dd>
              {solution?.distortion_reach != null ? (
                <>
                  <dt>
                    {weapon?.ordnance
                      ? "Blast area distance"
                      : "Distortion area distance"}
                  </dt>
                  <dd>
                    {fmt(
                      weapon?.type === "EMP"
                        ? solution.emp_component_distance
                        : solution.distortion_surface_distance,
                      3,
                    )}{" "}
                    m
                  </dd>
                  <dt>Area reach</dt>
                  <dd>
                    {weapon?.ordnance && solution.target_class !== "EXTERIOR_COMPONENT"
                      ? "Hull blocks blast to internal components"
                      : solution.distortion_reach
                      ? "Inside area · shields still apply"
                      : "Outside area"}
                  </dd>
                  <dt>Hull / armor</dt>
                  <dd>
                    {weapon?.ordnance
                      ? "Blast does not penetrate hull; internal components protected"
                      : "Bypassed for electrical load; no durability damage"}
                  </dd>
                </>
              ) : (
                <>
                  <dt>Armor deflection</dt>
                  <dd
                    className={
                      group?.deflection.startsWith("FAIL") ? "fail" : "pass"
                    }
                  >
                    {group?.deflection ?? "—"}
                  </dd>
                  <dt>Weapon base penetration</dt>
                  <dd>{fmt(ammo?.penetration?.base_distance, 3)} m</dd>
                  <dt>Cone radii (near / far)</dt>
                  <dd>
                    {fmt(ammo?.penetration?.near_radius, 3)} /{" "}
                    {fmt(ammo?.penetration?.far_radius, 3)} m
                  </dd>
                  <dt>Estimated surviving depth</dt>
                  <dd>{fmt(group?.penetration.value, 3)} m</dd>
                  <dt>Hull entry → component</dt>
                  <dd>
                    {solution &&
                    scenario.simulation?.custom_aim &&
                    !solution.ray_intersects_target
                      ? "Ray misses selected target"
                      : solution?.geometric_result === "EXTERIOR_DIRECT"
                        ? "Direct exterior intersection"
                        : `${fmt(solution?.path, 3)} m`}
                  </dd>
                  <dt>Current remaining / shortfall</dt>
                  <dd>
                    {solution &&
                    scenario.simulation?.custom_aim &&
                    !solution.ray_intersects_target
                      ? "No component intersection"
                      : solution && group?.penetration.value != null
                        ? group.penetration.value >= solution.path
                          ? `${fmt(group.penetration.value - solution.path, 3)} m remaining`
                          : `${fmt(solution.path - group.penetration.value, 3)} m short`
                        : "Unknown"}
                  </dd>
                </>
              )}
              <dt>
                {weapon?.beam
                  ? "First beam interval with reach"
                  : "First projectile with reach"}
              </dt>
              <dd>
                {result?.simulation?.first_reach_projectile == null
                  ? "Not reached in simulation"
                  : `#${result.simulation.first_reach_projectile} · ${fmt(result.simulation.first_reach_time, 3)} s`}
              </dd>
              <dt>Component damage / hit</dt>
              <dd>{fmt(group?.component_hit.value)}</dd>
              <dt>Component damage</dt>
              <dd>{fmt(result?.component_dps.value)} DPS</dd>
              <dt>Time to disable component</dt>
              <dd>
                {fmt(result?.simulation?.disabled)}
                {result?.simulation?.disabled != null ? " s" : ""}
              </dd>
            </dl>
            {solution && (
              <PreferenceDetails preference={"solution.why"}>
                <summary>Why this point?</summary>
                <p>
                  {solution.distortion_reach != null ? (
                    weapon?.ordnance ? (
                      "Blast paths prioritize components inside the sourced impact radius. Shield and armor reduction apply before explosive area damage reaches the selected component. Secondary splash onto other components is not modeled."
                    ) : (
                      "Area ranking prioritizes components inside the sourced radius, then shorter distance from the area origin and lower incidence angle. The area origin is hull impact for distortion projectiles and attacker position for EMP. Hull and bulkheads do not obstruct electrical load."
                    )
                  ) : (
                    <>
                      The route begins at the first exterior hull collision and
                      ends at the oriented component surface. Collision-mesh
                      hull layers remain part of that measured distance;
                      separately modeled bulkheads block the route. Ranking
                      prioritizes current geometric reach, then fewer modeled
                      bulkhead obstructions, shorter path and lower incidence
                      angle. Score = reach × 10,000 − obstructions × 1,000 −
                      path metres × 10 − angle / 90.
                    </>
                  )}
                </p>
                <p>
                  Armor is uniform across this model. Material attenuation
                  and damage-volume equivalence are unverified. This is a
                  geometric candidate, not a verified in-game weak point.
                </p>
              </PreferenceDetails>
            )}
          </div>
          <div className="results">
            {tab === "WEAPON LAB" &&
              !scenario.component_id?.startsWith("structure:") && (
                <label>
                  Hull impact part (lab assumption)
                  <select
                    aria-label="Hull impact part"
                    value={scenario.simulation?.lab_impact_part ?? ""}
                    onChange={(e) =>
                      change({
                        simulation: {
                          ...scenario.simulation,
                          lab_impact_part: e.target.value || null,
                        },
                      })
                    }
                  >
                    <option value="">
                      Unspecified · structural HP remains unknown
                    </option>
                    {structures.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {fmt(p.max_hp)} HP
                      </option>
                    ))}
                  </select>
                  <small>
                    This section receives the hull damage; the selected
                    component remains subject to penetration distance.
                  </small>
                </label>
              )}
            <SimulationControls scenario={scenario} change={change} />
            <div hidden={tab !== "FIRE SOLUTION"}>
              <SimulationPanel
                result={fireView.result}
                onInspectDistortion={setInspectedDistortion}
                impactEffects={impactEffects}
                onImpactEffectsChange={setImpactEffects}
                onReplay={shot => playShot(shot, "FIRE SOLUTION")}
              />
            </div>
            <div hidden={tab !== "WEAPON LAB"}>
              <SimulationPanel
                result={calculationViews["WEAPON LAB"]?.result ?? null}
                impactEffects={impactEffects}
                onImpactEffectsChange={setImpactEffects}
                onReplay={shot => playShot(shot, "WEAPON LAB")}
              />
            </div>
            <div className="section-heading">
              <h3>Initial-state reference</h3>
              <span>
                {result ? "CURRENT STATE · ESTIMATES" : ""}
              </span>
            </div>
            <div className="stats">
              <Stat label="Weapon output" m={result?.dps} unit="DPS" />
              <Stat
                label="Shield-effective"
                m={result?.shield_dps}
                unit="DPS"
              />
              <Stat label="Shield leakage" m={result?.leakage} unit="DPS" />
              <Stat
                label="Shield depletion"
                m={result?.shield_seconds}
                unit="s"
              />
              <Stat label="Armor damage" m={result?.armor_dps} unit="DPS" />
              <Stat
                label="Armor depletion"
                m={result?.armor_seconds}
                unit="s"
              />
            </div>
            {result && (
              <PreferenceDetails preference={"solution.initial"}>
                <summary>Initial snapshot & all fire groups</summary>
                {result.groups.map((g, i) => (
                  <div className="group-results" key={i}>
                    <h4>
                      Group {i + 1} ·{" "}
                      {data.weapons.find((w) => w.uuid === g.weapon_id)?.name} ×{" "}
                      {g.quantity}
                    </h4>
                    <div className="stats">
                      <Stat label="Output" m={g.dps} unit="DPS" />
                      <Stat label="Shield damage" m={g.shield_dps} unit="DPS" />
                      <Stat label="Leakage" m={g.leakage} unit="DPS" />
                      <Stat label="Per projectile" m={g.alpha} />
                      <Stat label="Required threshold" m={g.threshold} />
                      <Stat label="Armor damage" m={g.armor_dps} unit="DPS" />
                      <Stat
                        label="Penetration depth"
                        m={g.penetration}
                        unit="m"
                      />
                      <Stat label="Component / hit" m={g.component_hit} />
                      <Stat
                        label="Ammo duration"
                        m={g.ammunition_seconds}
                        unit="s"
                      />
                    </div>
                    <p
                      className={
                        g.deflection.startsWith("FAIL") ? "fail" : "pass"
                      }
                    >
                      Deflection: {g.deflection}
                    </p>
                    <p>
                      Per volley alpha: {fmt((g.alpha.value ?? 0) * g.quantity)}{" "}
                      · descriptive total only
                    </p>
                  </div>
                ))}
                {result.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </PreferenceDetails>
            )}
          </div>
        </section>
        <aside className={`target${targetCollapsed ? " is-collapsed" : ""}`}>
          <button className="panel-collapse" aria-label={targetCollapsed ? "Expand target panel" : "Collapse target panel"} aria-expanded={!targetCollapsed} onClick={() => setTargetCollapsed(value => !value)}>{targetCollapsed ? "‹ TARGET" : "›"}</button>
          <div className="panel-title">
            <h2>TARGET</h2>
            <small>DEFENSE & SOLUTION</small>
          </div>
          <SearchSelect
            label="Target ship"
            currentName={
              data.ships.find((s) => s.uuid === scenario.ship_id)?.name
            }
            items={shipList.map((s) => ({
              id: s.uuid,
              name: s.selection_name,
            }))}
            value={scenario.ship_id}
            onChange={(id) => {
              const s = data.ships.find((s) => s.uuid === id);
              change({
                ship_id: id,
                simulation: {
                  ...scenario.simulation,
                  loadout: {},
                  component_states: null,
                  shield_layout: "AUTO",
                  shield_face_health: null,
                  shield_allocations: null,
                  shield_direction: null,
                  shield_impact: null,
                  component_hp: null,
                  disable_at_hp: null,
                },
                component_id:
                  s?.ports?.find((p: RecordData) => p.type === "PowerPlant")
                    ?.name ?? null,
              });
            }}
          />
          {!geometry && !geometryPending && isTauri() && <div className="missing-import">
            <p>This ship has no imported model for the active build.</p>
            <button className="primary" disabled={catalogueImporting || queue.jobs.some(j => j.id === scenario.ship_id && ["pending", "running"].includes(j.state))}
              onClick={() => {
                const p4k = localStorage.getItem("vector.installationPath");
                if (!p4k) { setTab("IMPORT"); setNotice("Select your Data.p4k installation in IMPORT before importing this ship."); return; }
                queue.enqueue([{ id: scenario.ship_id, name: ship?.name ?? "Target ship", build: data.build, p4k }]);
              }}>{queue.jobs.some(j => j.id === scenario.ship_id && ["pending", "running"].includes(j.state)) ? "Import queued / running…" : "Import target ship"}</button>
          </div>}
          <SearchSelect
            label="Target component"
            items={ports.map((p) => ({
              id: p.id,
              name:
                p.type === "StructuralPart"
                  ? `${p.name} · ${p.class} · ${fmt(p.max_hp, 0)} HP`
                  : `${p.type === "Door" ? "Exterior Door" : (p.equipped_item?.name ?? p.type)} · ${p.id.replaceAll("hardpoint_", "")}`,
              group:
                p.type === "StructuralPart"
                  ? "STRUCTURE"
                  : targetClass(p) === "EXTERIOR_COMPONENT"
                    ? "EXTERIOR"
                    : "INTERNAL",
            }))}
            value={scenario.component_id ?? ""}
            onChange={selectComponent}
          />
          <div className="component-note">
            {selectedComponent
              ? `${targetClass(selectedComponent).replace("_COMPONENT", "")} · HP ${fmt(selectedComponent.health)}`
              : selectedStructure
                ? `STRUCTURE · ${mappedStructures.includes(selectedStructure.id) ? "DERIVED REGION" : "STRUCTURAL PART GEOMETRY UNAVAILABLE"}`
                : "Component position not verified"}
          </div>
          {selectedStructure ? (
            <div className="installed-component">
              <label>Structural part</label>
              <strong>{selectedStructure.name}</strong>
              <small>{selectedStructure.class}</small>
              <p>
                {fmt(
                  result?.simulation?.structural_parts?.find(
                    (p: RecordData) => p.id === selectedStructure.id,
                  )?.current_hp ?? selectedStructure.max_hp,
                  0,
                )}{" "}
                / {fmt(selectedStructure.max_hp, 0)} HP
              </p>
              <small>
                Source: vehicle parts / damage limits · {data.build}
              </small>
            </div>
          ) : (
            <div className="installed-component">
              {selectedSlot &&
              selectedSlot.editable === true &&
              selectedSlot.uneditable !== true &&
              !selectedSlot.flags?.includes("uneditable") ? (
                <>
                  <SearchSelect
                    label="Installed"
                    value={
                      overrides[selectedSlot.id] ??
                      selectedSlot.equipped_item_uuid ??
                      ""
                    }
                    items={[
                      ...(installed
                        ? [
                            {
                              id: installed.uuid,
                              name: `${installed.name} · ${overrides[selectedSlot.id] ? "MODIFIED" : "STOCK"}`,
                            },
                          ]
                        : []),
                      ...candidates
                        .filter((i) => i.uuid !== installed?.uuid)
                        .map((i) => ({
                          id: i.uuid,
                          name: `${i.name} · ${i.class ?? ""} / ${i.grade ?? "—"} · ${i.shield ? `${fmt(i.shield.max_health)} shield HP · ` : ""}${fmt(i.durability?.health)} HP${i.uuid === selectedSlot.equipped_item_uuid ? " · STOCK" : ""}`,
                        })),
                    ]}
                    onChange={swap}
                  />
                  {candidates.length === 0 && (
                    <small>
                      Compatible item details unavailable in this build.
                    </small>
                  )}
                </>
              ) : (
                <>
                  <label>Installed</label>
                  <strong>{installedInfo.name}</strong>
                  <small>HULL LOCKED · NOT SWAPPABLE</small>
                </>
              )}
              <small>
                {[
                  installedInfo.size != null
                    ? `Size ${installedInfo.size}`
                    : null,
                  installedInfo.className,
                  installedInfo.grade ? `Grade ${installedInfo.grade}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              <div className="installed-stats">
                Durability: {fmt(installedInfo.hp)} HP
                {installedInfo.shieldHp != null && (
                  <>
                    <br />
                    Shield: {fmt(installedInfo.shieldHp)} HP · Regen{" "}
                    {fmt(installedInfo.regen)} HP/s
                  </>
                )}
              </div>
              {installed && (
                <PreferenceDetails preference={"target.item"}>
                  <summary>Item details</summary>
                  <div className="installed-stats">
                    {installed.manufacturer?.name}
                    <br />
                    {installedInfo.power != null && (
                      <>
                        Power: {fmt(installedInfo.power)} segments
                        <br />
                      </>
                    )}
                    {installedInfo.cooling != null && (
                      <>
                        Coolant: {fmt(installedInfo.cooling)} segments
                        <br />
                      </>
                    )}
                    {installed.distortion?.max != null && (
                      <>
                        Distortion shutdown: {fmt(installed.distortion.max)}
                        <br />
                        Decay: {fmt(installed.distortion.decay_rate)}/s after{" "}
                        {fmt(installed.distortion.decay_delay)} s
                      </>
                    )}
                  </div>
                </PreferenceDetails>
              )}
              <button
                disabled={!Object.keys(overrides).length}
                onClick={() =>
                  change({
                    simulation: {
                      ...scenario.simulation,
                      loadout: {},
                      component_hp: null,
                      disable_at_hp: null,
                      hp_source: null,
                    },
                  })
                }
              >
                RESET LOADOUT
              </button>
            </div>
          )}
          {tab === "FIRE SOLUTION" && (
            <div className="custom-aim">
              <button
                className="aim-pick"
                aria-label="Set custom shot angle"
                aria-pressed={aimPicking}
                disabled={busy || !ready}
                onClick={() => setAimPicking((v) => !v)}
              >
                {aimPicking
                  ? "Cancel angle pick"
                  : aimPending
                    ? "Set new shot angle"
                    : "Set custom shot angle"}
              </button>
            </div>
          )}
          <button
            className="calculate"
            disabled={busy || aimPicking}
            onClick={(e) => {
              if (calculationSparks) {
                sparkEmitter.current ??= new SparkEmitter();
                sparkEmitter.current.burst(e.currentTarget);
              }
              void calculate();
            }}
          >
            {busy ? "CALCULATING…" : "CALCULATE SOLUTION"}
          </button>
          {solutions.length > 0 && (
            <div className="alternates">
              {solutions.map((_, i) => (
                <button
                  key={i}
                  className={i === selected ? "active" : ""}
                  onClick={() => selectSolution(i)}
                >
                  {i === 0 ? "BEST" : `ALT ${i}`}
                </button>
              ))}
            </div>
          )}
          <div className="state-controls">
            <label>
              Armor health <b>{Math.round(scenario.armor * 100)}%</b>
              <input
                aria-label="armor health"
                type="range"
                min={0}
                max={100}
                value={scenario.armor * 100}
                onChange={(e) =>
                  change({ armor: Number(e.target.value) / 100 })
                }
              />
            </label>
          </div>
          <div className="state-controls">
            {(["shield"] as const).map((k) => (
              <React.Fragment key={k}>
                <label>
                  {k === "shield" ? "Shield health" : "Armor health"}
                  <b>
                    {Math.round(scenario[k] * 100)}%
                    {k === "shield" &&
                    scenario.shield === 0 &&
                    !scenario.simulation?.shield_regeneration
                      ? " · OFF"
                      : ""}
                  </b>
                  <input
                    aria-label={`${k} health`}
                    type="range"
                    min={0}
                    max={100}
                    value={scenario[k] * 100}
                    onChange={(e) =>
                      change({
                        [k]: Number(e.target.value) / 100,
                        ...(k === "shield"
                          ? {
                              simulation: {
                                ...scenario.simulation,
                                shield_face_health: null,
                              },
                            }
                          : {}),
                      })
                    }
                  />
                </label>
                {k === "shield" && (
                  <ShieldControls
                    ship={ship}
                    scenario={scenario}
                    change={change}
                    result={result?.simulation}
                    totalHp={activeShieldHp}
                  />
                )}
              </React.Fragment>
            ))}
          </div>
        </aside>
      </main>
      {importStatus && (
        <footer className="import-status" role="status">
          <div>
            <b>
              {importStatus.state === "running"
                ? "IMPORT RUNNING"
                : importStatus.state === "complete"
                  ? "IMPORT COMPLETE"
                  : "IMPORT FAILED"}{" "}
              · {importStatus.ship}
            </b>
            <span title={importStatus.message}>{importStatus.message}</span>
          </div>
          {importStatus.state === "running" && (
            <progress aria-label="Ship import progress" />
          )}
          <button onClick={() => setTab("IMPORT")}>View import</button>
          {importStatus.state !== "running" && (
            <button
              aria-label="Dismiss import status"
              onClick={() => setImportStatus(null)}
            >
              ×
            </button>
          )}
        </footer>
      )}
    </>
  );
}
void restorePreferences().then(() => {
  createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
}).catch(error => {
  createRoot(document.getElementById("root")!).render(<main className="data-page"><h1>Unable to load preferences</h1><p>{errorText(error)}</p></main>);
});
