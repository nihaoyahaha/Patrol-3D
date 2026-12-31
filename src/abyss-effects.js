import * as THREE from "three";
import {createCombatStreaks} from "./combat-streaks.js";
import {createEruption} from "./abyss-eruption.js";
import {eruptionAttack,rendAttack} from "./abyss.js";
import {add, clamp, local, mix, smooth, TAU} from "./math.js";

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
  }),128); // Awakening, attack warnings, frozen targets and shatter bursts.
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
  function frost(mouth,phase,beam){
    if(phase<0){
      const power=smooth(-1.5,-.35,phase);
      for(let i=0;i<32;i++){
        const k=(i*.618+phase*1.45+4)%1,a=i*2.4+k*1.7;
        const radius=(1-k)*(37+i%6*6),lift=radius*Math.sin(i*2.17);
        const size=power*Math.sin(k*Math.PI);
        shard(mouth,a,radius,lift,size*1.8,size*10,-Math.PI/2-Math.atan2(lift,radius),0);
      }
      return;
    }
    if(!beam?.frost)return;
    const {from,end,r}=beam;
    axis.set(end[0]-from[0],end[1]-from[1],from[2]-end[2]);
    const length=Math.min(620,axis.length());
    if(length<6)return;
    axis.normalize();
    for(let i=0;i<26;i++){
      const k=(phase*520/length+i*.618)%1;
      const size=Math.sin(k*Math.PI)*(.55+.15*(i%5));
      pose.position.set(from[0],from[1],-from[2]).addScaledVector(axis,k*length);
      pose.quaternion.setFromUnitVectors(up,axis);
      pose.rotateY(i*2.4+phase*4);
      pose.translateX(r*(.72+.23*(i%4)));
      pose.scale.set(size*1.6,size*11,size*1.8);
      pose.updateMatrix();
      mesh.setMatrixAt(mesh.count++,pose.matrix);
    }
  }
  function frozen(sim,exterior){
    const {ground,at,until}=sim.freeze;
    const age=sim.time-at,thaw=smooth(0,.17,sim.time-until+.17);
    if(!ground){
      if(!exterior)return;
      const axes=sim.jetAxes();
      for(const side of [-1,1])for(let i=0;i<9;i++){
        const k=i/8,scale=smooth(0,.18,age-k*.13)*(1-thaw);
        const p=add(sim.flight.p,local([side*(3+k*6.5),.08,1.6-k*4.6],axes));
        axis.set(-axes.forward[0],-axes.forward[1],axes.forward[2]);
        pose.position.set(p[0],p[1],-p[2]);
        pose.quaternion.setFromUnitVectors(up,axis);
        pose.scale.set(.61,3.7+(i%3)*.41,.62).multiplyScalar(scale);
        pose.updateMatrix();
        mesh.setMatrixAt(mesh.count++,pose.matrix);
      }
      return;
    }
    // Leave the front of the ice open so the held pose stays legible.
    const [x,,z]=sim.giant.p,look=sim.view.forward;
    const p=sim.giant.air?[x,sim.giantGround(x,z),z]:sim.giant.p;
    for(let i=0;i<23;i++){
      const a=i*2.4,near=Math.sin(a)*look[0]-Math.cos(a)*look[2]<0;
      const growth=smooth(0,.24,age-(i%5)*.031)*(1-thaw);
      const height=(near?13:36)+(i%4)*(near?5:8);
      shard(p,a,18+i%3*5+thaw*13,-2,6.8*growth,height*growth,.12+(i%3)*.075+thaw*.5,0);
    }
  }
  function shatter(origin,age){
    if(age>=.78)return;
    // Keep the burst at the impact point as the giant flies away.
    for(let i=0;i<42;i++){
      const life=.42+.06*(i%7),k=age/life;
      if(k>=1)continue;
      const a=i*2.4,radius=12+(68+17*(i%8))*age;
      const lift=-46+(i*37%94)+age*(42+i%6*19-148*age);
      const size=(1-smooth(.48,1,k))*(.72+.14*(i%5));
      shard(origin,a,radius,lift,3.6*size,(8+i%11)*size,
        .42+age*(5+i%7),i+age*(i%2?8:-9));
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
  function warning(attack,phase){
    const {target,radius,height}=attack;
    // Tall, thin glints trace the danger cylinder even above the skyline.
    const charge=smooth(-attack.spec.wind,-.1,phase);
    for(let i=0;i<24;i++){
      const progress=(i*.381966+phase*1.25+4)%1;
      const length=(.035+.13*charge)*height*Math.sin(Math.PI*progress);
      shard(target,i*TAU/24,radius,progress*(height-length),.91+charge,length,0,0);
    }
  }
  return {rise,warning,volley,frost,frozen,shatter,begin(){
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
  const uniforms={opacity:{value:0},charge:{value:0},locked:{value:0},breaker:{value:0},warning:{value:0},impact:{value:-1}};
  const material=new THREE.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,
    vertexShader:`
      uniform float impact;
      varying vec2 localPoint;
      void main(){
        localPoint=position.xy*(impact>=0.?1.65:1.);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(localPoint,0.,1.);
      }`,
    fragmentShader:`
      varying vec2 localPoint;
      uniform float opacity,charge,locked,breaker,warning,impact;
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
        if(impact>=0.){
          // The bright boundary stays at the hit radius while a much softer
          // shock front sweeps out across the street and lights the cracks.
          float blast=1.-smoothstep(0.,.42,impact);
          float travel=1.-pow(max(0.,1.-impact*2.65),2.);
          float grain=sin(angle*19.+radius*2.)*.024+sin(angle*41.-radius*5.)*.018;
          float wave=abs(radius+grain-1.85*travel);
          float fork=angle*2.86479+.26*abs(fract(radius*4.+sin(angle*9.))-.5);
          float fissure=abs(fract(fork+.17*sin(fork*2.094))-.5);
          float cut=1.-smoothstep(.0,.065,fissure);
          float reach=1.-smoothstep(1.1,1.82,radius+.22*sin(angle*13.));
          glow+=vec3(.035,.62,1.76)*reach*(.63*cut+.12)*smoothstep(0.,.1,impact);
          glow+=vec3(.16,1.26,2.7)*blast*(exp(-19.*wave)+.3*exp(-4.*wave));
          glow+=vec3(.7,2.1,3.5)*exp(-impact*13.)*(1.-smoothstep(.42,1.35,radius));
        }
        if(breaker>.5){
          vec3 tint=mix(vec3(1.,.35,.035),vec3(1.,.033,.009),locked);
          glow=tint*max(glow.r,max(glow.g,glow.b))+vec3(.68,.33,.17)*rim;
        }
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
  return {hide(){mesh.visible=false;},show(origin,radius,opacity,charge=null,locked=false,impact=-1,breaker=false){
    mesh.visible=true;
    mesh.position.set(origin[0],origin[1]+2,-origin[2]);
    mesh.scale.setScalar(radius);
    uniforms.opacity.value=opacity;
    uniforms.charge.value=charge??0;
    uniforms.warning.value=charge===null?0:1;
    uniforms.locked.value=locked?1:0;
    uniforms.impact.value=impact;
    uniforms.breaker.value=breaker?1:0;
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
  const eruption=createEruption(scene);
  const streaks=createCombatStreaks(scene);
  const trails=[createClawTrail(scene,0),createClawTrail(scene,1)];
  function update(sim,exterior){
    const {titan}=sim;
    streaks(sim);
    const breaking=titan.attack?.spec.kind==="breaker";
    const live=sim.titanVisible&&titan.dead<0&&(titan.abyss?.start!=null||breaking);
    const attack=live?titan.attack:null;
    const phase=attack?sim.phaseOf(attack):0;
    const slam=attack?.spec.kind==="eruption"&&attack.target?attack:null;
    eruption(slam,phase,slam?sim.view:null);
    for(const trail of trails)trail(titan,attack?.spec.kind==="rend"?attack:null,phase);
    wave.hide();
    shards.begin();
    if(!live)return;
    if(breaking){
      const charge=phase<0?smooth(-attack.spec.wind,0,phase):null;
      const opacity=phase<0?.84+charge*.16:1-smooth(attack.spec.hazard,.55,phase);
      wave.show(attack.target,attack.spec.radius,opacity,charge,attack.locked,phase,true);
    }else if(!titan.abyss.active&&sim.time>=titan.abyss.start){
      const age=sim.time-titan.abyss.start;
      shards.rise(titan.base,age);
      const progress=age<1.6?age/1.6:age-1.6;
      wave.show(titan.base,mix(31,210,progress),1-smooth(.4,1,progress));
    }else if(attack?.spec.frost){
      shards.frost(titan.rig.mouth,phase,sim.breathBeam);
    }else if(attack?.spec.ice){
      shards.volley(sim.dorsalRays);
    }else if(slam){
      if(phase<0){
        const charge=smooth(-attack.spec.wind,0,phase);
        wave.show(attack.target,attack.radius,.64+charge*.36,charge,phase>=-eruptionAttack.lock);
        shards.warning(attack,phase);
      }else{
        const fade=smooth(eruptionAttack.hazard,attack.spec.strike,phase);
        wave.show(attack.target,attack.radius,1-fade,null,false,phase);
      }
    }
    if(sim.freeze)shards.frozen(sim,exterior);
    for(const ring of sim.heatRings)if(ring.iceBreak)shards.shatter(ring.p,sim.time-ring.t);
    shards.commit();
  }
  return {update};
}
