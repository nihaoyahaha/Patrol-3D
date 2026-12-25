import * as THREE from "three";
import {createCombatStreaks} from "./combat-streaks.js";
import {eruptionAttack,rendAttack} from "./abyss.js";
import {clamp, mix, smooth, TAU} from "./math.js";

// A pointed hexagonal shard. Each face catches a different amount of blue light.
function shardGeometry(){
  const geometry=new THREE.BufferGeometry(),positions=[],colors=[];
  const tones=[0x1256ba,0x20dafe,0x207ace,0x093887,0x119ee4,0x73f6ff];
  const tip=new THREE.Color(0xe7ffff),root=new THREE.Color(0x051953);
  const ring=Array.from({length:6},(_,i)=>{
    const angle=i*TAU/6;
    return [Math.cos(angle),i%2?.53:.68,Math.sin(angle)];
  });
  for(let i=0;i<6;i++){
    const a=ring[i],b=ring[(i+1)%6];
    const face=new THREE.Color(tones[i]),edge=face.clone().lerp(tip,.33);
    positions.push(0,0,0,...a,...b,0,1,0,...b,...a);
    for(const c of [root,face,edge,tip,face,edge])colors.push(c.r,c.g,c.b);
  }
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  return geometry;
}

function createShards(scene){
  const mesh=new THREE.InstancedMesh(shardGeometry(),new THREE.MeshBasicMaterial({
    vertexColors:true,side:THREE.DoubleSide,fog:false,toneMapped:false
  }),96);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled=false;
  mesh.visible=false;
  scene.add(mesh);
  const pose=new THREE.Object3D();
  function shard(origin,angle,distance,lift,width,length,tilt,spin){
    if(width<.02||length<.02)return;
    pose.position.set(origin[0]+distance*Math.sin(angle),origin[1]+lift,-origin[2]+distance*Math.cos(angle));
    pose.rotation.set(tilt,angle,spin,"YXZ");
    pose.scale.set(width,length,width*.84);
    pose.updateMatrix();
    mesh.setMatrixAt(mesh.count++,pose.matrix);
  }
  const up=new THREE.Vector3(0,1,0),axis=new THREE.Vector3();
  function volley(rays){
    for(const {direction:[x,y,z],end,age,index} of rays){
      const length=48+6*(index%3);
      const scale=smooth(0,.045,age);
      axis.set(x,y,-z);
      pose.quaternion.setFromUnitVectors(up,axis);
      pose.rotateY(index*2.4+age*6);
      for(let i=0;i<3;i++){
        const size=scale*(i===0?1:i===1?.46:.29);
        pose.position.set(end[0],end[1],-end[2]).addScaledVector(axis,-length*size-i*27);
        if(i)pose.translateX(i===1?12:-11);
        pose.scale.set(9*size,length*size,8*size);
        pose.updateMatrix();
        mesh.setMatrixAt(mesh.count++,pose.matrix);
      }
    }
  }
  function rise(origin,age){
    for(let i=0;i<84;i++){
      const seed=(i*.618034)%1;
      const progress=clamp((age-1.32*seed)/(1.22-.34*(i%4)/3),0,1);
      const strength=smooth(0,.16,progress)*(1-smooth(.63,1,progress));
      const angle=i*2.4+progress*2.8;
      const radius=46+(i%7)*6+29*Math.cos(progress*4.9);
      const length=(5+i%5*3)*strength;
      shard(origin,angle,radius,progress*(141+12*(i%8)),length*.15,length,-.32,-.78);
    }
  }
  function eruption(attack,phase,view){
    const {target,radius,height}=attack;
    if(phase<0){
      // Tall, thin glints trace the danger cylinder even above the skyline.
      const charge=smooth(-attack.spec.wind,-.1,phase);
      for(let i=0;i<24;i++){
        const progress=(i*.381966+phase*1.25+4)%1;
        const length=(.035+.13*charge)*height*Math.sin(Math.PI*progress);
        shard(target,i*TAU/24,radius,progress*(height-length),.91+charge,length,0,0);
      }
      return;
    }
    for(let i=0;i<25;i++){
      const ring=i===0?0:i<=8?.42:.78;
      const growth=smooth(0,.115,phase-ring*.09)*(1-smooth(eruptionAttack.hazard+i%4*.045,attack.spec.strike,phase));
      // Lower the front row so a guarding player stays readable inside the burst.
      const nearCamera=Math.sin(i*2.4)*view.forward[0]-Math.cos(i*2.4)*view.forward[2]<0;
      const front=attack.ground&&i>0&&nearCamera;
      const length=height*growth*(1-ring*(.36+i%3*.14))*(front ? .4 : 1);
      const width=radius*growth*(i===0 ? .19 : i<=8 ? .14 : .095);
      const tilt=Math.atan2(radius*ring*.25,height);
      shard(target,i*2.4,ring*radius,-6,width,length+6,tilt,0);
    }
    for(let i=0;i<54;i++){
      const progress=clamp(phase/(.58+.08*(i%7)),0,1);
      const length=(4+i%9)*Math.sin(progress*Math.PI);
      const lift=4*progress*(1-progress)*Math.min(201,height)*(.32+i%6*.143);
      shard(target,i*2.4,radius*(.38+progress*(.49+.09*(i%6))),lift,length*.17,length,progress*3.5,i);
    }
  }
  return {rise,eruption,volley,begin(){
    mesh.visible=false;
    mesh.count=0;
  },commit(){
    if(mesh.count){
      mesh.visible=true;
      mesh.instanceMatrix.needsUpdate=true;
    }
  }};
}

function createWave(scene){
  const uniforms={opacity:{value:0},charge:{value:0},locked:{value:0},warning:{value:0}};
  const material=new THREE.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,
    vertexShader:`
      varying vec2 localPoint;
      void main(){
        localPoint=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 localPoint;
      uniform float opacity,charge,locked,warning;
      void main(){
        float radius=length(localPoint);
        float angle=atan(localPoint.y,localPoint.x);
        float edge=max(.015,fwidth(radius));
        float rim=1.-smoothstep(edge,edge*2.,abs(radius-1.));
        float halo=exp(-13.*abs(radius-.98));
        float front=exp(-55.*abs(radius-mix(.72,1.-charge*.92,warning)));
        float teeth=smoothstep(.78,.99,cos(24.*angle))*smoothstep(.8,.95,radius)*(1.-smoothstep(.95,1.,radius));
        float fill=(.11+.13*charge)*(1.-smoothstep(.94,1.,radius));
        vec3 hue=mix(vec3(.016,.53,1.2),vec3(1.8,.48,.027),locked);
        vec3 glow=hue*(halo*.65+front*.9+warning*(teeth+fill));
        glow+=mix(vec3(.47,.92,1.),vec3(1.,.94,.47),locked)*rim;
        gl_FragColor=vec4(glow,opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(2.44,2.44),material);
  mesh.rotation.x=-Math.PI/2;
  mesh.renderOrder=6;
  mesh.visible=false;
  scene.add(mesh);
  return {hide(){mesh.visible=false;},show(origin,radius,opacity,charge=null,locked=false){
    mesh.visible=true;
    mesh.position.set(origin[0],origin[1]+2,-origin[2]);
    mesh.scale.setScalar(radius);
    uniforms.opacity.value=opacity;
    uniforms.charge.value=charge??0;
    uniforms.warning.value=charge===null?0:1;
    uniforms.locked.value=locked?1:0;
  }};
}

// One ribbon per swipe, sampled from the animated claw rather than the torso.
function createClawTrail(scene,index){
  const limit=24,trail=[];
  const geometry=new THREE.BufferGeometry();
  const position=new THREE.BufferAttribute(new Float32Array(limit*6),3).setUsage(THREE.DynamicDrawUsage);
  const uv=new THREE.BufferAttribute(new Float32Array(limit*4),2).setUsage(THREE.DynamicDrawUsage);
  const faces=[];
  for(let i=2;i<limit*2;i+=2)faces.push(i-2,i-1,i,i-1,i+1,i);
  geometry.setAttribute("position",position);
  geometry.setAttribute("uv",uv);
  geometry.setIndex(faces);
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,
    vertexShader:`
      varying vec2 trail;
      void main(){
        trail=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 trail;
      void main(){
        float offset=abs(trail.y-round(trail.y));
        float core=1.-smoothstep(.02,.115,offset);
        float halo=exp(-5.3*offset);
        vec3 glow=vec3(.02,.54,1.45)*halo+vec3(.7,1.2,1.65)*core;
        gl_FragColor=vec4(glow,trail.x);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh=new THREE.Mesh(geometry,material);
  mesh.renderOrder=10;
  mesh.frustumCulled=false;
  mesh.visible=false;
  scene.add(mesh);
  let prior=null;
  return function update(titan,attack,phase){
    mesh.visible=false;
    if(prior!==attack){
      trail.length=0;
      prior=attack;
    }
    if(!attack||!titan.rig.claws)return;
    const age=phase-index*rendAttack.second;
    const side=index===0?attack.side:-attack.side;
    if(age<-.25||age>.55)return;
    const last=trail.at(-1);
    if(age<=.24&&(!last||age-last.age>=.009)){
      const [x,y,z]=titan.rig.claws[side===1?1:0];
      trail.push({x,y,z,age});
    }
    while(trail.length>limit||trail.length&&age-trail[0].age>.34)trail.shift();
    if(trail.length<2)return;
    for(let i=0;i<trail.length;i++){
      const point=trail[i];
      const strength=(1-smooth(.04,.34,age-point.age))*smooth(-.25,-.12,point.age);
      const width=(index===0?16:20)*Math.sqrt(strength);
      const dx=width*Math.sin(titan.yaw)*.52,dz=width*Math.cos(titan.yaw)*.52;
      position.setXYZ(i*2,point.x-dx,point.y-width,-point.z+dz);
      position.setXYZ(i*2+1,point.x+dx,point.y+width,-point.z-dz);
      uv.setXY(i*2,strength,-1.49);
      uv.setXY(i*2+1,strength,1.49);
    }
    geometry.setDrawRange(0,(trail.length-1)*6);
    position.needsUpdate=uv.needsUpdate=true;
    mesh.visible=true;
  };
}

export function createAbyssEffects(scene){
  const shards=createShards(scene),wave=createWave(scene);
  const streaks=createCombatStreaks(scene);
  const trails=[createClawTrail(scene,0),createClawTrail(scene,1)];
  function update(sim){
    const {titan}=sim;
    streaks(sim);
    const live=sim.titanVisible&&titan.dead<0&&titan.abyss?.start!=null;
    const attack=live?titan.attack:null;
    const phase=attack?sim.phaseOf(attack):0;
    for(const trail of trails)trail(titan,attack?.spec.kind==="rend"?attack:null,phase);
    wave.hide();
    shards.begin();
    if(!live)return;
    if(!titan.abyss.active){
      const age=sim.time-titan.abyss.start;
      shards.rise(titan.base,age);
      const progress=age<1.6?age/1.6:age-1.6;
      wave.show(titan.base,mix(31,210,progress),1-smooth(.4,1,progress));
    }else if(attack?.spec.ice){
      shards.volley(sim.dorsalRays);
    }else if(attack?.spec.kind==="eruption"&&attack.target){
      if(phase<0){
        const charge=smooth(-attack.spec.wind,0,phase);
        wave.show(attack.target,attack.radius,.64+charge*.36,charge,phase>=-eruptionAttack.lock);
      }else{
        const fade=smooth(eruptionAttack.hazard,attack.spec.strike,phase);
        wave.show(attack.target,attack.radius*(1+fade*.53),1-fade);
      }
      shards.eruption(attack,phase,sim.view);
    }
    shards.commit();
  }
  return {update};
}

