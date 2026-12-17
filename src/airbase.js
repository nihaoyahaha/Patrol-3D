import * as THREE from "three";
import {AIRBASE} from "./airbase-layout.js";
import {TCP_COMMAND,TCP_STRUCTURES,tokyoRuinScale} from "./tokyo-layout.js";
import {axes} from "./math.js";
import {hash,periodicNoise} from "./terrain-noise.js";
import {transformPart} from "./models.js";

function concrete(){
  const size=128,pixels=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/size,v=y/size,grain=hash(x,y);
    const m=periodicNoise(u,v,7),n=periodicNoise(u,v,24);
    const crack=Math.pow(Math.max(0,1-Math.abs(n-.47)*21),4)*(.32+.68*m);
    const joint=Math.min(v,1-v)<.014?.17:0;
    const tone=.56+m*.19+grain*.17-crack*.23-joint;
    const i=(y*size+x)*4;
    pixels[i]=pixels[i+1]=pixels[i+2]=Math.round(255*tone);pixels[i+3]=255;
  }
  const map=new THREE.DataTexture(pixels,size,size);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.minFilter=THREE.LinearMipmapLinearFilter;map.magFilter=THREE.LinearFilter;
  map.generateMipmaps=true;map.needsUpdate=true;
  return map;
}

export function createAirbase(scene,base=AIRBASE,night=false){
  const root=new THREE.Group();
  root.name=night?"TCP 总部":"海防前哨";
  transformPart(root,[base.x,base.height+.24,base.z],axes(base.yaw,0));
  scene.add(root);
  const structures=night?TCP_STRUCTURES.map(({id})=>{
    const node=new THREE.Group();
    node.name="TCP 设施 "+id;root.add(node);
    return {id,node,materials:new Map()};
  }):[];
  let structure=null;
  function structureMaterial(material){
    if(!structure)return material;
    if(!structure.materials.has(material))structure.materials.set(material,material.clone());
    return structure.materials.get(material);
  }
  const groups=new Map(),unitBox=new THREE.BoxGeometry(),stamp=new THREE.Object3D();
  const finish=(color,roughness=.78)=>new THREE.MeshStandardMaterial({color,roughness});
  const paint=finish(0xa8a38d),yellow=finish(0xb79152),metal=finish(0x565b59,.57);
  const wall=finish(0x6e7467),concreteWall=finish(0x8c8273),dark=finish(0x353c3f),rubber=finish(0x414346);
  const glass=new THREE.MeshStandardMaterial({color:0x514f48,metalness:.42,roughness:.19,
    emissive:0x9c612d,emissiveIntensity:.24,envMapIntensity:.8});
  const amber=new THREE.MeshBasicMaterial({color:new THREE.Color(3.1,1.47,.48)});
  const turquoise=new THREE.MeshBasicMaterial({color:new THREE.Color(.37,1.45,2.15)});
  const red=new THREE.MeshBasicMaterial({color:new THREE.Color(3.35,.18,.10)});
  const green=new THREE.MeshBasicMaterial({color:new THREE.Color(.31,2.05,.69)});
  function cube(material,x,y,z,w,h,l,rx=0,ry=0,rz=0,shadow=true){
    material=structureMaterial(material);
    const key=material.id+"/"+shadow;
    if(!groups.has(key))groups.set(key,{material,shadow,mats:[],parent:structure?.node??root});
    stamp.position.set(x,y,-z);stamp.scale.set(w,h,l);stamp.rotation.set(rx,ry,rz);
    stamp.updateMatrix();groups.get(key).mats.push(stamp.matrix.clone());
  }
  function mesh(geometry,material,x,y,z,shadow=true,parent=structure?.node??root){
    const object=new THREE.Mesh(geometry,structureMaterial(material));
    object.position.set(x,y,-z);object.castShadow=shadow;object.receiveShadow=true;
    parent.add(object);return object;
  }
  const texture=concrete();
  function paving(x,z,w,l,color,y=0){
    const g=new THREE.PlaneGeometry(w,l).rotateX(-Math.PI/2),uv=g.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*w/7,uv.getY(i)*l/9);
    mesh(g,new THREE.MeshStandardMaterial({color,map:texture,roughness:.93}),x,y,z,false);
  }
  paving(0,0,base.width,base.length,0x56585a);
  paving(-36,-52,31,22,0x7c786d,-.05);
  paving(-84,-46,72,218,0x77736c,-.08);
  paving(-124,-46,13,208,0x5d605e,-.09);
  const mark=(mat,x,z,w,l,angle=0,y=.021)=>cube(mat,x,y,z,w,.022,l,0,angle,0,false);
  for(const x of [-19.9,19.9])mark(paint,x,0,.40,base.length-3);
  for(let z=-158;z<=158;z+=22)mark(paint,0,z,.40,11);
  for(const end of [-1,1]){
    mark(paint,0,end*213,40,.56);
    for(let x=-13;x<=13;x+=2.3)mark(paint,x,end*205,1.25,8.3);
    for(const x of [-7,7])mark(paint,x,end*116,2,12);
    for(let i=0;i<26;i++){
      const n=hash(i,31),z=end*(148+n*32);
      mark(rubber,(i%2===0?1:-1)*(1.55+hash(i,62)*1.4),z,.08+n*.12,4+hash(i,-12)*8,0,.009);
    }
  }
  function runwayNumber(value,z,opposite){
    const canvas=document.createElement("canvas");canvas.width=128;canvas.height=128;
    const ctx=canvas.getContext("2d");ctx.font="bold 92px monospace";
    ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillStyle="#b9b6a1";
    ctx.fillText(value,64,65);
    const decal=new THREE.CanvasTexture(canvas);
    decal.colorSpace=THREE.SRGBColorSpace;
    mesh(new THREE.PlaneGeometry(9,9).rotateX(-Math.PI/2).rotateY(opposite?Math.PI:0),
      new THREE.MeshStandardMaterial({map:decal,roughness:.91,transparent:true,depthWrite:false}),0,.038,z,false);
  }
  runwayNumber(night?"36":"35",-184,false);runwayNumber(night?"18":"17",184,true);
  mark(yellow,-63,-46,.32,193,0,-.021);
  mark(yellow,-42,-52,.32,40,Math.PI/2,-.003);
  for(const z of [-120,-49,22]){
    mark(yellow,-85,z,.30,24,0,-.021);
    mark(yellow,-85,z+11,.30,13,Math.PI/2,-.021);
    for(const x of [-99,-71])mark(paint,x,z,.27,24,0,-.024);
  }
  for(let z=-208;z<=208;z+=16)for(const x of [-22.35,22.35]){
    cube(dark,x,.16,z,.55,.7,.55);
    cube(amber,x,.58,z,.34,.23,.34,0,0,0,false);
  }
  for(const end of [-1,1])for(let x=-18;x<=18;x+=4){
    cube(end<0?green:red,x,.25,end*217,.6,.30,.36,0,0,0,false);
  }
  for(let z=-136;z<56;z+=13){
    cube(dark,-56,.22,z,.47,.55,.47);
    cube(turquoise,-56,.50,z,.26,.20,.26,0,0,0,false);
  }

  function hangar(x,z,wide,long){
    const eaves=8.1,rise=5.2,arches=10;
    cube(wall,x,eaves*.5,z,wide,eaves,long);
    const roof=[];
    for(let i=0;i<=arches;i++){
      const u=i/arches,edge=(u-.5)*wide;
      roof.push([edge,eaves+Math.sin(u*Math.PI)*rise]);
    }
    const end=new THREE.Shape();
    end.moveTo(-wide*.5,eaves-.1);
    roof.forEach(([u,v])=>end.lineTo(u,v));
    end.lineTo(wide*.5,eaves-.1);end.closePath();
    const shell=new THREE.ExtrudeGeometry(end,{bevelEnabled:false,depth:long,steps:1}).translate(0,0,-long*.5);
    mesh(shell,metal,x,0,z);
    for(let i=0;i<arches;i++){
      const [a,b]=roof[i],[c,d]=roof[i+1],length=Math.hypot(c-a,d-b);
      const rz=Math.atan2(d-b,c-a);
      cube(i%2===0?metal:wall,x+(a+c)*.5,(b+d)*.5+.16,z,length+.16,.26,long+1.6,0,0,rz);
      for(const at of [-.43,-.19,.05,.29,.47])cube(wall,x+(a+c)*.5,(b+d)*.5+.33,z+at*long,length+.16,.23,.27,0,0,rz);
    }
    const front=z+long*.5;
    cube(dark,x,3.82,front+.08,wide-5.1,7.7,.48);
    const bay=(wide-5.5)/6;
    for(let i=0;i<6;i++){
      const dx=(i-2.5)*bay;
      cube(i%2?metal:wall,x+dx,3.55,front+.37,bay-.16,6.9,.28);
      cube(glass,x+dx,5.59,front+.56,bay*.66,.61,.13);
    }
    cube(concreteWall,x,7.54,front+.45,wide+.1,.49,.76);
    for(const dx of [-wide*.43,wide*.43]){
      cube(yellow,x+dx,1.14,front+.65,.42,2.28,.42);
      cube(amber,x+dx,7.11,front+.89,1.1,.25,.28,0,0,0,false);
    }
    for(let i=0;i<5;i++)for(const side of [-1,1]){
      cube(concreteWall,x+side*(wide*.5+.18),4,z+(i-2)*long*.215,.62,8,.54);
    }
  }
  structure=structures[1];hangar(-101,-103,28,39);
  structure=structures[2];hangar(-95,-33,31,44);
  structure=structures[3];
  const towerX=-101,towerZ=26;
  cube(concreteWall,towerX,8.1,towerZ,8.4,16.2,8.4);
  cube(dark,towerX,12.8,towerZ,9.4,.53,9.4);
  cube(metal,towerX,15.2,towerZ,13.2,1.7,12.2);
  cube(glass,towerX,17.1,towerZ,11.6,2.9,10.6);
  for(const x of [-5.72,0,5.72])for(const z of [-5.22,5.22])cube(dark,towerX+x,17.1,towerZ+z,.24,3.05,.24);
  cube(metal,towerX,18.69,towerZ,12.6,.68,11.6);
  const radar=new THREE.Group();
  radar.position.set(towerX,20.5,-towerZ);
  (structure?.node??root).add(radar);
  mesh(new THREE.CylinderGeometry(.39,.47,2.8,9),metal,0,-.8,0,true,radar);
  mesh(new THREE.BoxGeometry(7.7,.78,.46),metal,0,.85,0,true,radar);
  mesh(new THREE.BoxGeometry(7,.59,.18),glass,0,.86,.31,true,radar);
  const beacon=mesh(new THREE.SphereGeometry(.26,9,5),red,0,1.31,0,false,radar);
  for(const z of [34,53]){
    structure=structures[z===34?4:5];
    const tank=new THREE.CylinderGeometry(7.3,7.3,5.7,20,3);
    mesh(tank,metal,-66,2.85,z);
    mesh(new THREE.CylinderGeometry(6.7,7.34,.82,20),wall,-66,6.04,z);
    for(const y of [1.1,4.4])mesh(new THREE.CylinderGeometry(7.42,7.42,.26,20),concreteWall,-66,y,z);
    cube(yellow,-59,1.2,z,.38,2.4,.55);
  }
  structure=null;
  for(const z of [-137,-77,1,60]){
    cube(metal,-49,4.7,z,.28,9.4,.28);
    cube(dark,-48,9.35,z,2.15,.22,.65);
    cube(amber,-47.65,9.2,z,1.18,.10,.60,0,0,0,false);
  }
  for(let i=0;i<10;i++){
    const z=-147+i*22;
    cube(metal,-132,.91,z,.28,1.82,.29);
    if(i>0)for(const y of [.47,1.34])cube(dark,-132,y,z-11,.13,.10,22);
  }
  for(const [x,z] of [[-69,-103],[-76,-125],[-75,-21],[-87,5],[-113,47]]){
    cube(wall,x,1.0,z,3.4,2,5.7);
    cube(yellow,x,1.57,z+2.9,2.6,.16,.12);
  }
  if(night){
    const {x,z,w,d,h}=TCP_COMMAND;
    const panel=finish(0x646b70,.55),rib=finish(0x333c47,.52),bunker=finish(0x4a4f53);
    const officeGlass=new THREE.MeshStandardMaterial({color:0x37515a,metalness:.30,roughness:.28,
      emissive:0x90afad,emissiveIntensity:.24});
    paving(x+13,z,w+35,d+12,0x575e66,-.02);
    structure=structures[0];
    cube(bunker,x,2.55,z,w,5.1,d);
    cube(panel,x-4,9.2,z,w-8,10.2,d-5);
    cube(panel,x-9,16.65,z-3,w-21,7.4,d-13);
    cube(rib,x-10,20.62,z-3,w-26,1.65,d-14);
    cube(rib,x,5.19,z,w+1,.52,d+1);
    for(const [alt,xEdge,span] of [[7.4,x+w/2-8,d-5],[12.0,x+w/2-8,d-5],[17.3,x+(w-21)/2-9,d-13]]){
      for(let i=-3;i<=3;i++){
        cube(officeGlass,xEdge+.13,alt,z+(i*.129)*span,.24,2.1,span*.118);
        if((i+Math.floor(alt))%3===0)cube(rib,xEdge+.28,alt,z+i*.129*span,.29,2.16,span*.116);
      }
    }
    for(const a of [5.7,13.95,20.35]){
      const tier=a===5.7?0:a===13.95?8:19.5;
      cube(turquoise,x+w/2-tier+.22,a,z+(tier===19.5?-3:0),.38,.19,d-tier*.66,0,0,0,false);
    }
    const seaward=x+w*.5;
    for(const side of [-1,1]){
      const outer=z+side*d*.41;
      cube(rib,seaward-1.17,5.45,outer,4.2,10.9,2.5);
      cube(panel,seaward+.46,6.3,outer,.69,6.4,1.28);
      cube(yellow,seaward+.83,6.45,outer,.19,.70,1.43);
      cube(amber,seaward+.93,10.1,outer,.23,.26,1.08,0,0,0,false);
      cube(rib, x-11+side*9,21,z-3,5.5,1.6,8.5);
      for(let duct=-1;duct<=1;duct++)cube(metal,x-11+side*9+duct*1.34,21.94,z-3,.44,.54,7.84);
    }
    for(let i=-5;i<=5;i++)cube(rib,seaward+.22,2.6,z+i*2.1,.41,2.85,.46);
    cube(metal,seaward+.51,4.2,z,.71,.56,24.6);
    const sign=document.createElement("canvas");sign.width=512;sign.height=160;
    const label=sign.getContext("2d");
    label.fillStyle="#111c25";label.fillRect(0,0,512,160);
    label.fillStyle="#a2e8ff";
    for(let i=0;i<3;i++)label.fillRect(18+i*15,35+i*9,11,70-i*18);
    label.font="bold 74px Arial";label.fillText("TCP",81,104);
    label.font="bold 37px 'Microsoft YaHei',sans-serif";label.fillText("总部",302,97);
    const tex=new THREE.CanvasTexture(sign);tex.colorSpace=THREE.SRGBColorSpace;
    const signage=new THREE.MeshBasicMaterial({map:tex,side:THREE.DoubleSide});
    const east=mesh(new THREE.PlaneGeometry(20,6.25),signage,x+w/2-7.7,10,z+7,false);
    east.rotation.y=Math.PI/2;
    mesh(new THREE.PlaneGeometry(20,6.25),signage,x+7,10,z-d/2+2.22,false);
    cube(metal,x-24,h+3,z-7,.38,8,.38);
    cube(red,x-24,h+6.9,z-7,.94,.43,.94,0,0,0,false);
    structure=null;
    for(const s of [-1,1]){
      const approach=base.length/2+8;
      for(let i=0;i<4;i++)for(const u of [-2.2,0,2.2]){
        cube(amber,u,.18,s*(approach+i*7),.38,.18,.72,0,0,0,false);
      }
    }
  }
  // The runway lamp uses a Tokyo light slot, so culling the base does not
  // change the number of lights in every city material's shader.
  const lamp=night?root.localToWorld(new THREE.Vector3(-26,14,177)):null;
  const floodlight=lamp?{p:[lamp.x,lamp.y,-lamp.z],color:0xc5eafa,power:410,range:58}:null;
  for(const {material,shadow,mats,parent} of groups.values()){
    const batch=new THREE.InstancedMesh(unitBox,material,mats.length);
    mats.forEach((matrix,i)=>batch.setMatrixAt(i,matrix));
    batch.castShadow=shadow;batch.receiveShadow=true;
    batch.computeBoundingSphere();parent.add(batch);
  }
  return {root,floodlight,update(time,eye,damage){
    root.visible=Math.hypot(eye[0]-base.x,eye[2]-base.z)<(night?1380:3200);
    if(!root.visible)return;
    for(const {id,node,materials} of structures){
      const state=damage?.buildings.get(id);
      node.scale.y=tokyoRuinScale(state,time);
      if(state===node.userData.damage)continue;
      node.userData.damage=state;
      const tone=state?.status==="collapsed"?.15:state?.status==="damaged"?.36:1;
      for(const [original,material] of materials){
        material.color.copy(original.color).multiplyScalar(tone);
        if(material.emissive)material.emissiveIntensity=original.emissiveIntensity*(state?.status==="collapsed"?0:tone*tone);
      }
    }
    radar.rotation.y=time*.82;
    beacon.visible=time%1.42<.28;
  }};
}

export function createLandingGear(fighter){
  const gear=new THREE.Group();
  gear.name="战机起落架";
  fighter.add(gear);
  const metal=new THREE.MeshStandardMaterial({color:0x8e9298,metalness:.56,roughness:.33});
  const tire=new THREE.MeshStandardMaterial({color:0x25252b,roughness:.89});
  const leg=new THREE.CylinderGeometry(.105,.145,1.00,9);
  const wheel=new THREE.CylinderGeometry(.37,.37,.28,14).rotateZ(Math.PI/2);
  const joints=[[-1.53,-.72,-2.13],[1.53,-.72,-2.13],[0,-.66,5.32]].map(([x,y,z])=>{
    const pivot=new THREE.Group();
    pivot.position.set(x,y,-z);gear.add(pivot);
    const strut=new THREE.Mesh(leg,metal);
    strut.position.y=-.49;strut.castShadow=true;pivot.add(strut);
    const roller=new THREE.Mesh(wheel,tire);
    roller.position.y=-1.15;roller.castShadow=true;pivot.add(roller);
    return {pivot,roller};
  });
  return {update(f,exterior){
    gear.visible=exterior&&f.gear>.012;
    if(gear.visible)for(const {pivot,roller} of joints){
      pivot.rotation.x=(1-f.gear)*1.48;
      pivot.scale.setScalar(.58+.42*f.gear);
      roller.rotation.x=f.wheelSpin;
    }
  }};
}
