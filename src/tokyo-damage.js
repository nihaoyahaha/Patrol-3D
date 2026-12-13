import {TOKYO,tokyoBuildingHits} from "./tokyo-layout.js";

export function createTokyoDamage(onCollapse=()=>{}){
  const buildings=new Map(),events=[];
  let revision=0,generation=0;
  function hitBuilding(building,point,power,time,burst=true,fallSide=0){
    const id=building.id,previous=buildings.get(id);
    if(previous?.status==="collapsed")return null;
    const integrity=Math.max(0,(previous?.integrity??100)-power);
    const status=integrity===0?"collapsed":"damaged";
    const ruin=building.ruin??Math.min(19,Math.max(6,building.h*.09));
    const height=building.kind==="link"?building.y+building.h-TOKYO.grade:building.h;
    const state={building,status,integrity,point,hitAt:time,collapsedAt:status==="collapsed"?time:-1,
      scale:ruin/height,fallSide,atomicFire:previous?.atomicFire??false,
      fireAt:previous?.fireAt??(integrity<=60?time:null)};
    buildings.set(id,state);
    if(burst||status==="collapsed"){
      events.push(state);
      if(events.length>48)events.shift();
    }
    revision++;
    if(status==="collapsed")onCollapse(state);
    return state;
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
  function scripted(building,time){
    if(buildings.get(building.id)?.status==="collapsed")return;
    const point=[building.x,TOKYO.grade+building.h*.62,TOKYO.z+building.z];
    const state={building,status:"collapsed",integrity:0,point,hitAt:time,collapsedAt:time,scale:building.ruin/building.h,fireAt:time};
    buildings.set(building.id,state);
    if(time>=0){events.push(state);if(events.length>48)events.shift();}
    revision++;
  }
  return {buildings,events,strike,hitBuilding,igniteAtomic,scripted,
    get revision(){return revision},get generation(){return generation},
    resetRound(){buildings.clear();events.length=0;generation++;revision++;}
  };
}
