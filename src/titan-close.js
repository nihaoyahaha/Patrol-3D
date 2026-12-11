import {smooth,clamp,axes,local,add,sub,mul,unit,dot,angle} from "./math.js";

// All times are seconds relative to the end of windup. A separate hit window
// for each claw preserves the player's existing 0.84s damage protection.
export const closeAttacks={
  claw:{kind:"claw",label:"爪击二连",wind:.56,strike:1.54,range:132,ceiling:65,cooldown:2.8,recovery:.65,
    contacts:[{from:.06,to:.24,damage:5},{from:1.10,to:1.34,damage:7}]},
  bite:{kind:"bite",label:"撕咬",wind:.82,strike:.76,range:138,ceiling:65,cooldown:5,recovery:.86,
    contacts:[{from:.07,to:.40,damage:13}]},
  shortTail:{kind:"shortTail",label:"短距离扫尾",wind:.56,strike:.72,range:225,ceiling:95,cooldown:3.8,recovery:.72,
    contacts:[{from:.08,to:.51,damage:7}]},
  stomp:{kind:"stomp",label:"重踏震地",wind:.88,strike:.90,range:188,ceiling:24,cooldown:7,recovery:1.02,
    contacts:[{from:.10,to:.82,damage:8}]}
};
export const isCloseAttack=kind=>Object.hasOwn(closeAttacks,kind??"");
export const stompWave={at:.10,speed:267,life:.72,jumpClearance:22};
export function closeCandidates(dist,height,bearing,ready){
  const abs=Math.abs(bearing),out=[];
  if(ready("claw")&&dist<closeAttacks.claw.range&&height<65&&abs<.72)out.push(["claw",4.45-.40*smooth(112,132,dist)]);
  if(ready("bite")&&dist<closeAttacks.bite.range&&height<65&&abs<.48)out.push(["bite",4.16-.34*smooth(118,138,dist)]);
  if(ready("shortTail")&&dist<225&&height<95&&abs>1.04)out.push(["shortTail",4.26+.34*smooth(1.1,2.6,abs)]);
  if(ready("stomp")&&dist<188&&height<24)out.push(["stomp",3.91+.25*smooth(105,165,dist)]);
  return out;
}
const pulse=(p,start,peak,end)=>smooth(start,peak,p)*(1-smooth(peak,end,p));
export function closePose(kind,phase,side=1){
  const a=closeAttacks[kind];
  if(!a)return {left:0,right:0,bite:0,jaw:0,tail:0,stomp:0};
  const first=kind==="claw"?pulse(phase,-a.wind,.15,.42):0;
  const second=kind==="claw"?pulse(phase,.52,1.20,1.52):0;
  return {left:side<0?first:second,right:side<0?second:first,
    bite:kind==="bite"?pulse(phase,-.74,.20,.72):0,
    jaw:kind==="bite"?smooth(-.70,-.12,phase)*(1-smooth(.02,.20,phase)):0,
    tail:kind==="shortTail"?smooth(-a.wind,-.10,phase)*(1-smooth(.48,.72,phase)):0,
    tailSweep:kind==="shortTail"?smooth(-.03,.48,phase):0,
    stomp:kind==="stomp"?smooth(-a.wind,-.22,phase)*(1-smooth(-.12,stompWave.at,phase)):0};
}
export function closeWindow(spec,phase,used){
  return spec.contacts.findIndex((c,i)=>!used.has(i)&&phase>=c.from&&phase<=c.to);
}
export function stompContact(distance,height,age,dt){
  if(height>=stompWave.jumpClearance||age<0||age>stompWave.life)return false;
  const radius=8+stompWave.speed*age;
  return distance<=radius+13&&distance>=Math.max(0,radius-stompWave.speed*dt-13);
}

// A small forward step before contact closes the gap without tracking the
// player during the strike. Body collision and terrain still constrain motion.
export function frontApproach(kind,phase,dist,bearing){
  if(kind!=="claw"&&kind!=="bite")return 0;
  if(phase>=-.13||Math.abs(bearing)>.70)return 0;
  return (kind==="bite"?115:100)*smooth(94,123,dist);
}
// Forward capsule extension is anchored to the animated weapon tip, not
// the player. It only fills the short gap between the skin and its rig joints.
// The cone and range gate reject sidesteps/retreats during the active window.
export function frontContactAllowed(kind,base,yaw,target){
  const d=sub(target,base),dist=Math.hypot(d[0],d[2]);
  return dist<=closeAttacks[kind].range+2&&Math.abs(angle(Math.atan2(d[0],d[2])-yaw))<=(kind==="claw"?.81:.64);
}
export function frontWeaponSegment(kind,base,yaw,tip){
  const b=axes(yaw,0),offset=sub(tip,base),depth=dot(offset,b.forward);
  const side=dot(offset,b.right);
  const goal=add(base,local([side*.28,kind==="bite"?105:89,kind==="bite"?113:108],b));
  const delta=sub(goal,tip),length=Math.hypot(...delta);
  // Keep the capsule attached even for small/large models, never extend
  // behind the weapon or beyond a bounded 52/44 world-unit skin allowance.
  const reach=kind==="bite"?52:44;
  const end=depth>=dot(sub(goal,base),b.forward)?tip:add(tip,mul(unit(delta),Math.min(length,reach)));
  return [tip,end,kind==="bite"?34:32];
}
