import {add,angle,axes,blend,clamp,dot,local,mul,smooth,sub,unit} from "./math.js";
import {TOKYO,TOKYO_BLOCKS,TOKYO_RAID_SITES,tokyoBuildingHits,tokyoBuildingMasses} from "./tokyo-layout.js";

export const uprootAttack={kind:"uproot",label:"拔楼重掷",wind:3.12,strike:1.65,lock:2.67,grab:.68,tear:1.48,damage:21};
export const stumpHeight=10;
const towers=[...TOKYO_RAID_SITES,...TOKYO_BLOCKS].filter(b=>
  !b.form&&b.h>=84&&b.h<=150&&b.w<=76&&b.d<=86);
const {grab}=uprootAttack;
const envelope=(t,a,b,c,d)=>smooth(a,b,t)*(1-smooth(c,d,t));
const horizontal=(p,q)=>Math.hypot(p[0]-q[0],p[2]-q[2]);

// Choose a usable facade before stepping up to it. The last stride must not
// take the monster through a different block, or through its opponent.
export function findTower(titan,hero,damage,time){
  const base=titan.base;
  let best=null,cost=Infinity;
  for(const building of towers){
    const {id,x,z}=building;
    if(Math.abs(x-base[0])>193||Math.abs(z+TOKYO.z-base[2])>193)continue;
    const state=damage.buildings.get(id);
    if(state&&state.integrity<38)continue;
    const dx=x-base[0],dz=z+TOKYO.z-base[2],distance=Math.hypot(dx,dz);
    const grabYaw=Math.atan2(dx,dz),turn=angle(grabYaw-titan.yaw);
    if(distance>193||distance<65||Math.abs(turn)>2.15)continue;
    const facing=axes(grabYaw,0),sites=gripSites(building,facing);
    const reach=96-Math.max(...sites.map(s=>dot(s.offset,facing.forward)));
    const travel=distance-reach;
    const stand=add(base,mul(axes(grabYaw,0).forward,travel));
    const score=distance+Math.abs(turn)*30+Math.abs(building.h-115)*.22;
    if(score>=cost||horizontal(stand,hero.p)<192)continue;
    const chest=add(base,[0,56,0]);
    if(tokyoBuildingHits(chest,add(stand,[0,56,0]),26,damage.buildings,time)
      .some(hit=>hit.building!==building))continue;
    best={building,sites,grabYaw,fromYaw:titan.yaw,travel,side:Math.sign(turn)||1};
    cost=score;
  }
  return best;
}

export function towerStep(t,a,age,dt,hero){
  if(age>=uprootAttack.lock&&!a.target){
    a.target=add(hero.p,[0,71,0]);
    a.highArc=1-smooth(208,293,horizontal(t.base,hero.p));
    a.aimYaw=Math.atan2(a.target[0]-t.base[0],a.target[2]-t.base[2]);
  }
  const turn=angle(a.grabYaw-a.fromYaw)*smooth(0,.55,age);
  const aim=a.aimYaw??Math.atan2(hero.p[0]-t.base[0],hero.p[2]-t.base[2]);
  const yaw=a.fromYaw+turn+angle(aim-a.grabYaw)*smooth(1.66,2.9,age);
  const step=smooth(.04,.65,age)-smooth(.04,.65,age-dt);
  return {yaw,speed:Math.abs(a.travel)*step/dt,moveYaw:a.grabYaw+(a.travel<0?Math.PI:0)};
}

// Select fixed contacts on the actual tier used by the fracture mesh.
// Two parallel rays from the shoulders can hit adjacent walls at a corner.
function gripSites(b,facing){
  const h=b.h-stumpHeight,step=h/Math.round(h/13);
  const y=Math.min(72,b.h-12);
  const mid=stumpHeight+(Math.floor((y-stumpHeight)/step)+.5)*step;
  const part=b.raid===undefined?tokyoBuildingMasses(b).findLast(p=>p.y-TOKYO.grade<=mid):b;
  const spread=Math.min(22,(Math.abs(facing.right[0])*part.w+Math.abs(facing.right[2])*part.d)*.36);
  return [-1,1].map(side=>{
    const p=mul(facing.right,side*spread);
    let depth=Infinity,axis;
    for(const i of [0,2]){
      const v=facing.forward[i];
      if(Math.abs(v)<1e-6)continue;
      const near=(p[i]+Math.sign(v)*(i===0?part.w:part.d)*.5)/v;
      if(near<depth){depth=near;axis=i;}
    }
    const normal=[0,0,0];
    normal[axis]=-Math.sign(facing.forward[axis]);
    const wall=sub(p,mul(facing.forward,depth));
    const offset=add(wall,[part.x-b.x,y-stumpHeight-h*.5,part.z-b.z]);
    // The palm pad rests just outside the facade, leaving the talons buried.
    return {offset:add(offset,mul(normal,1.7)),normal};
  });
}

// Brace the feet, sit into the load, then lead the heave and cast with the
// hips. The shoulders turn ahead of the hands on the forward stroke.
export function pullMotion(m,a,t){
  const reach=envelope(t,.08,.65,1.49,1.82);
  const strain=envelope(t,.68,.94,.95,1.29);
  const dip=envelope(t,.89,1.38,1.47,1.71);
  const heave=envelope(t,1.48,1.81,1.92,2.28);
  const delay=.14*(a.highArc??0);
  const hoist=envelope(t,1.51,1.95,2.85+delay,3.18+delay);
  const coil=envelope(t,2.06,2.71,2.75,3.10);
  const whip=envelope(t,2.84+delay,3.19+delay,3.28+delay,3.97);
  const weight=envelope(t,.04,.56,3.33,3.98);
  const shake=(.006*strain+.012*dip)*Math.sin(t*68);
  m.weight=Math.max(m.weight,weight);
  m.pull={reach,strain,dip,hoist,whip,coil};
  m.pitch+=-.13*reach+.023*strain+.02*dip+.12*hoist+.09*heave+.075*coil-.36*whip+shake;
  m.drop+=27*reach-3*strain+21*dip-7*heave+8*coil+18*whip;
  m.roll+=a.side*(.035*reach+.115*coil-.115*whip+shake);
  m.yaw+=a.side*(.022*reach+.46*coil-.285*envelope(t,2.94,3.29,3.34,3.95));
  m.gaze+=-.30*reach+.11*strain+.39*hoist-.57*whip;
  m.open+=.28*strain+.86*envelope(t,1.49,1.8,2.26,2.61)+.8*whip;
  return m;
}

export function towerGrip(a,age,shoulders){
  const weight=envelope(age,.31,grab,uprootAttack.wind,3.29);
  if(!weight)return null;
  const {building:b,sites}=a;
  const origin=[b.x,TOKYO.grade+(stumpHeight+b.h)*.5,b.z+TOKYO.z];
  const facing=axes(a.grabYaw,0);
  const strain=envelope(age,grab,.99,1.01,1.32);
  const tremor=.012*Math.sin(age*66)*envelope(age,.78,1.27,1.46,1.55);
  const root=add(origin,mul(facing.forward,-1.6*strain+tremor*49));
  root[1]+=1.6*strain+tremor*39;
  const rip=smooth(1.48,1.77,age);
  const high=smooth(1.55,2.01,age);
  const coil=envelope(age,2.07,2.81,2.88,3.17);
  const cast=smooth(2.88,3.18,age);
  const right=sub(shoulders[1],shoulders[0]);
  const twist=angle(Math.atan2(-right[2],right[0])-a.grabYaw);
  const yaw=a.grabYaw+twist*rip;
  const tilt=-.04*strain+tremor-.94*high-.25*coil+.83*cast;
  const lift=axes(yaw,-tilt,a.side*(.085*high+.10*coil-.23*cast));
  // Tilt about the line through both palms, even for an oblique pickup.
  const rotate=p=>local([dot(p,facing.right),p[1],dot(p,facing.forward)],lift);
  const x=rotate([1,0,0]),z=rotate([0,0,1]);
  const offsets=sites.map(site=>rotate(site.offset));
  const center=blend(...offsets,.5);
  const chest=blend(...shoulders,.5);
  const angleUp=1.04*high+.34*coil-(1.21-.50*(a.highArc??0))*cast;
  const extension=46+3*high-2*coil+2*cast;
  const drive=mul(axes(yaw,angleUp).forward,extension);
  // Shorten the shared reach if the oblique wall puts one palm farther
  // forward. Never slide the individual contacts along the facade.
  let carry=add(chest,drive);
  for(let i=0;i<2;i++){
    const delta=sub(add(carry,sub(offsets[i],center)),shoulders[i]);
    const extra=Math.hypot(...delta)-51.5;
    if(extra>0)carry=sub(carry,mul(unit(delta),extra));
  }
  const p=blend(root,sub(carry,center),rip);
  const pose={p,yaw:Math.atan2(z[0],z[2]),pitch:-Math.asin(clamp(z[1],-1,1)),roll:Math.atan2(x[1],lift.up[1])};
  return {weight,pose,up:lift.up,right:lift.right,targets:offsets.map(v=>add(p,v)),
    normals:sites.map(site=>rotate(site.normal))};
}

// Solve wrist and elbow in the plane of the bent arm. Preserve the measured
// bone lengths and keep the elbows pointing out as the palms pass overhead.
export function gripArm(grip,i,shoulder,upper,fore,palm){
  const target=grip.targets[i],normal=grip.normals[i];
  const line=sub(target,shoulder),axis=unit(line),span=Math.hypot(...line);
  const side=mul(grip.right,i===0?-1:1);
  const pole=add(side,[0,-.76,0]);
  const across=unit(sub(pole,mul(axis,dot(pole,axis))));
  const hook=unit(sub(mul(normal,-1),mul(across,.52)));
  const dir=unit(blend(axis,hook,.58*(1-smooth(upper+fore+palm-11,upper+fore+palm-2,span))));
  const wrist=sub(target,mul(dir,palm));
  const reach=sub(wrist,shoulder),along=unit(reach),d=Math.max(.01,Math.hypot(...reach));
  const bend=unit(sub(pole,mul(along,dot(pole,along))));
  const near=(upper*upper+d*d-fore*fore)/(2*d);
  const elbow=add(add(shoulder,mul(along,near)),mul(bend,Math.sqrt(Math.max(0,upper*upper-near*near))));
  return [elbow,wrist,target];
}

export function launchTower(u,target,time){
  const distance=horizontal(u.p,target);
  const duration=clamp(distance/295,.62,1.46);
  const gravity=240+250*(1-smooth(85,186,distance));
  const velocity=mul(sub(target,u.p),1/duration);
  velocity[1]+=gravity*duration*.5;
  Object.assign(u,{stage:"flight",releaseAt:time,gravity,velocity,dir:unit(velocity),
    spin:Math.sign(u.pitch||1)*3.85});
}

export function flyTower(u,dt){
  const delta=mul(u.velocity,dt);
  delta[1]-=.5*u.gravity*dt*dt;
  u.p=add(u.p,delta);
  u.velocity[1]-=u.gravity*dt;
  u.dir=unit(u.velocity);
  u.pitch+=u.spin*dt;
  u.roll+=.94*dt;
  u.yaw+=.39*dt;
}

// A chain of overlapping swept volumes follows the rotating floors. The
// same volumes receive the player's energy balls and beam.
export function towerHull(u){
  const b=u.building,r=Math.min(b.w,b.d)*.45;
  const up=axes(u.yaw,-u.pitch,u.roll).up;
  const reach=Math.max(0,(b.h-stumpHeight)*.5-r);
  return [-1,0,1].map(k=>({p:add(u.p,mul(up,reach*k)),r}));
}
export function rayTower(u,from,dir,range,padding){
  if(!u||u.stage!=="flight")return null;
  let first=null;
  for(const {p,r} of towerHull(u)){
    const v=sub(p,from),along=dot(v,dir);
    const sq=(r+padding)**2-dot(v,v)+along*along;
    if(sq<0)continue;
    const d=Math.max(0,along-Math.sqrt(sq));
    if(along+Math.sqrt(sq)>=0&&d<=range&&(first===null||d<first))first=d;
  }
  return first;
}
