import * as THREE from "three";
import {MAP,TEX,CLOUD_TEX,SUN,mod,clamp} from "./math.js";
import {vector} from "./models.js";
import {MATERIAL_SIZE,MATERIAL_LAYERS} from "./terrain-materials.js";
import {landscapeVertex,groundFragment,waterFragment,skyFragment} from "./environment-shaders.js";

export const sunlight=vector(SUN).normalize();

function texture(data,format,size){
  const result=new THREE.DataTexture(data,size,size,format,THREE.UnsignedByteType);
  result.minFilter=result.magFilter=THREE.LinearFilter;
  result.wrapS=result.wrapT=THREE.RepeatWrapping;
  result.needsUpdate=true;
  return result;
}

function textureArray(data){
  const result=new THREE.DataArrayTexture(data,MATERIAL_SIZE,MATERIAL_SIZE,MATERIAL_LAYERS);
  result.minFilter=THREE.LinearMipmapLinearFilter;
  result.magFilter=THREE.LinearFilter;
  result.wrapS=result.wrapT=THREE.RepeatWrapping;
  result.generateMipmaps=true;
  result.needsUpdate=true;
  return result;
}

const resAt=d=>d===0?96:d<=2?48:d<=5?24:12;

function geometryAt(ground,xx,zz,res,step,edges){
  const mesh=new THREE.PlaneGeometry(step,step,res,res);
  mesh.rotateX(-Math.PI/2);
  const positions=mesh.attributes.position, normals=mesh.attributes.normal;
  const cell=step/res,delta=13;
  for(let j=0;j<=res;j++)for(let i=0;i<=res;i++){
    const k=j*(res+1)+i,x=i*cell,z=j*cell,wx=xx*step+x,wz=-zz*step-z;
    let h=ground(wx,wz);
    // Coarse neighbors share their edge heights with the finer grid.
    if((j&1)&&((i===0&&(edges&1))||(i===res&&(edges&2)))){
      h=(ground(wx,wz-cell)+ground(wx,wz+cell))*.5;
    }
    if((i&1)&&((j===0&&(edges&4))||(j===res&&(edges&8)))){
      h=(ground(wx-cell,wz)+ground(wx+cell,wz))*.5;
    }
    positions.setXYZ(k,x,h,z);
    const nx=ground(wx-delta,wz)-ground(wx+delta,wz);
    const nz=ground(wx,wz+delta)-ground(wx,wz-delta);
    const norm=Math.hypot(nx,2*delta,nz);
    normals.setXYZ(k,nx/norm,2*delta/norm,nz/norm);
  }
  mesh.computeBoundingSphere();
  return mesh;
}

function groundChunks(scene,ground,material){
  const step=768,repeat=32,radius=9;
  // Thirty-two tiles span exactly three repeat periods of the heightfield.
  const cache=new Map(), chunks=[], group=new THREE.Group();
  group.name="Coastal terrain";
  scene.add(group);
  let lastX=Infinity,lastZ=Infinity;
  function update(x,z){
    const xx=Math.floor(x/step),zz=Math.floor(-z/step);
    if(xx===lastX&&zz===lastZ)return;
    lastX=xx;lastZ=zz;
    const distance=(i,j)=>Math.max(Math.abs(i),Math.abs(j));
    const active=new Set();
    for(let j=-radius,index=0;j<=radius;j++)for(let i=-radius;i<=radius;i++,index++){
      const d=distance(i,j),res=resAt(d);
      const gx=mod(xx+i,repeat),gz=mod(zz+j,repeat);
      let edges=0;
      if(resAt(distance(i-1,j))<res)edges|=1;
      if(resAt(distance(i+1,j))<res)edges|=2;
      if(resAt(distance(i,j-1))<res)edges|=4;
      if(resAt(distance(i,j+1))<res)edges|=8;
      const key=[gx,gz,res,edges].join("/");
      if(!cache.has(key))cache.set(key,geometryAt(ground,gx,gz,res,step,edges));
      const shape=cache.get(key);
      active.add(key);cache.delete(key);cache.set(key,shape);
      if(!chunks[index]){
        chunks[index]=new THREE.Mesh(shape,material);group.add(chunks[index]);
      }
      const mesh=chunks[index];
      mesh.geometry=shape;
      mesh.position.set((xx+i)*step,0,(zz+j)*step);
      mesh.castShadow=d<=2;
      mesh.receiveShadow=true;
    }
    if(cache.size>510){
      for(const [key,shape] of cache){
        if(cache.size<=510)break;
        if(!active.has(key)){shape.dispose();cache.delete(key);}
      }
    }
  }
  return {update};
}

export function createLandscape(scene,field,sun,bayClouds){
  const root=new THREE.Group();scene.add(root);
  const common={
    sunDir:{value:sunlight},clock:{value:0},
    terrainMap:{value:texture(field.textureData,THREE.RGBAFormat,TEX)},
    cloudMap:{value:texture(field.cloudData,THREE.RedFormat,CLOUD_TEX)},
    bayClouds:{value:bayClouds},
    surfaces:{value:textureArray(field.materials.albedo)},
    surfaceNormals:{value:textureArray(field.materials.normals)},
    sunShadowMatrix:{value:sun.shadow.matrix},
    sunShadowMap:{value:null},shadowTexel:{value:0}
  };
  const terrain=new THREE.ShaderMaterial({vertexShader:landscapeVertex,fragmentShader:groundFragment,uniforms:common});
  const ground=groundChunks(root,field.ground,terrain);
  const waterUniforms={...common,wakeCount:{value:0},wakeBounds:{value:new THREE.Vector4()},
    portMatrix:{value:new THREE.Matrix4()},portWeight:{value:0},portReflection:{value:null},
    foam:{value:Array.from({length:30},()=>new THREE.Vector4())}};
  const sea=new THREE.Mesh(new THREE.PlaneGeometry(22000,22000).rotateX(-Math.PI/2),
    new THREE.ShaderMaterial({vertexShader:landscapeVertex,fragmentShader:waterFragment,uniforms:waterUniforms}));
  sea.position.y=.07;sea.frustumCulled=false;sea.receiveShadow=true;sea.renderOrder=2;root.add(sea);
  const sky=new THREE.Mesh(new THREE.SphereGeometry(15000,36,20),
    new THREE.ShaderMaterial({vertexShader:landscapeVertex,fragmentShader:skyFragment,uniforms:common,side:THREE.BackSide,depthWrite:false}));
  sky.frustumCulled=false;sky.renderOrder=3;root.add(sky);
  const ring=waterUniforms.foam.value;
  function updateWater(sim){
    let i=0,minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity;
    function mark(x,z,yaw,phase){
      if(i>=ring.length)return;
      ring[i++].set(x,-z,yaw,phase);
      minX=Math.min(minX,x);maxX=Math.max(maxX,x);
      minZ=Math.min(minZ,-z);maxZ=Math.max(maxZ,-z);
    }
    for(const m of sim.titanWake){
      mark(m.p[0],m.p[1],m.yaw,clamp((sim.time-m.t)/2.25,0,.999)+(m.foot?1:0));
    }
    for(let j=sim.wake.length-1;j>=0&&i<ring.length;j-=2){
      const m=sim.wake[j],angle=Math.atan2(m.heading[0],m.heading[2]);
      mark(m.p[0],m.p[2],angle,2+clamp((sim.time-m.t)/2.1,0,.999));
    }
    waterUniforms.wakeCount.value=i;
    waterUniforms.wakeBounds.value.set(i?minX-118:1,i?minZ-118:1,i?maxX+118:-1,i?maxZ+118:-1);
  }
  function update(sim,eye){
    const [x,y,z]=eye;
    ground.update(x,z);
    sky.position.set(x,y,-z);sea.position.x=x;sea.position.z=-z;
    common.clock.value=sim.time;
    const shadow=sun.shadow.map;
    common.sunShadowMap.value=shadow?.texture||null;
    common.shadowTexel.value=shadow?1/shadow.width:0;
    updateWater(sim);
  }
  return {root,update,waterUniforms};
}
