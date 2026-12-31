import * as THREE from "three";
import {gripArm,towerGrip} from "./uproot.js";
import {transformPart,vector} from "./models.js";
import {clamp,mix,smooth} from "./math.js";
import {dorsalCharge,dorsalFan} from "./titan-dorsal.js";
import {titanGuardPose} from "./titan-tactics.js";
import {addActorRim} from "./tokyo-night-look.js";
import {transforming} from "./abyss.js";
import {airBreathAngles,footAnchor} from "./kaiju-profile.js";
import {createAbyssArmor} from "./abyss-armor.js";

// Surface landmarks for the supplied GLB, in tail-to-neck order. Sampling the
// skinned vertices keeps the emitters on the actual plates during the bow.
const finVertices=[19463,20524,30742,1383,16915,1239];
const lastDorsalVertex=Math.max(...finVertices,...dorsalFan.flatMap(({vertices})=>vertices));
const upperLipVertex=14179,lowerLipVertex=15150;
const tailJoints=["A","G","M","R","X","AD","AL"];
const guideAnkles=[footAnchor(-1)[1],footAnchor(1)[1]];
const turnaround=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI);
const forward=new THREE.Vector3(0,0,1);
const point=p=>[p.x,p.y,-p.z];
const pitched=(heading,pitch)=>new THREE.Vector3(
  heading.x*Math.cos(pitch),Math.sin(pitch),heading.z*Math.cos(pitch));

export function riggedKaijuController(scene,gltf){
  const source=gltf.scene,clip=gltf.animations[0]?.clone().optimize();
  let mesh;
  source.traverse(node=>{if(node.isSkinnedMesh)mesh=node;});
  if(!mesh||!clip||mesh.geometry.attributes.position.count<=lastDorsalVertex){
    throw new Error("巨兽模型缺少原生蒙皮或动画");
  }
  const bones=mesh.skeleton.bones;
  function find(prefix){
    const node=bones.find(bone=>bone.name.startsWith(prefix+"_"));
    if(!node)throw new Error("巨兽模型缺少关节 "+prefix);
    return node;
  }
  const hips=find("spineJA_JNT"),belly=find("spineJC_JNT"),chest=find("spineJE_JNT");
  const neck=find("neckJA_JNT"),neckMid=find("neckJB_JNT"),neckTip=find("neckJC_JNT");
  const head=find("headJA_JNT"),jaw=find("jawJA_JNT");
  const tail=tailJoints.map(name=>find("tailJ"+name+"_JNT"));
  const limbs=["l","r"].map((side,index)=>({
    id:index===0?"L":"R",
    fingers:["Ind","Mid","Pnky"].map(name=>find(side+"_fng"+name+"JC_JNT")),
    thigh:find(side+"_legJA_JNT"),shin:find(side+"_legJB_JNT"),foot:find(side+"_footJA_JNT"),
    arm:find(side+"_armJA_JNT"),fore:find(side+"_armJB_JNT"),
    hand:find(side+"_handJA_JNT"),claw:find(side+"_handJB_JNT")
  }));
  source.updateMatrixWorld(true);
  mesh.computeBoundingBox();
  const bounds=mesh.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
  const center=limbs[0].foot.getWorldPosition(new THREE.Vector3())
    .lerp(limbs[1].foot.getWorldPosition(new THREE.Vector3()),.5);
  center.y=bounds.min.y;
  const size=166/(bounds.max.y-bounds.min.y);
  const neutral=bones.map(bone=>({bone,p:bone.position.clone(),q:bone.quaternion.clone(),s:bone.scale.clone(),
    animatedP:bone.position.clone(),animatedQ:bone.quaternion.clone(),animatedS:bone.scale.clone()}));
  const restForward=node=>forward.clone().applyQuaternion(node.getWorldQuaternion(new THREE.Quaternion()).invert());
  const lipAxis=(node,index)=>mesh.getVertexPosition(index,new THREE.Vector3()).applyMatrix4(mesh.matrixWorld)
    .sub(node.getWorldPosition(new THREE.Vector3())).normalize()
    .applyQuaternion(node.getWorldQuaternion(new THREE.Quaternion()).invert());
  const axes={neck:restForward(neck),head:restForward(head),jaw:restForward(jaw),
    upper:lipAxis(head,upperLipVertex),lower:lipAxis(jaw,lowerLipVertex)};
  const footAnchors=limbs.map(limb=>{
    const offset=limb.foot.getWorldPosition(new THREE.Vector3()).sub(center).multiplyScalar(size);
    limb.ankleHeight=offset.y;
    limb.footRotation=limb.foot.getWorldQuaternion(new THREE.Quaternion());
    limb.thighLength=limb.thigh.getWorldPosition(new THREE.Vector3()).distanceTo(limb.shin.getWorldPosition(new THREE.Vector3()))*size;
    limb.shinLength=limb.shin.getWorldPosition(new THREE.Vector3()).distanceTo(limb.foot.getWorldPosition(new THREE.Vector3()))*size;
    return [-offset.x,0,offset.z];
  });

  const energy={value:0},defeat={value:0},revival={value:new THREE.Vector2()};
  const positions=mesh.geometry.attributes.position;
  const sequence=new Float32Array(positions.count),sample=new THREE.Vector3();
  for(let i=0;i<sequence.length;i++){
    mesh.getVertexPosition(i,sample).applyMatrix4(mesh.matrixWorld);
    sequence[i]=clamp((sample.z+43)/52,0,1);
  }
  mesh.geometry.setAttribute("dorsalSequence",new THREE.BufferAttribute(sequence,1));
  const material=mesh.material.clone();
  const eyes=[find("l_eyeJA_JNT"),find("r_eyeJA_JNT")];
  const abyssArmor=createAbyssArmor(mesh,{size,head,eyes,neck,chest,belly,hips,limbs,tail,upperLipVertex});
  mesh.material=material;
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.frustumCulled=false;
  if(material.roughnessMap===null)material.roughness=.81;
  if(material.metalnessMap===null)material.metalness=.14;
  material.onBeforeCompile=shader=>{
    shader.uniforms.kaijuEnergy=energy;
    shader.uniforms.kaijuDefeat=defeat;
    shader.uniforms.kaijuRevival=revival;
    shader.vertexShader=("attribute float dorsalSequence; varying float vDorsalSequence;\n"+shader.vertexShader)
      .replace("#include <begin_vertex>","#include <begin_vertex>\nvDorsalSequence=dorsalSequence;");
    shader.fragmentShader=("uniform float kaijuEnergy,kaijuDefeat; uniform vec2 kaijuRevival; varying float vDorsalSequence;\n"+shader.fragmentShader)
      .replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
        float charge=smoothstep(vDorsalSequence*.72,vDorsalSequence*.72+.22,kaijuEnergy);
        totalEmissiveRadiance*=mix(.52+charge*3.3,.04,kaijuDefeat);
        if(kaijuRevival.x>0.){
          float front=smoothstep(vDorsalSequence*.76,vDorsalSequence*.76+.21,kaijuRevival.y);
          vec3 ice=vec3(.04,.92,1.48)*length(totalEmissiveRadiance);
          totalEmissiveRadiance=mix(totalEmissiveRadiance,mix(.05*totalEmissiveRadiance,ice,front),kaijuRevival.x);
        }`);
    abyssArmor.patchSkin(shader);
  };
  material.customProgramCacheKey=()=>"patrol-rigged-kaiju-v2";
  const rim=addActorRim([material],.48);
  const actor=new THREE.Group(),normalized=new THREE.Group();
  actor.name="Rigged Titan";
  actor.visible=false;
  normalized.position.copy(center).multiplyScalar(-size);
  normalized.scale.setScalar(size);
  normalized.add(source);
  actor.add(normalized);
  scene.add(actor);
  const mixer=new THREE.AnimationMixer(source);
  mixer.clipAction(clip).play();
  let sampledAt=-Infinity,poseHeight=0;
  function sampleMotion(time){
    if(time===sampledAt)return;
    for(const {bone,animatedP,animatedQ,animatedS} of neutral){
      bone.position.copy(animatedP);bone.quaternion.copy(animatedQ);bone.scale.copy(animatedS);
    }
    mixer.setTime(time%clip.duration);
    for(const {bone,animatedP,animatedQ,animatedS} of neutral){
      animatedP.copy(bone.position);animatedQ.copy(bone.quaternion);animatedS.copy(bone.scale);
    }
    sampledAt=time;
  }
  const scripted=new THREE.Object3D();
  const emitter=new THREE.Vector3();
  const qa=new THREE.Quaternion(),qb=new THREE.Quaternion(),swing=new THREE.Quaternion();
  const wp=(node,target=new THREE.Vector3())=>node.getWorldPosition(target);
  const aim=new THREE.Vector3(),current=new THREE.Vector3();
  function aimBone(node,target,weight){
    node.parent.getWorldQuaternion(qb).invert();
    node.quaternion.slerp(qb.multiply(target),weight);
  }
  function turn(node,from,to,weight){
    if(weight<=0||from.lengthSq()<1e-7||to.lengthSq()<1e-7)return;
    swing.setFromUnitVectors(from.normalize(),to.normalize());
    swing.multiply(node.getWorldQuaternion(qa));
    aimBone(node,swing,weight);
  }
  function segment(node,end,direction,weight){
    turn(node,wp(end,current).sub(wp(node)),direction,weight);
  }
  function look(node,axis,direction,weight){
    current.copy(axis).applyQuaternion(node.getWorldQuaternion(qa));
    turn(node,current,direction,weight);
  }
  function poseBreath(attack,age,release,reach,bodyForward){
    const {wind}=attack.spec;
    const lift=smooth(.04,wind*.57,age)*release;
    const open=smooth(wind*.21,wind*.89,age)*release;
    const yaw=Math.atan2(bodyForward[0],bodyForward[2]);
    const airAim=attack.ground?null:airBreathAngles(attack.dir,yaw);
    const headingAt=weight=>{
      const angle=yaw+(airAim?.turn??0)*weight;
      return vector([Math.sin(angle),0,Math.cos(angle)]);
    };
    const direction=airAim?pitched(headingAt(1),airAim.pitch):vector(attack.dir).normalize();
    const facing=vector(bodyForward).setY(0).normalize();
    const heading=direction.clone().setY(0).normalize();
    if(heading.lengthSq()<.01)heading.copy(facing);
    const lowerNeck=airAim?headingAt(.29):facing.lerp(heading,.64).normalize();
    // Let the upper spine carry the neck forward as the cervical joints unfold.
    const pitch=Math.asin(clamp(direction.y,-1,1));
    segment(chest,neck,pitched(lowerNeck,.26),reach*.86);
    segment(neck,neckMid,pitched(airAim?headingAt(.46):lowerNeck,mix(.52,.12,reach)+(airAim?pitch*.12:0)),lift);
    segment(neckMid,neckTip,pitched(airAim?headingAt(.68):heading,mix(.35,.02,reach)+(airAim?pitch*.30:0)),lift);
    if(airAim)segment(neckTip,head,pitched(headingAt(.84),.09+pitch*.54),lift*.86);

    // The upper skull stays raised while the lower jaw opens below the aim.
    // This gives a low shot clearance through the mouth without bowing the neck.
    const anticipation=.16*(1-smooth(wind*.48,wind,age));
    const skullPitch=clamp(Math.max(.08,pitch+.20)+anticipation,.08,airAim?1.09:1.55);
    const jawPitch=airAim?Math.max(-1.05,Math.min(skullPitch-.68,pitch-.24)):Math.min(skullPitch-.88,pitch-.27);
    look(head,axes.upper,pitched(heading,skullPitch),lift);
    look(jaw,axes.lower,pitched(heading,jawPitch),open);
    const lipMix=clamp((pitch-jawPitch)/(skullPitch-jawPitch),.32,.67);
    return {direction,lipMix:.56+(lipMix-.56)*open};
  }
  function plant(limb,goal,basis,weight){
    const root=wp(limb.thigh),knee=wp(limb.shin);
    const direction=goal.sub(root),a=limb.thighLength,b=limb.shinLength;
    const distance=clamp(direction.length(),Math.abs(a-b)+.1,a+b-1);
    direction.normalize();
    // A fixed forward/outward pole stays on the same side of the leg when
    // the ankle travels past the neutral knee during a backward step.
    const facing=vector(basis.forward).addScaledVector(vector(basis.right),limb.id==="L"?-.43:.43);
    facing.y=0;
    facing.addScaledVector(direction,-facing.dot(direction));
    const along=(a*a+distance*distance-b*b)/(2*distance);
    const bend=facing.normalize().multiplyScalar(Math.sqrt(Math.max(0,a*a-along*along)));
    const thigh=bend.addScaledVector(direction,along);
    const kneeGoal=root.clone().add(thigh);
    turn(limb.thigh,knee.sub(root),thigh,weight);
    // Use the solved knee for both links so the lower leg never has to stretch.
    const shinGoal=root.addScaledVector(direction,distance).sub(kneeGoal);
    segment(limb.shin,limb.foot,shinGoal,weight);
    transformPart(scripted,[0,0,0],basis);
    const rotation=scripted.quaternion.multiply(turnaround).multiply(limb.footRotation);
    aimBone(limb.foot,rotation,weight);
  }

  function grasp(limb,i,grip){
    const {arm,fore,hand,claw,fingers}=limb,weight=grip.weight;
    const root=wp(arm),joint=wp(fore),wrist=wp(hand);
    const [elbow,palm,target]=gripArm(grip,i,point(root),
      root.distanceTo(joint),joint.distanceTo(wrist),wrist.distanceTo(wp(claw))).map(p=>vector(p));
    segment(arm,fore,elbow.sub(root),weight);
    segment(fore,hand,palm.sub(wp(fore)),weight);
    segment(hand,claw,target.sub(wp(hand)),weight);
    // Close the three digit chains into the masonry, retaining their spread.
    const inward=vector(grip.normals[i]).negate(),up=vector(grip.up);
    for(let j=0;j<fingers.length;j++){
      const tip=fingers[j],knuckle=tip.parent;
      segment(knuckle.parent,knuckle,inward.clone().addScaledVector(up,(1-j)*.48),weight*.55);
      segment(knuckle,tip,inward.clone().addScaledVector(up,-.65),weight*.72);
    }
  }

  function pose(titan,time,guide){
    const {attack}=titan;
    const release=attack?1:titan.releasing?1-smooth(0,titan.releasing.duration??.42,time-titan.releasing.at):0;
    const active=attack??(release>0?titan.releasing.attack:null);
    const age=active?time-active.start:0;
    const breath=active?.spec.kind==="breath";
    const breathReach=breath?smooth(active.spec.wind*.20,active.spec.wind*.95,age)*release:0;
    const attackPose=active?smooth(0,Math.min(.54,active.spec.wind),age)*release:0;
    const guard=titanGuardPose(titan,time);
    const walk=smooth(.04,.72,titan.walk);
    const stepping=Math.max(walk,smooth(.14,1.45,Math.abs(titan.turnRate))*.58,Math.sin(Math.PI*titan.stepPhase)*.54);
    const impactAge=time-(titan.impactAt??-Infinity);
    const impact=smooth(0,.10,impactAge)*(1-smooth(.13,.65,impactAge));
    const poseWeight=guide.motion?.weight??0;
    const nativeMotion=1-.82*Math.max(stepping,attackPose,guard,impact,poseWeight);
    sampleMotion(time);
    for(const {bone,p,q,s,animatedP,animatedQ,animatedS} of neutral){
      bone.position.copy(animatedP).lerp(p,1-nativeMotion);
      bone.quaternion.copy(animatedQ).slerp(q,1-nativeMotion);
      bone.scale.copy(animatedS).lerp(s,1-nativeMotion);
    }
    const byPart=new Map(guide.list.map(entry=>[entry.part,entry]));
    const body=byPart.get("body");
    transformPart(actor,body.p,body.b);
    actor.quaternion.multiply(turnaround);
    if(breath)actor.rotateX(.116*breathReach);
    actor.updateWorldMatrix(true,false);
    // Lift the chest from the spine so the planted legs and tail keep their pose.
    const standing=titan.dead<0&&!transforming(titan)?
      1-Math.max(stepping,release,guard,impact):0;
    if(standing>0){
      const torso=wp(chest).sub(wp(hips));
      const pitch=Math.atan2(torso.dot(vector(body.b.forward)),torso.dot(vector(body.b.up)));
      const lift=.22*smooth(.42,.86,pitch)*standing;
      const right=vector(body.b.right).normalize();
      turn(belly,torso,torso.clone().applyAxisAngle(right,lift),1);
      // Keep the gaze level as the upper spine straightens.
      const gaze=wp(head).sub(wp(neck));
      turn(neck,gaze,gaze.clone().applyAxisAngle(right,-lift*.65),1);
    }
    const ankles=limbs.map((limb,i)=>{
      const foot=byPart.get("foot"+limb.id);
      const goal=vector(foot.p).addScaledVector(vector(foot.b.up),limb.ankleHeight-guideAnkles[i]);
      return {goal,basis:foot.b};
    });
    if(stepping>.03||active?.spec.kind==="rush"||poseWeight>.03){
      const pelvisDrop=index=>{
        const limb=limbs[index],offset=wp(limb.thigh).sub(ankles[index].goal);
        const reach=limb.thighLength+limb.shinLength-1;
        const vertical=Math.sqrt(Math.max(0,reach*reach-offset.x*offset.x-offset.z*offset.z));
        return offset.y-vertical;
      };
      // Transfer weight gradually at both ends of the step. A long stride
      // must not pull the whole torso down to reach a trailing ankle.
      const transfer=1-smooth(0,.32,titan.stepPhase)+smooth(.68,1,titan.stepPhase);
      const drop=Math.max(pelvisDrop(1-titan.swingFoot),pelvisDrop(titan.swingFoot)*transfer);
      const pivot=active?.spec.kind==="tail"||active?.spec.kind==="dorsal";
      actor.position.y-=mix(clamp(drop*.4,0,4),clamp(drop,0,26),pivot?attackPose:0);
      actor.updateWorldMatrix(true,false);
    }
    poseHeight=actor.position.y;
    const legWeight=.86+.14*Math.max(smooth(0,.24,stepping),attackPose,guard);
    for(let i=0;i<limbs.length;i++){
      const limb=limbs[i],id=limb.id,{goal,basis}=ankles[i];
      plant(limb,goal,basis,legWeight);
      const arm=byPart.get("arm"+id),fore=byPart.get("fore"+id),hand=byPart.get("hand"+id);
      const armWeight=Math.max(poseWeight,.54*walk,guard,active?.spec.kind==="rush"?attackPose*.92:0);
      segment(limb.arm,limb.fore,vector(fore.p).sub(vector(arm.p)),armWeight);
      segment(limb.fore,limb.hand,vector(hand.p).sub(vector(fore.p)),armWeight);
      segment(limb.hand,limb.claw,vector(hand.b.forward),armWeight*.72);
    }
    if(guide.motion?.pull){
      const grip=towerGrip(attack,age,limbs.map(limb=>point(wp(limb.arm))));
      guide.motion.grip=grip;
      if(grip)limbs.forEach((limb,i)=>grasp(limb,i,grip));
    }
    const tailWeight=Math.max(guide.motion?.slam??0,.78*walk,active?.spec.kind==="tail"?attackPose:0,
      active?.spec.kind==="rush"?.92*attackPose:active?.spec.kind==="dorsal"?.47*attackPose:0);
    for(let i=0;i<tail.length-1;i++){
      segment(tail[i],tail[i+1],vector(guide.tail[i+1]).sub(vector(guide.tail[i])),tailWeight);
    }
    const fire=attack&&breath&&age>=active.spec.wind;
    let muzzlePose;
    if(breath){
      muzzlePose=poseBreath(active,age,release,breathReach,body.b.forward);
    }else{
      const weight=Math.max(poseWeight,.56*guard,impact*.48,attackPose*.64);
      const target=vector(guide.mouthForward).normalize();
      look(neck,axes.neck,target,weight*.34);
      look(head,axes.head,target,weight);
      const open=guide.motion?.open??0;
      look(jaw,axes.jaw,target.clone().setY(target.y-.06-open*.98),Math.max(open,guard*.45));
    }
    actor.updateMatrixWorld(true);
    const upperLip=mesh.getVertexPosition(upperLipVertex,new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
    const lowerLip=mesh.getVertexPosition(lowerLipVertex,new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
    const muzzle=lowerLip.lerp(upperLip,muzzlePose?.lipMix??.56);
    // The gameplay origin is just beyond the lips. The ray and its visual
    // use the same direction, including on sloped ground or while sweeping.
    if(fire)aim.copy(muzzlePose.direction);
    else aim.copy(axes.head).applyQuaternion(head.getWorldQuaternion(qa)).normalize();
    const mouth=point(muzzle.addScaledVector(aim,1.1)),mouthForward=point(aim);
    const tailPoints=tail.map(n=>point(wp(n)));
    const sphere=(p,r)=>({p:point(p),r});
    const link=(a,b,r,k=.5)=>sphere(wp(a).lerp(wp(b),k),r);
    const cores=[sphere(wp(hips),34),link(belly,chest,33),link(chest,neck,24),
      sphere(wp(head).lerp(upperLip,.30),16)];
    const armor=[...cores];
    for(const limb of limbs){
      armor.push(link(limb.thigh,limb.shin,20,.25),link(limb.thigh,limb.shin,18,.72),
        link(limb.shin,limb.foot,14,.48),sphere(wp(limb.foot),13),link(limb.arm,limb.fore,12),
        link(limb.fore,limb.hand,9),sphere(wp(limb.claw),8));
    }
    for(let i=0;i<tail.length-1;i++){
      const radius=[22,16,12,9,7,5][i];
      const center=link(tail[i],tail[i+1],radius);
      cores.push(center);
      armor.push(link(tail[i],tail[i+1],radius,.21),center,link(tail[i],tail[i+1],radius,.79));
    }
    const finTips=finVertices.map(index=>{
      mesh.getVertexPosition(index,sample).applyMatrix4(mesh.matrixWorld);
      return point(sample);
    });
    armor.push(sphere(upperLip,10));
    for(let i=3;i<finTips.length;i++)armor.push({p:finTips[i],r:7});
    const firingDorsal=attack?.spec.kind==="dorsal";
    const dorsalOrigins=firingDorsal?dorsalFan.map(({vertices,weights})=>{
      emitter.set(0,0,0);
      for(let i=0;i<vertices.length;i++){
        if(weights[i]>0)emitter.addScaledVector(mesh.getVertexPosition(vertices[i],sample),weights[i]);
      }
      return point(emitter.applyMatrix4(mesh.matrixWorld));
    }):null;
    const claws=limbs.map(limb=>point(wp(limb.claw)));
    return {...guide,mouth,mouthForward,claws,focus:cores[2].p,cores,colliders:armor,bodyColliders:armor,tail:tailPoints,
      finTips:firingDorsal?finTips:null,dorsalOrigins};
  }

  function update(sim){
    actor.visible=sim.titanVisible;
    if(!actor.visible)return;
    const titan=sim.titan,attack=titan.attack;
    actor.position.y=poseHeight-(titan.introDepth||0);
    rim(sim.tokyoActive);
    const charge=attack?.spec.kind==="dorsal"?dorsalCharge(sim.time-attack.start):titan.rig.charge??0;
    energy.value=Math.max(charge,.45*clamp((titan.flash-sim.time)*9,0,1));
    defeat.value=titan.dead<0?0:smooth(.30,2.9,sim.time-titan.dead);
    // Let the warm fin light die out before cold light travels from tail to neck.
    const form=titan.abyss;
    if(form.revival){
      const age=sim.time-form.start;
      revival.value.set(smooth(.10,.81,sim.time-form.revival.at)*(1-smooth(1.75,2.30,age)),smooth(-.13,.95,age));
    }else revival.value.set(0,0);
    abyssArmor.update(titan,sim.time,energy.value,defeat.value);
  }
  return {pose,update,footAnchors};
}
