import { it, expect } from "vitest";
import { BoxGeometry, Group, Mesh } from "three";
import { createStructureSurface, structureRegionMaterial, structureHealthColor } from "./structureOverlay";
it("uses the exact tactical surface for depth and color without changing targeting positions", () => {
  const geometry = new BoxGeometry(10, 4, 20), before = Array.from(geometry.attributes.position.array);
  const regions = new Group(), color = structureRegionMaterial(); regions.add(new Mesh(geometry, color));
  const surface = createStructureSurface(geometry, regions), depth = surface.scene.children[0] as Mesh;
  expect(depth.geometry).toBe(geometry); expect(surface.material.colorWrite).toBe(false); expect(surface.material.depthWrite).toBe(true);
  expect(color.depthTest).toBe(true); expect(color.depthWrite).toBe(false); expect(color.polygonOffsetFactor).toBeLessThan(0); expect(color.polygonOffsetUnits).toBeLessThan(0);
  expect(Array.from(geometry.attributes.position.array)).toEqual(before);
  color.dispose(); surface.material.dispose(); geometry.dispose();
});
it("colors damaged hull by remaining HP, with exact 75% and 50% boundaries", () => {
  const color = (hp: number) => structureHealthColor({ current_hp: hp, max_hp: 100 });
  expect(color(100)).toBeUndefined(); expect(color(90)).toBe(0xffd84a); expect(color(75.01)).toBe(0xffd84a);
  expect(color(75)).toBe(0xff8400); expect(color(50.01)).toBe(0xff8400); expect(color(50)).toBe(0xd3543c); expect(color(0)).toBe(0xa93437);
});
