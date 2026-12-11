import {rushLock} from "./titan-melee.js";

export const BREATH_LOCK=.34;
export const SWEEP_LOCK=.42;

export function titanCue(kind,phase,ground=false){
  if(phase>=0)return null;
  if(kind==="breath"&&phase>=-BREATH_LOCK)return "locked";
  if(ground&&kind==="rush"&&phase>=-rushLock)return "rush";
  if(ground&&kind==="tail"&&phase>=-SWEEP_LOCK)return "sweep";
  return null;
}
