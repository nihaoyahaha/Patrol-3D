import {MAP,TEX,CLOUD_TEX,clamp,mix,SUN} from './math.js';
import {periodicNoise as noise} from './terrain-noise.js';
import {bakeMaterials} from './terrain-materials.js';
import {AIRBASE,baseGrading} from './airbase-layout.js';
import {HARBOR,BREAKWATER,harborFootprint} from './harbor-layout.js';

const n=TEX, step=MAP/n, mask=n-1;
const index=(x,y)=>(y&mask)*n+(x&mask);
const progress=value=>self.postMessage({progress:value});
let heights=new Float32Array(n*n);
for(let y=0;y<n;y++){
  const v=(y+.5)/n;
  const z=(v-.5)*MAP;
  const bend=165*Math.sin((v-.46)*Math.PI*4)+72*Math.sin(v*Math.PI*8);
  for(let x=0;x<n;x++){
    const u=(x+.5)/n, px=(u-.5)*MAP;
    const broad=noise(u+.27,v+.37,8), folds=noise(u,v,23);
    const curl=noise(u-.33,v+.27,15)-.5;
    const uWarp=u+curl*.018, vWarp=v+(broad-.5)*.014;
    const banksNoise=noise(uWarp+.42,vWarp+.15,42);
    const grit=noise(uWarp+.18,vWarp,93), fine=noise(uWarp,vWarp,181);
    const fine2=noise(u-.67,v+.23,353), sand=noise(u+.16,v-.17,497);
    const shelf=px-bend;
    const valley=Math.min(Math.abs(shelf),MAP-Math.abs(shelf));
    const width=1340+275*Math.cos((v-.46)*Math.PI*4)+140*(broad-.5)+(banksNoise-.5)*82;
    const land=clamp((valley-width)/1680,0,1);
    const hill=land*(45+112*broad+44*folds)+Math.pow(land,1.64)*Math.pow(broad,2.9)*395;
    const crease=noise(uWarp+.171,vWarp-.211,34);
    const ridge=Math.pow(1-Math.abs(crease*2-1),2.6);
    const creaseFine=noise(uWarp+.28,vWarp+.11,69);
    const ravine=Math.pow(1-Math.abs(creaseFine*2-1),5.0);
    const erosion=land*(ridge*68-ravine*(14+25*land)*(1-ridge*.64));
    const fbm=(banksNoise-.5)*(24+63*land)+(grit-.5)*(9+29*land)
      +(fine-.5)*(3+12*land)+(fine2-.5)*(1+5*land)+(sand-.5)*1.6;
    const islands=Math.max(0,broad-.67)*125+Math.max(0,folds-.78)*64;
    let h=hill+erosion+fbm+islands-24+clamp((valley-width)*.083,-34,33);
    if(px<-1250&&px>-2460){
      const shoreEnds=clamp(Math.min(z-HARBOR.south+208,HARBOR.north+224-z)/260,0,1);
      const foot=clamp((-1250-px)/144,0,1)*clamp((px+2460)/270,0,1);
      h=mix(h,Math.max(h,6+Math.min(49,(-1250-px)*.04)+(broad-.5)*15),shoreEnds*foot);
    }
    if(z>HARBOR.south-420&&z<HARBOR.north+420&&px>HARBOR.west-350&&px<260){
      const cut=clamp(Math.max(HARBOR.west-px,px-HARBOR.east,HARBOR.south-z,z-HARBOR.north),0,330);
      const t=clamp(cut/(px>HARBOR.east?288:313),0,1);
      // The vertical quay is a Blender mesh; its seaward side is a dredged berth.
      const grade=px>HARBOR.east?HARBOR.grade-Math.min(19,cut*1.4):HARBOR.grade;
      h=mix(grade,h,t*t*(3-2*t));
    }
    heights[index(x,y)]=h;
  }
  if(y%48===0)progress(y/n*49);
}
// A shallow thermal relaxation pass takes the edge off cliffs without erasing their ridges.
const eroded=new Float32Array(heights.length);
for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const i=index(x,y),h=heights[i];
  const mean=(heights[index(x-1,y)]+heights[index(x+1,y)]+heights[index(x,y-1)]+heights[index(x,y+1)])*.25;
  eroded[i]=mix(h,mean,.15+Math.min(.24,Math.abs(h-mean)*.021));
}
heights=eroded;
for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const wx=(x+.5)*step-MAP*.5,wz=(y+.5)*step-MAP*.5,i=index(x,y);
  if(harborFootprint(wx,wz,-.1))heights[i]=HARBOR.grade;
  const [west,east,south,north]=BREAKWATER;
  if(wx>west&&wx<east&&wz>south&&wz<north)heights[i]=4.2;
  const mask=baseGrading(wx,wz);
  if(mask>0)heights[i]=mix(heights[i],AIRBASE.height,mask);
}
const data=new Uint8Array(n*n*4);
const probes=[1,2,3,4,6,9,13,18,25,34,46,62,85,116].map(k=>[
  Math.round(k*SUN[0]),Math.round(k*SUN[2]),k*step*SUN[1]/Math.hypot(SUN[0],SUN[2])
]);
for(let y=0;y<n;y++){
  for(let x=0;x<n;x++){
    const i=index(x,y), h=heights[i],surface=Math.max(0,h),p=i*4,e=Math.round((h+160)*48);
    const dx=(heights[index(x+1,y)]-heights[index(x-1,y)])/(step*2);
    const dz=(heights[index(x,y+1)]-heights[index(x,y-1)])/(step*2);
    // Store sun visibility separately from the normal so close-up normal maps can share the same light.
    let shade=0;
    for(let k=0;k<probes.length;k++){
      const [a,b,drop]=probes[k];
      shade=Math.max(shade,heights[index(x+a,y+b)]-surface-drop);
    }
    const basin=((heights[index(x-4,y)]+heights[index(x+4,y)]+heights[index(x,y-4)]+heights[index(x,y+4)])*.25-h);
    data[p]=e>>8;data[p+1]=e&255;
    data[p+2]=Math.round((1-clamp((shade-1)*.038,0,.87))*255);
    data[p+3]=Math.round((1-clamp(basin*.014,0,.37))*255);
  }
  if(y%48===0)progress(52+y/n*31);
}
const s=CLOUD_TEX, cloudMap=new Uint8Array(s*s);
for(let y=0;y<s;y++){
  const v=(y+.5)/s;
  for(let x=0;x<s;x++){
    const u=(x+.5)/s;
    const warp=(noise(u-.23,v+.07,18)-.5)*.025;
    const billow=.49*noise(u+warp,v,25)+.27*noise(u,v+warp,49)
      +.16*noise(u+.75,v-.15,112)+.08*noise(u,v+.45,248);
    cloudMap[y*s+x]=Math.round(billow*255);
  }
  if(y%64===0)progress(84+y/s*10);
}
const materials=bakeMaterials(false);
self.postMessage({data,heights,cloudMap,materials},
  [data.buffer,heights.buffer,cloudMap.buffer,materials.albedo.buffer,materials.normals.buffer]);
