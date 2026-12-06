import { it, expect } from "vitest";
import { Vector3, Raycaster } from "three";
import { areaOrigin, createAreaOverlay } from "./areaOverlay";
it("explosive area is anchored at impact while EMP uses attacker position", () => {
  const solution = {
    entry: [1, 2, 3] as [number, number, number],
    direction: [0, 0, 1] as [number, number, number],
  };
  expect(areaOrigin(solution, false, 300).toArray()).toEqual([1, 2, 3]);
  expect(areaOrigin(solution, true, 300).toArray()).toEqual([1, 2, 303]);
});
it("radius overlay cannot intercept component picking", () => {
  const overlay = createAreaOverlay(new Vector3(), 20, 30);
  overlay.updateMatrixWorld(true);
  const ray = new Raycaster(new Vector3(0, 0, 40), new Vector3(0, 0, -1));
  ray.layers.enableAll();
  expect(ray.intersectObject(overlay, true)).toHaveLength(0);
  overlay.traverse((o: any) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
});
