import {
  Box3,
  BufferGeometry,
  DoubleSide,
  Euler,
  Matrix4,
  Quaternion,
  Ray,
  Vector3,
} from "three";
import { MeshBVH } from "three-mesh-bvh";
import type { ComponentVolume, Solution } from "./types";
import { targetClass } from "./components";
const v = (p: number[]) => new Vector3(...p);
export interface AreaOptions {
  inner: number;
  outer: number;
  emp: boolean;
  engagement: number;
}
export function distanceToVolume(point: Vector3, c: ComponentVolume) {
  const local = point.clone().applyMatrix4(componentMatrix(c).invert());
  const closest = local.clone().clamp(v(c.halfSize).negate(), v(c.halfSize));
  return point.distanceTo(closest.applyMatrix4(componentMatrix(c)));
}
export function componentMatrix(c: ComponentVolume) {
  return new Matrix4().compose(
    v(c.center),
    c.quaternion
      ? new Quaternion(...c.quaternion)
      : new Quaternion().setFromEuler(new Euler(...c.rotation)),
    new Vector3(1, 1, 1),
  );
}
export function boxHit(ray: Ray, c: ComponentVolume) {
  const local = ray.clone().applyMatrix4(componentMatrix(c).invert());
  const h = v(c.halfSize);
  const hit = local.intersectBox(
    new Box3(h.clone().negate(), h),
    new Vector3(),
  );
  return hit?.applyMatrix4(componentMatrix(c)) ?? null;
}
// Conservative bounding-sphere/frustum overlap, intentionally not an exact convex test.
export function frustumIntersects(
  entry: Vector3,
  dir: Vector3,
  depth: number,
  near: number,
  far: number,
  c: ComponentVolume,
) {
  const delta = v(c.center).sub(entry);
  const t = delta.dot(dir);
  const radius = v(c.halfSize).length();
  if (t + radius < 0 || t - radius > depth) return false;
  const u = Math.max(0, Math.min(1, t / Math.max(depth, 1e-9)));
  return (
    delta.addScaledVector(dir, -t).length() <= near + (far - near) * u + radius
  );
}
export function bearing(d: Vector3) {
  return `${d.y > 0.25 ? "Upper" : d.y < -0.25 ? "Lower" : "Level"} ${d.z < 0 ? "front" : "rear"}-${d.x < 0 ? "port" : "starboard"}`;
}
const pathCache = new WeakMap<MeshBVH, Map<string, Solution[]>>();
export function traceRay(
  bvh: MeshBVH,
  c: ComponentVolume,
  bulkheads: ComponentVolume[],
  origin: Vector3,
  direction: Vector3,
  depth: number | null,
  near = 0,
  far = 0,
  epsilon?: number,
): Solution {
  const dir = direction.clone().normalize();
  const ray = new Ray(origin, dir);
  const bounds = bvh.getBoundingBox(new Box3());
  const eps =
    epsilon ??
    Math.min(
      1e-3,
      Math.max(1e-5, bounds.getSize(new Vector3()).length() * 1e-6),
    );
  const hits = bvh
    .raycast(ray, DoubleSide)
    .sort((a, b) => a.distance - b.distance);
  const unique = hits.filter(
    (h, j) => !j || Math.abs(h.distance - hits[j - 1].distance) > eps,
  );
  const component = boxHit(ray, c);
  const componentDistance = component ? origin.distanceTo(component) : Infinity;
  const hull = unique[0];
  const classification = targetClass(c);
  let result: Solution["geometric_result"];
  let hullExit: Vector3 | null = null;
  let blockers = 0;
  let hullLayers = 0;
  let path = 0;
  let entry = hull?.point.clone() ?? component?.clone() ?? v(c.center);
  const normal = hull?.face?.normal?.clone() ?? new Vector3();

  if (c.type === "StructuralPart") {
    const part = hull
      ? bvh.geometry.userData.triangleParts?.[hull.faceIndex ?? -1]
      : null;
    result = part === c.id ? "EXTERIOR_DIRECT" : "COMPONENT_OCCLUDED";
    entry = hull?.point.clone() ?? v(c.center);
    path = 0;
  } else if (!component) {
    result = "COMPONENT_NOT_INTERSECTED";
  } else if (classification === "EXTERIOR_COMPONENT") {
    // Exterior equipment is directly attackable only when its OBB is the
    // first hit. The targeting hull remains independent of visual opacity.
    result =
      !hull || componentDistance < hull.distance - eps
        ? "EXTERIOR_DIRECT"
        : "COMPONENT_OCCLUDED";
    if (result === "EXTERIOR_DIRECT") entry = component.clone();
    path = 0;
  } else if (!hull || hull.distance >= componentDistance - eps) {
    result = "NO_HULL_INTERSECTION";
  } else {
    path = hull.point.distanceTo(component);
    let winding = 0;
    for (const hit of unique.filter(
      (h) => h.distance < componentDistance - eps,
    )) {
      hullLayers++;
      const facing = hit.face?.normal.dot(dir) ?? 0;
      if (facing < -0.05) winding++;
      else if (facing > 0.05) winding--;
      else if (winding === 0) winding = 1;
      if (hullLayers > 1 && winding <= 0) {
        hullExit = hit.point.clone();
        break;
      }
    }
    blockers = bulkheads.filter((b) => {
      const hit = boxHit(
        new Ray(entry.clone().addScaledVector(dir, eps), dir),
        b,
      );
      return hit && hit.distanceTo(entry) < path;
    }).length;
    result = hullExit
      ? "EXITED_HULL_BEFORE_COMPONENT"
      : blockers
        ? "BULKHEAD_OBSTRUCTED"
        : "COMPONENT_INTERSECTED";
  }

  const valid =
    result === "COMPONENT_INTERSECTED" || result === "EXTERIOR_DIRECT";
  const angle = hull
    ? (Math.acos(Math.min(1, Math.abs(normal.dot(dir)))) * 180) / Math.PI
    : 0;
  const reach = !valid
    ? false
    : result === "EXTERIOR_DIRECT"
      ? true
      : depth === null
        ? null
        : depth >= path && frustumIntersects(entry, dir, depth, near, far, c);
  const score =
    (valid ? 100000 : 0) +
    (reach ? 10000 : 0) -
    blockers * 1000 -
    path * 10 -
    angle / 90;
  return {
    structural_part_id:
      classification !== "EXTERIOR_COMPONENT" && hull
        ? (bvh.geometry.userData.triangleParts?.[hull.faceIndex ?? -1] ?? null)
        : null,
    mesh_id: hull
      ? (bvh.geometry.userData.meshIds?.[hull.faceIndex ?? -1] ?? null)
      : null,
    triangle_id: hull?.faceIndex ?? null,
    origin: origin.toArray(),
    entry: entry.toArray(),
    end: (component ?? v(c.center)).toArray(),
    normal: normal.toArray(),
    hull_exit: hullExit?.toArray() ?? null,
    direction: dir.clone().negate().toArray(),
    path,
    angle,
    obstructions: blockers,
    hull_layers: Math.max(hull ? 1 : 0, hullLayers),
    ray_intersects_target:
      c.type === "StructuralPart"
        ? result === "EXTERIOR_DIRECT"
        : component !== null,
    geometric_result: result,
    target_class: classification,
    reach,
    bearing: bearing(dir.clone().negate()),
    score,
    near,
    far,
    depth,
  };
}
export function samplePaths(
  bvh: MeshBVH,
  c: ComponentVolume,
  bulkheads: ComponentVolume[],
  depth: number | null,
  near = 0,
  far = 0,
  count = 256,
  area?: AreaOptions,
): Solution[] {
  const key = JSON.stringify([c, bulkheads, depth, near, far, count, area]);
  let cache = pathCache.get(bvh);
  if (!cache) {
    cache = new Map();
    pathCache.set(bvh, cache);
  }
  const cached = cache.get(key);
  if (cached) return cached;
  const center = v(c.center);
  const bounds = bvh.getBoundingBox(new Box3());
  const radius = bounds.getSize(new Vector3()).length() + center.length() + 5;
  const solutions: Solution[] = [];
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count,
      r = Math.sqrt(1 - y * y),
      a = i * Math.PI * (3 - Math.sqrt(5));
    const outward = new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    const dir = outward.clone().negate();
    const origin = center.clone().addScaledVector(outward, radius);
    const solution = traceRay(bvh, c, bulkheads, origin, dir, depth, near, far);
    const impact = new Vector3(...solution.entry);
    solution.distortion_surface_distance = distanceToVolume(impact, c);
    solution.emp_component_distance = distanceToVolume(
      impact.clone().addScaledVector(outward, area?.engagement ?? 0),
      c,
    );
    if (area) {
      const d = area.emp
        ? solution.emp_component_distance
        : solution.distortion_surface_distance;
      const exists =
        area.emp ||
        solution.hull_layers > 0 ||
        solution.geometric_result === "EXTERIOR_DIRECT";
      solution.distortion_reach = exists && d <= area.outer;
      solution.reach = solution.distortion_reach;
      solution.score =
        (solution.distortion_reach ? 110000 : 0) - d * 10 - solution.angle / 90;
    }
    if (
      !area?.emp &&
      solution.hull_layers === 0 &&
      solution.geometric_result !== "EXTERIOR_DIRECT"
    )
      delete solution.distortion_surface_distance;
    solutions.push(solution);
  }
  solutions.sort((a, b) => b.score - a.score);
  const diverse: Solution[] = [];
  for (const s of solutions) {
    if (diverse.every((x) => v(x.direction).dot(v(s.direction)) < 0.85))
      diverse.push(s);
    if (diverse.length === 3) break;
  }
  if (cache.size >= 128) cache.clear();
  cache.set(key, diverse);
  return diverse;
}
export function customPath(
  bvh: MeshBVH,
  c: ComponentVolume,
  bulkheads: ComponentVolume[],
  origin: Vector3,
  direction: Vector3,
  depth: number | null,
  near = 0,
  far = 0,
  area?: AreaOptions,
): Solution {
  const s = traceRay(bvh, c, bulkheads, origin, direction, depth, near, far);
  if (s.geometric_result !== "EXTERIOR_DIRECT" && s.triangle_id != null)
    s.structural_part_id =
      bvh.geometry.userData.triangleParts?.[s.triangle_id] ?? null;
  const entry = v(s.entry),
    outward = direction.clone().normalize().negate();
  if (s.ray_intersects_target && s.geometric_result !== "EXTERIOR_DIRECT") {
    s.path = entry.distanceTo(v(s.end));
    // A fixed ray can cross open or detached hull meshes before reaching a
    // component. Keep intersection distinct from insufficient depth/obstruction.
    s.reach =
      s.obstructions > 0 ? false : depth === null ? null : depth >= s.path;
  }
  s.distortion_surface_distance = distanceToVolume(entry, c);
  s.emp_component_distance = distanceToVolume(
    entry.clone().addScaledVector(outward, area?.engagement ?? 0),
    c,
  );
  if (!s.ray_intersects_target)
    s.end = entry
      .clone()
      .addScaledVector(
        outward,
        -bvh.getBoundingBox(new Box3()).getSize(new Vector3()).length(),
      )
      .toArray();
  if (area) {
    s.distortion_reach =
      s.hull_layers > 0 &&
      (area.emp ? s.emp_component_distance : s.distortion_surface_distance) <=
        area.outer;
    s.reach = s.distortion_reach;
  }
  s.bearing = `Custom · ${s.bearing}`;
  return s;
}
export function buildBVH(g: BufferGeometry) {
  return new MeshBVH(g, { targetLeafSize: 8, indirect: true });
}
export function validateGeometry(
  g: GeometryDataLike,
  ship: string,
  build: string,
) {
  if (
    g.schema !== 1 ||
    g.ship_id !== ship ||
    g.game_version !== build ||
    !Array.isArray(g.components) ||
    g.components.length > 5000
  )
    throw Error("Geometry build, ship or schema mismatch");
  for (const c of [...g.components, ...(g.bulkheads ?? [])]) {
    for (const k of ["center", "rotation", "halfSize"])
      if (
        !Array.isArray(c[k]) ||
        c[k].length !== 3 ||
        !c[k].every((v: unknown) => typeof v === "number" && Number.isFinite(v))
      )
        throw Error("Invalid component transform");
    if (
      c.halfSize.some((n: number) => n <= 0) ||
      !c.id ||
      !c.source ||
      !c.confidence
    )
      throw Error("Invalid volume or provenance");
  }
  return g;
}
export function validateScale(
  bounds: { min: number[]; max: number[] } | undefined,
  dimensions: { length?: number; width?: number; height?: number } | undefined,
) {
  if (!bounds || !dimensions) return { status: "UNKNOWN", ratios: null };
  const mesh = bounds.max.map((n, i) => n - bounds.min[i]);
  const expected = [dimensions.width, dimensions.height, dimensions.length];
  if (mesh.some((n) => !(n > 0)) || expected.some((n) => !(Number(n) > 0)))
    return { status: "UNKNOWN", ratios: null };
  const ratios = mesh.map((n, i) => n / Number(expected[i]));
  return {
    status: ratios.some((r) => r < 0.5 || r > 2) ? "SCALE_WARNING" : "SCALE_OK",
    ratios,
    mesh,
    expected,
  };
}
type GeometryDataLike = Record<string, any>;
