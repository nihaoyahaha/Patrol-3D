import {rageGlow} from "./titan-rage.js";
import * as THREE from "three";
import {transformPart} from "./models.js";
import {clamp,smooth} from "./math.js";
import {MODEL_SCALE,MODEL_DEPTH_OFFSET,importedBind,importedWeights} from "./kaiju-profile.js";
import {addActorRim} from "./tokyo-night-look.js";

export function importedKaijuController(scene,source){
  source.updateMatrixWorld(true);
  const nodes=[];
  source.traverse(object=>{if(object.isMesh)nodes.push(object);});
  if(nodes.length!==1||nodes[0].isSkinnedMesh||Array.isArray(nodes[0].material)){
    throw new Error("自定义巨兽模型与当前绑定不匹配");
  }
  const node=nodes[0],geometry=node.geometry.clone();
  geometry.applyMatrix4(node.matrixWorld);
  geometry.rotateY(Math.PI);
  geometry.computeBoundingBox();
  geometry.translate(0,-geometry.boundingBox.min.y,MODEL_DEPTH_OFFSET);
  geometry.scale(MODEL_SCALE,MODEL_SCALE,MODEL_SCALE);
  const positions=geometry.attributes.position;
  const indices=new Uint16Array(positions.count*4),weights=new Float32Array(positions.count*4);
  const chargeOrder=new Float32Array(positions.count);
  const names=new Map(importedBind.map(({part},i)=>[part,i]));
  for(let i=0;i<positions.count;i++){
    const q=[positions.getX(i),positions.getY(i),-positions.getZ(i)];
    const influence=importedWeights(q),total=influence.reduce((sum,o)=>sum+o[1],0);
    influence.forEach(([name,value],j)=>{indices[i*4+j]=names.get(name);weights[i*4+j]=value/total;});
    chargeOrder[i]=clamp((q[2]+213)/279,0,1);
  }
  geometry.setAttribute("skinIndex",new THREE.BufferAttribute(indices,4));
  geometry.setAttribute("skinWeight",new THREE.BufferAttribute(weights,4));
  geometry.setAttribute("chargeOrder",new THREE.BufferAttribute(chargeOrder,1));
  const material=node.material.clone();
  const charge={value:0},night={value:0},defeat={value:0},overload={value:0},rage={value:0};
  material.onBeforeCompile=shader=>{
    shader.uniforms.dorsalCharge=charge;
    shader.uniforms.nightDorsal=night;
    shader.uniforms.dorsalFade=defeat;
    shader.uniforms.dorsalOverload=overload;
    shader.uniforms.dorsalRage=rage;
    shader.vertexShader="attribute float chargeOrder; varying float vChargeOrder;\n"+shader.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nvChargeOrder=chargeOrder;");
    shader.fragmentShader="uniform float dorsalCharge,nightDorsal,dorsalFade,dorsalOverload,dorsalRage; varying float vChargeOrder;\n"+shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      float pink=smoothstep(.027,.135,diffuseColor.r-diffuseColor.g)
        *smoothstep(.0,.036,diffuseColor.b-diffuseColor.g*.70);
      float dim=smoothstep(vChargeOrder*.63,vChargeOrder*.63+.32,dorsalFade)*pink;
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.29,.57,.50),dim*.81);`).replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      float sweep=smoothstep(vChargeOrder*.73,vChargeOrder*.73+.20,dorsalCharge);
      vec3 dorsalHue=mix(mix(vec3(2.9,.31,1.27),vec3(1.64,.42,3.25),dorsalOverload),vec3(3.8,.31,.035),dorsalRage);
       totalEmissiveRadiance+=vec3(.55,.055,.008)*dorsalRage*(1.-dorsalFade);
      totalEmissiveRadiance+=pink*(1.-dim)*(sweep*(1.+nightDorsal*.44)+nightDorsal*.21)*dorsalHue;`);
  };
  material.customProgramCacheKey=()=>"patrol-imported-kaiju";
  const rim=addActorRim([material],.47);
  const actor=new THREE.SkinnedMesh(geometry,material);
  actor.name="Imported Titan";actor.frustumCulled=false;actor.castShadow=true;actor.receiveShadow=true;
  const bones=importedBind.map(({part})=>{const b=new THREE.Bone();b.name=part;return b;});
  const parentOf={chest:"body",neck:"chest",head:"neck",jaw:"head",tail0:"body"};
  for(const side of ["L","R"]){
    for(const [child,parent] of [["thigh","body"],["shin","thigh"],["foot","shin"],["arm","chest"],["fore","arm"],["hand","fore"]]){
      parentOf[child+side]=["body","chest"].includes(parent)?parent:parent+side;
    }
  }
  for(let i=1;i<6;i++)parentOf["tail"+i]="tail"+(i-1);
  const parents=bones.map(b=>names.get(parentOf[b.name]));
  const world=bones.map(()=>new THREE.Matrix4()),stamp=new THREE.Object3D();
  bones.forEach((b,i)=>{(bones[parents[i]]||actor).add(b);b.matrixAutoUpdate=false;});
  function articulate(list){
    for(const pose of list){
      const i=names.get(pose.part);
      if(i===undefined)continue;
      transformPart(stamp,pose.p,pose.b);stamp.updateMatrix();world[i].copy(stamp.matrix);
    }
    bones.forEach((b,i)=>{
      if(parents[i]===undefined)b.matrix.copy(world[i]);
      else b.matrix.copy(world[parents[i]]).invert().multiply(world[i]);
      b.matrixWorldNeedsUpdate=true;
    });
  }
  articulate(importedBind);
  const skeleton=new THREE.Skeleton(bones);
  actor.updateMatrixWorld(true);actor.bind(skeleton);
  scene.add(actor);
  function update(sim){
    actor.visible=sim.titanVisible;
    if(!actor.visible)return;
    night.value=sim.tokyoActive?1:0;
    rim(sim.tokyoActive);
    actor.position.y=-(sim.titan.introDepth||0);
    articulate(sim.titan.rig.list);
    rage.value=rageGlow(sim.titan.rage,sim.titan.attack,sim.phaseOf(sim.titan.attack),sim.time,sim.groundCombat);
    charge.value=Math.max(sim.titan.rig.charge||0,rage.value*.82);
    overload.value=sim.titan.rig.dorsal||0;
    defeat.value=sim.titan.dead<0?0:smooth(.41,3.42,sim.time-sim.titan.dead);
    const flash=clamp((sim.titan.flash-sim.time)*10,0,1);
    material.emissive.setHex(0xffb67d);material.emissiveIntensity=flash*.075;
  }
  return {update};
}
