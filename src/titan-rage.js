import {clamp,smooth} from "./math.js";
export const titanPhases={
  normal:{label:"常规",speed:1,cooldown:1,recovery:1},
  pressure:{label:"压迫",speed:1.10,cooldown:.90,recovery:.95},
  rage:{label:"红莲狂暴",speed:1.22,cooldown:.80,recovery:.86}
};
export const redPulse={kind:"redPulse",label:"红莲能量脉冲",wind:1.65,strike:1.18,range:300,ceiling:120,
  damage:20,recovery:1.65,cooldown:0,speed:270,life:1.10,jumpClearance:44,thickness:18};
export function createTitanRage(){
  return {phase:"normal",enteredAt:-Infinity,pulseSpent:false,pulseFired:false};
}
export function phaseForHealth(hp,maxHp){
  const ratio=clamp(hp/Math.max(1,maxHp),0,1);
  return ratio<=.30?"rage":ratio<=.70?"pressure":"normal";
}
export function updateTitanRage(state,hp,maxHp,time,groundCombat){
  if(!groundCombat||hp<=0)return null;
  const next=phaseForHealth(hp,maxHp);
  if(next===state.phase)return null;
  state.phase=next;state.enteredAt=time;return next;
}
export function canRedPulse(state,dist,height){
  return state.phase==="rage"&&!state.pulseSpent&&dist<=redPulse.range*.88&&height<redPulse.ceiling;
}
export function spendRedPulse(state){
  if(state.phase!=="rage"||state.pulseSpent)return false;
  state.pulseSpent=true;return true;
}
export function pulseRadius(age){return Math.min(redPulse.range,8+redPulse.speed*Math.max(0,age));}
export function redPulseContact(dist,height,age,dt){
  if(age<0||age>redPulse.life||height>=redPulse.jumpClearance||dist>redPulse.range)return false;
  const outer=pulseRadius(age),inner=pulseRadius(Math.max(0,age-dt));
  return dist<=outer+redPulse.thickness&&dist>=Math.max(0,inner-redPulse.thickness);
}
export function rageGlow(state,attack,phase,time,enabled=true){
  if(!enabled||state?.phase!=="rage")return 0;
  const entry=.23*(1-smooth(.15,1.2,time-state.enteredAt));
  const charging=attack?.spec.kind==="redPulse"?(phase<0?.52*smooth(-redPulse.wind,0,phase):.52*(1-smooth(0,redPulse.life,phase))):0;
  return clamp(.35+.08*Math.sin(time*7)+entry+charging,0,1);
}
export function redPulsePose(kind,phase){
  return kind==="redPulse"?smooth(-redPulse.wind,-.13,phase)*(1-smooth(.04,.65,phase)):0;
}
