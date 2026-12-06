import { Box3, PerspectiveCamera, Vector3, MathUtils } from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
/** Ship frame: +Y dorsal, -Z forward, +X starboard. Never rotate the model to change views. */
export const VIEW_DIRECTIONS: Record<string, [number, number, number]> = {
  Perspective: [1, 0.7, -1],
  Front: [0, 0, -1],
  Rear: [0, 0, 1],
  Port: [-1, 0, 0],
  Starboard: [1, 0, 0],
  Top: [0, 1, 0.00001],
  Bottom: [0, -1, -0.00001],
  "Front-port": [-1, 0.4, -1],
  "Front-starboard": [1, 0.4, -1],
  "Rear-port": [-1, 0.4, 1],
  "Rear-starboard": [1, 0.4, 1],
};
function stableDirection(direction: Vector3) {
  const unit = direction.clone().normalize();
  // OrbitControls keeps a Y-up spherical basis. Avoid its pole singularity without changing up.
  if (unit.x * unit.x + unit.z * unit.z < 1e-12)
    unit.z = unit.y >= 0 ? 0.00001 : -0.00001;
  return unit.normalize();
}
export function fitDistance(
  bounds: Box3,
  camera: PerspectiveCamera,
  direction: Vector3,
  target = bounds.getCenter(new Vector3()),
) {
  const out = stableDirection(direction),
    right = new Vector3(0, 1, 0).cross(out).normalize(),
    up = out.clone().cross(right);
  const tanV = Math.tan(MathUtils.degToRad(camera.fov) / 2),
    tanH = tanV * camera.aspect;
  let distance = 0;
  for (const x of [bounds.min.x, bounds.max.x])
    for (const y of [bounds.min.y, bounds.max.y])
      for (const z of [bounds.min.z, bounds.max.z]) {
        const delta = new Vector3(x, y, z).sub(target),
          depth = delta.dot(out);
        distance = Math.max(
          distance,
          depth + Math.abs(delta.dot(right)) / tanH,
          depth + Math.abs(delta.dot(up)) / tanV,
        );
      }
  return Math.max(camera.near * 4, distance * 1.15);
}
export function aimCamera(
  camera: PerspectiveCamera,
  controls: OrbitControls,
  target: Vector3,
  direction: Vector3,
  distance: number,
) {
  const unit = stableDirection(direction);
  camera.up.set(0, 1, 0);
  controls.target.copy(target);
  camera.position.copy(target).addScaledVector(unit, distance);
  camera.lookAt(target);
  controls.update();
}
