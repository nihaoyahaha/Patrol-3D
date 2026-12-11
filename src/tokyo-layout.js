import {tokyoLandmark} from "./tokyo-forms.js";
import {smooth} from "./math.js";

// Fictional districts assembled around a Tokyo Bay-inspired waterfront.
export const TOKYO={
  z:6200, grade:2, waterfront:-1510, north:1970, south:-2550, east:1960,
  bridge:{start:-2990,end:-1360,z:645,deck:36,towers:[-2590,-1860],towerHeight:168},
  tower:{x:-314,z:810,width:112,height:449},
  skyTower:{x:420,z:2370,height:592},
  giant:[0,5987],titan:[0,6227]
};

const tcpZ=-5940;
export const TCP_AIRBASE={x:0,z:TOKYO.z+tcpZ,height:TOKYO.grade,yaw:0,length:432,width:42,start:-184};
export const TCP_COMMAND={x:-62,z:-163,w:56,d:45,h:22};
const tcpIsland=[-245,151,tcpZ-270,tcpZ+290];

// Longitudinal coordinates run along the road; cross is the fixed axis of its centreline.
export const TOKYO_EXPRESSWAYS=[
  {axis:"x",cross:362,start:-1400,end:1830,deck:49,ramp:258,width:41,accent:0x7bdbe4},
  {axis:"z",cross:379,start:-1170,end:1226,deck:81,ramp:352,width:36,accent:0xc4a3ef}
];

export function expresswayHeight(road,along){
  const climb=Math.max(0,Math.min(1,(along-road.start)/road.ramp,(road.end-along)/road.ramp));
  return TOKYO.grade+(road.deck-TOKYO.grade)*climb;
}

export const TOKYO_SEA_MARKERS=[
  [-505,-5380], [531,-5330], [-704,-4525], [635,-4465], [-610,-3630], [820,-3560], [-565,-2780], [608,-2860]
];

export const TOKYO_DISTRICTS=[
  [TOKYO.waterfront,TOKYO.east,TOKYO.south,TOKYO.north],
  [-4140,-2910,-960,2280],
  [-3610,2360,1990,4610],
  [2010,4060,-2310,1950],
  [-5320,5340,4630,7350],
  tcpIsland
];

export function cityRandom(seed){
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

const random=cityRandom(45122),blocks=[];
const add=(x,z,w,d,h,style,accent=0,form)=>blocks.push({x,z,w,d,h,style,accent,form,id:blocks.length+3,central:blocks.length<12});
// Shops and offices around the crossing. Keep the corners out of the arena's collision envelope.
add(-139,-184,53,103,182,3,0,"gyre");
add(204,-171,76,107,156,3,1,"needle");
add(-149,77,78,101,206,3,2,"halo");
add(151,94,72,110,242,0,1,"claws");
add(-153,242,71,98,141,2,1,"terrace");
add(165,252,79,121,183,3,0,"fork");
add(-253,168,75,115,275,0,0,"vessel");
add(280,167,96,91,304,1,2,"fork");
add(-315,284,83,87,135,2,0,"cantilever");
add(289,452,101,122,244,1,0,"superblock");
add(-116,705,58,110,139,2,1,"needle");
add(165,657,79,88,238,1,0,"lens");

// Each tier is a horizontal slab with start height, end height, width, depth, outward offset and Z offset.
const profiles={
  terrace:[
    [0,.19,1,1,0,0],[.17,.40,.91,.94,-.045,.005],[.39,.62,1.08,.66,-.075,.13],
    [.61,.79,.77,.58,.075,.16],[.78,.93,.57,.43,.17,.19],[.92,1,.34,.29,.22,.21]
  ],
  brace:[
    [0,.18,1,1,0,0],[.17,.72,.71,.85,.062,.035],
    [.31,.48,1.12,.69,-.085,-.078],[.65,.82,1,.77,-.04,.055],
    [.81,.96,.69,.64,.115,.10],[.95,1,.50,.44,.16,.11]
  ],
  cantilever:[
    [0,.16,1,1,0,0],[.15,.44,.72,.73,.11,.085],[.43,.60,1.10,.64,-.06,-.14],
    [.59,.80,.88,.79,.03,-.10],[.79,.93,.77,.62,.11,.12],[.92,1,.49,.45,.18,.14]
  ],
  fork:[
    [0,.21,1,1,0,0],[.18,.41,.90,.87,0,0],
    [.38,1,.40,.69,-.29,.07],[.38,.88,.39,.68,.29,-.08],
    [.57,.64,.72,.43,0,0],[.79,.845,.72,.42,0,.025]
  ],
  superblock:[
    [0,.39,1,1,0,0],[.38,.83,.72,.74,.058,.015],
    [.54,.68,1.04,.94,-.035,-.032],[.78,.91,.91,.84,.075,.034],
    [.90,1,.62,.63,.12,.07]
  ]
};

export const TOKYO_CHAMFER=.145;

function districtStyle(x,z,variation){
  if(z<-1620||x<-1920)return variation===1?1:2;
  if(x>60&&x<1110&&z>-810&&z<1570)return variation===2?2:variation===3?3:1;
  if(x<70&&x>-1030&&z>-890&&z<1150)return variation===0?0:variation===1?2:3;
  return variation;
}

export function tokyoBuildingMasses(b){
  const landmark=tokyoLandmark(b,TOKYO.grade);
  if(landmark)return landmark.volumes;
  const tiers=profiles[b.form];
  if(!tiers){
    const core=Math.abs(b.x)<1430&&b.z>-1590&&b.z<1630;
    const footprint=(low,high,w,d,x=0,z=0)=>({
      x:b.x+b.w*x,z:b.z+b.d*z,y:TOKYO.grade+low*b.h,w:b.w*w,d:b.d*d,
      h:(high-low)*b.h,top:TOKYO.grade+high*b.h+1.4
    });
    if(!core){
      const bulk=footprint(0,.99,1,1);
      return b.h>115&&b.style!==2?[bulk,footprint(.98,1.055,.70,.72,.07,-.045)]:[bulk];
    }
    if(b.style===1)return [footprint(0,.34,1,1),footprint(.32,.89,.80,.85,.064,-.055),
      footprint(.87,1,.63,.68,.092,-.072)];
    if(b.style===2)return [footprint(0,.23,1,1),footprint(.21,.96,.95,.83,-.012,.055),
      footprint(.94,1,.64,.59,-.041,.10)];
    if(b.style===3)return [footprint(0,.37,1,1),footprint(.35,.83,.81,.91,-.055,.020),
      footprint(.82,1,.62,.66,-.074,.117)];
    return [footprint(0,.29,1,1),footprint(.275,.96,.80,.83,.085,-.055),
      footprint(.95,1.015,.61,.66,.128,-.015)];
  }
  const outward=Math.sign(b.x)||1;
  return tiers.map(([lower,upper,w,d,x,z])=>({
    x:b.x+outward*x*b.w,z:b.z+z*b.d,y:TOKYO.grade+lower*b.h,
    w:w*b.w,d:d*b.d,h:(upper-lower)*b.h,top:TOKYO.grade+upper*b.h+.85,cut:TOKYO_CHAMFER
  }));
}

export const TOKYO_SKY_LINKS=[
  {x:287,z:321,y:119,w:17,d:244,h:12},
  {x:-278,z:235,y:86,w:17,d:63,h:11},
  {x:145,z:173.5,y:84,w:14,d:111,h:12}
];

export const TOKYO_RAID_SITES=[
  {x:-149,z:-364,w:66,d:72,h:98,ruin:15,style:0,raid:0,id:0},
  {x:152,z:-328,w:68,d:76,h:121,ruin:24,style:1,raid:1,id:1},
  {x:-152,z:-21,w:68,d:63,h:112,ruin:17,style:2,raid:2,id:2}
];

const overlaps=(a,b,padding=0)=>Math.abs(a.x-b.x)<(a.w+b.w)/2+padding&&Math.abs(a.z-b.z)<(a.d+b.d)/2+padding;
const tower=TOKYO.tower;
const towerBase={x:tower.x,z:tower.z,w:tower.width,d:tower.width,h:40,top:48};
const roadPlots=TOKYO_EXPRESSWAYS.map(r=>{
  const crosswise=r.axis==="x",mid=(r.start+r.end)/2,span=r.end-r.start;
  return {x:crosswise?mid:r.cross,z:crosswise?r.cross:mid,w:crosswise?span:r.width,d:crosswise?r.width:span};
});
const protectedPlots=[
  {x:0,z:-97,w:225,d:815},towerBase,
  {x:0,z:(TOKYO.south-495)/2,w:139,d:-495-TOKYO.south},
  {x:TOKYO.bridge.end-90,z:TOKYO.bridge.z,w:206,d:42},
  {x:TOKYO.skyTower.x,z:TOKYO.skyTower.z,w:135,d:145},
  ...TOKYO_RAID_SITES,...roadPlots,...TOKYO_SKY_LINKS
];
const near=blocks.slice();
for(let z=TOKYO.south+64;z<TOKYO.north-55;z+=123)for(let x=TOKYO.waterfront+52;x<TOKYO.east-49;x+=99){
  const b={x:x+(random()-.5)*15,z:z+(random()-.5)*18,w:45+random()*33,d:55+random()*43};
  if(protectedPlots.some(p=>overlaps(b,p,11))||near.some(p=>overlaps(b,p,15)))continue;
  if(random()<.09)continue;
  const central=Math.exp(-(((x-215)/830)**2)-(((z-300)/1160)**2));
  const h=28+random()**1.52*(65+central*221)+(random()>.962?78:0);
  const seedStyle=b.x<510&&b.z<539&&random()>.62?3:Math.floor(random()*3);
  const style=districtStyle(b.x,b.z,seedStyle);
  const cluster=Math.abs(b.x)<740&&b.z>-550&&b.z<1040;
  const variant=(Math.abs(Math.round(x/99))*11+Math.abs(Math.round(z/123))*7)%13;
  const form=cluster&&h>108&&variant<7?["lens","cantilever","gyre","needle","terrace","terrace","fork"][variant]:undefined;
  add(b.x,b.z,b.w,b.d,h,style,Math.floor(random()*3),form);
}

// Far districts have fewer components per building. The same window shader carries the city to the horizon.
for(const [minX,maxX,minZ,maxZ] of TOKYO_DISTRICTS.slice(1)){
  if(minZ===tcpIsland[2])continue;
  const outer=minZ>4000,spacing=outer?242:107;
  for(let z=minZ+53;z<maxZ-50;z+=spacing+3)for(let x=minX+50;x<maxX-48;x+=spacing){
    const b={x:x+(random()-.5)*(outer?112:25),z:z+(random()-.5)*(outer?120:26),w:41+random()*(outer?88:41),d:47+random()*(outer?94:44)};
    if(protectedPlots.some(p=>overlaps(b,p,16))||random()<.12)continue;
    const center=x<-2100?.7+.3*Math.cos(z*.002):.68+.32*Math.sin(x*.002+z*.003);
    const height=23+random()**1.77*(106+(outer?86:176)*center)+(random()>.979?110:0);
    add(b.x,b.z,b.w,b.d,height,districtStyle(b.x,b.z,Math.floor(random()*3)),Math.floor(random()*3));
  }
}
export const TOKYO_BLOCKS=blocks;

const tile=146,cells=new Map();
export function tokyoRoofPlant(part,index){
  return {x:part.x+part.w*(index%2===0?.11:-.11),z:part.z-part.d*.15,
    y:part.y+part.h,w:part.w*.40,d:part.d*.37,h:Math.min(8,1.64+part.w*.067)};
}

export function hasTokyoRoofPlant(b,index){
  if(b.form)return true;
  const core=Math.abs(b.x)<910&&b.z>-890&&b.z<1270;
  return core||index%13===0;
}

const inFootprint=(edges,x,z,margin=0)=>edges.every(e=>e.dx*(z-e.z)-e.dz*(x-e.x)>=-margin*e.length);
function closestFootprint(b,x,z){
  let cx=Math.max(b.x-b.w/2,Math.min(b.x+b.w/2,x)),cz=Math.max(b.z-b.d/2,Math.min(b.z+b.d/2,z));
  if(b.edges&&!inFootprint(b.edges,x,z)){
    let edgeDistance=Infinity;
    for(const e of b.edges){
      const fraction=Math.max(0,Math.min(1,((x-e.x)*e.dx+(z-e.z)*e.dz)/(e.length*e.length)));
      const px=e.x+e.dx*fraction,pz=e.z+e.dz*fraction,distance=(px-x)**2+(pz-z)**2;
      if(distance<edgeDistance){edgeDistance=distance;cx=px;cz=pz;}
    }
  }else if(b.cut&&Math.abs(cx-b.x)/b.w+Math.abs(cz-b.z)/b.d>1-b.cut){
    const sideX=Math.sign(cx-b.x),sideZ=Math.sign(cz-b.z);
    const ax=b.x+sideX*b.w*.5,az=b.z+sideZ*b.d*(.5-b.cut);
    const dx=-sideX*b.cut*b.w,dz=sideZ*b.cut*b.d;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
    cx=ax+dx*t;cz=az+dz*t;
  }
  return [cx,cz];
}
export const TCP_STRUCTURES=[
  TCP_COMMAND,{x:-101,z:-103,w:28,d:39,h:13.3},{x:-95,z:-33,w:31,d:44,h:13.3},
  {x:-101,z:26,w:14,d:12,h:21.8},{x:-66,z:34,w:15,d:14.7,h:6.6},{x:-66,z:53,w:15,d:14.7,h:6.6}
].map((b,index)=>({...b,id:blocks.length+TOKYO_RAID_SITES.length+index,
  z:b.z+TCP_AIRBASE.z-TOKYO.z,y:TOKYO.grade+.24,ruin:Math.max(1.4,b.h*.17)}));
let structureID=blocks.length+TOKYO_RAID_SITES.length+TCP_STRUCTURES.length;
const structure=(b,kind,ruin)=>({...b,id:structureID++,kind,ruin});
export const TOKYO_LINK_STRUCTURES=TOKYO_SKY_LINKS.map(b=>structure(b,"link",3));
export const TOKYO_TOWER_STRUCTURES=[
  {x:TOKYO.tower.x,z:TOKYO.tower.z,w:TOKYO.tower.width,d:TOKYO.tower.width,h:TOKYO.tower.height},
  {x:TOKYO.skyTower.x,z:TOKYO.skyTower.z,w:54,d:54,h:TOKYO.skyTower.height}
].map(b=>structure(b,"tower",18));
export const TOKYO_BRIDGE_TOWERS=TOKYO.bridge.towers.map(x=>structure({
  x,z:TOKYO.bridge.z,w:15,d:37,h:TOKYO.bridge.towerHeight
},"pier",6));
export const TOKYO_VESSELS=[[-845,-4620,1],[768,-3290,-1]].map(([x,z,side])=>
  structure({x,z,side,w:25,d:145,y:0,h:21},"vessel",2));
export const roadAltitude=(road,along)=>road.ramp?expresswayHeight(road,along):road.deck;
function roadSpans(road){
  const {axis,cross,start,end,width,ramp=0}=road;
  const cuts=ramp?[start,start+ramp,end-ramp,end]:[start,end];
  return cuts.slice(1).flatMap((stop,i)=>{
    const begin=cuts[i],count=Math.ceil((stop-begin)/87);
    return Array.from({length:count},(_,j)=>{
      const a=begin+(stop-begin)*j/count,b=begin+(stop-begin)*(j+1)/count,along=(a+b)*.5;
      const deck=roadAltitude(road,along),slope=(roadAltitude(road,b)-roadAltitude(road,a))/(b-a);
      const crosswise=axis==="x";
      return structure({a,b,x:crosswise?along:cross,z:crosswise?cross:along,
        w:crosswise?b-a:width+1.5,d:crosswise?width+1.5:b-a,deck,slope,axis,
        y:deck-6.5,h:deck-TOKYO.grade+1.7},"span",2.6);
    });
  });
}
export const TOKYO_SPAN_ROUTES=[...TOKYO_EXPRESSWAYS,{...TOKYO.bridge,axis:"x",cross:TOKYO.bridge.z,width:36}]
  .map(road=>({...road,spans:roadSpans(road)}));
export const TOKYO_STRUCTURE_COUNT=structureID;
export const tokyoSpanAt=(road,along)=>road.spans.find(span=>along>=span.a&&along<=span.b);
const bayRoad=TOKYO_SPAN_ROUTES.at(-1);
export const TOKYO_BRIDGE_CABLES=[];
{
  const {start,end,cross,deck,towers:[west,east],towerHeight}=bayRoad;
  for(const [a,b,u,v,sag] of [[start,west,deck+4,towerHeight,30],
    [west,east,towerHeight,towerHeight,104],[east,end,towerHeight,deck+4,30]]){
    const count=Math.ceil((b-a)/29);
    for(const side of [-14,14])for(let k=0;k<count;k++){
      const sample=t=>[a+(b-a)*t,u+(v-u)*t-4*sag*t*(1-t),cross+side];
      const p=sample(k/count),q=sample((k+1)/count);
      TOKYO_BRIDGE_CABLES.push({p,q,owner:tokyoSpanAt(bayRoad,(p[0]+q[0])*.5),hanger:k>0&&p[1]>deck+2});
    }
  }
}
const cableParts=TOKYO_BRIDGE_CABLES.flatMap(({p,q,owner,hanger})=>{
  const width=q[0]-p[0],y=(p[1]+q[1])*.5,x=(p[0]+q[0])*.5;
  const cable={x,y:y-.92,z:p[2],w:width,d:1.75,h:1.84,top:y+.92,
    owner,axis:"x",slope:(q[1]-p[1])/width,roadDeck:true};
  return hanger?[cable,{x:p[0],z:p[2],w:.65,d:.65,y:bayRoad.deck,h:p[1]-bayRoad.deck,owner}]:[cable];
});
const deckParts=TOKYO_SPAN_ROUTES.flatMap(road=>road.spans.map(span=>({
  ...span,owner:span,h:8.2,top:span.deck+1.7,roadDeck:true
})));
const supports=TOKYO_SPAN_ROUTES.slice(0,2).flatMap(road=>{
  const parts=[];
  for(let i=road.start+52;i<road.end-42;i+=102){
    const across=road.axis==="x",deck=roadAltitude(road,i);
    if(across&&Math.abs(i)<102||!across&&Math.abs(i-TOKYO_EXPRESSWAYS[0].cross)<34||deck<=TOKYO.grade+6)continue;
    const x=across?i:road.cross,z=across?road.cross:i;
    parts.push({x,z,w:across?8:11,d:across?11:8,y:TOKYO.grade,h:deck-TOKYO.grade-4,
      owner:tokyoSpanAt(road,i)});
  }
  return parts;
});
const towers=TOKYO_TOWER_STRUCTURES.flatMap((tower,i)=>{
  const tiers=i===0?[[0,.19,.94],[.19,.39,.58],[.39,.59,.42],[.59,.79,.18],[.79,1,.07]]:
    [[0,.28,1],[.28,.53,.70],[.53,.80,.58],[.80,1,.26]];
  return tiers.map(([low,high,width])=>({...tower,owner:tower,y:TOKYO.grade+low*tower.h,
    w:tower.w*width,d:tower.d*width,h:(high-low)*tower.h}));
});
const masses=blocks.flatMap((b,index)=>{
  const parts=tokyoBuildingMasses(b).slice();
  if(!tokyoLandmark(b,TOKYO.grade)&&hasTokyoRoofPlant(b,index)){
    const roof=parts.reduce((highest,p)=>p.top>highest.top?p:highest);
    const plant=tokyoRoofPlant(roof,index);
    parts.push({...plant,top:plant.y+plant.h+1.25});
  }
  return parts.map(part=>({...part,owner:b}));
});
for(const b of masses.concat({...towerBase,owner:TOKYO_TOWER_STRUCTURES[0]},
  [...TOKYO_RAID_SITES,...TCP_STRUCTURES,...TOKYO_LINK_STRUCTURES,...TOKYO_BRIDGE_TOWERS,...TOKYO_VESSELS]
    .map(b=>({...b,owner:b})),deckParts,supports,towers,cableParts)){
  const top=b.top??((b.y??TOKYO.grade)+b.h+(b.h>115&&b.style===1?b.h*.095:0)+3);
  const shell={...b,top};
  for(let x=Math.floor((b.x-b.w/2-28)/tile);x<=Math.floor((b.x+b.w/2+28)/tile);x++){
    for(let z=Math.floor((b.z-b.d/2-28)/tile);z<=Math.floor((b.z+b.d/2+28)/tile);z++){
      const key=x+','+z;
      if(!cells.has(key))cells.set(key,[]);
      cells.get(key).push(shell);
    }
  }
}

export function tokyoGround(x,z){
  z-=TOKYO.z;
  return TOKYO_DISTRICTS.some(([left,right,near,far])=>x>=left&&x<=right&&z>=near&&z<=far)?TOKYO.grade:-10;
}

export const TOKYO_COLLAPSE_TIME=1.24;
export function tokyoRuinScale(state,time){
  if(state?.status!=="collapsed")return 1;
  const u=Math.max(0,Math.min(1,(time-state.collapsedAt)/TOKYO_COLLAPSE_TIME));
  return 1+(state.scale-1)*u*u*(3-2*u);
}

export function tokyoRoof(x,z,radius=0,buildings,time=0,walkableRuins=false){
  let height=-Infinity;
  z-=TOKYO.z;
  const nearby=cells.get(Math.floor(x/tile)+','+Math.floor(z/tile));
  if(nearby)for(const b of nearby){
    if(Math.abs(x-b.x)<=b.w/2+radius&&Math.abs(z-b.z)<=b.d/2+radius){
      if(b.edges&&!inFootprint(b.edges,x,z,radius))continue;
      if(b.cut&&Math.abs(x-b.x)/(b.w+2*radius)+Math.abs(z-b.z)/(b.d+2*radius)>1-b.cut)continue;
      const state=buildings?.get(b.owner?.id);
      if(walkableRuins&&state?.status==="collapsed"&&time-state.collapsedAt>=TOKYO_COLLAPSE_TIME)continue;
      const slope=b.roadDeck?deckSlopeOffset(b,x,z):0;
      height=Math.max(height,TOKYO.grade+(b.top+slope-TOKYO.grade)*tokyoRuinScale(state,time));
    }
  }
  return height;
}

// Squashed building tiers form a walkable surface. Use their footprints and
// blend into the surrounding debris so entering a ruin is a step, not a wall.
export function tokyoRubbleHeight(x,z,buildings,time){
  if(!buildings.size)return 0;
  z-=TOKYO.z;
  const nearby=cells.get(Math.floor(x/tile)+','+Math.floor(z/tile));
  let height=0;
  if(nearby)for(const b of nearby){
    const state=buildings.get(b.owner?.id);
    if(state?.status!=="collapsed")continue;
    const age=time-state.collapsedAt;
    if(age<=TOKYO_COLLAPSE_TIME-.26)continue;
    const top=(b.top-TOKYO.grade)*state.scale;
    const run=Math.min(28,Math.max(7,top*1.48));
    if(Math.abs(x-b.x)>b.w/2+run||Math.abs(z-b.z)>b.d/2+run)continue;
    const [px,pz]=closestFootprint(b,x,z);
    const slope=1-smooth(0,run,Math.hypot(x-px,z-pz));
    const settle=smooth(TOKYO_COLLAPSE_TIME-.26,TOKYO_COLLAPSE_TIME+.15,age);
    height=Math.max(height,top*slope*settle);
  }
  return height;
}

function deckSlopeOffset(b,x,z){
  return b.slope*((b.axis==="x"?x-b.x:z-b.z));
}
export function tokyoRoadHeight(x,z,radius=0,physicalSurface=false,buildings,time=0){
  z-=TOKYO.z;
  let height=-Infinity;
  for(const road of TOKYO_SPAN_ROUTES){
    const crosswise=road.axis==="x",along=crosswise?x:z,across=crosswise?z:x;
    if(along>=road.start-radius&&along<=road.end+radius&&Math.abs(across-road.cross)<road.width*.5+radius){
      const lateral=Math.abs(across-road.cross),span=tokyoSpanAt(road,Math.max(road.start,Math.min(road.end,along)));
      const barrier=road.ramp?(physicalSurface?(lateral>road.width*.5-1.38?1.68:lateral<.78?1.18:0):1.6):0;
      const deck=roadAltitude(road,along)+barrier;
      height=Math.max(height,TOKYO.grade+(deck-TOKYO.grade)*tokyoRuinScale(buildings?.get(span.id),time));
    }
  }
  return height;
}

export const tokyoRoadSurface=(x,z,buildings,time)=>tokyoRoadHeight(x,z,0,true,buildings,time);

export function tokyoFacade(p,range,buildings,time){
  const [x,y,z]=p,localZ=z-TOKYO.z,seen=new Set();
  let best=range,hit=null;
  for(let col=Math.floor((x-range)/tile);col<=Math.floor((x+range)/tile);col++){
    for(let row=Math.floor((localZ-range)/tile);row<=Math.floor((localZ+range)/tile);row++){
      for(const b of cells.get(col+','+row)??[]){
        if(seen.has(b))continue;
        seen.add(b);
        const left=b.x-b.w/2,right=b.x+b.w/2,near=b.z-b.d/2,far=b.z+b.d/2;
        if(x<left-best||x>right+best||localZ<near-best||localZ>far+best)continue;
        const [cx,cz]=closestFootprint(b,x,localZ);
        const scale=tokyoRuinScale(buildings?.get(b.owner?.id),time);
        const base=TOKYO.grade+((b.y??TOKYO.grade)+(b.roadDeck?deckSlopeOffset(b,cx,cz):0)-TOKYO.grade)*scale;
        const h=Math.max(base+Math.min(3,b.h*.4)*scale,Math.min(y,base+(b.h-2)*scale));
        const distance=Math.hypot(cx-x,h-y,cz-localZ);
        if(distance<best){best=distance;hit=[cx,h,cz+TOKYO.z];}
      }
    }
  }
  return hit;
}

// Sweep against the same tiered footprints used for flight altitude and camera clipping.
export function tokyoBuildingHits(from,to,radius,buildings,time,includeStructures=false){
  const [x,y,z]=[from[0],from[1],from[2]-TOKYO.z];
  const dx=to[0]-from[0],dy=to[1]-from[1],dz=to[2]-from[2],seen=new Set(),hits=new Map();
  for(let col=Math.floor((Math.min(x,x+dx)-radius)/tile);col<=Math.floor((Math.max(x,x+dx)+radius)/tile);col++){
    const left=dx?(col*tile-radius-x)/dx:0,right=dx?((col+1)*tile+radius-x)/dx:1;
    const near=z+dz*Math.max(0,Math.min(left,right)),far=z+dz*Math.min(1,Math.max(left,right));
    for(let row=Math.floor((Math.min(near,far)-radius)/tile);row<=Math.floor((Math.max(near,far)+radius)/tile);row++){
      for(const b of cells.get(col+','+row)??[]){
        if((!b.owner&&!includeStructures)||seen.has(b))continue;
        seen.add(b);
        const scale=tokyoRuinScale(buildings.get(b.owner?.id),time);
        const slope=b.roadDeck?deckSlopeOffset(b,x,z)*scale:0;
        const rise=b.roadDeck?b.slope*(b.axis==="x"?dx:dz)*scale:0;
        const base=TOKYO.grade+((b.y??TOKYO.grade)-TOKYO.grade)*scale+slope;
        const top=base+b.h*scale,halfW=b.w*.5,halfD=b.d*.5;
        let start=0,end=1;
        // Clip the segment to expanded half planes. For zero radius this is the exact shell.
        function clip(distance,velocity){
          if(Math.abs(velocity)<1e-8)return distance>=0;
          if(velocity>0)start=Math.max(start,-distance/velocity);
          else end=Math.min(end,-distance/velocity);
          return start<=end;
        }
        const sx=x-b.x,sz=z-b.z,w=halfW+radius,d=halfD+radius;
        if(!clip(w-sx,-dx)||!clip(w+sx,dx)||!clip(d-sz,-dz)||!clip(d+sz,dz)||
          !clip(y-base+radius,dy-rise)||!clip(top-y+radius,rise-dy))continue;
        if(b.edges?.some(e=>!clip(e.dx*(z-e.z)-e.dz*(x-e.x)+radius*e.length,e.dx*dz-e.dz*dx)))continue;
        if(b.cut){
          const margin=1-b.cut+radius*Math.hypot(1/b.w,1/b.d);
          if(![-1,1].every(a=>[-1,1].every(c=>clip(margin-a*sx/b.w-c*sz/b.d,-a*dx/b.w-c*dz/b.d))))continue;
        }
        const px=x+dx*start,pz=z+dz*start,py=y+dy*start;
        const [cx,cz]=closestFootprint(b,px,pz);
        const shift=b.roadDeck?deckSlopeOffset(b,cx,cz)*scale-slope:0;
        const point=[cx,Math.max(base+shift,Math.min(top+shift,py)),TOKYO.z+cz];
        const distance=Math.hypot(px-point[0],py-point[1],pz+TOKYO.z-point[2]);
        if(dx===0&&dy===0&&dz===0&&distance>radius+1e-6)continue;
        const key=b.owner?.id??b;
        const old=hits.get(key);
        if(!old||start<old.t||(start===old.t&&distance<old.distance))hits.set(key,{building:b.owner,structure:true,point,t:start,distance});
      }
    }
  }
  return [...hits.values()].sort((a,b)=>a.t-b.t||a.distance-b.distance);
}
