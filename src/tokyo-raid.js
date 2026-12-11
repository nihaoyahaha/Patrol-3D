import {angle} from "./math.js";
import {TOKYO,TOKYO_BLOCKS,TOKYO_EXPRESSWAYS,TOKYO_RAID_SITES} from "./tokyo-layout.js";

const districtSize=310;
export const raidBuildings=[...TOKYO_RAID_SITES,...TOKYO_BLOCKS].filter(b=>
  b.x>TOKYO.waterfront&&b.x<TOKYO.east&&b.z>TOKYO.south&&b.z<TOKYO.north);
const districts=new Map();
for(const building of raidBuildings){
  const key=Math.floor((building.x+districtSize*.5)/districtSize)+","+Math.floor((building.z+districtSize*.5)/districtSize);
  if(!districts.has(key))districts.set(key,[]);
  districts.get(key).push(building);
}

// Treat the elevated roads as gaps in the ground route. Buildings on a route
// can be cleared by the titan; the raised road decks cannot.
const bridges=TOKYO_EXPRESSWAYS.map(({axis,cross,width,start,end})=>{
  const sides=[cross-width*.5-22,cross+width*.5+22];
  return axis==="x"?[start-22,end+22,TOKYO.z+sides[0],TOKYO.z+sides[1]]:
    [sides[0],sides[1],TOKYO.z+start-22,TOKYO.z+end+22];
});
const corners=bridges.flatMap(([l,r,n,f])=>[[l-15,n-15],[r+15,n-15],[l-15,f+15],[r+15,f+15]]);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

function crossesDeck(from,to,[left,right,near,far]){
  let lo=0,hi=1;
  for(const [axis,min,max] of [[0,left,right],[1,near,far]]){
    const d=to[axis]-from[axis];
    if(!d){if(from[axis]<min||from[axis]>max)return false;continue;}
    const a=(min-from[axis])/d,b=(max-from[axis])/d;
    lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
    if(lo>hi)return false;
  }
  // A start under a deck is allowed to leave it.
  return lo>0||hi>=1;
}

function routeTo(start,goal){
  const clear=(a,b)=>!bridges.some(box=>crossesDeck(a,b,box));
  if(clear(start,goal))return [goal];
  const nodes=[start,goal,...corners],cost=nodes.map(()=>Infinity),previous=[],closed=new Set();
  cost[0]=0;
  for(let i=0;i<nodes.length;i++){
    const current=cost.reduce((best,n,j)=>!closed.has(j)&&n<(cost[best]??Infinity)?j:best,-1);
    if(current<0||current===1)break;
    closed.add(current);
    for(const [j,next] of nodes.entries()){
      if(closed.has(j)||!clear(nodes[current],next))continue;
      const length=cost[current]+distance(nodes[current],next);
      if(length<cost[j]){cost[j]=length;previous[j]=current;}
    }
  }
  if(!Number.isFinite(cost[1]))return [];
  const path=[];
  for(let i=1;i!==0;i=previous[i])path.unshift(nodes[i]);
  return path;
}

function districtWeight(buildings,available,damage){
  let weight=0,x=0,z=0;
  for(const building of buildings){
    if(!available(building))continue;
    const value=.28+.72*(damage.get(building.id)?.integrity??100)/100;
    weight+=value;x+=building.x*value;z+=(TOKYO.z+building.z)*value;
  }
  return weight?{weight,center:[x/weight,z/weight]}:null;
}

export function raidDistrictViable(plan,available,damage){
  const area=districtWeight(plan.buildings,available,damage);
  return area&&area.weight>=Math.min(1,plan.weight*.24);
}

export function planCityRaid(base,yaw,available,damage,previous){
  const start=[base[0],base[2]],options=[];
  for(const [key,buildings] of districts){
    const area=districtWeight(buildings,available,damage);
    if(!area)continue;
    const [x,z]=area.center,range=distance(start,area.center);
    if(range<82)continue;
    const heading=Math.abs(angle(Math.atan2(x-start[0],z-start[1])-yaw));
    const score=range+heading*46-Math.min(17,area.weight)*31+(key===previous?460:0);
    options.push({key,buildings,weight:area.weight,goal:area.center,score});
  }
  options.sort((a,b)=>a.score-b.score);
  for(const plan of options){
    const route=routeTo(start,plan.goal);
    if(route.length)return {...plan,route};
  }
  return null;
}
