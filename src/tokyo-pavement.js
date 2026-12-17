import * as THREE from "three";
import {clamp,smooth} from "./math.js";
import {TOKYO,cityRandom} from "./tokyo-layout.js";
import {tigaConfig} from "./tiga-config.js";

export const markCount=28;
const stoneLimit=256;

// The camera can freeze or jump between viewpoints. Reconstruct every chip
// from contact time, never by advancing a second copy of the physics.
export function createPavement(root){
  const random=cityRandom(608);
  const marks=Array.from({length:markCount},()=>({p:[0,0,0],t:-Infinity}));
  const seeds=Array.from({length:67},()=>[random(),random(),random(),random()]);
  const stones=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.5,0),
    new THREE.MeshStandardMaterial({roughness:.96,flatShading:true}),stoneLimit);
  stones.name="Tokyo fractured pavement";
  stones.setColorAt(0,new THREE.Color());
  stones.frustumCulled=false;stones.count=0;
  stones.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(stones);
  const transform=new THREE.Object3D(),color=new THREE.Color();
  let next=0,total=0,generation=-1,lastCrack=null,lastFoot=null,lastLaunch=null;
  function record(sim,x,z,t,heading,force,radius,length=0){
    if(sim.ground(x,z)<=0)return;
    const m=marks[next];
    m.p[0]=x;m.p[1]=TOKYO.grade+.18;m.p[2]=z;
    m.t=t;m.heading=heading;m.force=force;m.radius=radius;m.length=length;
    m.seed=Math.abs(Math.floor(x*.71+z*.47+t*9));
    next=(next+1)%markCount;
  }
  function collect(sim){
    const {giant:g,streetCracks:cracks,time}=sim;
    if(generation!==sim.cityDamage.generation){
      for(const m of marks)m.t=-Infinity;
      generation=sim.cityDamage.generation;
      next=0;lastCrack=lastFoot=lastLaunch=null;
    }
    // The launch callback and the landing callback can both report the same
    // hit. Use the larger footprint instead of overlaying two opaque marks.
    for(let i=cracks.indexOf(lastCrack)+1;i<cracks.length;i++){
      const hit=cracks[i],x=hit.p[0],z=hit.p[2];
      if(lastCrack&&lastCrack.t===hit.t&&Math.hypot(lastCrack.p[0]-x,lastCrack.p[2]-z)<6){
        lastCrack=hit;continue;
      }
      lastCrack=hit;
      record(sim,x,z,hit.t,hit.heading,hit.force,hit.radius);
    }
    if(g.footContact!==lastFoot){
      lastFoot=g.footContact;
      if(lastFoot&&g.phase==="giant"&&!g.air)record(sim,lastFoot[0],lastFoot[2],time,g.yaw,.33,14);
    }
    const launch=g.reaction?.launch;
    if(launch&&launch!==lastLaunch&&!g.air&&g.landing>=g.reaction.at){
      lastLaunch=launch;
      // The spine lies beyond the root at impact. Project the swept area
      // between hips and shoulders in the actual launch direction.
      const {profile,direction,force}=launch;
      const frame=profile.frames?.[Math.round(profile.fps*profile.landingAt)];
      const shoulder=Math.abs(frame?.[5]??-.20)*tigaConfig.scale*g.scale;
      const run=clamp(16*force,12,35),end=shoulder+14;
      const yaw=Math.atan2(direction[0],direction[2]),d=(end-run)*.5;
      record(sim,g.p[0]+direction[0]*d,g.p[2]+direction[2]*d,g.landing,yaw,1,23,run+end);
    }
  }
  function chip(x,y,z,w,h,d,yaw,tilt,grey){
    transform.position.set(x,y,TOKYO.z-z);
    transform.scale.set(w,h,d);
    transform.rotation.set(tilt,-yaw,tilt*.36,"YXZ");
    transform.updateMatrix();
    stones.setMatrixAt(total,transform.matrix);
    stones.setColorAt(total++,color.setRGB(grey,grey*.94,grey*1.08));
  }
  function scatter(m,age,fade){
    const {p,radius:r,length,heading,force}=m;
    const count=Math.round(6+force*17);
    const size=Math.min(46,r),looseFade=1-smooth(1.6,3.2,age);
    for(let i=0;i<count&&total<stoneLimit;i++){
      const eject=i%3!==0;
      if(eject&&!looseFade)continue;
      const [a,b,c,k]=seeds[(m.seed+i)%seeds.length];
      const yaw=heading+(length?(i%2?1:-1)*1.57:(i+a*.64)*6.283/count);
      const lateral=length?(b-.52)*length:0;
      const x=p[0]+Math.sin(heading)*lateral,z=p[2]+Math.cos(heading)*lateral;
      const flight=.36+force*(.30+c*.39);
      const u=age/flight;
      const bounce=clamp((u-1)*2.7,0,1);
      const height=eject?size*(.27+c*.61)*(Math.max(0,u*(1-u))+.14*bounce*(1-bounce)):0;
      const roll=eject?Math.min(1,u)+bounce*.13:0;
      const reach=r*(.39+a*.12+roll*(.28+.59*k));
      const scale=size*(eject?(.054+.07*b)*looseFade:.19+.15*b)*fade*smooth(0,.06,age);
      const thick=scale*(eject?.48:.21);
      chip(x+Math.sin(yaw)*reach,TOKYO.grade+height+thick*(eject?.30:.02),
        z+Math.cos(yaw)*reach,scale,thick,scale*.60,yaw+.47*a,roll*6.28+.41*k,.064+.142*c);
    }
  }
  return function update(sim,paint){
    collect(sim);
    total=0;
    // Prefer fresh impacts when many contacts share the pool.
    for(let i=0;i<markCount;i++){
      const m=marks[(next+markCount-1-i)%markCount],age=sim.time-m.t;
      if(age<0||age>=20.8)continue;
      const fade=1-smooth(9,20.8,age);
      const reach=m.radius*2*(.70+.30*smooth(0,.092,age));
      const width=m.length?m.radius*2:reach*(m.force<.6?.78:.98);
      paint(m.p,width,m.length||reach,m.heading,fade*Math.min(1,.46+.63*m.force),!!m.length);
      scatter(m,age,fade);
    }
    stones.count=total;
    if(total){
      stones.instanceMatrix.needsUpdate=true;
      stones.instanceColor.needsUpdate=true;
    }
  };
}
