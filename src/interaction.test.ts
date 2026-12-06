import { expect,it } from 'vitest';
import { BoxGeometry,Mesh,MeshBasicMaterial,Raycaster,Vector3 } from 'three';
import { pickComponent,setComponentVisibility,validHover } from './interaction';
it('hidden large turret cannot intercept hover or selection of the component behind it',()=>{
  const turret=new Mesh(new BoxGeometry(4,4,1),new MeshBasicMaterial()); turret.name='turret'; turret.position.z=2;
  const plant=new Mesh(new BoxGeometry(1,1,1),new MeshBasicMaterial()); plant.name='plant';
  const objects=[turret,plant]; objects.forEach(o=>{o.updateMatrixWorld();setComponentVisibility(o,true);});
  const ray=new Raycaster(new Vector3(0,0,5),new Vector3(0,0,-1));
  expect(pickComponent(ray,objects)).toBe('turret');
  const selected='turret'; setComponentVisibility(turret,false);
  expect(validHover('turret',objects)).toBeNull();
  expect(pickComponent(ray,objects)).toBe('plant');
  expect(selected).toBe('turret');
  expect(turret.userData.viewState).toEqual({visible:false,pickable:false});
  expect(pickComponent(new Raycaster(new Vector3(10,0,5),new Vector3(0,0,-1)),objects)).toBeNull();
});
