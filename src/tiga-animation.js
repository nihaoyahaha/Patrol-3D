import * as THREE from "three";
import {giantFloor} from "./giant.js";
import {strikeOf} from "./giant-combat.js";
import {attackClipName,attackClipNames,sampleAttackClip} from "./giant-clips.js";
import {angle,blend,clamp,mix,smooth} from "./math.js";
import {tigaConfig} from "./tiga-config.js";
import {createTigaHandPose} from "./tiga-hand-pose.js";
import {createTigaFistCorrective} from "./tiga-fist-corrective.js";
import {ZEPERION_WIND,ZEPERION_STRIDE,zeperionPose} from "./zeperion.js";

const LEGACY_IDLE="Fighting Idle";
const READY_BACK_STEP_FRAME=7; // The eighth sample of the backward-step clip.
const READY_STANCE_WIDTH=.76;
const READY_PELVIS_LIFT=.020; // Model metres before world scaling.
const READY_PELVIS_TURN=.22;

// Solve from the current animated pose. Retaining the current twist avoids
// changing the way the Mixamo weights bend the knee or elbow.
function makeLimbSolver(){
  const a=new THREE.Vector3(),b=a.clone(),c=a.clone(),axis=a.clone(),pole=a.clone(),joint=a.clone();
  const authoredAxis=a.clone(),reachable=a.clone();
  const from=a.clone(),to=a.clone(),inverse=new THREE.Quaternion(),turn=inverse.clone(),blend=inverse.clone();
  function aim(bone,child,goal,weight){
    bone.getWorldPosition(from);child.getWorldPosition(to).sub(from);
    from.subVectors(goal,from);
    if(from.lengthSq()<1e-7||to.lengthSq()<1e-7)return;
    bone.parent.getWorldQuaternion(inverse).invert();
    turn.setFromUnitVectors(to.normalize().applyQuaternion(inverse),from.normalize().applyQuaternion(inverse));
    bone.quaternion.premultiply(blend.identity().slerp(turn,weight));
  }
  return function solve(limb,target,bend,weight,preserveKnee=false){
    const [upper,lower,end]=limb;
    upper.getWorldPosition(a);lower.getWorldPosition(b);end.getWorldPosition(c);
    axis.subVectors(target,a);
    if(axis.lengthSq()<1e-7)return;
    const upperLength=a.distanceTo(b),lowerLength=b.distanceTo(c);
    const fullReach=upperLength+lowerLength-.01;
    const originalReach=a.distanceTo(c);
    const limit=preserveKnee?Math.min(fullReach,originalReach):fullReach;
    const reach=clamp(axis.length(),Math.abs(upperLength-lowerLength)+.01,limit);
    axis.normalize();
    pole.copy(bend);
    if(preserveKnee){
      authoredAxis.subVectors(c,a).normalize();
      pole.subVectors(b,a).addScaledVector(authoredAxis,-pole.dot(authoredAxis));
      if(pole.lengthSq()<.25)pole.copy(bend);
    }
    pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    const along=(upperLength**2+reach**2-lowerLength**2)/(2*reach);
    joint.copy(a).addScaledVector(axis,along).addScaledVector(pole,Math.sqrt(Math.max(0,upperLength**2-along**2)));
    aim(upper,lower,joint,weight);
    reachable.copy(a).addScaledVector(axis,reach);
    aim(lower,end,preserveKnee?reachable:target,weight);
  };
}

export function createTigaAnimation({scene,animations},steps,dj=false){
  const rig=new THREE.Group();
  const model=scene,body=new THREE.Group(),materials=new Set();
  const lamps={value:new THREE.Vector4()},frost={value:0};
  body.add(model);rig.add(body);
  const mixer=new THREE.AnimationMixer(model);
  const actions=new Map(animations.map(clip=>[clip.name,mixer.clipAction(clip)]));
  const idleClip=actions.has("Idle")?"Idle":LEGACY_IDLE;
  const defeatProfile=steps?.defeat;
  const defeatAction=defeatProfile&&actions.get(defeatProfile.clip);
  if(defeatProfile&&!defeatAction)throw new Error("巨人战败动画缺失");
  const flyingBack=steps?.flyingBack;
  if(flyingBack&&(!actions.has(flyingBack.clip)||!(flyingBack.duration>flyingBack.landingAt)||
     !(flyingBack.fps>0)||flyingBack.lift.length!==flyingBack.travel.length)){
    throw new Error("巨人击飞动画缺失或时间轴不完整");
  }
  const forwardRoll=steps?.forwardRoll,rollAction=forwardRoll&&actions.get(forwardRoll.clip);
  if(forwardRoll&&(!rollAction||!(forwardRoll.fps>0)||!(forwardRoll.duration>0)||!(forwardRoll.travel?.at(-1)>0))){
    throw new Error("巨人前滚翻动画缺失或位移数据不完整");
  }
  const standing=steps?.standing,standingAction=standing&&actions.get(standing.clip);
  if(standing&&(!standingAction||!(standing.fps>0)||!(standing.duration>0))){
    throw new Error("巨人抱臂动画缺失或时间轴不完整");
  }
  const energyThrow=steps?.energyThrow,throwAction=energyThrow&&actions.get(energyThrow.clip);
  if(energyThrow&&(!throwAction||!(energyThrow.fps>0)||!(energyThrow.duration>0)||
    !(energyThrow.releaseFrame>0)||!energyThrow.palms?.[energyThrow.releaseFrame]||
    energyThrow.palms.length!==energyThrow.travel?.length)){
    throw new Error("巨人投掷动画缺失或手部轨迹不完整");
  }
  for(const name of [idleClip,...attackClipNames]){
    if(!actions.has(name))throw new Error("巨人动作缺失："+name);
  }
  for(const key of ["left","right","back","forward"]){
    const step=steps?.[key];
    if(!actions.has(step?.clip)||!(step.fps>0)||!(step.distance?.at(-1)>0)||!Array.isArray(step.contacts)){
      throw new Error("巨人方向步法缺失："+key);
    }
  }
  let mesh=null;
  model.traverse(node=>{
    if(node.isSkinnedMesh){
      mesh=node;
      node.name=dj?"光之巨人 · DJ":"光之巨人 · Mixamo";
      node.frustumCulled=false;
      node.castShadow=node.receiveShadow=true;
      for(const material of Array.isArray(node.material)?node.material:[node.material]){
        material.emissive.setRGB(.58,.83,1);
        material.emissiveIntensity=0;
        materials.add(material);
      }
    }
  });
  if(!mesh)throw new Error("未找到巨人蒙皮");
  if(dj){
    const detailMaps=new Set([...materials].flatMap(material=>[material.normalMap,material.roughnessMap,material.metalnessMap]));
    for(const map of detailMaps){
      const source=map?.image;
      if(!source||Math.max(source.width,source.height)<=2048)continue;
      const ratio=2048/Math.max(source.width,source.height),image=document.createElement("canvas");
      image.width=Math.round(source.width*ratio);image.height=Math.round(source.height*ratio);
      const context=image.getContext("2d");
      if(!context)continue;
      context.imageSmoothingQuality="high";
      context.drawImage(source,0,0,image.width,image.height);
      map.image=image;map.needsUpdate=true;
    }
  }
  for(const material of materials){
    material.customProgramCacheKey=()=>dj?"patrol-dj-surface-lamps":"patrol-tiga-surface-lamps";
    material.onBeforeCompile=shader=>{
      shader.uniforms.tigaLamps=lamps;
      shader.uniforms.iceCoat=frost;
      shader.vertexShader="varying vec3 lampRestPosition;\n"+shader.vertexShader.replace(
        "#include <begin_vertex>","#include <begin_vertex>\nlampRestPosition=position;");
      // Rest-space masks follow the original surfaces through the Mixamo skinning.
      shader.fragmentShader="uniform vec4 tigaLamps; uniform float iceCoat; varying vec3 lampRestPosition;\n"+shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",`#include <emissivemap_fragment>
          if(lampRestPosition.y>.80&&lampRestPosition.z>.035){
            vec3 p=lampRestPosition;
            float face=step(.972,p.y)*step(p.y,1.023)*step(abs(p.x),.056);
            float gold=min(diffuseColor.r,diffuseColor.g);
            float eyes=face*smoothstep(.62,.93,gold)*smoothstep(.10,.27,gold-diffuseColor.b);
            vec3 crystalRegion=(p-vec3(.004,1.042,.065))/vec3(.008,.014,.012);
            float crystal=1.-smoothstep(.39,1.,length(crystalRegion));
            vec3 timerRegion=(p-vec3(.008,.857,.072))/vec3(.027,.018,.022);
            float cyan=smoothstep(.12,.37,diffuseColor.g-diffuseColor.r)*smoothstep(.18,.43,diffuseColor.b-diffuseColor.r);
            float clock=cyan*(1.-smoothstep(.62,1.02,length(timerRegion)));
            vec3 timeColor=mix(vec3(.19,1.04,2.35),vec3(2.85,.19,.09),tigaLamps.w);
            totalEmissiveRadiance+=tigaLamps.x*(eyes*vec3(1.90,1.47,.74)+crystal*vec3(.30,1.09,2.44))*tigaLamps.y;
            totalEmissiveRadiance+=clock*timeColor*tigaLamps.z;
          }
          if(iceCoat>0.){
            vec3 q=lampRestPosition*9.;
            vec3 cell=abs(fract(q+sin(q.yzx*3.1)*.13)-.5);
            float seam=min(abs(cell.x-cell.y),abs(cell.y-cell.z));
            float crack=1.-smoothstep(.008,.036,seam);
            float rim=pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),2.);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.045,.28,.58),iceCoat*.69);
            totalEmissiveRadiance+=iceCoat*(vec3(.005,.082,.18)+vec3(.19,.68,1.)*(rim+.44*crack));
          }`);
    };
  }
  const find=name=>mesh.skeleton.bones.find(b=>b.name.endsWith(name));
  const legs=["Left","Right"].map(side=>{
    const joints=["UpLeg","Leg","Foot"].map(part=>find(side+part));
    return {joints,toe:find(side+"ToeBase"),relief:0,support:0,minimumLift:0,ankleRotation:new THREE.Quaternion()};
  });
  const arms=["Left","Right"].map(side=>["Arm","ForeArm","Hand"].map(part=>find(side+part)));
  const chest=find("Spine2"),hips=find("Hips"),head=find("Head");
  if(!chest||!hips||legs.some(leg=>!leg.toe||leg.joints.includes(undefined))||arms.some(arm=>arm.includes(undefined))){
    throw new Error("巨人骨骼不完整");
  }
  const solve=makeLimbSolver(),target=new THREE.Vector3(),bend=target.clone(),at=target.clone(),foot=target.clone();
  const airborneOffset=target.clone(),lean=new THREE.Quaternion(),ankleParent=lean.clone(),leanAngles=new THREE.Euler();
  const rebound=dj&&steps?.fingerBind===2;
  const handPoses=arms.map((arm,i)=>createTigaHandPose(arm[2],i?"Right":"Left",find,rebound));
  const correctFist=dj&&!rebound?createTigaFistCorrective(mesh,arms.map(arm=>arm[2]),handPoses):null;
  // These local transforms come from the imported DJ T-pose, before any
  // AnimationAction plays. Include the whole spine, clavicles and hips.
  const controlled=mesh.skeleton.bones;
  const bindRotations=controlled.map(bone=>bone.quaternion.clone());
  const bindHips=hips.position.clone(),animatedHips=bindHips.clone();
  const animatedRotations=controlled.map(bone=>bone.quaternion.clone());
  const readyPose=idleClip===LEGACY_IDLE?sampleReadyPose():null;
  const point=(bone,offsetX=0,offsetY=0,offsetZ=0)=>{
    bone.getWorldPosition(at);
    at.add(target.set(offsetX,offsetY,offsetZ).applyQuaternion(actorRotation));
    return [at.x,at.y,-at.z];
  };
  let action=null,previousSwing=null,lastTime=null,pelvisLift=0,readyWeight=0,generation=-1,skillActive=false;
  function select(next,swing,step,down,reaction,rootMotion,posing){
    const fixedPose=Boolean(reaction||swing||step||down||rootMotion||posing);
    next.reset().setEffectiveWeight(1).setEffectiveTimeScale(1);
    next.setLoop(fixedPose?THREE.LoopOnce:THREE.LoopRepeat,fixedPose?1:Infinity);
    next.clampWhenFinished=fixedPose;
    next.paused=fixedPose;
    next.play();
    if(action&&action!==next){
      const fade=(posing||action===standingAction) ? .28 : down ? .18 : reaction ? .06 : (swing||rootMotion) ? .074 : .115;
      action.crossFadeTo(next,fade,false);
    }
    action=next;previousSwing=swing;
  }
  let heldPose=null;
  function reset(){
    heldPose=null;
    controlled.forEach((bone,i)=>bone.quaternion.copy(animatedRotations[i]));
    hips.position.copy(animatedHips);
    for(const hand of handPoses)hand.restoreAnimation();
    mixer.stopAllAction();
    controlled.forEach((bone,i)=>animatedRotations[i].copy(bone.quaternion));
    animatedHips.copy(hips.position);
    for(const hand of handPoses)hand.captureAnimation();
    action=previousSwing=lastTime=null;
    skillActive=false;
    pelvisLift=0;
    readyWeight=0;
    for(const leg of legs)leg.relief=0;
  }
  const shoulder=target.clone(),elbow=target.clone();
  const palmX=target.clone(),palmY=target.clone(),palmZ=target.clone();
  const castTurn=lean.clone(),actorRotation=lean.clone(),parentInverse=lean.clone(),palmBasis=new THREE.Matrix4();
  const plantedAnkles=legs.map(()=>target.clone());
  const lowerSpine=find("Spine"),midSpine=find("Spine1"),collars=[find("LeftShoulder"),find("RightShoulder")];
  function turnInActorSpace(joint,x,y,z,radians){
    if(!joint)return;
    joint.parent.getWorldQuaternion(parentInverse).invert();
    at.set(x,y,z).applyQuaternion(actorRotation).applyQuaternion(parentInverse);
    joint.quaternion.premultiply(castTurn.setFromAxisAngle(at,radians));
  }
  function sampleReadyPose(){
    const {clip,first,fps,distance}=steps.back;
    const headingFromAnkle=(ankle,joint)=>{
      const direction=joint.getWorldPosition(at).sub(ankle.getWorldPosition(foot));
      return Math.atan2(direction.x,direction.z);
    };
    const boots=legs.map(({joints:[,knee,ankle],toe})=>({
      knee,ankle,toe,rotation:ankle.getWorldQuaternion(new THREE.Quaternion()),
      toeRotation:toe.quaternion.clone(),heading:headingFromAnkle(ankle,toe)
    }));
    const sample=actions.get(clip).reset().play();
    sample.time=(first+Math.min(READY_BACK_STEP_FRAME,distance.length-1))/fps;
    mixer.update(0);
    rig.updateMatrixWorld(true);
    const up=new THREE.Vector3(0,1,0),bootTurn=new THREE.Quaternion();
    for(const {knee,ankle,toe,rotation,toeRotation,heading} of boots){
      bootTurn.setFromAxisAngle(up,headingFromAnkle(ankle,knee)-heading);
      ankle.parent.getWorldQuaternion(ankleParent).invert();
      ankle.quaternion.copy(bootTurn.multiply(rotation).premultiply(ankleParent));
      toe.quaternion.copy(toeRotation);
    }
    rig.updateMatrixWorld(true);
    const rotations=controlled.map(bone=>bone.quaternion.clone());
    const position=hips.position.clone();
    const soles=[Infinity,Infinity];
    const bootSides=controlled.map(bone=>{
      if(!/(Foot|ToeBase|Toe_End)$/.test(bone.name))return -1;
      return bone.name.includes("Left")?0:1;
    });
    const {skinIndex}=mesh.geometry.attributes;
    for(let i=0;i<skinIndex.count;i++){
      const side=bootSides[skinIndex.getX(i)];
      if(side<0)continue;
      mesh.getVertexPosition(i,at).applyMatrix4(mesh.matrixWorld);
      soles[side]=Math.min(soles[side],at.y);
    }
    legs.forEach(({toe},i)=>{
      if(!Number.isFinite(soles[i]))soles[i]=toe.getWorldPosition(at).y-.008;
    });
    sample.stop();
    rig.updateMatrixWorld(true);
    return {rotations,position,soles};
  }
  function readyStance(sim,weight){
    controlled.forEach((bone,i)=>bone.quaternion.slerp(readyPose.rotations[i],weight));
    hips.position.lerp(readyPose.position,weight);
    legs.forEach(({joints},i)=>joints[2].getWorldPosition(plantedAnkles[i]));
    const inset=(1-READY_STANCE_WIDTH)*.5*weight;
    // A shorter stance needs less hip rotation and crouch than the moving step.
    // Counter-rotate at the base of the spine to retain the authored guard.
    body.position.y+=READY_PELVIS_LIFT*tigaConfig.scale*weight;
    turnInActorSpace(hips,0,1,0,READY_PELVIS_TURN*weight);
    turnInActorSpace(lowerSpine,0,1,0,-READY_PELVIS_TURN*weight);
    legs.forEach(({joints,toe,ankleRotation},i)=>{
      const [,knee,ankle]=joints;
      const plant=plantedAnkles[i],opposite=plantedAnkles[1-i];
      target.set(mix(plant.x,opposite.x,inset),plant.y,mix(plant.z,opposite.z,inset));
      toe.getWorldPosition(at);
      const floor=giantFloor(sim.giantGround(at.x+target.x-plant.x,-(at.z+target.z-plant.z)));
      target.y+=(floor-sim.giant.p[1]-readyPose.soles[i]*tigaConfig.scale)*weight;
      ankle.getWorldQuaternion(ankleRotation);
      // Let each thigh follow its own foot, with the knee flexing forward.
      bend.set(i?.20:-.18,0,-1).applyQuaternion(actorRotation);
      solve(joints,target,bend,1);
      ankle.parent.getWorldQuaternion(ankleParent).invert();
      ankle.quaternion.copy(ankleRotation.premultiply(ankleParent));
      ankle.getWorldPosition(foot);
      const footDirection=toe.getWorldPosition(at).sub(foot);
      const kneeDirection=knee.getWorldPosition(bend).sub(foot);
      const correction=angle(Math.atan2(kneeDirection.x,kneeDirection.z)-Math.atan2(footDirection.x,footDirection.z));
      turnInActorSpace(ankle,0,1,0,correction*weight);
    });
  }
  function castStance(pose){
    const {weight,sink,forward,shift,step,footLift}=pose;
    controlled.forEach((bone,i)=>bone.quaternion.slerp(bindRotations[i],weight));
    hips.position.lerp(bindHips,weight);
    legs.forEach(({joints,ankleRotation},i)=>{
      joints[2].getWorldQuaternion(ankleRotation);
      // Open the stance at the hip, retaining the straight bind-pose knee.
      turnInActorSpace(joints[0],0,0,1,(i?1:-1)*.145*weight);
      joints[2].parent.getWorldQuaternion(ankleParent).invert();
      joints[2].quaternion.copy(castTurn.copy(ankleRotation).premultiply(ankleParent));
      joints[2].getWorldPosition(plantedAnkles[i]);
      if(i===1)plantedAnkles[i].add(at.set(0,footLift,-ZEPERION_STRIDE*step).applyQuaternion(actorRotation));
    });
    if(step===0&&sink===0)return;
    body.position.x+=weight*shift;
    body.position.y-=sink*weight;
    body.position.z-=forward*weight;
    legs.forEach(({joints,ankleRotation},i)=>{
      const ankle=joints[2];
      bend.set(i?.14:-.14,0,-1).applyQuaternion(actorRotation);
      solve(joints,plantedAnkles[i],bend,weight);
      ankle.parent.getWorldQuaternion(ankleParent).invert();
      ankle.quaternion.copy(ankleRotation.premultiply(ankleParent));
    });
  }
  function castPose(pose){
    const {weight,brace,charge}=pose;
    turnInActorSpace(midSpine,1,0,0,-pose.pitch*.60*weight);
    turnInActorSpace(chest,1,0,0,-pose.pitch*.40*weight);
    turnInActorSpace(head,1,0,0,(pose.pitch*.76+.025*charge)*weight);
    collars.forEach((joint,i)=>turnInActorSpace(joint,0,0,1,(i?-1:1)*.10*pose.shoulders*weight));
    const tHold=smooth(2.04,2.86,pose.age)*(1-smooth(3.16,3.54,pose.age));
    arms[0][0].getWorldPosition(shoulder);
    shoulder.lerp(arms[1][0].getWorldPosition(at),.5);
    rig.worldToLocal(shoulder);
    for(let i=0;i<arms.length;i++){
      const [x,y,z]=pose.hands[i],side=i?1:-1;
      rig.localToWorld(target.set(x,y,-z).add(shoulder));
      bend.set(side*.85,-.66,.10).applyQuaternion(actorRotation);
      if(brace>0){
        // The right elbow sits directly below its wrist. The supporting left
        // forearm runs horizontally with the fingertips reaching the right elbow.
        arms[i][0].getWorldPosition(at);
        rig.localToWorld(elbow.set(i?12:-21,-5,i?-19:-18).add(shoulder));
        bend.lerp(elbow.sub(at).normalize(),brace);
      }
      solve(arms[i],target,bend,weight*(1-tHold));
      const wrist=arms[i][2];
      wrist.getWorldPosition(palmY).sub(arms[i][1].getWorldPosition(elbow)).normalize();
      // Local +Y follows the fingers. Set the palm roll as well as its direction.
      palmX.set(0,0,i?1:-1).applyQuaternion(actorRotation);
      palmZ.crossVectors(palmX,palmY);
      if(palmZ.lengthSq()>.01){
        palmZ.normalize();palmX.crossVectors(palmY,palmZ);
        palmBasis.makeBasis(palmX,palmY,palmZ);
        wrist.parent.getWorldQuaternion(parentInverse).invert();
        castTurn.setFromRotationMatrix(palmBasis).premultiply(parentInverse);
        wrist.quaternion.slerp(castTurn,weight*(1-tHold)*smooth(.80,1.4,pose.age));
      }
    }
    for(const hand of handPoses)hand.open(weight*smooth(.80,1.4,pose.age));
    const hands=arms.map(arm=>point(arm[2],0,0,-3));
    const origin=blend(point(arms[1][1],0,0,-5.4),point(arms[1][2],0,0,-5.4),.62);
    return {hands,origin,chest:point(chest,0,4,-13)};
  }
  function followStepTerrain(sim,dt){
    const g=sim.giant,base=giantFloor(sim.giantGround(g.p[0],g.p[2]));
    const response=1-Math.exp(-dt*24);
    let weightedFloor=0,totalSupport=0;
    for(const leg of legs){
      const {toe}=leg;
      toe.getWorldPosition(at);
      const rise=giantFloor(sim.giantGround(at.x,-at.z))-base;
      const clearance=at.y-base-tigaConfig.footOffset;
      leg.support=1-smooth(2,12,clearance);
      leg.relief=mix(leg.relief,clamp(rise,-15,19),response);
      leg.minimumLift=Math.abs(rise)>.15?rise+.008*tigaConfig.scale-clearance:-Infinity;
      const support=.18+leg.support;
      weightedFloor+=leg.relief*support;
      totalSupport+=support;
    }
    // Move the body toward its support before adjusting either leg.
    pelvisLift=mix(pelvisLift,clamp(weightedFloor/totalSupport,-10,12),response);
    body.position.y+=pelvisLift;
    for(let i=0;i<legs.length;i++){
      const {joints,support,relief,minimumLift,ankleRotation}=legs[i],ankle=joints[2];
      const follow=relief*mix(.45,1,support)-pelvisLift;
      const offset=clamp(Math.max(follow,minimumLift-pelvisLift),-10,18);
      if(Math.abs(offset)<.15)continue;
      ankle.getWorldPosition(target);
      ankle.getWorldQuaternion(ankleRotation);
      target.y+=offset;
      bend.set(i?.10:-.10,0,-1).applyQuaternion(rig.quaternion);
      solve(joints,target,bend,1,true);
      ankle.parent.getWorldQuaternion(ankleParent).invert();
      ankle.quaternion.slerp(ankleRotation.premultiply(ankleParent),.88).normalize();
    }
  }
  function animate(sim,ice=null){
    if(generation!==sim.cityDamage.generation){reset();generation=sim.cityDamage.generation;}
    frost.value=ice?smooth(0,.23,sim.time-ice.at)*smooth(0,.18,ice.until-sim.time):0;
    // Evaluate the hit tick once, even if multiple simulation ticks preceded this draw.
    // Leave the final skinned pose (including IK, wrists and fingers) in place until thaw.
    if(ice&&heldPose?.ice===ice){
      lastTime=sim.time;
      return heldPose.markers;
    }
    const markers=samplePose(sim,ice?.pose??sim.giant,ice?.at??sim.time);
    heldPose=ice?{ice,markers}:null;
    return markers;
  }
  function samplePose(sim,g,time){
    const swing=g.swing,move=swing?strikeOf(swing):null;
    const down=g.phase==="down",fallAge=down?time-g.fall:0;
    const reaction=g.reaction,hitAction=reaction?actions.get(reaction.clip):null;
    const roll=g.phase==="giant"&&g.forwardRoll,rollAge=roll?time-roll.at:0;
    const throwing=g.phase==="giant"&&g.throwing,throwAge=throwing?time-throwing.at:0;
    const presentation=sim.giantPresentation,poseAge=presentation?.poseAge??null;
    const posing=Boolean(standingAction&&poseAge!==null);
    const step=g.phase==="giant"&&g.moveStep&&g.moveStep.blocked<.09?g.moveStep:null;
    const firstPose=lastTime===null;
    const dt=firstPose?0:Math.max(0,time-lastTime);
    lastTime=sim.time;
    controlled.forEach((bone,i)=>bone.quaternion.copy(animatedRotations[i]));
    hips.position.copy(animatedHips);
    for(const hand of handPoses)hand.restoreAnimation();
    const next=(posing&&standingAction)||(down&&defeatAction)||hitAction||(roll&&rollAction)||(throwing&&throwAction)||
      actions.get(move?attackClipName(move):step?.clip??idleClip);
    if(action!==next||swing!==previousSwing)select(next,swing,step,down,hitAction,roll||throwing,posing);
    if(down&&defeatAction)action.time=clamp(fallAge,0,defeatAction.getClip().duration);
    else if(posing)action.time=Math.min(standing.first/standing.fps+Math.min(poseAge,standing.duration),action.getClip().duration);
    else if(reaction?.launch)action.time=Math.min(flyingBack.first/flyingBack.fps+time-reaction.at,action.getClip().duration);
    else if(hitAction)action.time=clamp((time-reaction.at)/(reaction.until-reaction.at),0,1)*hitAction.getClip().duration;
    else if(roll)action.time=Math.min(forwardRoll.first/forwardRoll.fps+rollAge,action.getClip().duration);
    else if(throwing)action.time=Math.min(energyThrow.first/energyThrow.fps+throwAge,action.getClip().duration);
    else if(move)action.time=sampleAttackClip(move,time-swing.at,action.getClip().duration);
    else if(step)action.time=(step.first+step.frame)/step.fps;
    // Simulation time stops during contact. Both the pose and cross-fade stop with it.
    mixer.update(dt);
    controlled.forEach((bone,i)=>animatedRotations[i].copy(bone.quaternion));
    animatedHips.copy(hips.position);
    for(const hand of handPoses)hand.captureAnimation();

    body.rotation.set(0,THREE.MathUtils.degToRad(tigaConfig.yawDegrees),0);
    body.scale.setScalar(tigaConfig.scale);
    body.position.set(0,tigaConfig.footOffset,0);
    const recoil=down||hitAction?0:smooth(0,.06,time-g.hit)*(1-smooth(.07,.37,time-g.hit));
    lean.setFromEuler(leanAngles.set(-.12*recoil,0,0));
    body.quaternion.premultiply(lean);
    const special=reaction||posing?null:zeperionPose(g,time);
    const idle=(g.phase==="giant"||sim.awakeningRevealed)&&!posing&&!reaction&&!step&&!swing&&!roll&&!throwing&&!g.air&&!special&&g.beamEnded&&
      g.speed<13;
    readyWeight=mix(readyWeight,Number(idle),firstPose?1:1-Math.exp(-dt*(idle?14:38)));
    rig.getWorldQuaternion(actorRotation);
    const ready=readyPose&&readyWeight>.01&&(g.phase==="giant"||sim.awakeningRevealed)&&!posing&&!reaction&&!roll&&!throwing&&!g.air&&!special?readyWeight:0;
    if(ready)readyStance(sim,ready);
    if(special?.weight>0)castStance(special);
    if(step)followStepTerrain(sim,firstPose?1/12:dt);
    const tuck=g.phase==="giant"&&!reaction&&!swing&&g.air?smooth(0,.14,time-g.jumpAt)*(1-smooth(-26,-64,g.vy)):0;
    if(tuck>0){
      bend.set(0,0,-1).applyQuaternion(rig.quaternion);
      legs.forEach(({joints},i)=>{
        joints[2].getWorldPosition(target);
        airborneOffset.set(0,i?14:22,i?6:-7).applyQuaternion(rig.quaternion).multiplyScalar(tuck);
        solve(joints,target.add(airborneOffset),bend,.83*tuck);
      });
    }
    if(reaction?.launch||roll||posing||throwing)pelvisLift=0;
    else if(g.phase==="giant"&&!g.air&&!step){
      let clearance=-Infinity;
      for(const {toe} of legs){
        toe.getWorldPosition(foot);
        const floor=giantFloor(sim.giantGround(foot.x,-foot.z));
        const soleMarker=.008*tigaConfig.scale*g.scale;
        clearance=Math.max(clearance,floor+soleMarker+tigaConfig.footOffset-foot.y);
      }
      pelvisLift=mix(pelvisLift,clamp(clearance,-10,12),firstPose?1:1-Math.exp(-dt*24));
      body.position.y+=pelvisLift*(1-ready);
    }
    if(!step)for(const leg of legs)leg.relief=0;

    const charge=special?.charge??0;
    // Open the hands as they brace on the ground, then return to the guard.
    const rollOpen=roll?smooth(0,.14,rollAge)*(1-smooth(.71,1.03,rollAge)):0;
    const stanceGrip=throwing?0:presentation?.kind==="awakening"?1-presentation.weight:posing?1-smooth(0,.25,poseAge):1;
    const grip=(g.phase==="giant"||presentation?.kind==="awakening")?stanceGrip*(1-Math.max(special?.weight??0,rollOpen)):0;
    if(grip>0)for(const hand of handPoses)hand.close(grip);
    correctFist?.(grip);
    skillActive=Boolean(special&&special.weight>.001);
    const specialRig=skillActive?castPose(special):null;

    const luminance=charge*(.074+.036*Math.sin(time*51));
    for(const material of materials)material.emissiveIntensity=luminance;
    const red=g.hp<sim.GIANT_HP*.30||sim.giantTimeCritical,flashLamp=red||charge>.05;
    const end=defeatProfile?.duration??.9;
    const life=down?1-smooth(end-.72,end-.26,fallAge):1;
    const pulse=down?
      .08+.92*(.5+.5*Math.cos(time*17+Math.sin(time*13)))**3:
      flashLamp?.16+.84*(.5+.5*Math.cos(time*(red?22:38)))**2:1;
    const active=life;
    lamps.value.set(sim.tokyoActive?1:0,active,(sim.tokyoActive||flashLamp?active:0)*pulse,red?1:0);
    return {
      beam:specialRig&&!g.beamEnded&&special.age>=ZEPERION_WIND?specialRig.origin:null,specialRig,
      timer:null,
      eyes:[],crystal:null,
      feet:sim.tokyoActive?legs.map(({toe,joints})=>{
        toe.getWorldPosition(foot);joints[2].getWorldPosition(at);
        at.lerp(foot,.63);
        return [at.x,foot.y,-at.z];
      }):[]
    };
  }
  return {rig,animate,reset,steps,mixamo:true,get animationName(){return skillActive?"哉佩利敖光线":action?.getClip().name??null;}};
}
