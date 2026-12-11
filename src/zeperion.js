import {add,axes,blend,local,smooth} from "./math.js";

export const ZEPERION_WIND=4.08,ZEPERION_END=6.08,ZEPERION_RECOVERY=.92;
export const ZEPERION_STRIDE=26;
const STEP_START=ZEPERION_WIND-.34;

// Wrist coordinates relative to the centre of the shoulders (right, up, forward).
const brace=[[-2,-5,18],[12,14,19]];
const poses=[
  [0,[-10,-7,19],[12,-3,17]],
  [.72,[-23,-25,1],[23,-25,1]],
  [1.10,[-19,-17,12],[19,-15,11]],
  [1.45,[5,-3,26],[-6,2,25]],
  [2.04,[5,-3,26],[-6,2,25]],
  [2.86,[-50,0,5],[50,0,5]],
  [3.16,[-50,0,5],[50,0,5]],
  [3.49,[-35,26,3],[35,26,3]],
  [3.67,[-19,34,5],[19,34,5]],
  [3.79,[-15,30,11],[18,33,10]],
  [3.96,...brace],
  [ZEPERION_WIND,...brace],
  [4.17,[-2,-6,14],[12,13,15]],
  [4.36,...brace]
];

function bodyMotion(age,returnStep=0){
  const gather=smooth(.24,1.3,age)*(1-smooth(2.02,2.80,age));
  const coil=smooth(3.18,3.74,age)*(1-smooth(3.78,4.04,age));
  const lock=smooth(3.86,4.07,age);
  const kick=smooth(4.08,4.17,age)*(1-smooth(4.17,4.46,age));
  const settle=smooth(4.27,4.58,age)*(1-smooth(5.80,ZEPERION_END,age));
  const step=smooth(STEP_START,ZEPERION_WIND,age)*(1-returnStep);
  const load=smooth(STEP_START+.13,ZEPERION_WIND+.10,age)*(1-returnStep);
  const catchWeight=load*(1-smooth(ZEPERION_WIND+.10,ZEPERION_WIND+.35,age));
  return {step,footLift:8*Math.sin(Math.PI*step),sink:8.5*load+2*catchWeight,
    forward:12*load,shift:3*load-1.8*Math.sin(Math.PI*step),
    pitch:.018*gather-.02*coil+.045*lock+.15*load-.06*kick+.018*settle,
    shoulders:.6*gather-.45*coil+.8*lock-.65*kick};
}

export function zeperionPose(hero,time){
  if(hero.phase!=="giant")return null;
  const age=time-hero.beamStart;
  if(hero.beamEnded){
    const recover=time-hero.beamFinishAt;
    if(!(recover>=0&&recover<ZEPERION_RECOVERY)||hero.swing||hero.moveStep||hero.air||
       hero.speed>19)return null;
    const k=smooth(.14,.72,recover);
    return {hands:[blend(brace[0],[-15,-14,16],k),blend(brace[1],[17,-6,18],k)],age,
      ...bodyMotion(hero.beamFinishAt-hero.beamStart,smooth(.13,.67,recover)),
      weight:1-smooth(.24,ZEPERION_RECOVERY,recover),charge:0,spread:0,brace:1-k,recoil:0};
  }
  const next=poses.findIndex(([at])=>at>age);
  const start=next<0?poses.at(-1):poses[Math.max(0,next-1)],end=next<0?start:poses[next];
  const t=start===end?1:smooth(start[0],end[0],age);
  return {hands:[blend(start[1],end[1],t),blend(start[2],end[2],t)],age,...bodyMotion(age),
    weight:smooth(0,.49,age),charge:smooth(.93,1.46,age)*(1-smooth(3.74,ZEPERION_WIND,age)),
    spread:smooth(2.04,2.86,age)*(1-smooth(3.56,3.96,age)),
    brace:smooth(3.68,3.96,age),recoil:smooth(ZEPERION_WIND,4.17,age)*(1-smooth(4.19,4.40,age))};
}

// The skinned renderer uses its actual elbow/wrist segment. Combat and unrigged
// models use its nominal location relative to the standing character.
export function zeperionOrigin(hero,time){
  const pose=zeperionPose(hero,time),wrist=pose?.hands[1]??brace[1];
  return add(hero.p,local([wrist[0]-5,wrist[1]+94-(pose?.sink??0),
    wrist[2]+2+(pose?.forward??0)+18*(pose?.pitch??0)],axes(hero.yaw,0)));
}
