import {angle,clamp,mix,smooth} from "./math.js";
import {titanPhases} from "./titan-rage.js";

export const groundMoveConfig={gap:92,close:116,mid:190,far:260,routeInterval:.18,stuckTime:.90,escapeTime:1.30};
export function createGroundMovement(time){
  return {mode:"idle",reason:"initial",until:time,commitUntil:time,nextManeuver:time+.9,side:1,
    routeAt:-Infinity,routeYaw:null,routeWanted:null,routeClear:0,blocked:false,demand:0,actual:0,
    stuck:0,escapeUntil:time,escapeSide:-1,escapes:0};
}
export function cancelGroundManeuver(move,time){
  move.mode="idle";move.until=move.commitUntil=move.escapeUntil=time;
  move.nextManeuver=Math.max(move.nextManeuver,time+.4);
  move.routeAt=-Infinity;move.routeYaw=move.routeWanted=null;move.routeClear=0;
  move.blocked=false;move.demand=move.actual=move.stuck=0;
}
export function movementPausesAttack(move,time){
  return !!move&&time<move.commitUntil;
}

// Query clearance in world units along a heading; the callback samples the
// same terrain/roof obstacle field as physical movement. No global teleport.
export function chooseGroundRoute(wanted,preferred,clearance,directMinimum=72){
  const direct=clearance(wanted);
  if(direct>=directMinimum)return {yaw:angle(wanted),clear:direct};
  let best={yaw:angle(wanted),clear:direct,score:direct};
  for(const offset of [.55,-.55,1.05,-1.05,1.57,-1.57,2.3,-2.3,Math.PI]){
    const yaw=angle(wanted+offset),clear=clearance(yaw);
    const score=clear-17*Math.abs(offset)+(Math.sign(offset)===preferred?5:0);
    if(clear>=24&&(best.clear<24||score>best.score))best={yaw,clear,score};
  }
  return {yaw:best.yaw,clear:best.clear};
}
export function planGroundMovement(titan,time,delta,dist,clearance=()=>100){
  const state=titan.tactics,move=state.movement;
  const face=Math.atan2(delta[0],delta[2]),bearing=angle(face-titan.yaw);
  const ready=kind=>time>=state.ready[kind];
  const closeReady=ready("claw")||ready("bite");
  const rangedReady=ready("breath")||ready("rush")||ready("dorsal");
  const pressure=state.meleePressure>=2&&time-state.lastMeleeHit<2.5;
  const recentMiss=state.history.at(-1)?.outcome==="miss"&&time-state.history.at(-1).at<3;
  let mode=move.mode,reason=move.reason,wanted=face,demand=0;
  const endManeuver=()=>{
    move.until=move.commitUntil=time;
    move.nextManeuver=Math.max(move.nextManeuver,time+2.6);
    mode="idle";
  };
  if(move.escapeUntil>time){
    mode="escape";reason="low movement progress";
    wanted=angle(face+move.escapeSide*2.12);demand=58;
  }else{
    if(mode==="escape")endManeuver();
    if((mode==="retreat"||mode==="orbit")&&(time>=move.until||dist>265||
      mode==="retreat"&&dist>=195||mode==="orbit"&&dist<96))endManeuver();
    if(mode!=="retreat"&&mode!=="orbit"){
      const readyToMove=time>=move.nextManeuver;
      if(readyToMove&&dist<153&&(pressure||!closeReady&&rangedReady)){
        mode="retreat";reason=pressure?"recent melee pressure":"create ranged attack space";
        move.until=time+1.25;move.commitUntil=time+.46;
      }else if(readyToMove&&dist>=103&&dist<245&&(!closeReady||dist>138||recentMiss)){
        mode="orbit";reason=recentMiss?"change attack angle":"reposition to flank";
        move.side*=-1;
        const first=clearance(angle(face+move.side*1.43));
        const other=clearance(angle(face-move.side*1.43));
        if(other>first+18)move.side*=-1;
        move.until=time+1.12;move.commitUntil=time+.42;
      }else if(dist>143||dist>121&&closeReady){
        mode=dist>groundMoveConfig.far?"pursue":"approach";
        reason=dist>groundMoveConfig.far?"close long distance":"enter melee range";
      }else{
        mode="hold";reason="maintain attack distance";
      }
    }
    if(mode==="retreat"){
      wanted=angle(face+Math.PI);demand=56;
    }else if(mode==="orbit"){
      // Slight inward/outward bias prevents orbiting away from attack range.
      const offset=mix(1.77,1.12,smooth(108,230,dist));
      wanted=angle(face+move.side*offset);demand=46;
    }else if(mode==="pursue"||mode==="approach"){
      demand=mix(38,132,smooth(143,700,dist))*smooth(103,152,dist);
      demand*=1-.62*smooth(.55,2.2,Math.abs(bearing));
    }else if(dist>groundMoveConfig.close){
      demand=20*smooth(groundMoveConfig.close,143,dist);
    }
  }
  const changed=mode!==move.mode;
  if(demand>0&&(changed||move.routeYaw===null||time>=move.routeAt||
      Math.abs(angle(wanted-move.routeWanted))>.46)){
    // Near the duel gap, a short clear path is enough for a controlled
    // approach. Longer probes would otherwise mistake the hero for a wall.
    const minimum=(mode==="approach"||mode==="hold")&&dist<185?24:72;
    const route=chooseGroundRoute(wanted,mode==="escape"?move.escapeSide:move.side,clearance,minimum);
    move.routeYaw=route.yaw;move.routeClear=route.clear;move.routeWanted=wanted;
    move.routeAt=time+groundMoveConfig.routeInterval;
  }
  demand*=titanPhases[state.combatPhase]?.speed??1;
  move.mode=mode;move.reason=reason;move.demand=demand;
  move.blocked=demand>0&&move.routeClear<24;
  const speed=move.blocked?0:demand*mix(.35,1,smooth(24,72,move.routeClear));
  return {yaw:face,travelYaw:demand>0?(move.routeYaw??wanted):face,speed,turn:mode==="pursue"?1.75:1.9,
    tactical:true,mode,demand};
}

// Accumulate only when movement was requested but actual collision-limited
// displacement failed. No false stuck timer during guard/attack/recovery.
export function noteGroundTravel(move,time,dt,travel,plan){
  if(!plan?.tactical)return;
  const actual=Math.hypot(travel[0],travel[2])/Math.max(dt,.001);
  move.actual=actual;
  const projected=(travel[0]*Math.sin(plan.travelYaw)+travel[2]*Math.cos(plan.travelYaw))/Math.max(dt,.001);
  if(plan.demand>=28&&(move.blocked||projected<Math.max(6,plan.demand*.22)))move.stuck+=dt;
  else move.stuck=Math.max(0,move.stuck-dt*2.5);
  if(move.stuck>=groundMoveConfig.stuckTime&&time>=move.escapeUntil){
    move.stuck=0;move.escapes++;move.escapeSide*=-1;
    move.escapeUntil=time+groundMoveConfig.escapeTime;move.commitUntil=time+.48;
    move.routeAt=-Infinity;
  }
}
