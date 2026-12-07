export const IMPACT_COLORS = { impact: "#edf1f3", blast: "#ffa45f", shield: "#56d3e2", armor: "#c4a976", penetration: "#dcc9a4", hull: "#ff659b", component: "#ff6a2d", distortion: "#3677dd", surviving: "#74d895", destroyed: "#ff3549" };
export type ImpactValue = { label: string; value: unknown; unit?: string };
export type ImpactStage = { kind: "shield" | "armor" | "hull" | "penetration" | "component" | "distortion" | "blast" | "electrical-area"; label: string; color: string; anchor: "impact" | "component"; values: ImpactValue[] };
export type ImpactRequest = { id: number; shot: Record<string, any>; source: string; path: number | null; area?: { kind: "emp" | "distortion"; inner: number | null; outer: number; engagement: number } | null; speed?: number | null; pulse?: boolean; componentMaxHp?: number | null; structuralState?: Record<string, any>[]; solution: { entry: [number, number, number]; end: [number, number, number]; direction: [number, number, number]; near: number; far: number } | null };
/** Undo later recorded impacts for display only, retaining initial custom HP. */
export function replayStructuralState(parts: Record<string, any>[] = [], shots: Record<string, any>[] = [], selectedShot: number): Record<string, any>[] {
  const hp = new Map(parts.map(part => [part.id, part.current_hp]));
  for (let i = shots.length - 1; i >= 0; i--) {
    const shot = shots[i];
    if (shot.shot > selectedShot) for (const impact of shot.hull_impacts ?? []) if (typeof impact.hp_before === "number") hp.set(impact.id, impact.hp_before);
    if (shot.shot > selectedShot && shot.impact_part && typeof shot.structural_hp_before === "number") hp.set(shot.impact_part, shot.structural_hp_before);
  }
  return parts.map(part => ({ ...part, current_hp: hp.get(part.id) }));
}
const v = (label: string, value: unknown, unit?: string): ImpactValue => ({ label, value, unit });
/** Present a recorded event. Never infer damage from alpha or mutate simulator state. */
export function impactStages(shot: Record<string, any>, path: number | null, area?: ImpactRequest["area"]): ImpactStage[] {
  const distortion = shot.channels?.some((c: any) => c.type === "distortion");
  const pureDistortion = shot.channels?.length && shot.channels.every((c: any) => c.type === "distortion");
  const stages: ImpactStage[] = [];
  const stage = (kind: ImpactStage["kind"], label: string, values: ImpactValue[], anchor: ImpactStage["anchor"] = "impact") => stages.push({ kind, label, color: kind === "electrical-area" ? IMPACT_COLORS.distortion : IMPACT_COLORS[kind], values, anchor });
  if (shot.shield_damage > 0 || shot.shield_resisted > 0) stage("shield", `Shield ${shot.shield_face ?? ""}`.trim(), [v("HP before", shot.shield_before), v("Resisted", shot.shield_resisted), v("Absorbed", shot.shield_damage), v("Passed through", shot.armor_input), v("HP remaining", shot.shield_after)]);
  if (!pureDistortion) {
    if (shot.armor_damage > 0) stage("armor", "Armor", [v("Damage reaching armor", shot.armor_input), v("HP lost", shot.armor_damage), v("HP remaining", shot.armor_after)]);
    if (shot.hull_impacts?.some((part: any) => part.applied > 0)) stage("hull", "Hull", [v("Hull parts damaged", shot.hull_impacts.filter((part: any) => part.applied > 0).length), ...shot.hull_impacts.filter((part: any) => part.applied > 0).map((part: any) => v(part.name ?? part.id, part.applied))]);
    else if ((shot.structural_damage ?? shot.hull_damage) > 0) stage("hull", "Hull", [v("Structural part", shot.impact_part), v("Damage", shot.structural_damage ?? shot.hull_damage), v("HP remaining", shot.structural_hp_after ?? shot.hull_after)]);
    if (shot.event_kind !== "ORDNANCE" && shot.penetration > 0 && shot.armor_input > 0) stage("penetration", "Penetration", [v("Surviving depth", shot.penetration, "m"), v("Hull to component", path, "m"), v("Reaches component", shot.reach)]);
    if (shot.component_damage > 0) stage("component", "Component", [v("Effective selected-target damage", shot.effective_target_damage), v("Applied to selected target", shot.component_damage), v("Overkill", shot.selected_target_overkill ?? shot.overkill_damage), v("Component HP remaining", shot.component_after)], "component");
  }
  if (area && area.kind === "distortion" && shot.shield_after === 0 && shot.armor_input > 0 && shot.impact_alpha > 0 && shot.in_range !== false) stage("electrical-area", "Distortion radius", [v("Full-damage radius", area.inner, "m"), v("Outer radius", area.outer, "m")]);
  if (distortion && shot.distortion_damage > 0) stage("distortion", "Distortion", [v("Electrical damage", shot.distortion_damage), v("Load", shot.distortion_charge), v("Shutdown threshold", shot.distortion_threshold), v("State", shot.distortion_state)], "component");
  if (shot.event_kind === "ORDNANCE" && shot.explosion_outer_radius > 0 && shot.in_range !== false && shot.impact_alpha > 0) stage("blast", "Blast radius", [v("Full-damage radius", shot.explosion_inner_radius, "m"), v("Outer radius", shot.explosion_outer_radius, "m"), v("Hull blocks internal blast", shot.blast_blocked_by_hull)]);
  if (area?.kind === "emp" && shot.raw > 0) stages.unshift({ kind: "electrical-area", label: "EMP pulse radius", color: IMPACT_COLORS.distortion, anchor: "impact", values: [v("Engagement distance", area.engagement, "m"), v("Full-damage radius", area.inner, "m"), v("Outer radius", area.outer, "m")] });
  return stages;
}

export function impactText(value: unknown): string {
  if (value == null) return "Unknown";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return Number.isFinite(value) ? value.toLocaleString(undefined, { maximumSignificantDigits: 8 }) : "Unknown";
  return String(value);
}
