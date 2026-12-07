import { expect, it } from "vitest";
import { impactFlight, flightSample } from "./impactFlight";
import { createFlightOverlay } from "./flightOverlay";
import { impactStages, type ImpactRequest } from "./impactStages";
const request = (shot: Record<string, any> = {}): ImpactRequest => ({ id: 1, source: "test", speed: 1000, path: 3, solution: { entry: [0, 0, 0], end: [0, 0, -3], direction: [0, 0, 1], near: .1, far: .3 }, shot: { shield_damage: 50, armor_input: 100, armor_damage: 20, hull_damage: 30, penetration: 5, reach: true, component_damage: 40, ...shot } });
it("animates shield before the hull surface, then armor/hull, then resolved penetration and component", () => {
  const flight = impactFlight(request(), 40);
  expect(flight.stops.map(s => s.stage.kind)).toEqual(["shield", "armor", "hull", "penetration", "component"]);
  expect(flight.stops.map(s => s.depth)).toEqual([-1, 0, 0, 3, 3]);
  let time = 0, depth = flight.start;
  for (const stop of flight.stops) {
    expect(stop.arrival).toBeGreaterThanOrEqual(time);
    if (stop.depth > depth) expect(stop.arrival - time).toBeGreaterThanOrEqual(.65 - 1e-10);
    expect(stop.departure - stop.arrival).toBeCloseTo(1.6);
    expect(flightSample(flight, stop.arrival).depth).toBeCloseTo(stop.depth);
    time = stop.departure; depth = stop.depth;
  }
});
it("stops at the surviving depth on a short shot and omits undamaged parts", () => {
  const r = request({ shield_damage: 0, armor_damage: 0, hull_damage: 0, penetration: 1.25, reach: false, component_damage: 0 });
  const original = structuredClone(r), flight = impactFlight(r, 40);
  expect(flight.stops.map(s => s.stage.kind)).toEqual(["penetration"]);
  expect(flight.stop).toBe(1.25); expect(flightSample(flight, flight.duration).depth).toBe(1.25);
  expect(r).toEqual(original);
});
it("uses projectile speed and user scale for real travel; the default makes fast/deep steps readable", () => {
  const r = request(), real = impactFlight(r, 40, 1), slow = impactFlight(r, 40, .1);
  expect(real.stops[0].arrival).toBeCloseTo(9 / 1000);
  expect(slow.stops[0].arrival).toBeCloseTo(real.stops[0].arrival * 10);
  const fast = impactFlight({ ...r, speed: 100000 }, 40);
  expect(fast.stops[0].arrival).toBeGreaterThan(1);
  expect(fast.stops[3].arrival - fast.stops[2].departure).toBeGreaterThanOrEqual(.65 - 1e-10);
});
it("fully shield-blocked and zero-damage shots do not acquire hull or component hits", () => {
  const r = request({ armor_input: 0, armor_damage: 0, hull_damage: 0, penetration: 0, component_damage: 0, reach: false });
  expect(impactFlight(r, 40).stop).toBe(-1);
  expect(impactStages(r.shot, r.path).map(s => s.kind)).toEqual(["shield"]);
  r.shot.shield_damage = 0;
  const empty = impactFlight(r, 40); expect(empty.stops).toEqual([]);
  expect(flightSample(empty, empty.duration).depth).toBeCloseTo(0);
});
it("grows a cosmetic trajectory and cone to the actual tip and restores resources", () => {
  const overlay = createFlightOverlay(request(), 40, -10)!;
  overlay.update(1.25, "#ff8400");
  expect(overlay.point(1.25).toArray()).toEqual([0, 0, -1.25]);
  const [line, cone, halo, tip] = overlay.group.children as any[];
  expect(Array.from(line.geometry.attributes.position.array)).toEqual([0, 0, 10, 0, 0, -1.25]);
  expect(line.material.transparent).toBe(true); expect(line.material.depthTest).toBe(false); expect(line.renderOrder).toBeGreaterThan(cone.renderOrder);
  expect(cone.scale.y).toBe(1.25); expect(cone.position.z).toBe(-.625);
  expect(tip.position.z).toBe(-1.25); expect(halo.position.equals(tip.position)).toBe(true);
  expect(overlay.group.children.every(o => o.layers.mask !== 1)).toBe(true);
  overlay.dispose();
});
it("ordnance stops at the hull and grows its sourced blast radius only in the final stage", () => {
  const r = request({ event_kind: "ORDNANCE", impact_alpha: 1000, in_range: true, explosion_inner_radius: 5, explosion_outer_radius: 12, component_damage: 0, penetration: 0, reach: false, blast_blocked_by_hull: true });
  const flight = impactFlight(r, 40), last = flight.stops.at(-1)!;
  expect(last.stage.kind).toBe("blast"); expect(last.depth).toBe(0);
  expect(flight.stops.some(s => s.stage.kind === "penetration" || s.stage.kind === "component")).toBe(false);
  expect(flightSample(flight, last.arrival).areaProgress).toBe(0);
  expect(flightSample(flight, (last.arrival + last.departure) / 2).areaProgress).toBeCloseTo(.5);
  expect(flightSample(flight, flight.duration).areaProgress).toBe(1);
  const overlay = createFlightOverlay(r, 40, flight.start)!;
  const blast = overlay.group.getObjectByName("weapon-area-radius")!;
  overlay.update(0, "#ffa45f", .5); expect(blast.visible).toBe(true); expect(blast.scale.x).toBe(.5); expect(blast.position.toArray()).toEqual([0, 0, 0]);
  expect((overlay.group.children[1] as any).visible).toBe(false);
  overlay.dispose();
});
it("a shield-stopped warhead grows the blast at its shield impact instead of entering the hull", () => {
  const r = request({ event_kind: "ORDNANCE", impact_alpha: 1000, explosion_inner_radius: 2, explosion_outer_radius: 4, armor_input: 0, armor_damage: 0, hull_damage: 0, component_damage: 0, reach: false, penetration: 0 });
  const flight = impactFlight(r, 40);
  expect(flight.stops.map(s => s.stage.kind)).toEqual(["shield", "blast"]);
  expect(flight.stops.at(-1)?.depth).toBe(-1);
  expect(impactFlight({ ...r, shot: { ...r.shot, in_range: false, impact_alpha: 0, shield_damage: 0 } }, 40).stops).toEqual([]);
});
it("distortion blooms at hull impact only after shields let damage through, and stops its projectile there", () => {
  const r = request({ raw: 1000, impact_alpha: 1000, channels: [{ type: "distortion" }], shield_damage: 0, shield_after: 0, armor_input: 1000, distortion_damage: 500, distortion_charge: 500 });
  r.area = { kind: "distortion", inner: 20, outer: 30, engagement: 100 };
  const flight = impactFlight(r, 40);
  expect(flight.stops.map(s => s.stage.kind)).toEqual(["electrical-area", "distortion"]);
  expect(flight.stops.map(s => s.depth)).toEqual([0, 0]);
  expect(flightSample(flight, flight.duration).areaProgress).toBe(1);
  expect(flightSample(flight, flight.duration).anchorDepth).toBe(3);
  const overlay = createFlightOverlay(r, 40, flight.start)!; overlay.update(0, "#3677dd", 1);
  expect(overlay.group.getObjectByName("weapon-area-radius")?.position.toArray()).toEqual([0, 0, 0]); overlay.dispose();
  r.shot.shield_after = 500; r.shot.shield_damage = 500; r.shot.armor_input = 0; r.shot.distortion_damage = 0;
  expect(impactFlight(r, 40).stops.map(s => s.stage.kind)).toEqual(["shield"]);
});
it("EMP grows from the engagement-distance origin, with no travelling projectile or hull strike", () => {
  const r = request({ raw: 3300, impact_alpha: 3300, channels: [{ type: "distortion" }], shield_damage: 0, distortion_damage: 1000, shield_after: 0 });
  r.area = { kind: "emp", inner: 250, outer: 900, engagement: 300 }; r.pulse = true;
  const flight = impactFlight(r, 40); expect(flight.start).toBe(-300); expect(flight.stops[0].arrival).toBe(0);
  expect(flight.stops[0].stage.kind).toBe("electrical-area");
  const overlay = createFlightOverlay(r, 40, flight.start)!; overlay.update(3, "#3677dd", .5);
  expect(overlay.group.getObjectByName("weapon-area-radius")?.position.toArray()).toEqual([0, 0, 300]);
  expect(overlay.group.children.slice(0, 4).every(o => !o.visible)).toBe(true); overlay.dispose();
});
