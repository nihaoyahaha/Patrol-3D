import {add,blend,dot,local,mul,sub,unit} from "./math.js";

// Overlapping volumes follow the nose, body, wings, stabilizers and vertical tails.
const hull=[
  [[0,.15,9.25],1.6], [[0,.65,5.3],2.9], [[0,.20,.10],3.15],
  [[0,.1,-4.9],3.25], [[-2.65,2.45,-6],2.0], [[2.65,2.45,-6],2.0],
  [[-4.9,.05,-1.40],2.8], [[4.9,.05,-1.40],2.8],
  [[-8.45,.05,-2.43],1.85], [[8.45,.05,-2.43],1.85]
];
const skin=.16;

function entry(start,move,radius){
  const c=dot(start,start)-radius*radius;
  if(c<=0)return 0;
  const b=dot(start,move),a=dot(move,move),disc=b*b-a*c;
  if(a<1e-10||b>=0||disc<0)return Infinity;
  return c/(-b+Math.sqrt(disc));
}

function slots(pose){
  return hull.map(([offset,r])=>({p:local(offset,pose),r}));
}

function separation(position,parts,orbs,direction){
  // Merge the blocked intervals along the correction direction. This clears
  // overlapping parts together, including an aircraft engulfed by a moving limb.
  const blocked=[];
  for(const part of parts){
    const center=add(position,part.p);
    for(const orb of orbs){
      const rel=sub(center,orb.p),along=dot(rel,direction);
      const r=part.r+orb.r+skin, square=along*along+r*r-dot(rel,rel);
      if(square<=0)continue;
      const span=Math.sqrt(square);
      if(-along+span>0)blocked.push([-along-span,-along+span]);
    }
  }
  blocked.sort((a,b)=>a[0]-b[0]);
  let shift=0;
  for(const [first,last] of blocked){
    if(first>shift)break;
    shift=Math.max(shift,last+.005);
  }
  return add(position,mul(direction,shift));
}

export function clipAirframe(from,to,previousAxes,nextAxes,orbs,previousOrbs,ground){
  const start=slots(previousAxes),finish=slots(nextAxes);
  let time=1.000001,normal=null;
  for(let i=0;i<hull.length;i++){
    const a=add(from,start[i].p),b=add(to,finish[i].p);
    for(let j=0;j<orbs.length;j++){
      const orb=orbs[j],old=previousOrbs[j]??orb;
      const relative=sub(a,old.p),move=sub(sub(b,orb.p),relative);
      const t=entry(relative,move,orb.r+finish[i].r+skin);
      if(t>1||t>=time)continue;
      time=t;
      normal=unit(add(relative,mul(move,t)));
      if(dot(normal,normal)<.5)normal=[0,1,0];
    }
  }
  if(!normal)return null;
  const contact=blend(from,to,Math.max(0,time-.001));
  const floor=p=>Math.max(0,ground(p[0],p[2]))+3.1;
  let p=separation(contact,finish,orbs,normal);
  if(p[1]<floor(p)){
    contact[1]=Math.max(contact[1],floor(contact));
    normal=unit([normal[0],Math.max(.32,normal[1]),normal[2]]);
    p=separation(contact,finish,orbs,normal);
    if(p[1]<floor(p))p=separation(contact,finish,orbs,[0,1,0]);
  }
  return {p,normal};
}

export function clipChaseEye(from,to,orbs){
  const move=sub(to,from);
  let time=1;
  for(const {p,r} of orbs)time=Math.min(time,entry(sub(from,p),move,r+1.35));
  return time<1?blend(from,to,Math.max(0,time-.015)):to;
}
