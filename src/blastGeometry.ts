import { Box3, DoubleSide, Ray, Vector3 } from "three";
import type { MeshBVH } from "three-mesh-bvh";
export type BlastSurface = { id: string; distance: number; point: [number, number, number]; visible: true };
/** Query mapped triangle surfaces, never whole-part AABBs. The epsilon only
 * avoids ray self-intersection; reported distances remain in ship metres. */
export function blastSurfaces(bvh: MeshBVH, entry: Vector3, outward: Vector3, radius: number, entryPart: string | null): BlastSurface[] {
  if (!Number.isFinite(radius) || radius <= 0) return [];
  const parts: (string | null)[] = bvh.geometry.userData.triangleParts ?? [];
  const epsilon = Math.min(.001, Math.max(.00001, bvh.getBoundingBox(new Box3()).getSize(new Vector3()).length() * .000001));
  const origin = entry.clone().addScaledVector(outward.clone().normalize(), epsilon * 4);
  const result = new Map<string, BlastSurface>();
  if (entryPart) result.set(entryPart, { id: entryPart, distance: 0, point: entry.toArray(), visible: true });
  const point = new Vector3();
  bvh.shapecast({
    intersectsBounds: box => box.distanceToPoint(entry) <= radius,
    intersectsTriangle: (triangle, index) => {
      const id = parts[index]; if (!id) return false;
      triangle.closestPointToPoint(entry, point);
      const distance = point.distanceTo(entry);
      if (distance > radius || distance >= (result.get(id)?.distance ?? Infinity)) return false;
      const delta = point.clone().sub(origin), length = delta.length();
      const hit = length > epsilon ? bvh.raycastFirst(new Ray(origin, delta.normalize()), DoubleSide, epsilon, Math.max(epsilon, length - epsilon * 2)) : null;
      if (!hit) result.set(id, { id, distance, point: point.toArray(), visible: true });
      return false;
    },
  });
  return [...result.values()].sort((a, b) => a.id.localeCompare(b.id));
}
