import * as THREE from "../vendor/three/build/three.module.js";
import {makeJet,makeTitan,makeMissile,mounts} from "./blueprints.js";
const map=([x,y,z])=>[x,y,-z];
const sym=(x,y,z,s)=>[x*s,y,z];
const face=(points,color,glow=0)=>({points,color,glow});
const part=(name,faces,pivot=[0,0,0],kind="")=>({name,faces,pivot,kind});

function jetShell(){
  const faces=makeJet();
  const tips=["#4c4859","#383348","#353047","#2a293e"];
  const shell=faces.filter(f=>!tips.includes(f.color)&&!["#eeaa63","#ad7555","#7f505b","#ffdab0"].includes(f.color)&&f.glow!==1);
  const rings=[[.97,.71,7.38],[.68,.48,8.34],[.38,.27,9.62],[.032,.026,10.72]];
  const sides=12;
  for(let j=0;j<rings.length-1;j++)for(let i=0;i<sides;i++){
    const p=(k,s)=>[Math.cos(s/12*Math.PI*2)*rings[k][0],.115+Math.sin(s/12*Math.PI*2)*rings[k][1],rings[k][2]];
    shell.push(face([p(j,i),p(j,i+1),p(j+1,i+1),p(j+1,i)],i%3===1?"#3d4958":"#28303d"));
  }
  for(const s of [-1,1]){
    for(let i=0;i<8;i++){
      const x=1.55+i*.28,z=1.45-i*.42;
      const y=.302-i*.016;
      shell.push(face([sym(x,y,z,s),sym(x+.12,y,z-.17,s),sym(x+.29,y,z-.67,s),sym(x+.16,y,z-.65,s)],"#434b58"));
    }
    // Machined inlet lip, distressed panel accents and navigation lens.
    shell.push(face([sym(1.13,.06,2.53,s),sym(2.38,.11,2.29,s),sym(2.55,-.07,2.08,s),sym(1.06,-.12,2.46,s)],"#bcc2c3"));
    shell.push(face([sym(1.12,-.91,2.75,s),sym(2.06,-.71,2.62,s),sym(2.24,-.47,2.34,s),sym(1.10,-.67,2.59,s)],"#19202a"));
    for(const [x,z,a,b] of [[2.8,-.45,1.37,.36],[6.6,-1.22,.95,.41],[6.8,-2.58,1.17,.43],[3.1,-2.63,.72,.53]]){
      const h=.246-(x-1.5)*.018;
      shell.push(face([sym(x,h,z,s),sym(x+a*.8,h-.012,z-.36,s),sym(x+a,h-.018,z-b-.32,s),sym(x+a*.38,h-.011,z-b-.55,s),sym(x-.2,h,z-.24,s)],iColor(x)));
    }
    shell.push(face([sym(9.36,.13,-1.83,s),sym(9.69,.09,-1.85,s),sym(9.54,.08,-2.18,s),sym(9.30,.13,-2.17,s)],s<0?"#ff5b60":"#65eab8",2));
  }
  for(const side of [-1,1]){
    const nozzle=(r,z,i)=>[side*1.55+Math.cos(i*Math.PI/10)*r,-.08+Math.sin(i*Math.PI/10)*r,z];
    const rings=[[.814,-6.81],[.77,-7.20],[.687,-7.52],[.579,-7.53],[.46,-7.17]];
    for(let k=0;k<rings.length-1;k++)for(let j=0;j<20;j++){
      const a=rings[k],b=rings[k+1];
      const tone=k===0?(j%2?"#55535e":"#74717a"):k===1?(j%2?"#42464c":"#72757a"):k===2?"#a39ba0":"#242127";
      shell.push(face([nozzle(...a,j),nozzle(...a,j+1),nozzle(...b,j+1),nozzle(...b,j)],tone));
    }
    const cap=Array.from({length:20},(_,i)=>nozzle(.419,-7.12,i));
    shell.push(face(cap,"#573428",1));
    const flame=Array.from({length:20},(_,i)=>nozzle(.25,-7.14,i));
    shell.push(face(flame,"#af5934",1));
  }
  return shell;
}
function iColor(x){return x>6.7?"#5b6a7b":x>5?"#a0abb2":"#798696";}
function canopy(){
  const rings=[[.17,.03,6.53],[.57,.50,5.35],[.76,.88,3.65],[.70,.64,2.08],[.34,.20,1.17]];
  const f=[];
  const point=(j,i)=>[rings[j][0]*Math.cos(i*Math.PI/10),1.05+rings[j][1]*Math.sin(i*Math.PI/10),rings[j][2]];
  for(let j=0;j<rings.length-1;j++)for(let i=0;i<10;i++){
    const color=i>2&&i<6?(j<2?"#e9a261":"#cf904d"):(i===1||i===8?"#9c603d":"#ae7744");
    f.push(face([point(j,i),point(j,i+1),point(j+1,i+1),point(j+1,i)],color));
  }
  return f;
}
function controlSurface(name,pivot,points,color){
  const top=points.map(p=>p.map((v,k)=>v-pivot[k]));
  const bottom=top.map(([x,y,z])=>[x,y-.074,z]);
  return part(name,[face(top,color),face([...bottom].reverse(),"#4d586b"),...top.map((p,i)=>{
    const j=(i+1)%top.length;
    return face([p,top[j],bottom[j],bottom[i]],"#464d5a");
  })],pivot);
}
export function fighterParts(){
  const pieces=[part("Airframe",jetShell()),part("Canopy",canopy(),[0,0,0],"canopy")];
  for(const s of [-1,1]){
    const suffix=s<0?"L":"R";
    pieces.push(controlSurface("Aileron_"+suffix,sym(7.1,.11,-2.9,s),
      [sym(5.6,.15,-2.88,s),sym(9.47,.09,-2.65,s),sym(9.31,.08,-3.45,s),sym(5.30,.14,-3.67,s)],"#acb3bb"));
    pieces.push(controlSurface("Elevator_"+suffix,sym(2.15,.19,-5.74,s),
      [sym(1.59,.26,-5.57,s),sym(4.8,.10,-5.77,s),sym(4.44,.11,-6.51,s),sym(1.47,.32,-6.89,s)],"#8594a6"));
    pieces.push(controlSurface("Rudder_"+suffix,sym(2.40,2.6,-5.91,s),
      [sym(2.37,2.46,-5.92,s),sym(2.75,3.28,-6.06,s),sym(2.86,3.28,-6.75,s),sym(2.30,2.31,-7.04,s)],"#68788b"));
    pieces.push(part("Nozzle_"+suffix,[],sym(1.56,-.07,-7.25,s)));
    pieces.push(part("Wingtip_"+suffix,[],sym(9.46,.09,-2.95,s)));
  }
  mounts.forEach((p,i)=>pieces.push(part("Hardpoint_"+i,[],p)));
  return pieces;
}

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
    result=new THREE.MeshStandardMaterial({vertexColors:true,emissive:kind==="head"?0xff8651:kind==="fin"?0xae318e:0xf68c53,
      emissiveIntensity:kind==="fin"?.14:kind==="head"?.56:.39,roughness:.51,side:THREE.DoubleSide});
    result.userData.energy=true;
  }else if(kind==="canopy"){
    result=new THREE.MeshPhysicalMaterial({vertexColors:true,metalness:.62,roughness:.19,clearcoat:1,
      clearcoatRoughness:.12,iridescence:.26,side:THREE.DoubleSide});
  }else if(kind==="missile"){
    result=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.59,metalness:.17,
      emissive:0x526783,emissiveIntensity:.30,side:THREE.DoubleSide});
  }else{
    const hull=kind==="";
    result=new THREE.MeshStandardMaterial({vertexColors:true,roughness:hull?.55:.84,metalness:hull?.34:.035,side:THREE.DoubleSide});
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
