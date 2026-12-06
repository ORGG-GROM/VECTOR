import { Box3, BufferGeometry, Vector3 } from 'three';
import type { RecordData, GeometryData, ComponentVolume } from './types';
export interface StructuralPart extends RecordData {id:string;name:string;source_name:string;max_hp:number;current_hp:number;class:string;geometry_confidence:string}
export function structuralParts(ship:RecordData|undefined):StructuralPart[] {
  const parts:StructuralPart[]=[];
  const walk=(nodes:RecordData[],parent:string|null)=>{for(const n of nodes ?? []){
    const path=parent?`${parent}/${n.name}`:n.name;
    const critical=ship?.damage_limits?.before_destruction?.find((p:RecordData)=>p.Name===n.name);
    const detachable=ship?.damage_limits?.before_detach?.find((p:RecordData)=>p.Name===n.name);
    const hp=critical?.HP ?? detachable?.HP ?? n.damage_max;
    if(typeof hp==='number'&&hp>0)parts.push({id:`structure:${path}`,name:n.display_name ?? n.name,source_name:n.name,class:critical?'CRITICAL':detachable?'DETACHABLE':'STRUCTURE',max_hp:hp,current_hp:hp,parent_part:parent?`structure:${parent}`:null,child_parts:[],geometry_confidence:'UNMAPPED',game_build:ship?.version,source:'Versioned vehicle parts / damage_limits',import_time:ship?.updated_at});
    walk(n.children,path);
  }};
  walk(ship?.parts ?? [],null);
  for(const p of parts)p.child_parts=parts.filter(c=>c.parent_part===p.id).map(c=>c.id);
  return parts;
}
/** Exact, unique source node-name matches only; nearest named ancestor owns a region. */
export function partForPath(path:string[],parts:StructuralPart[]):string|null {
  for(const name of [...path].reverse()){
    const matches=parts.filter(p=>p.source_name.toLowerCase()===name.toLowerCase());
    if(matches.length===1)return matches[0].id;
    if(matches.length>1)return null;
  }
  return null;
}
export function triangleParts(geometry:GeometryData,parts:StructuralPart[],count:number):(string|null)[]{
  const result=Array<string|null>(count).fill(null);
  for(const r of geometry.structural_regions ?? []){
    if(r.start<0||r.count<0||r.start+r.count>count)throw Error('Structural triangle range out of bounds');
    const id=partForPath(r.node_path,parts);
    for(let i=r.start;i<r.start+r.count;i++)result[i]=id;
  }
  return result;
}
export function structuralVolumes(g:BufferGeometry,faceParts:(string|null)[],parts:StructuralPart[]):ComponentVolume[]{
  const position=g.getAttribute('position'),index=g.index;
  const boxes=new Map<string,Box3>();
  for(let f=0;f<faceParts.length;f++){
    const id=faceParts[f];if(!id)continue;
    const box=boxes.get(id) ?? new Box3();boxes.set(id,box);
    for(let j=0;j<3;j++)box.expandByPoint(new Vector3().fromBufferAttribute(position,index?index.getX(f*3+j):f*3+j));
  }
  return [...boxes].map(([id,b])=>{const p=parts.find(p=>p.id===id)!;return {id,type:'StructuralPart',display_name:p.name,health:p.max_hp,center:b.getCenter(new Vector3()).toArray(),rotation:[0,0,0],halfSize:b.getSize(new Vector3()).multiplyScalar(.5).max(new Vector3(.001,.001,.001)).toArray(),confidence:'DERIVED',source:p.source,game_version:p.game_build,target_class:'HULL',installed:{name:p.name,type:'StructuralPart',class:p.class,durability:{health:p.max_hp}}};});
}
