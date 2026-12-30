import {add,angle,clamp,dot,mul,smooth,sub,unit,TAU} from "./math.js";

export const dorsalAttack={kind:"dorsal",label:"背鳍齐射",wind:2.25,strike:3,range:1540,ceiling:850};
export const dorsalCooldown=17.5;
// The last spears keep flying after the fins stop firing.
const iceSpeed=900,iceDuration=3;
export const iceVolley={
  ...dorsalAttack,label:"冰雷齐射",ice:true,interval:.2,stepsPerPass:5,speed:iceSpeed,count:3,
  duration:iceDuration,strike:iceDuration+dorsalAttack.range/iceSpeed
};

// Snapshot the sockets and aim once per wave. The spears never track in flight.
export function iceWave(tips,target,velocity,wave){
  const {count,interval,speed,range,stepsPerPass}=iceVolley;
  // The first sockets run along the tail. Launch from the three tall back plates.
  const fins=tips.slice(-3);
  const lead=fins[Math.floor(fins.length/2)];
  // The middle fin leads the moving target. Solve |offset + velocity*t| = speed*t.
  const offset=sub(target,lead),along=dot(offset,velocity);
  const closing=speed*speed-dot(velocity,velocity);
  const eta=closing>0?(along+Math.sqrt(along*along+closing*dot(offset,offset)))/closing:0;
  const aim=unit(add(offset,mul(velocity,Math.min(eta,range/speed))));
  const bearing=Math.atan2(aim[0],aim[2]);
  // Two opposite flanking spears sweep the full circle together each second.
  const turn=(wave%stepsPerPass)/stepsPerPass;
  return Array.from({length:count},(_,i)=>{
    const origin=i===0?lead:i===1?fins[0]:fins.at(-1);
    const angle=bearing+(i-1.5+turn)*TAU/2;
    const pitch=[.19,-.26,.43,-.11][(i+wave)%4];
    const direction=i===0?aim:unit([Math.sin(angle),pitch,Math.cos(angle)]);
    return {origin,direction,start:wave*interval,index:wave*count+i,distance:0};
  });
}
export const dorsalPlantTime=.56;
export const dorsalTurnEnd=1.68;
export const dorsalCameraLead=2.08;
export const dorsalCombatCameraLead=1.42;
export const dorsalPursuit={
  ground:{turn:.82,pitchRate:.63,settle:2.7,targetSpeed:36,stepSpeed:12,lead:0},
  air:{turn:1.16,pitchRate:.78,settle:4.3,targetSpeed:150,stepSpeed:17,lead:.26}
};
// One emitter per reference arrow. Each entry gives the fallback fin, launch
// delay, local direction, triangle vertex indices, and barycentric weights.
const dorsalEmitters=[
  [5,.320,[-.76390,.44902,.46350],[777,777,777],[1,0,0]],
  [5,.351,[-.07808,.95628,-.28183],[18351,18349,18346],[.36579,.43458,.19963]],
  [5,.382,[.00067,.65864,-.75246],[17769,17783,17776],[.17886,.34489,.47625]],
  [4,.160,[.04754,.58159,-.81209],[17467,17489,17468],[.21593,.54144,.24263]],
  [3,.031,[.52338,.49439,-.69401],[17308,17525,17305],[.00359,.29849,.69792]],
  [3,.062,[.12702,.25891,-.95751],[1403,1403,1403],[1,0,0]],
  [1,0,[.76308,.03194,-.64552],[1436,1436,1436],[1,0,0]],
  [5,.351,[-.96198,.08747,-.25872],[16974,17793,16972],[.31936,.05332,.62732]],
  [4,.222,[-.76320,-.34978,.54330],[17757,17497,17492],[.58912,.38247,.02841]],
  [3,0,[-.92629,-.20789,-.31429],[17687,16885,17702],[.03555,.60094,.36351]],
  [3,.031,[-.60307,-.79140,-.09996],[30901,30916,30917],[.71967,.03251,.24782]],
  [3,.062,[-.66058,-.57790,-.47923],[17743,17749,17741],[.56891,.08975,.34134]],
];
export const dorsalFan=dorsalEmitters.map(([fin,delay,direction,vertices,weights])=>({
  fin,delay,direction,vertices,weights
}));

export function dorsalOrigin(rig,index){
  return rig.dorsalOrigins?.[index]??rig.finTips?.[dorsalFan[index].fin];
}

// These fixed rays cover the rear flank from street level to overhead.
export const dorsalAimRays=[6,5,4,3,2,1];
const maxBodyPitch=.32;

function dorsalGroundLine(distance,ox,oz,x,z){
  const length=Math.hypot(x,z),dx=x/length,dz=z/length;
  const along=ox*dx+oz*dz;
  const cross=ox*dz-oz*dx;
  const reach=Math.sqrt(Math.max(0,distance*distance-cross*cross))-along;
  return {reach,bearing:Math.atan2(ox+dx*reach,oz+dz*reach)};
}

// Solve for the body's pose that lines up an existing ray with the target.
// The chosen ray is just a reference for rotating the entire fan together.
export function dorsalAimPose(index,distance,ox,oz,dy){
  const [x,y,z]=dorsalFan[index].direction;
  const {reach}=dorsalGroundLine(distance,ox,oz,x,z);
  const elevation=Math.atan2(dy,Math.max(1,reach));
  const pitch=clamp(angle(Math.PI-Math.asin(clamp(Math.sin(elevation)/Math.hypot(y,z),-1,1))-
    Math.atan2(y,z)),-maxBodyPitch,maxBodyPitch);
  const sin=Math.sin(pitch),cos=Math.cos(pitch);
  const tiltedY=y*cos+z*sin,tiltedZ=z*cos-y*sin;
  const ground=dorsalGroundLine(distance,ox,oz,x,tiltedZ);
  const miss=Math.atan2(tiltedY,Math.hypot(x,tiltedZ))-Math.atan2(dy,Math.max(1,ground.reach));
  return {pitch,bearing:ground.bearing,miss};
}

export function dorsalCharge(age){
  return smooth(dorsalPlantTime,dorsalAttack.wind-.12,age);
}

export function dorsalBow(age,onGround){
  return smooth(onGround?1.02:dorsalPlantTime,onGround?2.09:1.93,age)*
    (1-.15*smooth(dorsalAttack.wind,dorsalAttack.wind+.31,age));
}

export function dorsalFinPower(order,age){
  const start=dorsalPlantTime+order*.217;
  return smooth(start,start+.43,age);
}

export function dorsalShotProgress(phase,delay){
  return clamp((phase-delay)/(dorsalAttack.strike-delay),0,1);
}

export function dorsalFrontDistance(age){
  return 2+270*age+5080*age*age;
}
