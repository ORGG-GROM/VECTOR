import * as T from "three";
import { COSMETIC_LAYER } from "./googly";

/** Use one tactical surface for both occlusion and color, rather than depth-
 * testing against an independently simplified visual LOD. No geometry offsets. */
export function createStructureSurface(geometry: T.BufferGeometry, regions: T.Group) {
  const scene = new T.Scene();
  const material = new T.MeshBasicMaterial({ colorWrite: false, depthWrite: true, depthTest: true, side: T.DoubleSide });
  const depth = new T.Mesh(geometry, material); depth.layers.set(COSMETIC_LAYER); depth.renderOrder = 0;
  depth.raycast = () => {};
  scene.add(depth, regions);
  return { scene, material };
}
export function structureRegionMaterial() {
  return new T.MeshBasicMaterial({ color: 0x262d30, transparent: true, opacity: .8, side: T.DoubleSide, depthTest: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
}

/** Remaining structural HP; undamaged surfaces keep their ordinary appearance. */
export function structureHealthColor(part?: { current_hp: number; max_hp: number }): number | undefined {
  if (!part || !(part.max_hp > 0) || part.current_hp >= part.max_hp) return undefined;
  if (part.current_hp <= 0) return 0xa93437;
  const fraction = part.current_hp / part.max_hp;
  return fraction > .75 ? 0xffd84a : fraction > .5 ? 0xff8400 : 0xd3543c;
}
