import { it, expect } from "vitest";
import { BoxGeometry, Group, Mesh } from "three";
import { createStructureSurface, structureRegionMaterial } from "./structureOverlay";
it("uses the exact tactical surface for depth and color without changing targeting positions", () => {
  const geometry = new BoxGeometry(10, 4, 20), before = Array.from(geometry.attributes.position.array);
  const regions = new Group(), color = structureRegionMaterial(); regions.add(new Mesh(geometry, color));
  const surface = createStructureSurface(geometry, regions), depth = surface.scene.children[0] as Mesh;
  expect(depth.geometry).toBe(geometry); expect(surface.material.colorWrite).toBe(false); expect(surface.material.depthWrite).toBe(true);
  expect(color.depthTest).toBe(true); expect(color.depthWrite).toBe(false); expect(color.polygonOffsetFactor).toBeLessThan(0); expect(color.polygonOffsetUnits).toBeLessThan(0);
  expect(Array.from(geometry.attributes.position.array)).toEqual(before);
  color.dispose(); surface.material.dispose(); geometry.dispose();
});
