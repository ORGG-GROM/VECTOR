import { it, expect } from "vitest";
import { Box3, PerspectiveCamera, Vector3 } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { aimCamera, fitDistance, VIEW_DIRECTIONS } from "./camera";
it("perspective remains upright at every zoom distance and does not mutate its direction", () => {
  const camera = new PerspectiveCamera(42, 2, 0.03, 10000),
    controls = new OrbitControls(camera);
  const input = new Vector3(1, 0.7, -1),
    target = new Vector3(2, 3, -4);
  for (const distance of [2, 40, 400]) {
    aimCamera(camera, controls, target, input, distance);
    expect(camera.up.toArray()).toEqual([0, 1, 0]);
    expect(input.toArray()).toEqual([1, 0.7, -1]);
    expect(camera.position.distanceTo(target)).toBeCloseTo(distance, 6);
    expect(
      camera.getWorldDirection(new Vector3()).dot(input.clone().normalize()),
    ).toBeCloseTo(-1, 6);
    const screenUp = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    expect(screenUp.y).toBeGreaterThan(0.8);
  }
});
it("top, bottom, then perspective keeps a consistent orbit basis", () => {
  const camera = new PerspectiveCamera(),
    controls = new OrbitControls(camera);
  for (const name of [
    "Top",
    "Bottom",
    "Perspective",
    "Front",
    "Port",
    "Rear",
    "Starboard",
  ]) {
    const d = new Vector3(...VIEW_DIRECTIONS[name]);
    aimCamera(camera, controls, new Vector3(), d, 40);
    controls.update();
    expect(camera.up.toArray()).toEqual([0, 1, 0]);
    expect(
      camera.getWorldDirection(new Vector3()).dot(d.clone().normalize()),
    ).toBeCloseTo(-1, 6);
    expect(camera.quaternion.toArray().every(Number.isFinite)).toBe(true);
  }
});
it("fits all eight ship bounds corners in every tactical view and portrait viewport", () => {
  const bounds = new Box3(new Vector3(-9, -3, -15), new Vector3(9, 3, 10));
  for (const aspect of [0.75, 2])
    for (const direction of Object.values(VIEW_DIRECTIONS)) {
      const camera = new PerspectiveCamera(42, aspect, 0.03, 10000),
        controls = new OrbitControls(camera),
        dir = new Vector3(...direction);
      aimCamera(
        camera,
        controls,
        bounds.getCenter(new Vector3()),
        dir,
        fitDistance(bounds, camera, dir),
      );
      camera.updateMatrixWorld();
      for (const x of [-9, 9])
        for (const y of [-3, 3])
          for (const z of [-15, 10]) {
            const p = new Vector3(x, y, z).project(camera);
            expect(Math.abs(p.x)).toBeLessThan(1);
            expect(Math.abs(p.y)).toBeLessThan(1);
          }
    }
});
