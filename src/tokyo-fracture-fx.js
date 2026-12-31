import * as THREE from "three";
import {TOKYO,TOKYO_COLLAPSE_TIME,TOKYO_STRUCTURE_COUNT,cityRandom} from "./tokyo-layout.js";
import {facadeImpact,isCityBuilding} from "./tokyo-fracture.js";

// GPU timelines keep both the break-up and the bounce in sync with simulation
// time, even if the player pauses to inspect the street. No per-frame transforms.
const common=`
  uniform float clock;
  attribute vec4 origin,velocity,shape;
  varying vec3 local;
  varying vec3 tint;
  varying float kind;
  void main(){
    float age=clock-origin.w,life=velocity.w;
    if(age<0.||age>=life){gl_Position=vec4(2.,2.,2.,1.);return;}
    float t=age/life,seed=shape.w;
    kind=shape.z;
    local=position*2.;`;

const shardsVertex=common+`
    float ground=${TOKYO.grade.toFixed(1)}+.13*shape.y;
    float h=max(0.,origin.y-ground),g=104.;
    float hit=(velocity.y+sqrt(velocity.y*velocity.y+2.*g*h))/g;
    float afterHit=max(0.,age-hit),rise=h+age*(velocity.y-.5*g*age);
    if(age>hit)rise=afterHit*(.24*(g*hit-velocity.y)-.5*g*afterHit);
    vec3 center=vec3(origin.x,ground+max(0.,rise),origin.z);
    center.xz+=velocity.xz*(min(hit,age)+.29*afterHit);
    float spin=min(hit,age)+min(.48,afterHit)*.46;
    float a=seed+spin*(4.+seed),b=1.9*seed+spin*(4.1+1.6*seed);
    mat3 turn=mat3(cos(a),0.,sin(a),0.,1.,0.,-sin(a),0.,cos(a))
             *mat3(1.,0.,0.,0.,cos(b),sin(b),0.,-sin(b),cos(b));
    vec3 p=position;
    if(kind<.5)p.x=p.x*(.55-position.y)+.23*position.y;
    p*=vec3(shape.xy,shape.x*(kind<.5?.038:.092));
    p*=1.-smoothstep(.78,1.,t);
    vec4 eye=modelViewMatrix*vec4(center,1.);
    vec3 n=turn*normal;
    vec3 view=normalize(cameraPosition-(modelMatrix*vec4(center,1.)).xyz);
    float sky=abs(dot(n,normalize(vec3(.33,.85,.42))));
    float glint=pow(abs(dot(n,normalize(view+vec3(.35,.8,.43)))),20.);
    if(kind<.5){
      tint=vec3(.07,.18,.25)*(.4+sky)+vec3(1.8,3.3,4.4)*glint;
    }else{
      tint=mix(vec3(.067,.075,.084),vec3(.17,.14,.12),step(1.5,kind))*(.23+.76*sky);
      tint+=vec3(.49,.25,.08)*glint;
    }
    tint+=vec3(.58,.15,.04)*(1.-smoothstep(.03,.31,age));
    gl_Position=projectionMatrix*(eye+modelViewMatrix*vec4(turn*p,0.));
  }`;
const shardsFragment=`
  varying vec3 local;
  varying vec3 tint;
  varying float kind;
  void main(){
    if(kind>.5&&kind<1.5&&max(abs(local.x),abs(local.y))<.84&&abs(local.x)>.055)discard;
    float edge=smoothstep(.86,.98,max(abs(local.x),abs(local.y)));
    gl_FragColor=vec4(tint+edge*vec3(.083,.10,.12)*(kind<.5?1.:.31),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const dustVertex=common+`
    vec3 center=origin.xyz+velocity.xyz*age*(1.-.46*t);
    vec4 eye=modelViewMatrix*vec4(center,1.);
    float distanceToEye=length(eye.xyz);
    float fade=smoothstep(12.,55.,distanceToEye)*(1.-smoothstep(1000.,1450.,distanceToEye));
    bool flash=kind<0.;
    kind*=fade*smoothstep(0.,flash?.035:.09,t)*(1.-smoothstep(.26,1.,t));
    local.z=seed+1.9*t;
    tint=flash?mix(vec3(4.5,1.86,.44),vec3(.58,.075,.011),smoothstep(.07,.67,t)):
      mix(vec3(.71,.32,.135),vec3(.148,.135,.146),smoothstep(.03,.71,t));
    eye.xy+=position.xy*shape.xy*(.45+1.13*t);
    gl_Position=projectionMatrix*eye;
  }`;
const dustFragment=`
  varying vec3 local;
  varying vec3 tint;
  varying float kind;
  void main(){
    vec2 q=local.xy;
    float a=sin(q.x*7.+local.z)*cos(q.y*6.-local.z);
    float b=cos(q.x*13.+q.y*9.-local.z)*sin(q.y*12.+local.z);
    float cloud=1.-smoothstep(.16,.97,length(q)+a*.114+b*.061);
    float alpha=abs(kind)*cloud*(.79+.17*a+.19*b)*(1.-smoothstep(.73,1.,max(abs(q.x),abs(q.y))));
    vec3 color=tint*(.82+.22*a-.39*q.y);
    if(kind<0.)color*=.32+1.42*cloud+.28*b;
    gl_FragColor=vec4(color,clamp(alpha,0.,1.));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function particleBank(root,capacity,dust){
  const base=dust?new THREE.PlaneGeometry():new THREE.BoxGeometry();
  const geometry=new THREE.InstancedBufferGeometry();
  geometry.setIndex(base.index);
  geometry.setAttribute("position",base.attributes.position);
  if(!dust)geometry.setAttribute("normal",base.attributes.normal);
  const data=new THREE.InstancedInterleavedBuffer(new Float32Array(capacity*12),12).setUsage(THREE.DynamicDrawUsage);
  for(const [i,name] of ["origin","velocity","shape"].entries()){
    geometry.setAttribute(name,new THREE.InterleavedBufferAttribute(data,4,i*4));
  }
  const {origin,velocity,shape}=geometry.attributes;
  const material=new THREE.ShaderMaterial({
    uniforms:{clock:{value:0}},transparent:dust,depthWrite:!dust,
    vertexShader:dust?dustVertex:shardsVertex,fragmentShader:dust?dustFragment:shardsFragment
  });
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name=dust?"Tokyo collapse dust front":"Tokyo glass and facade fragments";
  mesh.frustumCulled=false;mesh.visible=false;geometry.instanceCount=0;
  if(dust)mesh.renderOrder=12.75;
  root.add(mesh);
  let next=0,until=-Infinity,dirty=false;
  function push(x,y,z,start,vx,vy,vz,life,w,h,kind,seed){
    origin.setXYZW(next,x,y,-z,start);
    velocity.setXYZW(next,vx,vy,-vz,life);
    shape.setXYZW(next,w,h,kind,seed);
    next=(next+1)%capacity;
    geometry.instanceCount=Math.min(capacity,geometry.instanceCount+1);
    dirty=true;until=Math.max(until,start+life);
  }
  function clear(){
    until=-Infinity;next=geometry.instanceCount=0;
    dirty=false;mesh.visible=false;
  }
  function update(time){
    if(time>=until){if(mesh.visible)clear();return;}
    if(dirty){data.needsUpdate=true;dirty=false;}
    mesh.visible=true;material.uniforms.clock.value=time;
  }
  return {push,update,clear};
}

export function createTokyoFractureFx(root){
  const shards=particleBank(root,640,false),dust=particleBank(root,192,true);
  const lastHit=new Float64Array(TOKYO_STRUCTURE_COUNT);
  const random=cityRandom(183691),grade=TOKYO.grade;
  let generation=-1,revision=-1,pressure=0,lastTime=0,glassIndex=0;
  function piece(x,y,z,nx,nz,start,kind){
    const glass=kind===0,speed=glass?16+random()*43:8+random()*20;
    const lateral=(random()-.5)*speed*1.53,up=(random()-.21)*(glass?31:15);
    const width=glass?.55+random()*1.9:2.7+random()*3.45;
    const landing=(up+Math.sqrt(up*up+208*Math.max(0,y-grade)))/104;
    shards.push(x,y,z,start,nx*speed-nz*lateral,up,nz*speed+nx*lateral,
      landing+.48+random()*.42,width,width*(.63+random()*.87),kind,random()*6.283);
  }
  function burst(state,density){
    const b=state.building,hit=facadeImpact(state),time=state.hitAt;
    const {x,y,z,nx,nz}=hit,r=Math.min(16,hit.radius*.8);
    const count=Math.ceil(30*density);
    for(let i=0;i<count;i++){
      const u=(random()-.5)*r*1.8;
      piece(x+nx-nz*u,Math.max(grade+1,y+(random()-.5)*r*1.43),z+nz+nx*u,
        nx,nz,time+random()*.115,i%9===0?1:i%7===0?2:0);
    }
    if(state.status!=="collapsed")return;
    const dx=state.fallX||0,dz=state.fallZ||0;
    // A negative opacity tags the very short, hot vent at the fracture.
    // Dust and flash share a buffer and draw call.
    for(let j=0;j<Math.ceil(6*density);j++){
      const offset=(random()-.5)*r*1.3,speed=20+random()*32;
      const size=r*(1.35+random()*1.3);
      dust.push(x+nx*4-nz*offset,y+(random()-.41)*r,z+nz*4+nx*offset,time+random()*.085,
        nx*speed,15+random()*21,nz*speed,.30+random()*.26,size*1.24,size,-.96,random()*6.283);
    }
    // Three ejection fronts follow descending floors, then a lower, broader
    // wave rolls out over the pavement as the remaining structure lands.
    for(let j=0;j<3;j++){
      const height=b.h*(.75-.27*j),shift=Math.min(15,height*.12);
      for(let i=0;i<Math.ceil(9*density);i++){
        const a=6.283*(i*.618+random()*.18+j*.41),ux=Math.cos(a),uz=Math.sin(a);
        const edge=.49/Math.max(Math.abs(ux),Math.abs(uz));
        piece(b.x+ux*b.w*edge+dx*shift,grade+height,b.z+uz*b.d*edge+dz*shift,
          ux+dx*.3,uz+dz*.3,time+.19+j*.247+random()*.1,i%4===1?2:i%3===0?1:0);
      }
    }
    // Dust squeezes out onto the pavement beneath the first collapsing floors.
    for(let i=0;i<Math.ceil(14*density);i++){
      const a=i*2.4,ux=Math.cos(a),uz=Math.sin(a),size=15+random()*18;
      const edge=.5/Math.max(Math.abs(ux),Math.abs(uz));
      dust.push(b.x+b.w*edge*ux,grade+size*.24,b.z+b.d*edge*uz,time+.10+random()*.27,
        ux*23+dx*13,8+random()*14,uz*23+dz*13,1.3,size*1.6,size,.68,random()*6.283);
    }
    const puffs=Math.ceil(21*density);
    for(let i=0;i<puffs;i++){
      const a=6.283*(i+random()*.69)/puffs,ux=Math.cos(a),uz=Math.sin(a);
      const front=ux*dx+uz*dz,speed=38+random()*24+front*15;
      const at=time+TOKYO_COLLAPSE_TIME*(.72-.098*front+random()*.14);
      const size=19+random()*16;
      dust.push(b.x+b.w*.48*ux,grade+size*.095,b.z+b.d*.48*uz,at,ux*speed,7+random()*9,uz*speed,
        1.12+random()*.72,size*1.48,size*.87,.60,random()*6.283);
    }
  }
  function update(damage,time,camera){
    if(damage.generation!==generation){
      generation=damage.generation;revision=-1;pressure=0;lastHit.fill(-Infinity);
      shards.clear();dust.clear();glassIndex=0;
    }
    pressure*=Math.exp(-Math.max(0,time-lastTime)*.8);
    lastTime=time;
    if(revision!==damage.revision){
      revision=damage.revision;
      // Silent low-power hits need glass, too. Coalesce the latest impact per
      // building and throttle sustained hits, but always allow final collapse.
      const eye=camera.position;
      for(const state of damage.buildings.values()){
        const {building:b,hitAt}=state;
        if(state.uprooted||time-hitAt>1.15||hitAt<=lastHit[b.id]||!isCityBuilding(b))continue;
        if(hitAt-lastHit[b.id]<.16&&state.status!=="collapsed")continue;
        lastHit[b.id]=hitAt;
        const d=Math.hypot(eye.x-b.x,eye.z+TOKYO.z+b.z,Math.max(0,eye.y-b.h));
        if(d>=1280)continue;
        const density=Math.min(1,4/Math.max(1,pressure),1.36-d*.00092);
        burst(state,density);
        pressure+=state.status==="collapsed"?1:.44;
      }
    }
    const glass=damage.disaster?.glass;
    while(glass&&glassIndex<glass.length){
      const window=glass[glassIndex++];
      if(time-window.t>1.2||Math.hypot(camera.position.x-window.point[0],camera.position.z+window.point[2])>1050)continue;
      const {x,y,z,nx,nz}=facadeImpact({...window,integrity:80});
      const count=Math.ceil(24/(1+pressure*.04));
      for(let j=0;j<count;j++){
        const across=(random()-.5)*Math.min(window.building.d,window.building.w)*.63;
        piece(x+nx*1.9-nz*across,Math.max(grade+2,y+(random()-.5)*31),z+nz*1.9+nx*across,
          nx,nz,window.t+random()*.12,0);
      }
    }
    shards.update(time);dust.update(time);
  }
  return {update};
}
