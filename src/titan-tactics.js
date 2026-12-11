import {angle,mix,smooth} from "./math.js";
import {dorsalCooldown} from "./titan-dorsal.js";
import {rushAttack,rushLock,rushMotion} from "./titan-melee.js";
import {BREATH_LOCK} from "./titan-cues.js";
import {closeAttacks,closeCandidates,isCloseAttack,frontApproach} from "./titan-close.js";
import {createGroundMovement,cancelGroundManeuver,planGroundMovement} from "./titan-movement.js";
import {titanPhases,redPulse} from "./titan-rage.js";

const recovery={tail:.97,rush:1.16,breath:1.03,dorsal:1.62,redPulse:redPulse.recovery,...Object.fromEntries(Object.values(closeAttacks).map(a=>[a.kind,a.recovery]))};
const cooldown={tail:4.95,rush:8.2,breath:7.30,dorsal:dorsalCooldown,redPulse:redPulse.cooldown,...Object.fromEntries(Object.values(closeAttacks).map(a=>[a.kind,a.cooldown]))};
export const titanGuard={windup:.16,hold:.64,recovery:.44,cooldown:6.5,damageScale:.35,frontAngle:1.02,
  pressureWindow:4,requiredHits:2,range:158};

export function createTitanTactics(time){
  return {ready:Object.fromEntries(Object.keys(cooldown).map(kind=>[kind,time])),last:null,
    recoverUntil:time,stepAt:time+.85,stepUntil:time,stepSide:1,
    history:[],decision:null,movement:createGroundMovement(time),combatPhase:"normal",
    guardAt:-Infinity,guardHitAt:-Infinity,meleePressure:0,lastMeleeHit:-Infinity};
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

export function noticeTitanMelee(state,time){
  state.meleePressure=time-state.lastMeleeHit<titanGuard.pressureWindow?
    Math.min(titanGuard.requiredHits,state.meleePressure+1):1;
  state.lastMeleeHit=time;
}

export function tryTitanGuard(state,{time,dist,bearing,contactIn}){
  const {cooldown,pressureWindow,requiredHits,range,frontAngle,windup,hold}=titanGuard;
  if(time<state.recoverUntil||time-state.guardAt<cooldown||time-state.lastMeleeHit>=pressureWindow||
    state.meleePressure<requiredHits||dist>range||Math.abs(bearing)>=frontAngle||
    contactIn<windup+.025||contactIn>windup+hold*.62)return false;
  state.guardAt=time;
  cancelGroundManeuver(state.movement,time);
  state.meleePressure=0;
  state.stepUntil=time;
  state.stepAt=Math.max(state.stepAt,time+windup+hold+.48);
  return true;
}

export function chooseTitanAttack(state,{time,dist,height,bearing,lateral,clearBreath,canDorsal,clearRush,canPulse=false}){
  if(time<state.recoverUntil){state.decision={at:time,reason:"recovering",scores:[]};return null;}
  const abs=Math.abs(bearing),ready=kind=>time>=state.ready[kind];
  const options=closeCandidates(dist,height,bearing,ready);
  if(canPulse&&state.combatPhase==="rage")options.push(["redPulse",20]);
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
  state.history=state.history.filter(entry=>time-entry.at<=12).slice(-6);
  const ranked=options.map(([kind,raw])=>{
    const penalty=state.history.filter(e=>e.kind===kind).reduce((sum,e)=>sum+(e.outcome==="hit"?.12:.28),0);
    const aggression=state.combatPhase==="rage"?({claw:.30,bite:.34,rush:.24,breath:.32,dorsal:.28}[kind]??0):state.combatPhase==="pressure"?({rush:.15,claw:.15,bite:.15}[kind]??0):0;
    return {kind,score:raw+aggression-Number(kind===state.last)*.9-Math.min(.7,penalty),blocked:false};
  }).sort((a,b)=>b.score-a.score);
  state.decision={at:time,reason:"no eligible skill",scores:ranked};
  for(const option of ranked){
    const {kind}=option;
    if(kind==="breath"&&!clearBreath()||kind==="rush"&&!clearRush()){option.blocked=true;continue;}
    const side=Math.sign(Math.abs(lateral)>7?lateral:bearing)||state.stepSide;
    state.decision.reason="selected "+kind;
    return {kind,side};
  }
  if(ranked.length)state.decision.reason="obstructed";
  return null;
}

export function beginTitanAttack(state,kind,time){
  cancelGroundManeuver(state.movement,time);
  state.ready[kind]=time+cooldown[kind]*(titanPhases[state.combatPhase]?.cooldown??1);
  state.last=kind;
  state.stepUntil=time;
}

export function recordTitanOutcome(state,kind,time,outcome){
  state.history.push({kind,at:time,outcome});
  if(state.history.length>6)state.history.shift();
}
export function finishTitanAttack(state,kind,time,hit,blocked=false){
  recordTitanOutcome(state,kind,time,hit?"hit":blocked?"blocked":"miss");
  const pause=recovery[kind]*(kind==="redPulse"?1:titanPhases[state.combatPhase]?.recovery??1)+(hit?0:.27);
  state.recoverUntil=time+pause;
  state.stepAt=state.recoverUntil+.38;
  state.movement.nextManeuver=Math.max(state.movement.nextManeuver,state.recoverUntil+.10);
  return pause;
}

export function groundTitanMovement(titan,time,delta,dist,phase,clearance){
  const state=titan.tactics,face=Math.atan2(delta[0],delta[2]);
  const bearing=angle(face-titan.yaw);
  if(titan.attack){
    const attack=titan.attack,{kind}=attack.spec;
    if(kind==="rush"){
      const steering=phase<-rushLock;
      const speed=attack.rushStopped?0:rushMotion(phase,attack.rushHitPhase).speed;
      return {yaw:steering?face:attack.rushYaw??titan.yaw,speed,turn:steering?1.14:0};
    }
    if(isCloseAttack(kind)){
      const steer=(kind==="claw"||kind==="bite")&&phase<-.13;
      return {yaw:steer?face:titan.yaw,speed:frontApproach(kind,phase,dist,bearing),turn:steer?1.55:0};
    }
    if(kind==="breath"){
      const aim=attack.breathAim??attack.dir;
      const locked=phase<0&&phase>=-BREATH_LOCK;
      return {yaw:locked?titan.yaw:Math.atan2(aim[0],aim[2]),speed:0,turn:locked?0:phase<0?.86:.43};
    }
    return {yaw:titan.yaw,speed:0,turn:0};
  }
  if(titanGuardPhase(state,time))return {yaw:titan.yaw,speed:0,turn:0};
  if(time<state.recoverUntil||time<titan.stagger){
    return {yaw:titan.yaw,speed:0,turn:0};
  }

  return planGroundMovement(titan,time,delta,dist,clearance);
}
