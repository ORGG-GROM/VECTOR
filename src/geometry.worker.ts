import {
  BufferGeometry,
  Float32BufferAttribute,
  Uint32BufferAttribute,
} from "three";
import { Vector3 } from "three";
import { buildBVH, samplePaths, customPath } from "./geometry";
let bvh: ReturnType<typeof buildBVH> | null = null;
self.onmessage = (event) => {
  const {
    id,
    type,
    positions,
    indices,
    component,
    bulkheads,
    depth,
    near,
    far,
  } = event.data;
  try {
    if (type === "init") {
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(positions, 3));
      if (indices) g.setIndex(new Uint32BufferAttribute(indices, 1));
      g.userData.triangleParts = event.data.triangleParts;
      g.userData.meshIds = event.data.meshIds;
      bvh = buildBVH(g);
      self.postMessage({ id, ready: true });
    } else {
      if (!bvh) throw Error("Collision mesh is not ready");
      const start = performance.now();
      const solutions = event.data.customRay
        ? [
            customPath(
              bvh,
              component,
              bulkheads,
              new Vector3(...event.data.customRay.origin),
              new Vector3(...event.data.customRay.direction),
              depth,
              near,
              far,
              event.data.area,
            ),
          ]
        : samplePaths(
            bvh,
            component,
            bulkheads,
            depth,
            near,
            far,
            256,
            event.data.area,
          );
      self.postMessage({
        id,
        solutions,
        milliseconds: performance.now() - start,
      });
    }
  } catch (e) {
    self.postMessage({ id, error: String(e) });
  }
};
