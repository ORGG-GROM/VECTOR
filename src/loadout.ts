import { Quaternion, Vector3 } from 'three';
import type { ComponentVolume, GeometryData, RecordData } from './types';
export type Overrides = Record<string, string>;
export function shipSlots(ship?: RecordData): RecordData[] {
  const result: RecordData[] = [];
  function visit(ports: RecordData[] = [], prefix = '') {
    for (const port of ports) {
      const id = prefix + port.name;
      result.push({ ...port, id });
      visit(port.ports ?? [], id + '/');
    }
  }
  visit(ship?.ports);
  return result;
}
const tags = (v: unknown): string[] => Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
export function compatible(port: RecordData, item: RecordData, build: string): boolean {
  if (port.version !== build || item.version !== build || port.editable !== true || port.uneditable === true || tags(port.flags).includes('uneditable')) return false;
  const allowed = port.compatible_types;
  if (!Array.isArray(allowed) || !allowed.some((rule: RecordData) => rule.type === item.type && (!rule.sub_types?.length || rule.sub_types.includes(item.sub_type)))) return false;
  const min = port.sizes?.min, max = port.sizes?.max;
  if (typeof min !== 'number' || typeof max !== 'number' || typeof item.size !== 'number' || item.size < min || item.size > max) return false;
  const itemTags = new Set([...tags(item.tags), ...tags(item.entity_tags)]);
  if (!tags(port.required_tags).every(tag => itemTags.has(tag))) return false;
  const portTags = new Set(tags(port.port_tags));
  if (!tags(item.required_tags).every(tag => portTags.has(tag))) return false;
  if (port.port_tags != null && !Array.isArray(port.port_tags)) return false;
  if (port.required_tags != null && !Array.isArray(port.required_tags)) return false;
  for (const field of [port.required_tags,port.port_tags,item.required_tags]) if (field != null && (!Array.isArray(field) || !field.every((tag:unknown)=>typeof tag==='string'))) return false;
  return true;
}
export function installedItem(slot: RecordData, overrides: Overrides, items: RecordData[]) {
  const id = overrides[slot.id] ?? slot.equipped_item_uuid;
  return items.find(item => item.uuid === id) ?? slot.equipped_item;
}
export function activeGeometry(stock: GeometryData | null, slots: RecordData[], overrides: Overrides, items: RecordData[]): GeometryData | null {
  if (!stock) return null;
  return { ...stock, components: stock.components.map(component => {
    const slot = slots.find(p => p.id.toLowerCase() === component.id.toLowerCase());
    if (!slot) return component;
    const item = installedItem(slot, overrides, items);
    const base: ComponentVolume = { ...component, installed: item, slot_id: slot.id, health: item?.durability?.health ?? component.health, display_name: item?.name ?? component.display_name };
    if (!overrides[slot.id]) return base;
    const d = item?.dimension?.true_dimension ?? item?.dimension?.dimensions;
    if (!d || ![d.width, d.height, d.length].every(x => typeof x === 'number' && x > 0)) return base;
    const anchor = component.anchor ?? component.center;
    // Replacement OBB uses authoritative dimensions in the preserved port frame.
    // Exact mesh offset is unavailable; the box is centered on that port anchor.
    const offset = new Vector3(0, 0, 0).applyQuaternion(new Quaternion(...(component.quaternion ?? [0,0,0,1])));
    const scale=component.scale ?? [1,1,1];
    return { ...base, center: new Vector3(...anchor).add(offset).toArray() as [number,number,number], halfSize: [d.width*Math.abs(scale[0])/2, d.height*Math.abs(scale[1])/2, d.length*Math.abs(scale[2])/2] as [number,number,number], volume_source: 'DIMENSION-DERIVED · centered at preserved port anchor', confidence: 'dimension_derived' };
  }) };
}
export const componentLabel: Record<string,string> = { Door:'Exterior Door', Shield:'Shield Generator', PowerPlant:'Power Plant', Cooler:'Cooler', QuantumDrive:'Quantum Drive', JumpDrive:'Jump Drive', Radar:'Radar', Relay:'Relay', WeaponGun:'Weapon', Turret:'Turret', MissileLauncher:'Missile Launcher', MainThruster:'Main Thruster', ManneuverThruster:'Maneuvering Thruster', ManeuverThruster:'Maneuvering Thruster' };
export function hoverFields(item?: RecordData, fallback?: ComponentVolume) {
  return {
    name: item?.name ?? fallback?.display_name ?? fallback?.class ?? fallback?.type ?? 'Component',
    type: componentLabel[item?.type ?? fallback?.type ?? ''] ?? item?.type_label ?? fallback?.type,
    size: item?.size,
    className: typeof item?.class === 'string' ? item.class : null,
    grade: typeof item?.grade === 'string' ? item.grade : null,
    manufacturer: item?.manufacturer?.name,
    hp: item?.durability?.health ?? fallback?.health,
    shieldHp: item?.shield?.max_health,
    regen: item?.shield?.regen_rate,
    power: item?.power_plant?.power_segment_generation ?? item?.power_plant?.power_output,
    cooling: item?.cooler?.coolant_segment_generation ?? item?.cooler?.cooling_rate,
    alpha: item?.vehicle_weapon?.damage_per_shot,
  };
}
