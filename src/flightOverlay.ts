import { createAreaOverlay } from "./areaOverlay";
import * as T from "three";
import { COSMETIC_LAYER } from "./googly";
import type { ImpactRequest } from "./impactStages";

/** Display-only geometry: excluded from all model picking and combat rays. */
export function createFlightOverlay(replay: ImpactRequest, radius: number, startDepth: number) {
  if (!replay.solution) return null;
  const { entry, direction, near, far } = replay.solution;
  const entryPoint = new T.Vector3(...entry), inward = new T.Vector3(...direction).normalize().negate();
  const point = (depth: number) => entryPoint.clone().addScaledVector(inward, depth);
  const group = new T.Group();
  const positions = new Float32Array(6);
  const geometry = new T.BufferGeometry(); geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  const lineMaterial = new T.LineBasicMaterial({ color: 0xffc28a, transparent: true, depthTest: false, depthWrite: false });
  const line = new T.Line(geometry, lineMaterial); line.frustumCulled = false;
  const sphere = new T.SphereGeometry(Math.max(.015, radius * .0014), 12, 8);
  const pixels = new Uint8Array(32 * 32 * 4);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const offset = (y * 32 + x) * 4, distance = Math.hypot((x - 15.5) / 15.5, (y - 15.5) / 15.5);
    pixels.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - distance) ** .65)], offset);
  }
  const glow = new T.DataTexture(pixels, 32, 32); glow.needsUpdate = true;
  const tip = new T.Points(new T.BufferGeometry().setFromPoints([new T.Vector3()]), new T.PointsMaterial({ color: 0xffffff, size: 8, sizeAttenuation: false, map: glow, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: T.AdditiveBlending }));
  const halo = new T.Mesh(sphere.clone(), new T.MeshBasicMaterial({ color: 0xffca79, transparent: true, opacity: .25, depthTest: false, depthWrite: false, blending: T.AdditiveBlending })); halo.scale.setScalar(2.6);
  const coneMaterial = new T.MeshBasicMaterial({ color: 0xffb05c, transparent: true, opacity: .18, side: T.DoubleSide, depthTest: false, depthWrite: false });
  // Unit-depth cylinder; scale/grow from hull entry without rebuilding geometry per frame.
  const cone = new T.Mesh(new T.CylinderGeometry(1, 1, 1, 24, 1, true), coneMaterial);
  const unitVertices = Float32Array.from(cone.geometry.attributes.position.array);
  cone.frustumCulled = false;
  cone.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), inward);
  group.add(line, cone, halo, tip);
  group.traverse(o => { o.layers.set(COSMETIC_LAYER); o.renderOrder = o === tip ? 20002 : o === line ? 20001 : 20000; });
  const electrical = replay.area;
  const electricalOrigin = electrical?.kind === "emp" ? point(-electrical.engagement) : entryPoint.clone();
  const blast = electrical ? createAreaOverlay(electricalOrigin, electrical.inner ?? 0, electrical.outer) : replay.shot.event_kind === "ORDNANCE" && replay.shot.explosion_outer_radius > 0 ? createAreaOverlay(entryPoint, Math.max(0, replay.shot.explosion_inner_radius ?? 0), replay.shot.explosion_outer_radius, { inner: 0xffa45f, outer: 0xffcc88 }) : null;
  if (blast) { blast.visible = false; group.add(blast); }
  const update = (depth: number, color: string, areaProgress = 0) => {
    if (blast) { blast.visible = areaProgress > 0; blast.scale.setScalar(Math.max(.00001, areaProgress)); blast.position.copy(electrical ? electricalOrigin : point(depth)); }
    line.visible = tip.visible = halo.visible = electrical?.kind !== "emp";
    point(startDepth).toArray(positions, 0); point(depth).toArray(positions, 3); geometry.attributes.position.needsUpdate = true;
    tip.position.copy(point(depth)); halo.position.copy(tip.position);
    lineMaterial.color.set(color); coneMaterial.color.set(color);
    const physical = !electrical && replay.shot.event_kind !== "ORDNANCE" && !replay.pulse && replay.shot.penetration > 0;
    const length = Math.min(Math.max(0, depth), Math.max(0, replay.shot.penetration ?? 0));
    cone.visible = physical && length > .00001 && (near > 0 || far > 0);
    const vertices = cone.geometry.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      const along = unitVertices[i * 3 + 1] + .5;
      const width = Math.max(0, near) + (Math.max(0, far) - Math.max(0, near)) * along * length / Math.max(.00001, replay.shot.penetration ?? 0);
      vertices.setX(i, unitVertices[i * 3] * width); vertices.setZ(i, unitVertices[i * 3 + 2] * width);
    }
    vertices.needsUpdate = true;
    cone.scale.y = Math.max(.00001, length); cone.position.copy(point(length / 2));
  };
  sphere.dispose();
  update(startDepth, "#ffc28a");
  return { group, point, update, dispose: () => { group.traverse((o: any) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); group.removeFromParent(); } };
}
