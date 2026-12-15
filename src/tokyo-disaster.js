import {smooth} from "./math.js";
import {TOKYO,TOKYO_BLOCKS,TOKYO_RAID_SITES,tokyoGround} from "./tokyo-layout.js";
import {isCityBuilding} from "./tokyo-fracture.js";
import {fuelSeed} from "./tokyo-fire-cycle.js";

// Districts share a feeder. Geometry is fixed, failures and timing belong to a round.
// Coordinates here and on impacts are world-space (+Z north).
const cell=224;
const key=(col,row)=>col+row*1024;
const index=n=>Math.round(n/cell);
const grid=new Map();
for(const b of [...TOKYO_RAID_SITES,...TOKYO_BLOCKS]){
  const id=key(index(b.x),index(b.z));
  if(!grid.has(id))grid.set(id,[]);
  grid.get(id).push(b.id);
}
const loss=b=>b?1-b.integrity/100:0;
const voltageDrop=(line,t)=>line.from+(line.to-line.from)*smooth(0,1.6,t-line.at);

export function createTokyoDisaster(){
  const impacts=[],glass=[],districts=new Map(),recent=new Map(),shattered=new Set();
  let impactOffset=0,nextFlare=0;
  const fuel=[];
  // One opportunity per burning structure. Offscreen flashes expire without
  // being banked up for when the player reaches the city.
  function takeFlare(time,observer,buildings){
    if(!fuel.length||time<nextFlare)return;
    let best=-1,range=970;
    for(let i=fuel.length-1;i>=0;i--){
      const {id,at}=fuel[i];
      if(at>time)continue;
      const state=buildings.get(id);
      if(!state||time-at>2.4){
        fuel.splice(i,1);
        if(best>i)best--;
        continue;
      }
      const b=state.building;
      if(time-state.hitAt<2)continue;
      const d=Math.hypot(b.x-observer[0],TOKYO.z+b.z-observer[2]);
      if(d<range){range=d;best=i;}
    }
    if(best<0)return;
    const state=buildings.get(fuel.splice(best,1)[0].id);
    nextFlare=time+.94;
    state.flareAt=time;
    return state;
  }
  function shatter(building,point,t){
    if(shattered.has(building.id))return;
    shattered.add(building.id);
    glass.push({building,point,t});
  }
  let destruction=0,severity=0,ceiling=0,changedAt=-Infinity;
  function damage(state,previous){
    const {building:b,hitAt:t}=state;
    if(!isCityBuilding(b))return;
    if(state.fireAt!=null&&previous?.fireAt==null){
      const seed=fuelSeed(b.id);
      if(seed<.31)fuel.push({id:b.id,at:state.fireAt+5+seed*34});
    }
    const increment=loss(state)-loss(previous);
    if(increment<=0)return;
    destruction+=increment;
    const i=index(b.x),j=index(b.z);
    for(let col=i-2;col<=i+2;col++)for(let row=j-2;row<=j+2;row++){
      const range=Math.hypot(b.x-cell*col,b.z-cell*row);
      const stress=(1-smooth(75,473,range))*increment;
      if(stress<.002)continue;
      const id=key(col,row);
      let line=districts.get(id);
      if(!line){
        line={stress:0,from:0,to:0,at:-Infinity,owners:grid.get(id)??[]};
        districts.set(id,line);
      }
      line.stress+=stress;
      const target=.985*(1-Math.exp(-line.stress*.64));
      if(target-line.to<.01)continue;
      if(t-line.at>.65){
        line.from=voltageDrop(line,t);
        line.at=t+.045+range*.0019;
      }
      line.to=target;
      changedAt=t;
    }
  }
  function powerAt(x,z,time){
    const line=districts.get(key(index(x),index(z-TOKYO.z)));
    return line?1-voltageDrop(line,time):1;
  }
  function impact(x,z,radius,t,kind){
    if(tokyoGround(x,z)<=0)return false;
    // Coalesce overlapping samples of the same moving shock front.
    const spacing=Math.max(9,radius*.76),id=key(Math.round(x/spacing),Math.round(z/spacing));
    const prev=recent.get(id);
    if(prev?.kind===kind&&t-prev.t<(kind==="beam"?.58:.25))return false;
    const event={x,z,radius,t,kind};
    recent.set(id,event);
    // Persistent wrecks and fallen props live in their own pools. Consumers
    // read absolute cursors so pruning old impulses never replays a shock.
    if(impacts.length>=2048){
      impacts.splice(0,512);
      impactOffset+=512;
      for(const [id,old] of recent)if(t-old.t>1)recent.delete(id);
    }
    impacts.push(event);
    return true;
  }
  function update(dt,distance=0,engaged=true,giant=false){
    // Only the regional smoke and firelight build up slowly. Direct hits and
    // local power failures still take effect where and when they happen.
    const limit=giant?1:engaged?.73:.14+.28*(1-smooth(930,5300,distance));
    ceiling=Math.max(ceiling,limit);
    const target=ceiling*(1-Math.exp(-destruction*(.010+.013*ceiling)));
    severity+=(target-severity)*(1-Math.exp(-dt*.37));
  }
  function reset(){
    impacts.length=glass.length=0;
    impactOffset=fuel.length=nextFlare=0;
    recent.clear();districts.clear();shattered.clear();
    destruction=severity=ceiling=0;changedAt=-Infinity;
  }
  return {districts,impacts,glass,damage,impact,shatter,powerAt,update,reset,takeFlare,
    get impactOffset(){return impactOffset},
    get severity(){return severity},get changedAt(){return changedAt}};
}
