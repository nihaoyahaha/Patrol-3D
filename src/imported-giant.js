import * as THREE from "three";
import {mix,smooth} from "./math.js";

const restHeight=1.1422352,giantHeight=133.5,scale=giantHeight/restHeight;
const boundary=[
  [.49,.150],[.57,.140],[.66,.126],[.72,.115],[.77,.120],
  [.83,.134],[.89,.136],[.92,.127]
];

function armBoundary(y){
  for(let i=1;i<boundary.length;i++){
    const [h,x]=boundary[i];
    if(y<=h){
      const [lastH,lastX]=boundary[i-1];
      return mix(lastX,x,smooth(lastH,h,y));
    }
  }
  return boundary.at(-1)[1];
}

function limitTextureSize(material){
  const maps=new Set([material.map,material.normalMap,material.roughnessMap,material.metalnessMap,material.emissiveMap]);
  for(const map of maps){
    const image=map?.image;
    if(!image||Math.max(image.width,image.height)<=2048)continue;
    const ratio=2048/Math.max(image.width,image.height),canvas=document.createElement("canvas");
    canvas.width=Math.round(image.width*ratio);canvas.height=Math.round(image.height*ratio);
    const ctx=canvas.getContext("2d");
    if(!ctx)continue;
    ctx.imageSmoothingQuality="high";
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    map.image=canvas;map.needsUpdate=true;
  }
}

export function buildImportedGiant(source){
  source.updateMatrixWorld(true);
  const nodes=[];
  source.traverse(node=>{if(node.isMesh)nodes.push(node);});
  if(nodes.length!==1||nodes[0].isSkinnedMesh||Array.isArray(nodes[0].material)){
    throw new Error("光之巨人模型与当前绑定不匹配");
  }
  const node=nodes[0],geometry=node.geometry.clone();
  geometry.applyMatrix4(node.matrixWorld).rotateY(Math.PI);
  geometry.computeBoundingBox();
  const box=geometry.boundingBox;
  const measured=box.max.y-box.min.y;
  if(!Number.isFinite(measured)||measured<.001)throw new Error("光之巨人模型高度无效");
  const factor=giantHeight/measured;
  geometry.translate(-(box.min.x+box.max.x)*.5,-box.min.y,0).scale(factor,factor,factor);
  const material=node.material.clone();
  limitTextureSize(material);
  const rig=new THREE.Group(), mesh=new THREE.SkinnedMesh(geometry,material),bones=[];
  mesh.name="光之巨人 · 自定义模型";
  mesh.castShadow=true;mesh.receiveShadow=true;mesh.frustumCulled=false;rig.add(mesh);

  function joint(name,position,parent){
    const b=new THREE.Bone(),point=new THREE.Vector3(...position).multiplyScalar(scale);
    b.name=name;
    b.position.copy(parent?point.clone().sub(parent.point):point);
    (parent?.b??mesh).add(b);
    const result={b,point,id:bones.length};
    bones.push(b);return result;
  }
  const hips=joint("髋部",[0,.543,.002]);
  const spine=joint("躯干",[0,.615,.004],hips);
  const chest=joint("胸腔",[0,.744,.009],spine);
  const neck=joint("头部",[0,.931,.012],chest);
  const link=[-1,1].map(side=>{
    const collar=joint("锁骨",[side*.053,.824,.012],chest);
    const upper=joint("上臂",[side*.147,.849,.018],collar);
    const lower=joint("前臂",[side*.181,.713,.028],upper);
    const palm=joint("手部",[side*.210,.577,-.022],lower);
    const upperLeg=joint("大腿",[side*.073,.533,.003],hips);
    const lowerLeg=joint("小腿",[side*.085,.346,.007],upperLeg);
    const toe=joint("脚掌",[side*.123,.079,.019],lowerLeg);
    const socket=new THREE.Object3D();
    socket.position.set(side*.003*scale,-.037*scale,-.013*scale);
    palm.b.add(socket);
    return {side,collar,upper,lower,palm,upperLeg,lowerLeg,toe,socket};
  });

  const positions=geometry.attributes.position,indices=new Uint16Array(positions.count*4);
  const weights=new Float32Array(positions.count*4);
  for(let i=0;i<positions.count;i++){
    const x=positions.getX(i)/scale,y=positions.getY(i)/scale,limb=link[x<0?0:1];
    const assigned=[];
    const weight=(part,w)=>{if(w>.0001)assigned.push([part.id,w]);};
    const neckShare=smooth(.910,.976,y);
    const edge=armBoundary(y);
    const arm=(1-neckShare)*smooth(.467,.513,y)*(1-smooth(.886,.926,y))*smooth(edge-.016,edge+.018,Math.abs(x));
    const hand=1-smooth(.553,.608,y),upper=smooth(.670,.753,y);
    weight(neck,neckShare);
    weight(limb.palm,arm*hand);
    weight(limb.lower,arm*(1-hand)*(1-upper));
    weight(limb.upper,arm*(1-hand)*upper);

    const rest=1-neckShare-arm;
    const leg=(1-smooth(.467,.593,y))*rest;
    const foot=1-smooth(.055,.121,y),thigh=smooth(.301,.398,y);
    weight(limb.toe,leg*foot);
    weight(limb.lowerLeg,leg*(1-foot)*(1-thigh));
    weight(limb.upperLeg,leg*(1-foot)*thigh);
    const waist=smooth(.536,.666,y);
    const rib=smooth(.69,.80,y);
    const clavicle=smooth(.067,.145,Math.abs(x))*smooth(.764,.843,y);
    weight(limb.collar,(rest-leg)*waist*rib*clavicle);
    weight(chest,(rest-leg)*waist*rib*(1-clavicle));
    weight(spine,(rest-leg)*waist*(1-rib));weight(hips,(rest-leg)*(1-waist));

    assigned.sort((a,b)=>b[1]-a[1]);
    const top=assigned.slice(0,4),sum=top.reduce((total,v)=>total+v[1],0);
    top.forEach(([j,w],k)=>{indices[i*4+k]=j;weights[i*4+k]=w/sum;});
  }
  geometry.setAttribute("skinIndex",new THREE.BufferAttribute(indices,4));
  geometry.setAttribute("skinWeight",new THREE.BufferAttribute(weights,4));
  rig.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  const limbs=link.map(l=>({side:l.side,collar:l.collar.b,shoulder:l.upper.b,elbow:l.lower.b,hand:l.palm.b,
    thigh:l.upperLeg.b,calf:l.lowerLeg.b,foot:l.toe.b}));
  const dark=material.emissive.clone(),flashColor=new THREE.Color(0xcbefff);
  const intensity=material.emissiveIntensity;
  const left=new THREE.Vector3(),right=new THREE.Vector3();
  return {rig,waist:spine.b,chest:chest.b,head:neck.b,limbs,imported:true,
    paint(flash,beam,fall){
      material.emissive.copy(dark).lerp(flashColor,flash);
      material.emissiveIntensity=Math.max(intensity*(1-.7*fall),flash*(2.6+beam*.24));
    },
    beamOrigin(){
      link[0].socket.getWorldPosition(left);link[1].socket.getWorldPosition(right);
      left.lerp(right,.5);
      return [left.x,left.y,-left.z];
    }
  };
}
