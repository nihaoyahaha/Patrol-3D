import {blend,clamp,mix,mod,smooth} from "./math.js";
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
})).map((car,id)=>({...car,id,service:null}));

// The response fleet shares normal vehicle collision boxes, lane queues and wrecks.
const fleet=[[6,"police"],[30,"ambulance"],[31,"fire"],[43,"police"],[65,"police"],
  [84,"fire"],[125,"ambulance"],[146,"fire"],[150,"police"],[154,"ambulance"]];
fleet.forEach(([id,service],slot)=>{
  const car=cars[id],fire=service==="fire",police=service==="police";
  car.slot=slot;car.service=service;car.truck=!police;
  car.color=fire?0xd12926:0xe5ecf2;
  car.width=police?3.02:3.42;
  car.length=fire?10.6:police?6.6:8.1;
  car.body=police?1.1:1.42;
  car.cabin=police?.82:1.74;
  car.cabinLength=car.length*(fire?.32:police?.56:.85);
  car.cabinShift=car.sign*car.length*(fire?.30:police?.045:0);
});

export const tokyoCars=cars;
export const carChassisClearance=.29;
const topLane=Math.max(...routes.map(route=>route.deck))+5;

// Cars never pass others in the same lane. The cyclic order also handles the
// transition from the road exit to the next entry when traffic backs up.
const leaders=cars.map(car=>cars.find(other=>other.route===car.route&&other.cross===car.cross&&other.id>car.id)
  ??cars.find(other=>other.route===car.route&&other.cross===car.cross));
function setPose(car,at,along){
  const {route,cross,crosswise}=car;
  at.along=along;
  at.p[0]=crosswise?along:cross;
  at.p[1]=roadAltitude(route,along);
  at.p[2]=TOKYO.z+(crosswise?cross:along);
  at.slope=route.ramp?(roadAltitude(route,along+1)-roadAltitude(route,along-1))*.5:0;
  at.span=route.spans?tokyoSpanAt(route,along):null;
  return at;
}
function spawn(car){
  const {route,offset,sign}=car;
  return setPose(car,{p:[0,0,0],speed:car.speed,hazard:false,braking:false,siren:null,shake:0,panicUntil:-1},
    route.start+8+(sign>0?offset:1-offset)*(route.end-route.start-16));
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
  let current=cars.map(spawn),previous=cars.map(spawn),lastTime=-Infinity,revision=-1;
  const roadClosed=at=>at.span&&buildings.get(at.span.id)?.status==="collapsed";
  const frame=time=>time<lastTime-1e-6?previous:current;
  const obstacles=new Map(routes.map(route=>[route,[]]));
  function updateObstacles(damage){
    if(revision===damage.revision)return;
    revision=damage.revision;
    for(const [route,blocks] of obstacles){
      blocks.length=0;
      const horizontal=route.axis==="x";
      for(const state of damage.buildings.values()){
        const b=state.building,span=b.kind==="span";
        if(span&&!route.spans?.includes(b))continue;
        if(!span&&state.fireAt==null)continue;
        const along=horizontal?b.x:b.z,cross=horizontal?b.z:b.x;
        if(along<route.start-500||along>route.end+500||Math.abs(cross-route.cross)>580)continue;
        const collapsed=state.status==="collapsed";
        // Sweep debris out towards the side that fell. A building below a
        // flyover can trigger its beacons, but cannot block its upper deck.
        const stretch=collapsed&&!span?Math.min(50,b.h*.30):0;
        const da=stretch*((horizontal?state.fallX:state.fallZ)??0);
        const dc=stretch*((horizontal?state.fallZ:state.fallX)??0);
        const center=along+da*.5,half=((horizontal?b.w:b.d)+Math.abs(da))*.5;
        blocks.push({along:center,cross:cross+dc*.5,half,
          width:((horizontal?b.d:b.w)+Math.abs(dc))*.5,
          blocked:collapsed&&(!route.spans||span)&&center+half>route.start&&center-half<route.end,
          since:span?-Infinity:state.collapsedAt+.64});
      }
    }
  }
  function advance(time,dt,titan,damage,destroyCar){
    if(dt<=0||time===lastTime)return;
    updateObstacles(damage);
    lastTime=time;
    const recycled=previous;previous=current;current=recycled;
    for(const car of cars){
      const {id,route,crosswise,sign,service}=car,at=previous[id],out=current[id];
      if(wrecks.has(id))continue;
      // Other attacks can collapse a span outside the scripted atomic sweep.
      if(roadClosed(at)){
        const [x,,z]=at.p;
        destroyCar({car,pose:{...at,p:[x,TOKYO.grade+at.span.ruin*.65,z],slope:0}});
        continue;
      }
      const length=route.end-route.start-16;
      const lead=leaders[id],wreck=wrecks.get(lead.id),next=wreck?.pose??previous[lead.id];
      const ahead=sign*(next.along-at.along);
      let gap=(ahead<0?ahead+length:ahead)-(car.length+lead.length)*.5;
      let leadSpeed=wreck?0:next.speed;
      const dx=titan[0]-at.p[0],dz=titan[2]-at.p[2];
      const along=sign*(crosswise?dx:dz),lateral=Math.abs(crosswise?dz:dx);
      const near=dx*dx+dz*dz<250*250;
      let danger=near||at.panicUntil>time;
      let stop=along>0&&lateral<26?along-31:Infinity;
      for(const block of obstacles.get(route)){
        let distance=(block.along-at.along)*sign;
        const across=Math.abs(car.cross-block.cross);
        if(Math.abs(distance)<(service?510:165)&&across<(service?470:130))danger=true;
        if(!block.blocked||time<block.since||across>block.width+2.2)continue;
        // Check the entry end as well. Cars must never wrap through a broken span.
        if(distance<0)distance+=length;
        stop=Math.min(stop,distance-block.half);
      }
      if(stop-car.length*.5<gap){gap=stop-car.length*.5;leadSpeed=0;}
      const speed=car.speed*(danger?(service?1.30:1.55):1);
      const limit=Math.sqrt(leadSpeed*leadSpeed+29*Math.max(0,gap-2.4));
      const goal=Math.min(speed,limit);
      out.speed=Math.max(0,at.speed+clamp(goal-at.speed,-19*dt,(danger?10:4)*dt));
      const move=Math.min(out.speed*dt,Math.max(0,gap-.30));
      const crash=move<out.speed*dt&&at.speed-leadSpeed>14;
      if(move<out.speed*dt)out.speed=move/dt;
      out.braking=goal<at.speed-.3||out.speed<1.5;
      out.panicUntil=at.panicUntil;
      out.siren=service&&(danger||out.braking)?service:null;
      out.hazard=!service&&(danger||goal<car.speed*.67);
      out.shake=Math.max(0,at.shake-dt*2.1);
      setPose(car,out,route.start+8+mod(at.along-route.start-8+sign*move,length));
      if(crash)destroyCar({car,pose:out});
    }
  }
  function shock(p,time,radius,destroyCar){
    for(const car of cars){
      const at=current[car.id];
      if(wrecks.has(car.id)||roadClosed(at))continue;
      const d=Math.hypot(at.p[0]-p[0],at.p[1]-p[1],at.p[2]-p[2]);
      if(d>radius*1.9)continue;
      at.panicUntil=time+2.6;
      at.shake=Math.max(at.shake,1-smooth(radius*.5,radius*1.9,d));
      if(d<radius){
        const sign=Math.sign(at.p[car.crosswise?2:0]-p[car.crosswise?2:0])||1;
        destroyCar({car,pose:{...at,flip:sign*(d<radius*.76?1:.28)}});
      }
    }
  }
  function hit(from,to,time,dt,limit=1){
    if(Math.min(from[1],to[1])>topLane||Math.max(from[1],to[1])<TOKYO.grade)return null;
    const current=frame(time),previous=frame(time-dt);
    let best=null;
    for(const car of cars){
      if(wrecks.has(car.id))continue;
      const end=current[car.id],last=previous[car.id];
      if(roadClosed(end))continue;
      const reach=car.length*.5+car.speed*1.6*dt+1;
      const start=Math.abs(end.along-last.along)<reach?last:end;
      const [x,y,z]=end.p;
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
      const fire=car.service==="fire",back=fire?-car.length*.46:car.cabinShift-car.cabinLength*.5;
      const front=fire?car.length*.46:car.cabinShift+car.cabinLength*.5;
      const roof=boxHit(a,b,[-half*.87,hood,back],[half*.87,hood+car.cabin,front],body??limit);
      const t=roof??body;
      if(t===null)continue;
      best={car,point:blend(from,to,t),t,pose:{p:blend(start.p,end.p,t),slope:mix(start.slope,end.slope,t)}};
      limit=t;
    }
    return best;
  }
  function destroy(car,at,time){
    if(wrecks.has(car.id))return null;
    // Copy the hit pose before the two simulation frame buffers are reused.
    const along=(car.crosswise?at.p[0]:at.p[2]-TOKYO.z);
    const wreck={car,pose:{...at,p:at.p.slice(),speed:0,siren:null,along},t:time};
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
  function resetRound(){
    wrecks.clear();revision=-1;lastTime=-Infinity;
    previous=cars.map(spawn);current=cars.map(spawn);
  }
  return {wrecks,frame,hit,destroy,within,roadClosed,onSpan,advance,shock,resetRound};
}
