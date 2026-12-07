import { it, expect } from "vitest";
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import { buildBVH } from "./geometry";
import { blastSurfaces } from "./blastGeometry";
it("finds exposed adjacent hull parts once and excludes the rear behind the hull", () => {
  const g = new BoxGeometry(2, 2, 2);
  g.userData.triangleParts = ["side", "side", "side", "side", "side", "side", "side", "side", "front", "front", "rear", "rear"];
  const bvh = buildBVH(g), entry = new Vector3(0, 0, 1), out = new Vector3(0, 0, 1);
  const hits = blastSurfaces(bvh, entry, out, 4, "front");
  expect(hits.map(hit => hit.id)).toEqual(["front", "side"]);
  expect(hits.find(hit => hit.id === "side")?.distance).toBeCloseTo(1);
  expect(blastSurfaces(bvh, entry, out, .5, "front").map(hit => hit.id)).toEqual(["front"]);
  g.dispose();
});
it("does not mistake a part bounding-box overlap for a blast/surface intersection", () => {
  const g = new BufferGeometry(); g.setAttribute("position", new Float32BufferAttribute([10,0,0, 0,10,0, 10,10,0], 3));
  g.userData.triangleParts = ["far-corner"];
  expect(blastSurfaces(buildBVH(g), new Vector3(), new Vector3(0,0,1), 1, null)).toEqual([]);
  g.dispose();
});
