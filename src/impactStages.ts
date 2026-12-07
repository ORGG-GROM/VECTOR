export const IMPACT_COLORS = { impact: "#edf1f3", shield: "#56d3e2", armor: "#c4a976", penetration: "#dcc9a4", hull: "#ff659b", component: "#ff6a2d", distortion: "#3677dd", surviving: "#74d895", destroyed: "#ff3549" };
export type ImpactValue = { label: string; value: unknown; unit?: string };
export type ImpactStage = { label: string; color: string; anchor: "impact" | "component"; values: ImpactValue[] };
export type ImpactRequest = { id: number; shot: Record<string, any>; source: string; path: number | null; componentMaxHp?: number | null; structuralState?: Record<string, any>[]; solution: { entry: [number, number, number]; end: [number, number, number] } | null };
/** Undo later recorded impacts for display only, retaining initial custom HP. */
export function replayStructuralState(parts: Record<string, any>[] = [], shots: Record<string, any>[] = [], selectedShot: number): Record<string, any>[] {
  const hp = new Map(parts.map(part => [part.id, part.current_hp]));
  for (let i = shots.length - 1; i >= 0; i--) {
    const shot = shots[i];
    if (shot.shot > selectedShot && shot.impact_part && typeof shot.structural_hp_before === "number") hp.set(shot.impact_part, shot.structural_hp_before);
  }
  return parts.map(part => ({ ...part, current_hp: hp.get(part.id) }));
}
const v = (label: string, value: unknown, unit?: string): ImpactValue => ({ label, value, unit });
/** Present a recorded event. Never infer damage from alpha or mutate simulator state. */
export function impactStages(shot: Record<string, any>, path: number | null): ImpactStage[] {
  const distortion = shot.channels?.some((c: any) => c.type === "distortion");
  const pureDistortion = shot.channels?.length && shot.channels.every((c: any) => c.type === "distortion");
  const stage = (label: string, color: string, values: ImpactValue[], anchor: ImpactStage["anchor"] = "impact"): ImpactStage => ({ label, color, values, anchor });
  const stages = [
    stage("Impact", IMPACT_COLORS.impact, [v("Raw projectile", shot.raw), v("Arriving damage", shot.impact_alpha), v("In range", shot.in_range)]),
    stage(`Shield ${shot.shield_face ?? ""}`.trim(), IMPACT_COLORS.shield, [v("HP before", shot.shield_before), v("Resisted", shot.shield_resisted), v("Absorbed", shot.shield_damage), v("System collapse", shot.shield_collapsed_hp), v("Passed through", shot.armor_input), v("HP remaining", shot.shield_after)]),
  ];
  if (!pureDistortion) stages.push(
    stage("Armor", IMPACT_COLORS.armor, [v("Damage reaching armor", shot.armor_input), v("Gate", shot.threshold), v("Gate passed", shot.pass), v("HP lost", shot.armor_damage), v("HP before", shot.armor_before), v("HP remaining", shot.armor_after)]),
    stage("Penetration", IMPACT_COLORS.penetration, [v("Base depth", shot.base_penetration, "m"), v("Surviving depth", shot.penetration, "m"), v("Hull to component", path, "m"), v("Reaches component", shot.reach)]),
    stage("Hull", IMPACT_COLORS.hull, [v("Structural part", shot.impact_part), v("HP before", shot.structural_hp_before ?? shot.hull_before), v("Damage", shot.structural_damage ?? shot.hull_damage), v("HP remaining", shot.structural_hp_after ?? shot.hull_after)]),
    stage("Component / selected target", IMPACT_COLORS.component, [v("Effective selected-target damage", shot.effective_target_damage), v("Applied to selected target", shot.selected_target_applied), v("Overkill", shot.selected_target_overkill ?? shot.overkill_damage), v("Component HP before", shot.component_before), v("Component HP lost", shot.component_damage), v("Component HP remaining", shot.component_after)], "component"),
  );
  if (distortion) stages.push(stage("Distortion · armor bypass", IMPACT_COLORS.distortion, [v("Area distance", shot.distortion_area_distance, "m"), v("Full radius", shot.distortion_inner_radius, "m"), v("Outer radius", shot.distortion_outer_radius, "m"), v("Area factor", shot.distortion_area_factor), v("Electrical damage", shot.distortion_damage), v("Load", shot.distortion_charge), v("Shutdown threshold", shot.distortion_threshold), v("State", shot.distortion_state)], "component"));
  const killed = shot.vehicle_softkill_triggered || shot.target_state === "DESTROYED" || shot.structural_hp_after === 0;
  stages.push(stage("Outcome", killed ? IMPACT_COLORS.destroyed : shot.distortion_shutdown ? IMPACT_COLORS.distortion : IMPACT_COLORS.surviving, [v("Selected target", shot.target_state), v("Structural soft kill", shot.vehicle_softkill_triggered), v("Component HP", shot.component_after), v("Hull HP", shot.structural_hp_after ?? shot.hull_after)], "component"));
  return stages;
}
export function impactText(value: unknown): string {
  if (value == null) return "Unknown";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return Number.isFinite(value) ? value.toLocaleString(undefined, { maximumSignificantDigits: 8 }) : "Unknown";
  return String(value);
}
