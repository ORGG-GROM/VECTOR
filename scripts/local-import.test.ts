import { readFileSync } from "node:fs";
import { join } from "node:path";
import { it, expect } from "vitest";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Box3, Vector3, Quaternion } from "three";
import { buildBVH, samplePaths, validateGeometry } from "../src/geometry";
const root = process.env.VECTOR_IMPORT_PROOF;
for (const ship of ["AEGS_Gladius", "ANVL_Hornet_F7A_Mk2", "AEGS_Vanguard"]) {
  it.skipIf(!root)(
    `${ship}: local import bounds, volumes and BVH route`,
    async () => {
      const meta = JSON.parse(
        readFileSync(join(root!, ship, "metadata.json"), "utf8"),
      );
      validateGeometry(meta, meta.ship_id, "4.10.1-LIVE.12660092");
      const raw = readFileSync(join(root!, ship, "collision.glb"));
      const gltf = await new GLTFLoader().parseAsync(
        raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
        "",
      );
      let geometry: any;
      gltf.scene.traverse((o: any) => {
        if (o.isMesh) geometry = o.geometry;
      });
      expect(geometry.index).toBeTruthy();
      const bounds = new Box3().setFromBufferAttribute(
        geometry.getAttribute("position"),
      );
      const bvh = buildBVH(geometry);
      for (const c of meta.components) {
        expect(
          bounds
            .clone()
            .expandByScalar(3)
            .containsPoint(new Vector3(...c.center)),
        ).toBe(true);
        expect(new Quaternion(...c.quaternion).length()).toBeCloseTo(1, 3);
        expect(
          c.halfSize.every((x: number) => x > 0 && Number.isFinite(x)),
        ).toBe(true);
      }
      for (const type of ["PowerPlant", "Shield", "Cooler", "QuantumDrive"]) {
        expect(meta.components.some((c: any) => c.type === type)).toBe(true);
      }
      const target = meta.components.find((c: any) => c.type === "PowerPlant");
      const start = performance.now();
      const paths = samplePaths(bvh, target, [], 10, 0.1, 0.1);
      const ms = performance.now() - start;
      expect(paths.length).toBeGreaterThan(0);
      console.log(
        JSON.stringify({
          ship,
          component: target.id,
          best_path: paths[0],
          search_ms: ms,
        }),
      );
    },
  );
}
