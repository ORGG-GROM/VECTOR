import {expect,it} from 'vitest';
import {compatible,activeGeometry,hoverFields,installedItem} from './loadout';
import type {GeometryData} from './types';
const build='4.10.test';
const port={id:'shield',name:'shield',type:'Shield',version:build,editable:true,compatible_types:[{type:'Shield',sub_types:[]}],sizes:{min:1,max:2},required_tags:['allowed'],port_tags:['ship'],equipped_item_uuid:'stock'};
const item={uuid:'new',name:'Palisade',version:build,type:'Shield',size:1,tags:['allowed'],required_tags:['ship'],class:'Industrial',grade:'A',durability:{health:180},shield:{max_health:3200,regen_rate:600},dimension:{true_dimension:{width:2,height:1,length:3}}};
it('enforces actual port type, size bounds, required tags, editability and build',()=>{
 expect(compatible(port,item,build)).toBe(true);
 for(const changed of [{type:'Cooler'},{size:3},{size:0},{tags:[]},{version:'wrong'},{required_tags:['other']}]) expect(compatible(port,{...item,...changed},build)).toBe(false);
 expect(compatible({...port,uneditable:true},item,build)).toBe(false);
 expect(compatible({...port,editable:false},item,build)).toBe(false);
});
it('swaps metadata and dimensions at the unchanged port, restores stock without source mutation',()=>{
 const stock={...item,uuid:'stock',name:'Rhada',class:'Civilian',grade:'C',durability:{health:150},shield:{max_health:3000,regen_rate:500}};
 const geometry={components:[{id:'shield',type:'Shield',center:[4,5,6],anchor:[4,5,6],halfSize:[.2,.3,.4],rotation:[0,0,0],quaternion:[0,0,0,1],confidence:'source_derived',source:'test',game_version:build}],bulkheads:[]} as unknown as GeometryData;
 const before=JSON.stringify(geometry);
 const active=activeGeometry(geometry,[port],{shield:'new'},[stock,item])!;
 expect(active.components[0].anchor).toEqual([4,5,6]);
 expect(active.components[0].center).toEqual([4,5,6]);
 expect(active.components[0].halfSize).toEqual([1,.5,1.5]);
 expect(hoverFields(active.components[0].installed,active.components[0])).toMatchObject({name:'Palisade',className:'Industrial',grade:'A',hp:180,shieldHp:3200,regen:600});
 expect(hoverFields(installedItem(port,{},[stock,item]))).toMatchObject({name:'Rhada',hp:150,regen:500});
 expect(activeGeometry(geometry,[port],{},[stock,item])!.components[0].halfSize).toEqual([.2,.3,.4]);
 expect(JSON.stringify(geometry)).toBe(before);
});
