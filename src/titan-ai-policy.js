import {angle,axes,clamp,unit} from "./math.js";
export const groundBreathTracking={windYaw:1.15,windPitch:.85,activeYaw:.43,activePitch:.36,response:5};
export function trackGroundBreath(current,target,phase,dt,lock=.34){
  if(phase<0&&phase>=-lock)return current.slice();
  const [x,y,z]=unit(current),[tx,ty,tz]=unit(target);
  const yaw=Math.atan2(x,z),pitch=Math.asin(clamp(y,-1,1));
  const rate=groundBreathTracking,active=phase>=0;
  const k=1-Math.exp(-rate.response*Math.max(0,dt));
  const step=(error,speed)=>clamp(error*k,-speed*Math.max(0,dt),speed*Math.max(0,dt));
  return axes(yaw+step(angle(Math.atan2(tx,tz)-yaw),active?rate.activeYaw:rate.windYaw),
    pitch+step(Math.asin(clamp(ty,-1,1))-pitch,active?rate.activePitch:rate.windPitch)).forward;
}
export function titanHitReaction(attack,phase,force){
  const threshold=attack?.ground?(phase<0?145:250):125;
  const interrupt=force>=threshold;
  const resisted=Boolean(attack?.ground)&&phase>=0&&!interrupt;
  return {interrupt,resisted,knockScale:resisted?.18:1};
}
export function titanState(titan,time,phase,guardPhase){
  if(titan.dead>=0)return "dead";
  if(titan.attack)return phase<0?"windup":"active";
  if(guardPhase)return "guard-"+guardPhase;
  if(time<titan.stagger)return "stagger";
  if(time<titan.tactics.recoverUntil)return "recovery";
  return "movement";
}
