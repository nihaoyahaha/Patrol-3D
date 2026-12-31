import {stumpHeight} from "./uproot.js";
import {TOKYO,TOKYO_COLLAPSE_TIME,tokyoBuildingHits} from "./tokyo-layout.js";
import {isCityBuilding,recordBreach} from "./tokyo-fracture.js";

// A failed facade folds toward the breach. The staged avenue sequence supplies
// its own direction, and a secondary impact inherits the incoming momentum.
function fallDirection(state,source){
  const {building:b,point,fallSide}=state;
  if(source)return [source.fallX,source.fallZ];
  if(fallSide)return [Math.sign(fallSide),0];
  const x=point[0]-b.x,z=point[2]-TOKYO.z-b.z,length=Math.hypot(x,z);
  return length>.01?[x/length,z/length]:[b.x>0?-1:1,0];
}

const maxPending=48,maxPerTick=4,maxDepth=2;

export function createTokyoDamage(onCollapse=()=>{},disaster){
  const buildings=new Map(),events=[],pending=[];
  let revision=0,generation=0;
  function hitBuilding(building,point,power,time,burst=true,fallSide=0,source=null){
    const id=building.id,previous=buildings.get(id);
    if(previous?.status==="collapsed")return null;
    const integrity=Math.max(0,(previous?.integrity??100)-power);
    const status=integrity===0?"collapsed":"damaged";
    const ruin=building.ruin??Math.min(19,Math.max(6,building.h*.09));
    const height=building.kind==="link"?building.y+building.h-TOKYO.grade:building.h;
    const state={building,status,integrity,point,hitAt:time,collapsedAt:status==="collapsed"?time:-1,
      scale:ruin/height,fallSide,atomicFire:previous?.atomicFire??false,
      chainDepth:source?source.chainDepth+1:0,fallX:0,fallZ:0,
      fireAt:previous?.fireAt??(integrity<=60?time:null)};
    if(isCityBuilding(building)){
      [state.fallX,state.fallZ]=fallDirection(state,source);
      if(status==="collapsed"&&pending.length<maxPending)pending.push(state);
    }
    recordBreach(state,previous);
    buildings.set(id,state);
    disaster?.damage(state,previous);
    if(burst||status==="collapsed"){
      events.push(state);
      if(events.length>48)events.shift();
    }
    revision++;
    if(status==="collapsed")onCollapse(state);
    return state;
  }
  // Test one local sweep as each falling section reaches the street. Query the
  // same spatial index as combat, leaving already scheduled breath hits alone.
  function settleFalls(time,reserved,onRoadImpact){
    let budget=maxPerTick;
    for(let i=0;i<pending.length&&budget>0;i++){
      const state=pending[i],{building:b,fallX:dx,fallZ:dz,chainDepth}=state;
      if(time-state.collapsedAt<.70+.30*Math.min(1,b.h/200))continue;
      pending.splice(i--,1);budget--;
      const edge=.5/Math.max(Math.abs(dx)/b.w,Math.abs(dz)/b.d);
      const reach=Math.min(.30*b.h,50),radius=Math.min(21,5+.13*Math.min(b.w,b.d)+.038*b.h);
      const x=b.x+dx*edge,z=TOKYO.z+b.z+dz*edge;
      const tip=[x+dx*reach,TOKYO.grade+1,z+dz*reach];
      onRoadImpact?.(tip,radius);
      if(chainDepth>=maxDepth)continue;
      const from=[x,TOKYO.grade+Math.min(b.h*.31,32),z];
      const force=(.37+.63*Math.min(1,b.h/150))*(chainDepth===0?1:.54);
      let remaining=2;
      for(const {building,point,distance} of tokyoBuildingHits(from,tip,radius,buildings,time)){
        if(!isCityBuilding(building)||distance>radius||reserved?.has(building.id))continue;
        if(buildings.get(building.id)?.status==="collapsed")continue;
        const forward=(point[0]-x)*dx+(point[2]-z)*dz;
        if(forward<-.5)continue;
        const decay=1-.60*Math.min(1,Math.max(0,forward)/(reach+radius));
        const leverage=Math.min(1.20,.85+.18*b.h/Math.max(30,building.h));
        const power=force*leverage*decay*(remaining===2?139:74);
        hitBuilding(building,point,power,time,true,0,state);
        if(--remaining===0)break;
      }
    }
  }
  function igniteAtomic(building,point,power,time,burst,fallSide=0){
    const state=hitBuilding(building,point,power,time,burst,fallSide);
    if(state){
      state.atomicFire=true;
      state.fireAt??=time;
    }
    return state;
  }
  function strike(from,to,radius,power,time,hitByMove=null,limit=5){
    const hits=tokyoBuildingHits(from,to,radius,buildings,time);
    const splash=from===to&&radius>0;
    let affected=0,collapsed=0;
    for(const {building,point,t,distance} of hits){
      const id=building.id,previous=buildings.get(id);
      if(previous?.status==="collapsed"||time<(previous?.hitAt??-Infinity)+.22||hitByMove?.has(id))continue;
      hitByMove?.add(id);
      const attenuation=splash?1-.45*Math.min(1,distance/radius):1-.34*t;
      if(hitBuilding(building,point,power*attenuation,time).status==="collapsed")collapsed++;
      if(++affected===limit)break;
    }
    return {affected,collapsed};
  }
  // Suppress the normal side-fall and chain reaction. The lifted shell now
  // owns the upper floors. Only the fractured plinth remains in the city.
  function uproot(building,time){
    const previous=buildings.get(building.id);
    if(previous?.status==="collapsed")return false;
    const point=[building.x,TOKYO.grade+stumpHeight,building.z+TOKYO.z];
    const state={building,status:"collapsed",uprooted:true,integrity:0,point,hitAt:time,
      collapsedAt:time-TOKYO_COLLAPSE_TIME,scale:stumpHeight/building.h,
      fireAt:time+.8,chainDepth:0,fallSide:0,fallX:0,fallZ:0};
    disaster?.damage(state,previous);
    buildings.set(building.id,state);
    revision++;
    return true;
  }
  function scripted(building,time){
    if(buildings.get(building.id)?.status==="collapsed")return;
    const point=[building.x,TOKYO.grade+building.h*.62,TOKYO.z+building.z];
    const state={building,status:"collapsed",integrity:0,point,hitAt:time,collapsedAt:time,scale:building.ruin/building.h,
      fireAt:time,chainDepth:0,fallSide:0,fallX:0,fallZ:1};
    disaster?.damage(state,buildings.get(building.id));
    buildings.set(building.id,state);
    if(time>=0){events.push(state);if(events.length>48)events.shift();}
    revision++;
  }
  return {buildings,events,strike,hitBuilding,igniteAtomic,uproot,scripted,settleFalls,disaster,
    get revision(){return revision},get generation(){return generation},
    resetRound(){buildings.clear();events.length=pending.length=0;disaster?.reset();generation++;revision++;}
  };
}
