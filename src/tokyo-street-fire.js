import {TOKYO,tokyoGround,tokyoRoof} from "./tokyo-layout.js";
import {smooth} from "./math.js";
import {burnRate} from "./tokyo-fire-cycle.js";

export const streetFireStep=44;
export const streetHeatSize=128;
const step=streetFireStep;
const skylineTile=460;
export const skylineFireLimit=6;

export function createStreetFireField(){
  const geometry=new Map(),sources=new Map(),cells=new Map(),districts=new Map();

  function streetCell(col,row){
    const id=col+","+row;
    if(!geometry.has(id)){
      const seed=((Math.imul(col,81937)^Math.imul(row,21211))>>>0)%997/997;
      const x=col*step+Math.sin(seed*61)*7,z=row*step+Math.cos(seed*47)*7;
      const boulevard=z>-1270&&z<846&&Math.abs(x)<128;
      let cell=null;
      if(!(boulevard&&Math.abs(x)<24)&&tokyoGround(x,z+TOKYO.z)>0&&tokyoRoof(x,z+TOKYO.z,1)<TOKYO.grade+3){
        const open=(dx,dz)=>Number(tokyoRoof(x+dx,z+dz+TOKYO.z,2)<TOKYO.grade+3);
        const alongZ=boulevard||open(0,-17)+open(0,17)>=open(-17,0)+open(17,0);
        cell={id,x,z,col,row,alongZ,seed};
      }
      geometry.set(id,cell);
    }
    return geometry.get(id);
  }

  function nearby(building,reach){
    const {id,x,z,w,d}=building;
    const cached=sources.get(id);
    if(cached?.reach===reach)return cached.list;
    const list=[];
    for(let col=Math.ceil((x-w/2-reach-7)/step);col*step<=x+w/2+reach+7;col++){
      for(let row=Math.ceil((z-d/2-reach-7)/step);row*step<=z+d/2+reach+7;row++){
        const cell=streetCell(col,row);
        if(!cell)continue;
        const gap=Math.hypot(Math.max(0,Math.abs(x-cell.x)-w/2),Math.max(0,Math.abs(z-cell.z)-d/2));
        if(gap<reach)list.push({cell,gap});
      }
    }
    sources.set(id,{reach,list});
    return list;
  }

  let revision=-1;
  function update(damage){
    if(revision===damage.revision)return;
    revision=damage.revision;
    cells.clear();
    districts.clear();
    for(const state of damage.buildings.values()){
      if(state.fireAt==null)continue;
      const b=state.building;
      if(b.z<TOKYO.south-150)continue; // Leave the offshore airbase outside the fire field.
      const reach=state.atomicFire?88:state.status==="collapsed"?67:46;
      const heat=state.atomicFire?1:state.status==="collapsed"?.84:.65;
      const key=Math.floor(b.x/skylineTile)+","+Math.floor(b.z/skylineTile);
      const district=districts.get(key)??{x:0,z:0,energy:0,since:state.fireAt};
      district.x+=b.x*heat;
      district.z+=b.z*heat;
      district.energy+=heat;
      district.since=Math.min(district.since,state.fireAt);
      districts.set(key,district);
      for(const {cell,gap} of nearby(b,reach)){
        const at=state.fireAt+.7+gap*.094+cell.seed*.96;
        const strength=heat*(1-.57*smooth(reach*.37,reach,gap));
        const old=cells.get(cell.id);
        if(old){
          old.at=Math.min(old.at,at);
          old.strength=Math.max(old.strength,strength);
        }else cells.set(cell.id,{...cell,at,strength});
      }
    }
  }

  function visible(x,z,time,limit){
    const near=[];
    for(const cell of cells.values()){
      if(cell.at>time+.36)continue;
      const distance=Math.hypot(cell.x-x,cell.z-z);
      if(distance>1880)continue;
      near.push({cell,distance});
    }
    near.sort((a,b)=>a.distance-b.distance);
    return near.slice(0,limit);
  }

  function skyline(x,z,time,severity=1){
    const fronts=[];
    for(const {x:sumX,z:sumZ,energy,since} of districts.values()){
      const sourceX=sumX/energy,sourceZ=sumZ/energy;
      const distance=Math.hypot(sourceX-x,sourceZ-z);
      const strength=(1-Math.exp(-energy*.21))*smooth(0,8,time-since)*(1-smooth(6600,9200,distance))
        *(.47+.53*severity);
      if(strength<=.005)continue;
      fronts.push({x:sourceX,z:sourceZ,radius:330+170*strength,strength,weight:strength/(1+distance*.00038)});
    }
    fronts.sort((a,b)=>b.weight-a.weight);
    return fronts.slice(0,skylineFireLimit);
  }

  function writeHeat(data,time,severity=1){
    data.fill(0);
    const half=streetHeatSize/2;
    for(const {col,row,at,strength,seed} of cells.values()){
      const heat=strength*smooth(0,3.4,time-at)*burnRate(seed,time-at,severity);
      if(heat<.008)continue;
      for(let dz=-1;dz<=1;dz++){
        for(let dx=-1;dx<=1;dx++){
          const x=col+dx+half,z=row+dz+half;
          if(x<=0||z<=0||x>=streetHeatSize-1||z>=streetHeatSize-1)continue;
          const address=z*streetHeatSize+x;
          const weight=dx&&dz ? .12 : dx||dz ? .28 : .74;
          data[address]=Math.min(255,data[address]+Math.round(heat*weight*255));
        }
      }
    }
  }

  return {update,visible,skyline,writeHeat};
}
