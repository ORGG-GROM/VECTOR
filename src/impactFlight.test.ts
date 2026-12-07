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
