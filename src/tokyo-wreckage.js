import * as THREE from "three";
import {TOKYO,TOKYO_COLLAPSE_TIME,cityRandom} from "./tokyo-layout.js";
import {isCityBuilding} from "./tokyo-fracture.js";
import {smooth} from "./math.js";

// One chipped concrete profile serves both as a broken floor and, turned on
// edge, as a shear wall. The underside and the exposed aggregate shade separately.
export function fracturedSlab(){
  const rim=[[-.46,-.43],[-.25,-.51],[-.19,-.38],[-.09,-.46],[.19,-.34],[.36,-.5],
    [.49,-.23],[.41,.02],[.51,.35],[.24,.49],[-.22,.42],[-.48,.49],[-.51,-.13]];
  const positions=[],colors=[],uv=[],random=cityRandom(38);
  const top=rim.map(([x,z])=>[x,.5-random()*.23,z]);
  const base=rim.map(([x,z])=>[x*(.88+random()*.2),-.5,z*(.87+random()*.2)]);
  function vertex(p,v){
    positions.push(...p);colors.push(v,v,v);
    uv.push(p[0]+.37*p[1],p[2]+.17*p[1]);
  }
  for(let i=0;i<rim.length;i++){
    const j=(i+1)%rim.length;
    const a=top[i],b=top[j],c=base[i],d=base[j],edge=.57+random()*.38;
    vertex([0,.35,0],.43);vertex(b,.89);vertex(a,1);
    vertex([0,-.5,0],.23);vertex(c,.31);vertex(d,.31);
    vertex(c,.22);vertex(a,edge);vertex(b,edge);
    vertex(b,edge);vertex(d,.26);vertex(c,.22);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry;
}

// Pitted aggregate, spall marks and branching cracks baked once for all slabs.
function concreteMap(){
  const size=256,random=cityRandom(107),pixels=new Uint8Array(size*size*4);
  function paint(x,y,tone){
    const i=((x&(size-1))+(y&(size-1))*size)*4;
    pixels[i]=pixels[i+1]=pixels[i+2]=tone;pixels[i+3]=255;
  }
  for(let x=0;x<size;x++)for(let y=0;y<size;y++)paint(x,y,random()<.12?53:125+random()*130);
  function crack(x,y,angle,length){
    for(let j=0;j<length;j++){
      const a=angle+random()*1.8-.9;
      x+=Math.cos(a);y+=Math.sin(a);
      if(j%9===0)angle+=random()-.5;
      if(length>64&&j%28===0)crack(x,y,a+1.2,31);
      paint(x+1,y+1,235);paint(x,y,12);
    }
  }
  for(let i=0;i<12;i++)crack(random()*size,random()*size,random()*6.28,123);
  const texture=new THREE.DataTexture(pixels,size,size);
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.generateMipmaps=true;texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;texture.needsUpdate=true;
  return texture;
}

export function createTokyoWreckage(root,capacity=48){
  function pool(name,geometry,material,perRuin){
    const mesh=new THREE.InstancedMesh(geometry,material,capacity*perRuin);
    mesh.name=name;mesh.count=0;mesh.visible=false;mesh.frustumCulled=false;
    mesh.receiveShadow=true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0,new THREE.Color());
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    root.add(mesh);
    return mesh;
  }
  // Four fractured floor sections per tier, one core and five pieces per edge.
  const slabs=pool("Tokyo fractured floors",fracturedSlab(),
    new THREE.MeshStandardMaterial({roughness:.93,vertexColors:true,map:concreteMap()}),33);
  const steel=pool("Tokyo exposed reinforcement",new THREE.BoxGeometry(1,1,1),
    new THREE.MeshStandardMaterial({roughness:.57,metalness:.46}),24);
  const object=new THREE.Object3D(),color=new THREE.Color(),up=new THREE.Vector3(0,1,0),axis=new THREE.Vector3();
  const signs=[-1,1],finish=[0x817277,0xb29890,0xbaafa3];
  function put(mesh,x,y,z,w,h,d,tint){
    object.position.set(x,TOKYO.grade+y,-z);
    object.scale.set(w,h,d);
    object.updateMatrix();
    mesh.setMatrixAt(mesh.count,object.matrix);
    mesh.setColorAt(mesh.count++,color.set(tint));
  }
  function bar(x,y,z,dx,dy,dz,r,tint){
    const length=axis.set(dx,dy,-dz).length();
    object.quaternion.setFromUnitVectors(up,axis.normalize());
    put(steel,x+dx*.5,y+dy*.5,z+dz*.5,r,length,r,tint);
  }

  function build(state,level,progress){
    const {building:b,fallX=0,fallZ=0}=state,{x,z,w,d}=b;
    const random=cityRandom(b.id*101+378);
    const height=b.h*state.scale*progress;
    const tiltX=-fallZ*height/d,tiltZ=-fallX*height/w;
    // A sunken core joins the two sides. Subsequent layers split around the
    // fracture and slide toward the same fall vector as the building shell.
    object.rotation.set(tiltX*.08,.07,tiltZ*.08,"ZXY");
    put(slabs,x,height*.39,z,w*.94,height*.66,d*.95,0x665b65);
    for(let layer=0;layer<3;layer++){
      const t=layer*.5;
      for(const sx of signs)for(const sz of signs){
        const dx=sx*(.21+random()*.053),dz=sz*(.21+random()*.063);
        const slip=height*t*.22,lean=dx*fallX+dz*fallZ;
        const rise=.455+.41*t-.19*lean+(random()-.5)*.105;
        const pitch=tiltX*.24+height/d*(random()-.5)*1.25;
        const roll=tiltZ*.24+height/w*(random()-.5)*1.13;
        const yaw=(random()-.5)*.49+(sz>0?Math.PI:0);
        if(level===0&&layer<2)continue;
        object.rotation.set(pitch,yaw,roll,"ZXY");
        put(slabs,x+dx*w+slip*fallX,rise*height,z+dz*d+slip*fallZ,
          w*(.58-.106*t),height*(.245-.092*t),d*(.62-.122*t),finish[layer]);
      }
    }
    if(level===0)return;
    for(let side=0;side<4;side++){
      const yaw=side*Math.PI/2+(random()-.5)*.24,tx=Math.cos(yaw),tz=Math.sin(yaw);
      const nx=tz,nz=-tx,span=side%2?d:w,radius=(side%2?w:d)*.50;
      const along=(random()-.5)*span*.55;
      // Broken standing walls lean from the edge of the lot.
      const angle=1.36+random()*.39,rise=Math.sin(angle),inset=Math.cos(angle);
      const length=height*(1.13+random()*.26-.15*(nx*fallX+nz*fallZ)),width=span*(.21+random()*.2);
      const cx=x+tx*along+nx*(radius-inset*length*.32),cz=z+tz*along+nz*(radius-inset*length*.32);
      const cy=length*rise*.48;
      object.rotation.set(angle,yaw,0,"YXZ");
      put(slabs,cx,cy,cz,width,height*.14,length,0xbcada4);
      // Columns that still hold up the broken edges, and smaller blocks
      // thrown across the seams between the buckled floor plates.
      const end=(along<0?1:-1)*span*.32;
      object.rotation.set(angle+.23,yaw,.15,"YXZ");
      put(slabs,x+tx*end+nx*radius*.73,height*.48,z+tz*end+nz*radius*.73,
        span*.185,height*.37,height*1.06,0x887870);
      if(level===2){
        object.rotation.set(.31+inset,yaw+.3,.42,"YXZ");
        put(slabs,x+nx*radius*.57,height*.86,z+nz*radius*.57,span*.24,height*.36,radius*.46,0x766768);
      }
      for(const sign of signs){
        const offset=span*sign*(.18+.19*random()),reach=radius+random()*3;
        const pitch=(random()-.5)*1.3,heading=yaw+random()*.81,roll=(random()-.5)*.85;
        if(level<2)continue;
        object.rotation.set(pitch,heading,roll,"YXZ");
        put(slabs,x+tx*offset+nx*reach,height*.10,z+tz*offset+nz*reach,
          span*.31,height*.29,Math.min(15,radius*.42),0x756768);
      }
      if(level<2)continue;
      // Anchor exposed rods inside the wall and bend their tips away from
      // the fracture. Keep this pattern independent from the silhouette RNG.
      const r=Math.max(.22,width*.019);
      for(let n=-1;n<=1;n++){
        const offset=n*width*.205,extension=length*(.37+.082*Math.sin(b.id+side*2+n*4));
        const px=cx+tx*offset-nx*length*.21*inset,pz=cz+tz*offset-nz*length*.21*inset;
        const py=cy+rise*length*.21,dx=-nx*inset*extension,dy=rise*extension,dz=-nz*inset*extension;
        bar(px,py,pz,dx,dy,dz,r,0x9d8274);
        bar(px+dx,py+dy,pz+dz,extension*(tx*n*.26-nx*.21),dy*.28,
          extension*(tz*n*.26-nz*.21),r,0xd49667);
      }
    }
  }

  // Selection changes with the camera, but the seeded silhouette and floor
  // positions survive eviction. No matrix uploads for settled, unchanged lots.
  const previous=[],levels=new Int8Array(capacity),progress=new Float64Array(capacity);
  function update(rubble,time,x,z){
    const count=Math.min(capacity,rubble.length);
    let dirty=previous.length!==count;
    for(let i=0;i<count;i++){
      const state=rubble[i],b=state.building;
      const distance=Math.hypot(x-b.x,z-b.z);
      const level=!isCityBuilding(b)?-1:distance<600?2:distance<1040?1:0;
      const t=level<0?0:smooth(TOKYO_COLLAPSE_TIME-.35,TOKYO_COLLAPSE_TIME,time-state.collapsedAt);
      if(previous[i]!==state||levels[i]!==level||progress[i]!==t)dirty=true;
      previous[i]=state;levels[i]=level;progress[i]=t;
    }
    if(!dirty)return;
    previous.length=count;
    slabs.count=steel.count=0;
    for(let i=0;i<count;i++){
      if(progress[i]>0)build(rubble[i],levels[i],progress[i]);
    }
    for(const mesh of [slabs,steel]){
      mesh.visible=mesh.count>0;
      if(mesh.visible)for(const attr of [mesh.instanceMatrix,mesh.instanceColor]){
        attr.clearUpdateRanges();attr.addUpdateRange(0,mesh.count*attr.itemSize);attr.needsUpdate=true;
      }
    }
  }
  return {update};
}
