import {angle,clamp,mix,smooth} from "./math.js";
import {TOKYO,TOKYO_BLOCKS,tokyoBuildingMasses} from "./tokyo-layout.js";

export const TITAN_BREATH_DURATION=4;
export const RAID_BREATH_ARC=.19;
export const CITY_BREATH_PITCH={low:-.65,high:.60};

export const streetSweep={
  approach:1080,
  wind:1.83,
  strike:TITAN_BREATH_DURATION,
  range:3000,
  east:TOKYO_BLOCKS[1],
  west:TOKYO_BLOCKS[0]
};

export function breathSweepOffset(phase,side,halfArc){
  return side*halfArc*(2*clamp(phase/TITAN_BREATH_DURATION,0,1)-1);
}

// A loop through the boulevard and its southern turn, clear of the expressway.
export const cityRaidRoute=[
  [24,TOKYO.z+302],[22,TOKYO.z+36],[12,TOKYO.z-240],[-48,TOKYO.z-348],
  [-69,TOKYO.z-288],[-65,TOKYO.z-100],[-64,TOKYO.z+128],[-51,TOKYO.z+272]
];

export function sweepBearing(base,progress){
  const {east,west}=streetSweep;
  const bearing=building=>Math.atan2(building.x-base[0],TOKYO.z+building.z-base[2]);
  const start=bearing(east),end=bearing(west);
  return start+angle(end-start)*progress;
}

export function breathTargetPoint(building,fraction){
  const want=TOKYO.grade+building.h*fraction;
  const tiers=tokyoBuildingMasses(building);
  let best=null,gap=Infinity;
  for(const tier of tiers){
    const y=clamp(want,tier.y+tier.h*.13,tier.y+tier.h*.86);
    const distance=Math.abs(y-want);
    if(distance<gap){gap=distance;best=[tier.x,y,TOKYO.z+tier.z];}
  }
  return best??[building.x,want,TOKYO.z+building.z];
}

const bearingTo=(from,to)=>Math.atan2(to[0]-from[0],to[2]-from[2]);
export function breathPitch(from,to){
  return clamp(Math.atan2(to[1]-from[1],Math.hypot(to[0]-from[0],to[2]-from[2])),CITY_BREATH_PITCH.low,CITY_BREATH_PITCH.high);
}

export function planStreetBreath(from,buildings,available){
  const first=breathTargetPoint(streetSweep.east,.72),last=breathTargetPoint(streetSweep.west,.95);
  const start=bearingTo(from,first),arc=angle(bearingTo(from,last)-start);
  function lowPass(center){
    let target=null,score=Infinity;
    for(const building of buildings){
      if(building.h>112||!available(building))continue;
      const range=Math.hypot(building.x-from[0],TOKYO.z+building.z-from[2]);
      if(range<195||range>910)continue;
      const point=breathTargetPoint(building,.65);
      const position=angle(bearingTo(from,point)-start)/arc;
      const delta=Math.abs(position-center);
      if(delta>.105)continue;
      const weight=delta*230+building.h*.22+Math.abs(range-470)*.049;
      if(weight<score){target=point;score=weight;}
    }
    return target;
  }
  return {first,last,arc,lowEast:lowPass(.30),lowWest:lowPass(.77)};
}

export function streetBreathAim(path,from,progress){
  const start=bearingTo(from,path.first);
  // Keep the original direction of the sweep if the moving muzzle crosses the line between the two towers.
  const arc=path.arc+angle(bearingTo(from,path.last)-start-path.arc);
  function lowKnot(target,at,lo,hi){
    if(!target)return [at,-.24];
    const reference=at*arc;
    const direction=reference+angle(bearingTo(from,target)-start-reference);
    return [clamp(direction/arc,lo,hi),breathPitch(from,target)];
  }
  const [east,pitchEast]=lowKnot(path.lowEast,.30,.13,.47);
  const [west,pitchWest]=lowKnot(path.lowWest,.77,.62,.91);
  const knots=[[0,breathPitch(from,path.first)],[east,pitchEast],[.55,.045],[west,pitchWest],[1,breathPitch(from,path.last)]];
  for(let i=1;i<knots.length;i++){
    const [end,p2]=knots[i];
    if(progress>end&&i<knots.length-1)continue;
    const [begin,p1]=knots[i-1];
    return {yaw:start+arc*progress,pitch:mix(p1,p2,smooth(begin,end,progress))};
  }
}

export function sweepHeadPitch(phase,aim){
  if(phase>=0)return aim;
  const lift=.55*smooth(-streetSweep.wind,-1.05,phase);
  return mix(lift,aim,smooth(-.78,0,phase));
}

// Tokyo Boulevard's two rows of lights and the lamps beside its crossing.
export function sweepLampCut(x,z,height){
  if(height>TOKYO.grade+1||Math.abs(x)>145||z< -325||z> -105)return null;
  return clamp((streetSweep.east.x-x)/(streetSweep.east.x-streetSweep.west.x)+(z+215)*.0012,.08,.94);
}
