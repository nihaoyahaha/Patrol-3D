import {clamp,mix} from "./math.js";

// Source frame numbers at 30 fps. Only these change when a clip is replaced.
const clips={
  cross:{name:"Cross Punch",frames:[14,25,34,59]},
  hook:{name:"Hook Punch",frames:[13,25,34,65]},
  mmaKick1:{name:"Mma Kick (1)",frames:[9,17,30,49]},
  roundhouse:{name:"Roundhouse Kick",frames:[13,20,31,61]},
  mmaKick:{name:"Mma Kick",frames:[7,13,23,46]},
  flyingKick:{name:"Flying Kick",frames:[1,10,14,29,46]}
};

export const attackClipNames=Object.values(clips).map(clip=>clip.name);
export const attackClipName=move=>clips[move.id].name;

export function sampleAttackClip(move,elapsed,duration){
  const {frames}=clips[move.id];
  const times=[0,move.windupEnd,...move.contacts.map(contact=>contact.at)];
  if(move.landingAt!==undefined)times.push(move.landingAt);
  times.push(move.recoveryEnd);
  for(let i=1;i<times.length;i++){
    if(elapsed<=times[i]){
      const progress=clamp((elapsed-times[i-1])/(times[i]-times[i-1]),0,1);
      return Math.min(duration,mix(frames[i-1],frames[i],progress)/30);
    }
  }
  return Math.min(duration,frames.at(-1)/30);
}
