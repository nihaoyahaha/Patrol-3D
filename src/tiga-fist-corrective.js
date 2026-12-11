import * as THREE from "three";

const {lerp,smoothstep}=THREE.MathUtils;
// Wrist-local dimensions on the DJ rig. Keep a shallow recess at the finger
// pads, and retain a rounded corner where the back of the glove meets them.
const depth=[
  [-1.7,-1.7],[-1.02,-1.23],[-.68,-1.09],[-.26,-.62],
  [.13,.66],[.58,1.00],[1.32,1.17],[1.80,1.50],[2.58,2.29],[3.50,3.50]
];
const slopes=depth.slice(1).map(([x,z],i)=>(z-depth[i][1])/(x-depth[i][0]));
const tangents=depth.map((_,i)=>i===0||i===depth.length-1?1:2/(1/slopes[i-1]+1/slopes[i]));

function compactDepth(z){
  for(let i=1;i<depth.length;i++){
    const [x1,z1]=depth[i];
    const [x0,z0]=depth[i-1];
    if(z<x0||z>=x1)continue;
    const t=(z-x0)/(x1-x0),a=tangents[i-1]*(x1-x0),b=tangents[i]*(x1-x0);
    const c=2*(z0-z1)+a+b,d=3*(z1-z0)-2*a-b;
    return z0+t*(a+t*(d+t*c));
  }
  return z;
}

function compactOutline(x,y,z,side,result){
  const hand=smoothstep(y,3.5,5.7);
  const pad=(1-smoothstep(y,8.5,10.2))*hand;
  const thumbSide=smoothstep(z,1.50,2.70)*(1-smoothstep(y,7.0,8.55))*hand;
  const palmLength=Math.max(0,y-2.5)*smoothstep(y,2.5,5.0);
  const cup=smoothstep(side? -x:x,.32,1.9)*hand*(1-smoothstep(y,8.1,9.65));
  const fingerSpread=smoothstep(y,5.4,8.2);
  result.set(x*(1-.065*fingerSpread),y-.17*palmLength+.42*thumbSide,lerp(z,compactDepth(z),pad)+.32*cup);
}

export function createTigaFistCorrective(mesh,wrists,poses){
  const {geometry,skeleton}=mesh;
  const {position,normal,skinIndex,skinWeight}=geometry.attributes;
  const {bones,boneInverses}=skeleton;
  const digitsByJoint=new Map();
  const handByJoint=new Map();
  for(const [side,wrist] of wrists.entries()){
    wrist.updateWorldMatrix(true,true);
    const hand=bones.indexOf(wrist);
    const wristInverse=wrist.matrixWorld.clone().invert();
    for(const [j,bone] of bones.entries()){
      for(let parent=bone;parent;parent=parent.parent){
        if(parent!==wrist)continue;
        handByJoint.set(j,side);
        break;
      }
    }
    for(const digit of ["Index","Middle","Ring","Pinky"]){
      const prefix=(side?"Right":"Left")+"Hand"+digit;
      const joints=[1,2,3,4].map(i=>bones.findIndex(bone=>bone.name.endsWith(prefix+i)));
      if(joints.some(i=>i<0))continue;
      const hinge=bones[joints[0]].getWorldPosition(new THREE.Vector3()).applyMatrix4(wristInverse);
      const axis=bones[joints[1]].getWorldPosition(new THREE.Vector3())
        .applyMatrix4(wristInverse).sub(hinge).normalize();
      const digitFrame={side,hand,hinge,axis,wristInverse};
      for(const j of joints)digitsByJoint.set(j,digitFrame);
    }
  }

  // Bake the tighter crease as a closed-pose morph. Keep the imported
  // weights for the open hand, and keep neighboring fingers independent.
  poses.forEach(pose=>pose.close(1));
  for(const wrist of wrists)wrist.updateWorldMatrix(true,true);
  mesh.updateMatrixWorld(true);
  const toWorldSkin=new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld,mesh.bindMatrixInverse);
  const skinByHand=wrists.map(wrist=>{
    const inverse=wrist.matrixWorld.clone().invert().multiply(toWorldSkin);
    return bones.map((bone,i)=>inverse.clone().multiply(bone.matrixWorld)
      .multiply(boneInverses[i]).multiply(mesh.bindMatrix).elements);
  });
  const delta=new Float32Array(position.count*3);
  const normals=new Float32Array(delta.length);
  const indices=new THREE.Vector4(),weights=new THREE.Vector4();
  const base=new Float64Array(16),sharper=new Float64Array(16);
  const baseMatrix=new THREE.Matrix4(),sharperMatrix=new THREE.Matrix4();
  const source=new THREE.Vector3(),point=new THREE.Vector3(),changed=new THREE.Vector3();
  const inverse=new THREE.Matrix3(),newLinear=new THREE.Matrix3(),surfaceNormal=new THREE.Matrix3();
  const outline=new THREE.Vector3(),dx=new THREE.Vector3(),dy=new THREE.Vector3(),dz=new THREE.Vector3();
  for(let v=0;v<position.count;v++){
    indices.fromBufferAttribute(skinIndex,v);
    weights.fromBufferAttribute(skinWeight,v);
    const joints=[indices.x,indices.y,indices.z,indices.w];
    let frame=null,highest=0,side;
    for(let i=0;i<4;i++){
      const candidate=digitsByJoint.get(joints[i]),weight=weights.getComponent(i);
      if(weight>.025&&handByJoint.has(joints[i]))side=handByJoint.get(joints[i]);
      if(candidate&&weight>highest){frame=candidate;highest=weight;}
    }
    if(side===undefined)continue;

    source.fromBufferAttribute(position,v);
    const wristSlot=frame?joints.indexOf(frame.hand):-1;
    let transfer=0,ratio=1;
    if(wristSlot>=0&&highest>=.15&&weights.getComponent(wristSlot)>=.04){
      const distance=point.copy(source).applyMatrix4(frame.wristInverse).sub(frame.hinge).dot(frame.axis);
      const amount=.78*smoothstep(distance,-.08,.70);
      let totalDigit=0;
      for(let i=0;i<4;i++)if(digitsByJoint.get(joints[i])===frame)totalDigit+=weights.getComponent(i);
      transfer=weights.getComponent(wristSlot)*amount;
      ratio=1+transfer/totalDigit;
    }
    const matrices=skinByHand[side];
    base.fill(0);sharper.fill(0);
    for(let i=0;i<4;i++){
      const w=weights.getComponent(i);
      if(w===0)continue;
      const e=matrices[joints[i]];
      const adjusted=i===wristSlot?w-transfer:digitsByJoint.get(joints[i])===frame?w*ratio:w;
      for(let j=0;j<16;j++){base[j]+=e[j]*w;sharper[j]+=e[j]*adjusted;}
    }
    baseMatrix.fromArray(base);sharperMatrix.fromArray(sharper);
    inverse.setFromMatrix4(baseMatrix).invert();
    point.copy(source).applyMatrix4(baseMatrix);
    changed.copy(source).applyMatrix4(sharperMatrix);
    const {x,y,z}=changed;
    compactOutline(x,y,z,side,outline);
    changed.copy(outline).sub(point).applyMatrix3(inverse).toArray(delta,v*3);
    newLinear.setFromMatrix4(sharperMatrix);
    source.fromBufferAttribute(normal,v);
    // Reorient the normals with the same deformation used on the surface.
    const eps=.004;
    compactOutline(x+eps,y,z,side,dx);
    compactOutline(x,y+eps,z,side,dy);
    compactOutline(x,y,z+eps,side,dz);
    dx.sub(outline).multiplyScalar(1/eps);
    dy.sub(outline).multiplyScalar(1/eps);
    dz.sub(outline).multiplyScalar(1/eps);
    surfaceNormal.set(dx.x,dy.x,dz.x,dx.y,dy.y,dz.y,dx.z,dy.z,dz.z);
    changed.copy(source).applyMatrix3(newLinear);
    if(surfaceNormal.determinant()>.04)changed.applyMatrix3(surfaceNormal.invert().transpose());
    changed.applyMatrix3(inverse).normalize().sub(source).toArray(normals,v*3);
  }
  poses.forEach(pose=>pose.open(1));
  geometry.morphTargetsRelative=true;
  geometry.morphAttributes.position=[new THREE.BufferAttribute(delta,3)];
  geometry.morphAttributes.normal=[new THREE.BufferAttribute(normals,3)];
  mesh.updateMorphTargets();
  return weight=>{mesh.morphTargetInfluences[0]=smoothstep(weight,.72,1);};
}
