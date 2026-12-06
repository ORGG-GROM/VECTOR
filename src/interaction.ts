import { Object3D, Raycaster } from 'three';
export const COMPONENT_PICKING_LAYER = 1;
export interface ComponentViewState { visible: boolean; pickable: boolean }
export function setComponentVisibility(object: Object3D, visible: boolean) {
  object.visible = visible;
  object.userData.viewState = { visible, pickable: visible } satisfies ComponentViewState;
  if (visible) object.layers.enable(COMPONENT_PICKING_LAYER);
  else object.layers.disable(COMPONENT_PICKING_LAYER);
}
export function pickComponent(ray: Raycaster, objects: Object3D[]) {
  ray.layers.set(COMPONENT_PICKING_LAYER);
  const active = objects.filter(o => o.userData.viewState?.pickable === true);
  return ray.intersectObjects(active, false)[0]?.object.name ?? null;
}
export function validHover(id: string | null, objects: Object3D[]) {
  return id && objects.some(o => o.name === id && o.userData.viewState?.pickable) ? id : null;
}
