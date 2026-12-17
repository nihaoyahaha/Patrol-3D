import * as THREE from "three";
import {TOKYO,TOKYO_COLLAPSE_TIME,cityRandom} from "./tokyo-layout.js";

// The broken ends project beyond the wall. The darker interior further inside
// the hole is shaded on the facade, so distant hits need no additional mesh.
export function createExposedFloors(root,damageLook){
  const limit=20,capacity=limit*36;
  const shape=new THREE.BoxGeometry(),material=new THREE.MeshStandardMaterial({roughness:.87});
  const ids=new THREE.InstancedBufferAttribute(new Float32Array(capacity),1).setUsage(THREE.DynamicDrawUsage);
  shape.setAttribute("cityBuilding",ids);
  damageLook.materialDamage(material,"frame");
  const mesh=new THREE.InstancedMesh(shape,material,capacity);
  mesh.setColorAt(0,new THREE.Color());
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.name="Tokyo exposed floors";mesh.frustumCulled=false;
  mesh.visible=false;mesh.count=0;root.add(mesh);
  const obj=new THREE.Object3D(),tone=new THREE.Color();
  const courses=[0x87766e,0x6f605d,0x998479];
  function fit(id,hit){
    const {x,y,z,nx,nz,radius:r}=hit;
    const random=cityRandom(id*719+Math.floor(y*11));
    const yaw=Math.atan2(nx,-nz);
    function beam(u,v,reach,w,h,d,roll,tint){
      obj.position.set(x-u*nz+reach*nx,y+v,-z-u*nx-reach*nz);
      obj.rotation.set(.23*(random()-.5),yaw,roll,"YXZ");
      obj.scale.set(w,h,d);obj.updateMatrix();
      mesh.setMatrixAt(mesh.count,obj.matrix);mesh.setColorAt(mesh.count,tone.set(tint));
      ids.setX(mesh.count++,id);
    }
    const spacing=4.35;
    const center=TOKYO.grade+spacing*(Math.floor((y-TOKYO.grade)/spacing)+.5)-y;
    for(let j=-3;j<=3;j++){
      const v=center+j*spacing;
      if(y+v<TOKYO.grade+.6||Math.abs(v)>r*.71)continue;
      const span=Math.sqrt(r*r-v*v);
      for(const end of [-1,1]){
        const length=span*(.18+.51*random());
        const offset=end*(span*.86-length*.5);
        const roll=end*(random()-.32)*.28;
        beam(offset,v,-.18,length,.45+random()*.67,2.5+random()*2.8,roll,courses[(j+3)%3]);
        beam(offset-end*length*.48,v-roll*end*length*.44,.7,1+random()*3,.13,.18,roll+end*.29,0x5d4f48);
      }
    }
    for(let j=0;j<4;j++){
      const u=(j-1.46)*r*.4,v=(j%2?1:-1)*r*.49;
      if(y+v-r*.25<TOKYO.grade)continue;
      const roll=(random()-.5)*.61;
      beam(u,v,-.38,.72,r*.65,2.52,roll,0x524947);
      beam(u+Math.sin(roll)*v*.68,v*.32,.28,.18,r*.37,.27,roll-.24,0xa5694d);
    }
  }
  let revision=-1,generation=-1,lastX=0,lastZ=0,lastCutoff=Infinity;
  function update(damage,time,camera){
    const x=camera.position.x,z=-camera.position.z-TOKYO.z;
    if(revision===damage.revision&&generation===damage.generation&&time<lastCutoff&&
      Math.hypot(x-lastX,z-lastZ)<68)return;
    revision=damage.revision;generation=damage.generation;lastX=x;lastZ=z;
    lastCutoff=Infinity;
    const hits=[];
    for(const state of damage.buildings.values()){
      if(!state.breaches)continue;
      if(state.status==="collapsed"){
        const end=state.collapsedAt+TOKYO_COLLAPSE_TIME*.65;
        if(time>=end)continue;
        lastCutoff=Math.min(lastCutoff,end);
      }
      for(const hit of state.breaches){
        const dist=Math.hypot(x-hit.x,z-hit.z,camera.position.y-hit.y);
        if(hit.radius>5&&dist<720)hits.push({hit,dist,id:state.building.id});
      }
    }
    mesh.count=0;
    hits.sort((a,b)=>a.dist-b.dist);
    for(let i=0;i<Math.min(limit,hits.length);i++)fit(hits[i].id,hits[i].hit);
    mesh.visible=mesh.count>0;
    if(mesh.visible)mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=ids.needsUpdate=true;
  }
  return {update};
}
