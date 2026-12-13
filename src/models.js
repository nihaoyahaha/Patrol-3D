import * as THREE from "../vendor/three/build/three.module.js";
import {makeTitan,makeMissile} from "./blueprints.js";
export {fighterParts} from "./fighter-model.js";
const map=([x,y,z])=>[x,y,-z];
const face=(points,color,glow=0)=>({points,color,glow});
const part=(name,faces,pivot=[0,0,0],kind="")=>({name,faces,pivot,kind});

function plates(faces){
  const extra=[];
  // Raised, irregular scutes on the neck and flanks.
  for(let y=86;y<=143;y+=10){
    for(const side of [-1,1])for(let i=0;i<3;i++){
      const theta=(i*.51+.65)*side;
      const taper=1-(Math.max(0,y-124)*.026);
      const x=Math.sin(theta)*29*taper,z=-Math.cos(theta)*25*taper+1;
      const k=(y+i)%4, w=2.6+k*.34, bump=[x+side*2.8,y+.4,z-2];
      extra.push(face([[x-side*w,y-3.3,z+1],[x+side*w,y-2.3,z],[x+side*w*.64,y+3.1,z-.3],bump],k>=2?"#445d55":"#344941"));
      extra.push(face([[x+side*w*.64,y+3.1,z-.3],[x-side*w*.71,y+3.5,z+.4],[x-side*w,y-3.3,z+1],bump],"#53635b"));
    }
  }
  return faces.concat(extra);
}
export function kaijuParts(){
  const titan=makeTitan();
  const parts=Object.entries(titan).filter(([name])=>name!=="tail").map(([name,faces])=>part(name,name==="body"?plates(faces):faces,[0,0,0],name));
  titan.tail.forEach((f,i)=>parts.push(part("tail"+i,f,[0,0,0],"skin")));
  return parts;
}
export const missileParts=()=>[part("Missile",makeMissile(),[0,0,0],"missile")];

function material(kind,glow){
  let result;
  if(glow>0){
    const navigation=kind==="navRed"||kind==="navGreen";
    const tint={head:0xff8651,fin:0xae318e,navRed:0xe84851,navGreen:0x58d4ae};
    result=new THREE.MeshStandardMaterial({vertexColors:true,emissive:tint[kind]??0xf68c53,
      emissiveIntensity:navigation?.81:kind==="fin"?.14:kind==="head"?.56:.39,roughness:.51,side:THREE.DoubleSide});
    result.userData.energy=true;
  }else if(kind==="canopy"){
    result=new THREE.MeshPhysicalMaterial({vertexColors:true,metalness:.62,roughness:.19,clearcoat:1,
      clearcoatRoughness:.12,iridescence:.26,side:THREE.DoubleSide});
  }else if(kind==="missile"){
    result=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.59,metalness:.17,
      emissive:0x526783,emissiveIntensity:.30,side:THREE.DoubleSide});
  }else{
    const hull=kind===""||kind==="airframe"||kind==="control";
    result=new THREE.MeshStandardMaterial({vertexColors:true,roughness:kind==="airframe"?.47:hull?.55:.84,
      metalness:kind==="airframe"?.43:hull?.34:.035,side:THREE.DoubleSide});
  }
  result.name=kind+"."+glow;
  return result;
}
function softenEdges(geometry){
  const pos=geometry.attributes.position,normals=geometry.attributes.normal,groups=new Map();
  for(let i=0;i<pos.count;i++){
    const key=[pos.getX(i),pos.getY(i),pos.getZ(i)].map(x=>Math.round(x*10000)).join("/");
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(i);
  }
  const source=normals.array.slice(),sample=new THREE.Vector3(),weighted=new THREE.Vector3(),candidate=new THREE.Vector3();
  for(const indices of groups.values())for(const i of indices){
    sample.fromArray(source,i*3);weighted.set(0,0,0);
    for(const j of indices){
      candidate.fromArray(source,j*3);
      const fit=sample.dot(candidate);
      if(fit>.59)weighted.addScaledVector(candidate,fit**2);
    }
    weighted.normalize();normals.setXYZ(i,weighted.x,weighted.y,weighted.z);
  }
}
function createPart(description){
  const root=new THREE.Group();
  root.name=description.name;root.position.set(...map(description.pivot));root.userData.part=description.name;
  const byLight=new Map();
  for(const f of description.faces){
    const key=f.glow||0;
    if(!byLight.has(key))byLight.set(key,[]);
    byLight.get(key).push(f);
  }
  for(const [glow,faces] of byLight){
    const pos=[],col=[];
    for(const data of faces){
      const {points}=data;
      const c=new THREE.Color(data.color);
      for(let i=1;i<points.length-1;i++)for(const index of [0,i+1,i]){
        pos.push(...map(points[index]));col.push(c.r,c.g,c.b);
      }
    }
    const shape=new THREE.BufferGeometry();
    shape.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
    shape.setAttribute("color",new THREE.Float32BufferAttribute(col,3));
    shape.computeVertexNormals();
    if(glow===0&&description.kind&&description.kind!=="fin")softenEdges(shape);
    const mesh=new THREE.Mesh(shape,material(description.kind,glow));
    mesh.castShadow=true;mesh.receiveShadow=true;
    root.add(mesh);
  }
  return root;
}
export function buildLibrary(name,parts){
  const group=new THREE.Group();
  group.name=name;
  for(const p of parts)group.add(createPart(p));
  return group;
}
export function configureAsset(root){
  root.traverse(o=>{
    if(!o.isMesh)return;
    o.castShadow=true;o.receiveShadow=true;
    const materials=Array.isArray(o.material)?o.material:[o.material];
    for(const mat of materials)if(mat.emissive&&mat.emissive.getHex()!==0)mat.userData.energy=true;
  });
  return root;
}
export function normalizePart(root){
  root.position.set(0,0,0);root.quaternion.identity();root.scale.set(1,1,1);
  return configureAsset(root);
}
export function vector(p,target=new THREE.Vector3()){
  return target.set(p[0],p[1],-p[2]);
}
const basisMatrix=new THREE.Matrix4(), v1=new THREE.Vector3(),v2=new THREE.Vector3(),v3=new THREE.Vector3();
export function transformPart(group,p,b,size=1){
  vector(p,group.position);
  vector(b.right,v1);vector(b.up,v2);vector(b.forward,v3).negate();
  const x=v1.length(),y=v2.length(),z=v3.length();
  basisMatrix.makeBasis(v1.normalize(),v2.normalize(),v3.normalize());
  group.quaternion.setFromRotationMatrix(basisMatrix);
  group.scale.set(size*x,size*y,size*z);
}
export function assembleKaiju(parts,layout){
  const library=buildLibrary("KaijuLibrary",parts),root=new THREE.Group();
  root.name="Kaiju";
  const copies={};
  for(const entry of layout){
    const child=library.getObjectByName(entry.part).clone(true);
    const counter=copies[entry.part]??0;copies[entry.part]=counter+1;
    child.name=entry.part+(counter?"_"+counter:"");
    transformPart(child,entry.p,entry.b,entry.size);root.add(child);
  }
  return root;
}
