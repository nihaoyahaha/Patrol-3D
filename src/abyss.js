import {add,angle,mul,smooth} from "./math.js";

export const collapseDuration=1.24,awakeningRecovery=.92;
const airAwakening={roarEnd:1.77,duration:2.6};
export const giantAwakening={roarEnd:2.80,duration:4.10};
export const eruptionAttack={
  kind:"eruption",label:"晶潮重砸",wind:1.8,strike:1.1,lock:1.19,hazard:.46,
  range:1750,ceiling:850
};
export const rendAttack={
  kind:"rend",label:"交叉爪击",wind:1.05,strike:1.18,second:.52,range:154,ceiling:105
};

export function createAbyss(){
  return {start:null,level:0,active:false,airReady:0,revival:null,timing:airAwakening};
}

export function transforming(titan){
  return titan.abyss.start!==null&&!titan.abyss.active;
}

// During the final warning the ground point stays fixed, even if the target turns.
export function trackEruption(attack,phase,player,velocity,ground){
  if(attack.locked)return;
  const lead=attack.ground?0:Math.max(0,-phase);
  const [x,y,z]=add(player,mul(velocity,lead));
  const floor=Math.max(0,ground(x,z));
  attack.target=[x,floor,z];
  attack.radius=attack.ground?47:89;
  attack.height=attack.ground?180:Math.max(220,y-floor+70);
  attack.locked=phase>=-eruptionAttack.lock;
}

export function abyssAttack(titan,time,dist,height,bearing){
  const {ready,last,stepSide}=titan.tactics;
  if(!titan.abyss.active||time<titan.tactics.recoverUntil)return null;
  const side=Math.sign(bearing)||stepSide;
  if(time>=ready.rend&&dist<rendAttack.range&&height<rendAttack.ceiling&&Math.abs(bearing)<.95&&last!=="rend"){
    return {kind:"rend",side};
  }
  if(time>=ready.eruption&&dist<920&&height<175&&last!=="eruption"){
    return {kind:"eruption",side};
  }
  return null;
}

export function abyssMovement(titan,time,face,dist,phase){
  const state=titan.tactics;
  const kind=titan.attack?.spec.kind;
  if(titan.attack?.spec.frost&&titan.attack.ground&&titan.attack.hit){
    // Close the gap during the beam, leaving room for the shoulder charge.
    return {yaw:face,turn:1.35,speed:158*smooth(200,310,dist)};
  }
  if(kind==="rend"){
    const step=smooth(-.66,-.36,phase)*(1-smooth(-.16,.02,phase));
    return {yaw:face,turn:phase<-.29?2.35:0,speed:step*120*smooth(92,128,dist)};
  }
  if(kind==="eruption"){
    return {yaw:face,turn:phase<-eruptionAttack.lock?1.55:0,speed:0};
  }
  if(kind||time<state.recoverUntil||time<titan.stagger)return null;
  const bearing=Math.abs(angle(face-titan.yaw));
  // Side-step with the chest facing the opponent. Travel drives the planted foot IK.
  if(time>=state.stepAt&&dist<330&&bearing<.88){
    state.stepSide*=-1;
    state.stepUntil=time+.82;
    state.stepAt=time+3.1;
  }
  if(time<state.stepUntil&&dist<375){
    const arc=state.stepSide*(1.67-.96*smooth(105,250,dist));
    return {yaw:face,moveYaw:face+arc,speed:88,turn:2.35};
  }
  return {yaw:face,speed:158*smooth(99,244,dist)*(1-.94*smooth(.54,1.62,bearing)),turn:1.95};
}
