import { expect, it } from "vitest";
import { impactStages, impactText, IMPACT_COLORS, replayStructuralState } from "./impactStages";
it("replays resolved shot values without comparing raw alpha to target HP", () => {
  const shot = { raw: 24000, impact_alpha: 24000, shield_resisted: 6000, shield_damage: 6336, armor_input: 11664, armor_damage: 3300, hull_damage: 8748, structural_hp_before: 2350, structural_hp_after: 0, effective_target_damage: 0, selected_target_applied: 0, selected_target_overkill: 0, component_before: 180, component_damage: 0, component_after: 180, reach: false, vehicle_softkill_triggered: true, target_state: "ACTIVE", channels: [{ type: "physical" }] };
  const copy = structuredClone(shot), stages = impactStages(shot, 2.5);
  expect(stages.find(s => s.label.startsWith("Shield"))?.values.find(v => v.label === "Passed through")?.value).toBe(11664);
  expect(stages.some(s => s.kind === "component")).toBe(false);
  expect(stages.some(s => s.kind === "penetration")).toBe(false);
  expect(stages.map(s => s.kind)).toEqual(["shield", "armor", "hull"]); expect(shot).toEqual(copy);
});
it("keeps missing data unknown and distortion separate from physical penetration", () => {
  const stages = impactStages({ channels: [{ type: "distortion" }], distortion_damage: 80, distortion_charge: 100, distortion_threshold: 100, distortion_shutdown: true }, null);
  expect(stages.some(s => s.label === "Penetration" || s.label === "Armor")).toBe(false);
  expect(stages.find(s => s.label.startsWith("Distortion"))?.values.find(v => v.label === "Electrical damage")?.value).toBe(80);
  expect(impactText(null)).toBe("Unknown"); expect(impactText(0)).toBe("0"); expect(stages.at(-1)?.color).toBe(IMPACT_COLORS.distortion);
});

it("rewinds later structural damage without changing the saved result or assuming full initial HP", () => {
  const parts = [{ id: "body", max_hp: 100, current_hp: 0 }, { id: "wing", max_hp: 50, current_hp: 35 }];
  const events = [{ shot: 1, impact_part: "body", structural_hp_before: 70, structural_hp_after: 40 }, { shot: 2, impact_part: "body", structural_hp_before: 40, structural_hp_after: 0 }];
  expect(replayStructuralState(parts, events, 1).map(p => p.current_hp)).toEqual([40, 35]);
  expect(parts[0].current_hp).toBe(0); expect(replayStructuralState(parts, events, 2)[0].current_hp).toBe(0);
});
it("rewinds every later blast-impacted hull part", () => {
  const parts = [{id:"body",current_hp:50},{id:"wing",current_hp:20}];
  const shots = [{shot:2,impact_part:"body",structural_hp_before:70,hull_impacts:[{id:"body",hp_before:70},{id:"wing",hp_before:40}]}];
  expect(replayStructuralState(parts,shots,1).map(part=>part.current_hp)).toEqual([70,40]);
  expect(parts.map(part=>part.current_hp)).toEqual([50,20]);
});
