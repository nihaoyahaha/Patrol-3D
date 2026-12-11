import {TAU,smooth} from "./math.js";

export const rushAttack={kind:"rush",label:"压肩冲撞",wind:.92,strike:1.11,range:330,ceiling:105};
export const rushLock=.33;
export const rushCarryTime=.49;
export const groundTailAttack={kind:"tail",label:"回旋扫尾",wind:1.28,strike:1.30,range:232,ceiling:137};
export const tailFootsteps=[
  [[-.18,.27,.21,17],[.38,.66,.69,17],[.79,1.08,1,13]],
  [[.15,.47,.49,18],[.58,.89,.93,18],[.98,1.21,1,8]]
];

export function rushMotion(phase,impact,blocked=false){
  const load=smooth(-rushAttack.wind,-.26,phase)*(1-smooth(-.11,.16,phase));
  const stopped=impact===undefined?0:smooth(0,.13,phase-impact);
  const follow=impact===undefined||blocked?0:1-smooth(rushCarryTime,rushCarryTime+.19,phase-impact);
  const drive=Math.max(smooth(-.055,.18,phase)*(1-smooth(.70,1.01,phase))*(1-stopped),.89*follow);
  const brake=impact===undefined?smooth(.65,.88,phase)*(1-smooth(1.03,1.37,phase)):
    blocked?stopped*(1-smooth(.35,.58,phase-impact)):
      smooth(rushCarryTime,rushCarryTime+.16,phase-impact)*(1-smooth(rushCarryTime+.24,rushCarryTime+.42,phase-impact));
  return {load,drive,brake,follow,speed:272*drive};
}

export const rushBrakeAt=attack=>attack.rushHitPhase===undefined||attack.rushStopped?
  .82:Math.max(.82,attack.rushHitPhase+rushCarryTime+.12);
export const rushEnd=attack=>Math.max(attack.spec.strike,rushBrakeAt(attack)+.20);
export const rushContact=phase=>phase>=.08&&phase<=.84;
export const tailContact=phase=>phase>=.16&&phase<=1.16;

const tailSpin=phase=>smooth(-.045,1.04,phase);
const tailCoil=phase=>smooth(-groundTailAttack.wind,-.26,phase)*(1-smooth(-.12,.10,phase));

export function tailTurn(phase){
  return .38*tailCoil(phase)-TAU*tailSpin(phase);
}

export function tailLag(phase,joint){
  const delay=.035+joint*.018;
  const follow=tailSpin(phase-delay);
  const carry=smooth(.72+delay,1.04+delay,phase)*(1-smooth(1.04+delay,1.30+delay,phase));
  return -TAU*(tailSpin(phase)-follow)-(.16+joint*.046)*tailCoil(phase)+(.12+joint*.072)*carry;
}
