import {blend,clamp} from "./math.js";

export const TITAN_DEFEAT={blast:.50,vanish:.66,result:2.30,smoke:3.8};
export const GIANT_VICTORY={portraitAt:TITAN_DEFEAT.result,turn:.62,hold:1.5,landedAt:1.40};
export const GIANT_DEFEAT_HOLD=.9;
export const GIANT_FALL_END=1.46;

export function sampleGiantFall(profile,age){
  const last=profile.frames.length-1;
  const frame=clamp(age*profile.fps,0,last);
  const i=Math.floor(frame);
  return blend(profile.frames[i],profile.frames[Math.min(i+1,last)],frame-i);
}

