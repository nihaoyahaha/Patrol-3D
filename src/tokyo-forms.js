const TAU=Math.PI*2;
const loop=(count,draw)=>Array.from({length:count},(_,i)=>draw(TAU*i/count));
const oval=loop(24,a=>[Math.cos(a)*.5,Math.sin(a)*.5]);
const distantOval=loop(12,a=>[Math.cos(a)*.5,Math.sin(a)*.5]);
const blade=[[-.48,-.31],[.21,-.49],[.50,-.14],[.29,.45],[-.25,.48],[-.50,.16]];
const wings=[[-.48,-.21],[.10,-.50],[.50,-.18],[.31,.23],[-.02,.50],[-.50,.21]];
const cache=new WeakMap();

function cross(a,b,c){return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);}
function footprint(points){
  const ordered=points.map(([x,,z])=>[x,z]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const chain=[];
  for(const p of ordered){
    while(chain.length>=2&&cross(chain.at(-2),chain.at(-1),p)<=1e-7)chain.pop();
    chain.push(p);
  }
  const lower=chain.length;
  for(let i=ordered.length-2;i>=0;i--){
    const p=ordered[i];
    while(chain.length>lower&&cross(chain.at(-2),chain.at(-1),p)<=1e-7)chain.pop();
    chain.push(p);
  }
  chain.pop();
  return chain;
}

function bounds(points){
  const hull=footprint(points);
  const x0=Math.min(...hull.map(p=>p[0])),x1=Math.max(...hull.map(p=>p[0]));
  const z0=Math.min(...hull.map(p=>p[1])),z1=Math.max(...hull.map(p=>p[1]));
  const y=Math.min(...points.map(p=>p[1])),top=Math.max(...points.map(p=>p[1]));
  const edges=hull.map(([x,z],i)=>{
    const [toX,toZ]=hull[(i+1)%hull.length],dx=toX-x,dz=toZ-z;
    return {x,z,dx,dz,length:Math.hypot(dx,dz)};
  }).filter(e=>e.length>1e-6);
  return {x:(x0+x1)*.5,z:(z0+z1)*.5,w:x1-x0,d:z1-z0,y,h:top-y,top:top+.65,edges};
}

function pointAlong(ring,position){
  const u=((position%1+1)%1)*ring.length,j=Math.floor(u),t=u-j;
  const a=ring[j],b=ring[(j+1)%ring.length];
  return a.map((v,k)=>v+(b[k]-v)*t);
}

const types=new Set(["gyre","needle","halo","claws","lens","vessel"]);
export function tokyoLandmark(b,grade){
  if(!types.has(b.form))return null;
  if(cache.has(b))return cache.get(b);
  const parts=[],rails=[],volumes=[],side=Math.sign(b.x)||1;
  function structure(rings,color,tube=false){
    parts.push({rings,color,tube});
    for(let i=1;i<rings.length;i++)volumes.push(bounds(rings[i-1].concat(rings[i])));
    return rings;
  }
  // Sections give the level, two radii, two offsets and rotation as proportions of the plot.
  function shaft(levels,color,outline=b.central?oval:distantOval){
    const rings=levels.map(([level,w,d,x=0,z=0,angle=0])=>outline.map(([u,v])=>{
      const p=u*w,q=v*d,c=Math.cos(angle),s=Math.sin(angle);
      return [b.x+b.w*(side*x+p*c-q*s),grade+b.h*level,b.z+b.d*(z+p*s+q*c)];
    }));
    return structure(rings,color);
  }
  function trim(points,width,color,frame=false){rails.push({points,width,color,frame});}
  function floor(ring,color,width=.56){
    trim([...ring,ring[0]].map(([x,y,z])=>[x,y+.19,z]),width,color);
  }
  function lightAlong(rings,column,color,width,frame=false){
    trim(rings.map((ring,i)=>pointAlong(ring,column(i/(rings.length-1)))),width,color,frame);
  }
  const cyan=0x72f2e9,amber=0xffae69,magenta=0xf763b8,mauve=0xb49cff;
  if(b.form==="gyre"){
    shaft([[0,.96,.98],[.12,1.04,1],[.19,.82,.83]],0x3e5061);
    const sections=b.central?24:12;
    const rings=shaft(Array.from({length:sections+1},(_,i)=>{
      const t=i/sections;
      return [.15+t*.85,1.01-.38*t+.12*Math.sin(t*TAU),.81-.36*t,
        .025+.21*t,.025*Math.sin(t*TAU),.15+t*2.14];
    }),0x3d6573);
    for(const i of b.central?[0,5,10,15,20,24]:[0,6,12])floor(rings[i],i%2?mauve:cyan);
    for(const phase of b.central?[0,.5]:[0]){
      if(b.central)lightAlong(rings,t=>t*.73+phase,0x8391a6,2.38,true);
      trim(rings.map((ring,i)=>{
        const [x,y,z]=pointAlong(ring,i/sections*.73+phase);
        return [x+(x-b.x)*.018,y+.87,z+(z-b.z)*.018];
      }),.73,phase===0?magenta:cyan);
    }
  }else if(b.form==="needle"){
    shaft([[0,1.08,1],[.13,1.06,.92],[.185,.83,.86]],0x414755,blade);
    const fins=shaft([[.12,.98,.9],[.36,1.14,.97,-.045,-.04,-.11],[.65,.82,.71,.045,-.105,.15],
      [.83,.59,.49,.17,-.185,.24],[1,.083,.12,.225,-.22,.24]],0x5a6e82,blade);
    for(const i of [0,2,4]){
      trim(fins.map(ring=>ring[i]),i===0?4.0:2.65,0x909aa9,true);
      trim(fins.map(ring=>[ring[i][0]-side*.5,ring[i][1]+1.15,ring[i][2]]),.75,i===2?mauve:cyan);
    }
    floor(fins[1],mauve,1.0);
    floor(fins[2],cyan,.61);
  }else if(b.form==="halo"){
    const podium=shaft([[0,1.03,.94],[.11,1.02,.92],[.19,.80,.76],[.224,.64,.64]],0x474158);
    floor(podium[2],amber,.67);
    for(const u of [-.225,.225]){
      const leg=shaft([[.15,.30,.50,u,.02],[.42,.21,.41,u*.83,.05],[.65,.15,.25,u*.91,.06]],0x5c5870,blade);
      lightAlong(leg,()=>.16,0xa89caa,1.45,true);
    }
    const ca=.885,sa=-.466;
    const ring=(a,v)=>{
      const radius=.85+.15*Math.cos(v),u=b.w*.52*Math.cos(a)*radius,depth=b.d*.12*Math.sin(v);
      return [b.x+u*ca+depth*sa,grade+b.h*(.63+.376*Math.sin(a)*radius),b.z-u*sa+depth*ca];
    };
    const track=Array.from({length:37},(_,i)=>loop(12,v=>ring(i/36*TAU,v)));
    structure(track,0x564462,true);
    for(const [v,width,c] of [[0,1.2,magenta],[Math.PI,.68,amber],[1.22,1,mauve],[4.88,.60,magenta]]){
      trim(Array.from({length:37},(_,i)=>ring(i/36*TAU,v)),width,c);
    }
    for(let i=0;i<36;i+=3){
      trim([...track[i],track[i][0]],.55,0x938395,true);
    }
  }else if(b.form==="claws"){
    const station=shaft([[0,1.06,1],[.13,1.04,.93],[.24,.76,.82],[.43,.77,.66,.08,.01]],0x3e586b,wings);
    floor(station[1],cyan,.79);
    const arms=[[.45,1,.14,-.12],[.38,.89,-.155,.17]];
    for(const [i,[start,end,u,v]] of arms.entries()){
      const arm=shaft(Array.from({length:13},(_,j)=>{
        const t=j/12,arch=Math.sin(t*Math.PI*.94);
        return [start+(end-start)*t,.51-.39*t+.14*arch,.65-.53*t,
          u+Math.sign(u)*(.16*arch-.06*t*t),v*(.61+t*.37),Math.sign(u)*(.18+t*.70)];
      }),i===0?0x526a7f:0x465970,wings);
      lightAlong(arm,()=>.32,0x879aa6,2.1,true);
      lightAlong(arm,()=>0,cyan,1.27);
      lightAlong(arm,()=>.67,i===0?mauve:magenta,.78);
      floor(arm[5],i===0?magenta:cyan,.67);
    }
    shaft([[.405,.76,.68,.09,.035],[.475,.77,.70,.093,.04]],0x686e7a,wings);
  }else if(b.form==="lens"){
    const plinth=shaft([[0,.94,.94],[.09,.94,.90],[.18,.57,.59],[.42,.40,.52,.04,.012],[.49,.58,.68,.05,.028]],0x4c5466,blade);
    floor(plinth[2],mauve,.84);
    const sections=b.central?18:12;
    const pods=shaft(Array.from({length:sections+1},(_,i)=>{
      const t=i/sections,arc=Math.sin(t*Math.PI);
      return [.37+.63*t,.095+.90*arc,.12+.75*arc,.054+t*.065,.062+.11*t,.21];
    }),0x5e566e);
    for(const i of b.central?[3,6,9,12,15]:[3,6,9]){
      floor(pods[i],i===sections/2?amber:mauve,i===sections/2?1.5:.62);
    }
    for(const phase of b.central?[.05,.30,.55,.80]:[.05,.55])lightAlong(pods,()=>phase,0x887c9e,1.22,true);
  }else{
    const rings=shaft(Array.from({length:21},(_,i)=>{
      const t=i/20,waist=Math.sin(t*Math.PI)**2,crest=Math.sin(t*TAU);
      return [t,.95-waist*.56,.96-waist*.44,.09+.11*t,.04+crest*.09,.16+t*.84];
    }),0x4a6475);
    for(const i of [0,4,8,12,16,20])floor(rings[i],i===8||i===12?magenta:cyan,.67);
    for(const p of [.1,.35,.6,.85])lightAlong(rings,t=>p-t*.17,0x8499a8,1.79,true);
  }
  // Metal rails are tracked by the renderer. The enclosed glazed volumes take part in city collision.
  const landmark={parts,rails,volumes};
  cache.set(b,landmark);
  return landmark;
}
