import {TOKYO,TOKYO_BLOCKS,TOKYO_RAID_SITES,tokyoBuildingMasses} from "./tokyo-layout.js";

// Keep the original damage paths on the base, bridge spans, ships and towers.
const firstOther=TOKYO_BLOCKS.length+TOKYO_RAID_SITES.length;
export const isCityBuilding=b=>b.id>=0&&b.id<firstOther;

function findFace({building:b,point,integrity}){
  const px=point[0],pz=point[2]-TOKYO.z,py=point[1];
  let nearest=Infinity,anchor;
  // The same tier hulls as collision detection. Area damage can have a point
  // inside the building, so project onto a wall even when the point is inside.
  const parts=b.raid!==undefined?[b]:tokyoBuildingMasses(b);
  for(const p of parts){
    const base=p.y??TOKYO.grade,top=base+p.h;
    const y=Math.max(base,Math.min(top,py));
    if((y-py)**2>nearest)continue;
    function edge(x,z,dx,dz){
      const len=Math.hypot(dx,dz);
      if(len<.001)return;
      const t=Math.min(1,Math.max(0,((px-x)*dx+(pz-z)*dz)/(len*len)));
      x+=dx*t;z+=dz*t;
      const dist=(x-px)**2+(z-pz)**2+(y-py)**2;
      if(dist>=nearest)return;
      const sign=(x-p.x)*dz-(z-p.z)*dx>=0?1:-1;
      nearest=dist;anchor={x,y,z,nx:sign*dz/len,nz:-sign*dx/len};
    }
    if(p.edges){
      for(const e of p.edges)edge(e.x,e.z,e.dx,e.dz);
    }else{
      const u=p.w/2,v=p.d/2,cut=p.cut??0;
      for(const side of [-1,1]){
        edge(p.x+side*u,p.z-v+cut*p.d,0,p.d*(1-2*cut));
        edge(p.x-u+cut*p.w,p.z+side*v,p.w*(1-2*cut),0);
        if(cut)for(const end of [-1,1])edge(p.x+side*u,p.z+end*v*(1-2*cut),-side*cut*p.w,end*cut*p.d);
      }
    }
  }
  const r=Math.min(b.w,b.d,b.h*1.4)*(.054+.352*(1-integrity/100)**.72);
  anchor.radius=Math.max(2.5,Math.min(32,r));
  return anchor;
}

export function facadeImpact(state){
  return state.breaches?.[0]??findFace(state);
}

// A burst widens a breach. A second impact on another facade keeps the first
// scar visible without allocating an ever-growing list of decals per tower.
export function recordBreach(state,previous){
  if(!isCityBuilding(state.building))return;
  const hit=findFace(state);
  state.breaches=[hit];
  if(!previous?.breaches)return;
  let other;
  for(const old of previous.breaches){
    const distance=Math.hypot(hit.x-old.x,hit.y-old.y,hit.z-old.z);
    if(distance<.52*(hit.radius+old.radius)){
      if(hit.nx*old.nx+hit.nz*old.nz>.98){
        hit.x+=.44*(old.x-hit.x);hit.y+=.44*(old.y-hit.y);hit.z+=.44*(old.z-hit.z);
      }
    }else if(!other||old.radius>other.radius)other=old;
  }
  if(other)state.breaches.push(other);
}
