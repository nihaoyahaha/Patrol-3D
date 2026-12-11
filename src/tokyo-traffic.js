import {blend,mix,mod} from "./math.js";
import {TOKYO,TOKYO_SPAN_ROUTES,cityRandom,roadAltitude,tokyoSpanAt} from "./tokyo-layout.js";

const routes=[
  {axis:"z",cross:0,start:TOKYO.south+70,end:565,deck:TOKYO.grade,lanes:[40,58,66],count:36,speed:21},
  {axis:"z",cross:-501,start:TOKYO.south+95,end:1940,deck:TOKYO.grade,lanes:[5.8,9.6],count:14,speed:19},
  {...TOKYO_SPAN_ROUTES.at(-1),lanes:[4.1,8.2,12.4],count:30,speed:30},
  ...TOKYO_SPAN_ROUTES.slice(0,2).map(road=>({...road,lanes:[5.4,14.6],count:31,speed:30})),
  {axis:"z",cross:0,start:-620,end:538,deck:TOKYO.grade,lanes:[30,48],count:22,speed:15}
];
const colors=[0x8ca0aa,0x676f83,0xad526a,0x567d9e,0xb19577,0x519d9e,0xc3bcb2];
const random=cityRandom(0x3249a);
const cars=routes.flatMap(route=>Array.from({length:route.count},(_,i)=>{
  const sign=i%2?1:-1,crosswise=route.axis==="x",truck=i%9===4;
  const length=truck?10.9:5.85+random()*1.1,width=truck?3.48:3.02;
  return {route,sign,crosswise,truck,length,width,body:truck?1.56:1.08,cabin:truck?1.64:.77,
    cabinShift:sign*length*(truck?.29:.045),cabinLength:length*(truck?.34:.55),
    speed:route.speed+random()*5,offset:(i+.19+random()*.59)/route.count,
    cross:route.cross+(crosswise?sign:-sign)*route.lanes[Math.floor(i/2)%route.lanes.length],
    color:colors[i%colors.length]};
})).map((car,id)=>({...car,id}));

export const tokyoCars=cars;
export const carChassisClearance=.29;
const topLane=Math.max(...routes.map(route=>route.deck))+5;

function pose(car,time){
  const {route,cross,sign,crosswise}=car;
  const laneLength=route.end-route.start-16,u=mod(car.offset+time*car.speed/laneLength,1);
  const along=route.start+8+(sign>0?u:1-u)*laneLength;
  const slope=(roadAltitude(route,along+1)-roadAltitude(route,along-1))*.5;
  const span=route.spans?tokyoSpanAt(route,along):null;
  return {p:[crosswise?along:cross,roadAltitude(route,along),TOKYO.z+(crosswise?cross:along)],slope,along,span};
}

function boxHit(a,b,min,max,stop){
  let enter=0,exit=stop;
  for(let i=0;i<3;i++){
    const change=b[i]-a[i];
    if(Math.abs(change)<1e-8){
      if(a[i]<min[i]||a[i]>max[i])return null;
    }else{
      const near=(min[i]-a[i])/change,far=(max[i]-a[i])/change;
      enter=Math.max(enter,Math.min(near,far));
      exit=Math.min(exit,Math.max(near,far));
      if(enter>exit)return null;
    }
  }
  return enter;
}

export function createTokyoTraffic(buildings=new Map()){
  const wrecks=new Map();
  let recent=null,older=null;
  const roadClosed=at=>at.span&&buildings.get(at.span.id)?.status==="collapsed";
  function frame(time){
    if(recent?.time===time)return recent.poses;
    if(older?.time===time)return older.poses;
    older=recent;
    recent={time,poses:cars.map(car=>pose(car,time))};
    return recent.poses;
  }
  function hit(from,to,time,dt,limit=1){
    if(Math.min(from[1],to[1])>topLane||Math.max(from[1],to[1])<TOKYO.grade)return null;
    const current=frame(time),previous=frame(time-dt);
    let best=null;
    for(const car of cars){
      if(wrecks.has(car.id))continue;
      const end=current[car.id],last=previous[car.id];
      if(roadClosed(end))continue;
      const start=Math.abs(end.along-last.along)<car.speed*dt+.1?last:end;
      const [x,y,z]=end.p,reach=car.length*.5+car.speed*dt+1;
      if(x<Math.min(from[0],to[0])-reach||x>Math.max(from[0],to[0])+reach||
        z<Math.min(from[2],to[2])-reach||z>Math.max(from[2],to[2])+reach||
        y>Math.max(from[1],to[1])+1||y+5<Math.min(from[1],to[1]))continue;
      function relative(p,sample){
        const dx=p[0]-sample.p[0],dz=p[2]-sample.p[2];
        const along=car.crosswise?dx:dz;
        return [car.crosswise?dz:dx,p[1]-sample.p[1]-sample.slope*along,along];
      }
      const a=relative(from,start),b=relative(to,end),half=car.width*.5,hood=carChassisClearance+car.body;
      const body=boxHit(a,b,[-half,.16,-car.length*.5],[half,hood,car.length*.5],limit);
      const roof=boxHit(a,b,[-half*.87,hood,car.cabinShift-car.cabinLength*.5],
        [half*.87,hood+car.cabin,car.cabinShift+car.cabinLength*.5],body??limit);
      const t=roof??body;
      if(t===null)continue;
      best={car,point:blend(from,to,t),t,pose:{p:blend(start.p,end.p,t),slope:mix(start.slope,end.slope,t)}};
      limit=t;
    }
    return best;
  }
  function destroy(car,at,time){
    if(wrecks.has(car.id))return null;
    const wreck={car,pose:at,t:time};
    wrecks.set(car.id,wreck);
    return wreck;
  }
  function within(p,time,radius){
    if(p[1]>topLane+6||p[1]<TOKYO.grade-2)return [];
    const poses=frame(time),near=[];
    for(const car of cars){
      if(wrecks.has(car.id))continue;
      const at=poses[car.id],[x,y,z]=at.p;
      if(roadClosed(at))continue;
      if(Math.abs(p[1]-y-1.0)>4.6)continue;
      const dx=Math.abs(x-p[0]),dz=Math.abs(z-p[2]);
      const d=Math.hypot(Math.max(0,dx-(car.crosswise?car.length:car.width)*.5),
        Math.max(0,dz-(car.crosswise?car.width:car.length)*.5));
      if(d<radius)near.push({car,pose:at});
    }
    return near;
  }
  function onSpan(span,time){
    const current=frame(time);
    return cars.filter(car=>current[car.id].span===span&&!wrecks.has(car.id)).map(car=>({car,pose:current[car.id]}));
  }
  return {wrecks,frame,hit,destroy,within,roadClosed,onSpan,resetRound(){wrecks.clear();recent=older=null;}};
}
