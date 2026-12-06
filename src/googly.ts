import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
export const COSMETIC_LAYER=3;
export interface Orientation {forward_axis:[number,number,number];up_axis:[number,number,number];right_axis:[number,number,number]}
export const SHIP_ORIENTATION:Orientation={forward_axis:[0,0,-1],up_axis:[0,1,0],right_axis:[1,0,0]};
/** Surface sampling runs once per load. Cosmetic objects never enter the collision geometry. */
export function createGooglyEyes(bvh:MeshBVH,orientation:Orientation=SHIP_ORIENTATION):T.Group {
  const group=new T.Group();group.name='GooglyEyesGroup';group.userData.pickable=false;
  const bounds=bvh.getBoundingBox(new T.Box3()),center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
  const forward=new T.Vector3(...orientation.forward_axis).normalize(),up=new T.Vector3(...orientation.up_axis).normalize(),right=new T.Vector3(...orientation.right_axis).normalize();
  const extent=(axis:T.Vector3)=>Math.abs(axis.x)*size.x+Math.abs(axis.y)*size.y+Math.abs(axis.z)*size.z;
  const width=extent(right),length=extent(forward),height=extent(up);
  const diameter=T.MathUtils.clamp(Math.pow(width,.7)*.17,.25,5),radius=diameter/2;
  for(const sign of [-1,1]){
    let best:ReturnType<MeshBVH['raycastFirst']>=null;
    // Search separated left/right hull samples, preferring the forward-most real surface.
    for(const lateral of [.025,.04,.08,.12,.2,.3,.4])for(const vertical of [0,.12,.24,-.1]){
      const origin=center.clone().addScaledVector(forward,length+1).addScaledVector(right,sign*Math.max(radius*1.3,width*lateral)).addScaledVector(up,height*vertical);
      const hit=bvh.raycastFirst(new T.Ray(origin,forward.clone().negate()),T.DoubleSide);
      if(hit&&(!best||hit.distance<best.distance))best=hit;
    }
    if(!best){
      // Highly asymmetric/split hulls may miss all front samples. A real triangle
      // centroid is the final anchor, never a point on an empty bounding-box face.
      const g=bvh.geometry,positions=g.getAttribute('position'),index=g.index;
      let score=-Infinity;const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
      for(let face=0;face<(index?.count ?? positions.count)/3;face++){
        a.fromBufferAttribute(positions,index?index.getX(face*3):face*3);b.fromBufferAttribute(positions,index?index.getX(face*3+1):face*3+1);c.fromBufferAttribute(positions,index?index.getX(face*3+2):face*3+2);
        const point=a.clone().add(b).add(c).multiplyScalar(1/3),normal=b.clone().sub(a).cross(c.clone().sub(a)).normalize();
        if(normal.lengthSq()<.5)continue;
        const delta=point.clone().sub(center),value=delta.dot(forward)+sign*delta.dot(right)*.1;
        if(value>score){score=value;best={point,distance:0,face:{normal}} as any;}
      }
    }
    if(!best)continue;
    const normal=best.face?.normal.clone().normalize() ?? forward.clone();if(normal.dot(forward)<0)normal.negate();
    const eye=new T.Group();eye.name=sign<0?'LeftEye':'RightEye';eye.position.copy(best.point).addScaledVector(normal,radius*.13);eye.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),normal);
    const white=new T.Mesh(new T.SphereGeometry(radius,20,12),new T.MeshStandardMaterial({color:0xffffff,roughness:.22,metalness:0}));white.name='White';white.scale.z=.36;
    const pupil=new T.Mesh(new T.SphereGeometry(radius*.35,16,10),new T.MeshStandardMaterial({color:0x080808,roughness:.16}));pupil.name='Pupil';pupil.scale.z=.32;pupil.position.z=radius*.37;
    eye.userData.radius=radius;eye.userData.velocity=new T.Vector2();eye.add(white,pupil);group.add(eye);
  }
  group.traverse(o=>{o.layers.set(COSMETIC_LAYER);o.userData.pickable=false; o.raycast=()=>{};});
  return group;
}
export function animateGooglyEyes(group:T.Group,camera:T.Camera,delta:number){
  const dt=Math.min(delta,.04);
  let moving=false;
  for(const eye of group.children){
    const pupil=eye.getObjectByName('Pupil')!;const r=eye.userData.radius;
    const local=eye.worldToLocal(camera.getWorldPosition(new T.Vector3())).normalize();
    const target=new T.Vector2(local.x,local.y).multiplyScalar(r*.32);target.clampLength(0,r*.32);
    const current=new T.Vector2(pupil.position.x,pupil.position.y),velocity=eye.userData.velocity as T.Vector2;
    velocity.add(target.sub(current).multiplyScalar(45*dt)).multiplyScalar(Math.exp(-8*dt));current.addScaledVector(velocity,dt).clampLength(0,r*.32);
    pupil.position.set(current.x,current.y,r*.37);
    moving ||= velocity.lengthSq()>r*r*1e-8;
  }
  return moving;
}
