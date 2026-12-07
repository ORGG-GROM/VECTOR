import * as T from "three";
import { COSMETIC_LAYER } from "./googly";
import type { Solution } from "./types";
/** Uses the same world-space origin as the combat area-distance calculation. */
export function areaOrigin(
  solution: Pick<Solution, "entry" | "direction">,
  emp: boolean,
  distance: number,
) {
  const origin = new T.Vector3(...solution.entry);
  return emp
    ? origin.addScaledVector(
        new T.Vector3(...solution.direction).normalize(),
        distance,
      )
    : origin;
}
export function createAreaOverlay(
  origin: T.Vector3,
  inner: number,
  outer: number,
  colors = { inner: 0x548fff, outer: 0x99bce6 },
) {
  const group = new T.Group();
  group.name = "weapon-area-radius";
  group.position.copy(origin);
  const ring = (radius: number, axis: number, dashed: boolean) => {
    const points = Array.from({ length: 97 }, (_, i) => {
      const a = (i / 96) * Math.PI * 2,
        p = new T.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0);
      if (axis === 1) p.applyAxisAngle(new T.Vector3(1, 0, 0), Math.PI / 2);
      if (axis === 2) p.applyAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 2);
      return p;
    });
    const params = {
      color: dashed ? colors.outer : colors.inner,
      transparent: true,
      opacity: dashed ? 0.35 : 0.8,
      depthTest: false,
      depthWrite: false,
    };
    const material = dashed
      ? new T.LineDashedMaterial({
          ...params,
          dashSize: radius * 0.035,
          gapSize: radius * 0.025,
        })
      : new T.LineBasicMaterial(params);
    const line = new T.Line(
      new T.BufferGeometry().setFromPoints(points),
      material,
    );
    line.computeLineDistances();
    line.renderOrder = 9998;
    group.add(line);
  };
  if (inner > 0) {
    const sphere = new T.Mesh(
      new T.SphereGeometry(inner, 32, 16),
      new T.MeshBasicMaterial({
        color: colors.inner,
        transparent: true,
        opacity: 0.035,
        depthTest: false,
        depthWrite: false,
      }),
    );
    sphere.renderOrder = 9997;
    group.add(sphere);
    for (let axis = 0; axis < 3; axis++) ring(inner, axis, false);
  }
  if (outer > inner)
    for (let axis = 0; axis < 3; axis++) ring(outer, axis, true);
  group.traverse((o) => {
    o.layers.set(COSMETIC_LAYER);
    o.userData.pickable = false;
    o.raycast = () => {};
  });
  return group;
}
