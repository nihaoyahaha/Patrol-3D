import {abyssMovement} from "./abyss.js";
import {angle,mix,smooth} from "./math.js";
import {dorsalCooldown} from "./titan-dorsal.js";
import {rushAttack,rushLock,rushMotion} from "./titan-melee.js";

export const shieldBreaker={
  kind:"breaker",label:"破盾震击",wind:1.65,lock:1.15,strike:.92,hazard:.16,
  range:540,radius:39,ceiling:90,damage:14,disable:3.8,hold:1.5,blockWindow:10
};

const recovery={uproot:1.25,breaker:.95,rend:1.05,eruption:1.26,tail:.97,rush:1.16,breath:1.03,dorsal:1.62};
const cooldown={uproot:17,breaker:8,rend:6.4,eruption:10.6,tail:4.95,rush:8.2,breath:7.30,dorsal:dorsalCooldown};
export const titanGuard={windup:.16,hold:.64,recovery:.44,cooldown:4.8,damageScale:.35,frontAngle:1.02,
  pressureWindow:4,requiredHits:2,braceScale:.5,range:158,attackAngle:.75,reactionWindow:.33};

export function createTitanTactics(time){
  return {guardSince:null,lastBlock:-Infinity,previousBlock:-Infinity,ready:{uproot:time,breaker:time,rend:time,eruption:time,tail:time,rush:time,breath:time,dorsal:time},last:null,
    recoverUntil:time,stepAt:time+.85,stepUntil:time,stepSide:1,
    guardAt:-Infinity,guardHitAt:-Infinity,guardCounter:false,braceAt:-Infinity,meleePressure:0,lastMeleeHit:-Infinity};
}

export function titanGuardPhase(state,time){
  const age=time-state.guardAt,{windup,hold,recovery}=titanGuard;
  if(age<windup)return "windup";
  if(age<windup+hold)return "active";
  if(age<windup+hold+recovery)return "recovery";
  return null;
}

export function titanGuardPose(titan,time){
  if(titan.dead>=0)return 0;
  const age=time-titan.tactics.guardAt,{windup,hold,recovery}=titanGuard;
  return smooth(0,windup,age)*(1-smooth(windup+hold,windup+hold+recovery,age));
}

export function underMeleePressure(state,time){
  return time-state.lastMeleeHit<titanGuard.pressureWindow&&state.meleePressure>=titanGuard.requiredHits;
}

export function noticeTitanMelee(state,time){
  state.meleePressure=time-state.lastMeleeHit<titanGuard.pressureWindow?
    Math.min(titanGuard.requiredHits,state.meleePressure+1):1;
  state.lastMeleeHit=time;
}

export function tryTitanGuard(state,{time,dist,bearing,attackBearing,contactIn,kick}){
  const {cooldown,range,frontAngle,attackAngle,windup,hold,reactionWindow}=titanGuard;
  const pressured=underMeleePressure(state,time);
  if(time<state.recoverUntil||time-state.guardAt<cooldown||(!kick&&!pressured)||
    dist>range||Math.abs(bearing)>=frontAngle||Math.abs(attackBearing)>=attackAngle||
    contactIn<windup+.02||contactIn>reactionWindow)return false;
  state.guardAt=time;
  state.stepUntil=time;
  state.stepAt=Math.max(state.stepAt,time+windup+hold+.48);
  return true;
}

export function shouldBreakGuard(state,time,dist,height,bearing){
  const held=state.guardSince!==null&&time-state.guardSince>=shieldBreaker.hold;
  const repeated=time-state.previousBlock<=shieldBreaker.blockWindow;
  return (held||repeated)&&time>=state.ready.breaker&&time>=state.recoverUntil&&
    dist<=shieldBreaker.range&&Math.abs(height)<shieldBreaker.ceiling&&Math.abs(bearing)<1.1;
}

export function chooseTitanAttack(state,{time,dist,height,bearing,lateral,clearBreath,canDorsal,clearRush}){
  if(time<state.recoverUntil)return null;
  const abs=Math.abs(bearing),ready=kind=>time>=state.ready[kind];
  const options=[];
  if(ready("tail")&&dist<251&&height<137&&(abs>.49||dist<165)){
    options.push(["tail",3.44+.83*smooth(.45,1.65,abs)]);
  }
  if(ready("rush")&&dist>143&&dist<rushAttack.range&&height<rushAttack.ceiling&&abs<.66){
    options.push(["rush",3.49+.64*smooth(145,217,dist)-.56*smooth(263,330,dist)]);
  }
  if(ready("breath")&&dist>157&&dist<940&&height<220&&abs<.87){
    options.push(["breath",3.55+.91*smooth(155,285,dist)]);
  }
  if(canDorsal&&ready("dorsal")&&dist>178&&dist<880&&height<240){
    options.push(["dorsal",3.26+.44*smooth(.53,1.55,abs)]);
  }
  options.sort(([a,x],[b,y])=>(y-Number(b===state.last)*.9)-(x-Number(a===state.last)*.9));
  for(const [kind] of options){
    if(kind==="breath"&&!clearBreath()||kind==="rush"&&!clearRush())continue;
    const side=Math.sign(Math.abs(lateral)>7?lateral:bearing)||state.stepSide;
    return {kind,side};
  }
  return null;
}

export function beginTitanAttack(state,kind,time){
  if(kind==="breaker")state.lastBlock=state.previousBlock=-Infinity;
  state.ready[kind]=time+cooldown[kind];
  state.last=kind;
  state.stepUntil=time;
}

export function finishTitanAttack(state,kind,time,hit){
  const pause=recovery[kind]+(hit?0:.27);
  state.recoverUntil=time+pause;
  state.stepAt=state.recoverUntil+.38;
  return pause;
}

export function groundTitanMovement(titan,time,delta,dist,phase){
  const state=titan.tactics,face=Math.atan2(delta[0],delta[2]);
  const bearing=angle(face-titan.yaw);
  // Use the recovery after a blocked melee attack to step out of punching range.
  const release=titan.releasing;
  if(!titan.attack&&release?.attack.meleeBlocked&&time-release.at<release.duration&&time>=titan.stagger){
    return {yaw:face,moveYaw:face+Math.PI,turn:1.9,speed:162*(1-smooth(162,218,dist))};
  }
  if(titan.attack?.spec.kind==="rend"||titan.abyss?.active&&!titanGuardPhase(state,time)){
    const plan=abyssMovement(titan,time,face,dist,phase);
    if(plan)return plan;
  }
  if(titan.attack){
    const attack=titan.attack,{kind}=attack.spec;
    if(kind==="breaker")return {yaw:face,speed:0,turn:attack.locked?0:1.9};
    if(kind==="rush"){
      const steering=phase<-rushLock;
      const speed=attack.rushStopped?0:rushMotion(phase,attack.rushHitPhase).speed;
      return {yaw:steering?face:attack.rushYaw??titan.yaw,speed,turn:steering?1.14:0};
    }
    const aim=kind==="breath";
    return {yaw:aim?face:titan.yaw,speed:0,turn:aim?(phase<0?.86:1.35):0};
  }
  if(titanGuardPhase(state,time))return {yaw:titan.yaw,speed:0,turn:0};
  if(time<state.recoverUntil||time<titan.stagger){
    return {yaw:titan.yaw,speed:0,turn:0};
  }

  // Commit to one short angled step, then reassess. Avoid continuously
  // circling when the player is already moving around the flank.
  const canStep=dist>105&&dist<165&&Math.abs(bearing)<.70;
  if(canStep&&time>=state.stepAt){
    state.stepSide*=-1;
    state.stepUntil=time+.52;
    state.stepAt=time+2.9+(dist-105)*.012;
  }
  if(time<state.stepUntil&&dist>100&&dist<178){
    return {yaw:angle(face+state.stepSide*.92),speed:31,turn:2.0};
  }
  return {yaw:face,
    speed:mix(62,132,smooth(150,760,dist))*smooth(109,185,dist)*(1-.88*smooth(.45,1.7,Math.abs(bearing))),
    turn:mix(1.18,1.78,smooth(95,320,dist))};
}
