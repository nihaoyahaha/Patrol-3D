import {mounts} from "./blueprints.js";
import {mix,TAU} from "./math.js";

const paint={upper:"#59697b",shoulder:"#47586a",edge:"#718295",lower:"#343e4c",belly:"#272e39",
  seam:"#293543",metal:"#91969f",amber:"#c59b70"};
const face=(points,color,glow=0)=>({points,color,glow});
const part=(name,faces,pivot=[0,0,0],kind="airframe")=>({name,faces,pivot,kind});
const mirrored=(points,side)=>{
  const translated=points.map(([x,y,z])=>[side*x,y,z]);
  return side<0?translated.reverse():translated;
};

function skin(sections,color){
  const faces=[face(sections[0],color(0,0))];
  for(let i=1;i<sections.length;i++){
    const front=sections[i-1],back=sections[i];
    for(let j=0;j<front.length;j++){
      const next=(j+1)%front.length;
      faces.push(face([front[j],back[j],back[next],front[next]],color(i,j)));
    }
  }
  faces.push(face([...sections.at(-1)].reverse(),color(sections.length-1,0)));
  return faces;
}

function fuselage(){
  // Each cross-section meets the nose, wing roots or engine shoulders at the original scale.
  const stations=[
    [10.72,.015,.16,.14,.12],[10.25,.20,.30,-.02,.14],[9.47,.42,.46,-.25,.15],
    [8.37,.70,.64,-.47,.18],[7.17,.94,.84,-.60,.21],[5.48,1.18,1.05,-.77,.24],
    [3.88,1.57,1.26,-.86,.28],[2.62,1.97,1.22,-.99,.31],[.87,2.34,.99,-1.01,.31],
    [-2.60,2.47,.83,-.94,.24],[-5.32,2.44,.65,-.82,.16],[-6.65,2.34,.39,-.64,.04],[-7.19,1.18,.25,-.48,.02]
  ];
  const rings=stations.map(([z,width,top,bottom,chime])=>Array.from({length:16},(_,i)=>{
    const a=TAU*i/16,h=Math.sin(a);
    const height=h>=0?top-chime:chime-bottom;
    return [Math.cos(a)*width,chime+Math.sign(h)*Math.abs(h)**.78*height,z];
  }));
  const faces=skin(rings,(station,edge)=>{
    if(edge>=8)return edge>=10&&edge<=13?paint.belly:paint.lower;
    if(station<=3)return edge===0||edge===7?paint.seam:"#3c4858";
    if(edge===0||edge===7)return paint.edge;
    return edge===3||edge===4?paint.upper:paint.shoulder;
  });
  const panelPoint=(station,edge,along,across)=>{
    const a=rings[station],b=rings[station+1];
    return a[edge].map((value,i)=>mix(mix(value,a[edge+1][i],across),
      mix(b[edge][i],b[edge+1][i],across),along)+(i===1?.016:0));
  };
  const panel=(station,edge,lo,hi,left,right,color)=>faces.push(face([
    panelPoint(station,edge,lo,left),panelPoint(station,edge,hi,left),
    panelPoint(station,edge,hi,right),panelPoint(station,edge,lo,right)
  ],color));
  for(const station of [8,9,10]){
    panel(station,3,.035,.965,.42,1,"#415363");
    panel(station,4,.035,.965,0,.58,"#415363");
  }
  for(const start of [.25,.43,.61]){
    panel(9,1,start,start+.052,.20,.72,paint.seam);
    panel(9,6,start,start+.052,.28,.80,paint.seam);
  }
  return faces;
}

const wingStations=[
  [1.40,.30,4.02,-4.36,.33],[3.60,.23,2.86,-4.16,.235],[5.18,.18,1.30,-3.94,.17],
  [7.32,.13,-.08,-3.67,.10],[9.37,.09,-1.93,-3.42,.042],[9.72,.05,-2.53,-3.02,.02]
];
const wingHinge=(front,back)=>mix(front,back,.84);
function wingRib([x,y,front,back,depth]){
  const hinge=wingHinge(front,back);
  return [[x,y,front],[x,y+depth,mix(front,hinge,.31)],[x,y+depth*.38,hinge],
    [x,y-depth*.24,hinge],[x,y-depth*.65,mix(front,hinge,.44)]];
}
function flapRib([x,y,front,back,depth]){
  const hinge=wingHinge(front,back)-.026;
  return [[x,y+depth*.38,hinge],[x,y+.015,back],[x,y-.025,back],[x,y-depth*.24,hinge]];
}
function control(name,side,pivot,sections,color){
  const anchor=[pivot[0]*side,pivot[1],pivot[2]];
  const faces=skin(sections,color).map(({points,color})=>face(mirrored(points,side)
    .map(p=>p.map((v,i)=>v-anchor[i])),color));
  return part(name,faces,anchor,"control");
}
function wing(side,suffix){
  const ribs=wingStations.map(wingRib);
  const fixed=skin(ribs,(_,edge)=>[paint.edge,paint.upper,paint.seam,paint.lower,paint.shoulder][edge]);
  const flaps=wingStations.map(flapRib);
  fixed.push(...skin(flaps.slice(0,3),(_,edge)=>edge===0?paint.shoulder:paint.lower));
  // Two subtle high-visibility bands follow the bevel of the outer leading edge.
  const at=(span,chord)=>{
    const p=ribs[3][0].map((v,i)=>mix(v,ribs[4][0][i],span));
    const q=ribs[3][1].map((v,i)=>mix(v,ribs[4][1][i],span));
    return p.map((v,i)=>mix(v,q[i],chord)+(i===1?.012:0));
  };
  for(const [lo,hi,tone] of [[.36,.46,paint.amber],[.49,.54,"#98a5ae"]]){
    fixed.push(face([at(lo,.15),at(hi,.15),at(hi,.92),at(lo,.92)],tone));
  }
  return {
    skin:fixed.map(({points,color})=>face(mirrored(points,side),color)),
    aileron:control("Aileron_"+suffix,side,[7.29,.16,-3.07],flaps.slice(2),(_,edge)=>edge===0?"#647383":paint.lower)
  };
}

function tail(side,suffix){
  const horizontal=[
    [1.51,.13,-3.80,-6.99,.14],[3.24,.13,-4.50,-6.93,.095],[4.61,.10,-5.20,-6.51,.035],[4.93,.09,-5.58,-6.07,.019]
  ];
  const stabilizer=skin(horizontal.map(wingRib),(_,edge)=>edge<=1?paint.shoulder:paint.lower);
  const elevator=control("Elevator_"+suffix,side,[2.52,.17,-6.34],horizontal.map(flapRib),(_,edge)=>edge===0?"#748497":paint.lower);
  const vertical=[
    [1.71,.43,-2.72,-7.26,.20],[2.13,1.20,-3.28,-7.30,.145],[2.61,2.52,-4.03,-7.13,.093],
    [2.83,3.12,-4.62,-6.98,.063],[2.90,3.28,-4.75,-6.92,.051],[3.01,3.59,-5.08,-6.80,.031],
    [3.04,3.67,-5.38,-6.64,.022]
  ];
  const finRib=([x,y,front,back,d])=>{
    const hinge=wingHinge(front,back);
    return [[x,y,front],[x+d,y,mix(front,hinge,.34)],[x+d*.36,y,hinge],
      [x-d*.36,y,hinge],[x-d*.86,y,mix(front,hinge,.42)]];
  };
  const rudderRib=([x,y,front,back,d])=>{
    const hinge=wingHinge(front,back)-.024;
    return [[x+d*.36,y,hinge],[x+.014,y,back],[x-.014,y,back],[x-d*.36,y,hinge]];
  };
  const fin=skin(vertical.map(finRib),(section,edge)=>section===4?paint.amber:
    edge===0||edge===4?paint.edge:paint.shoulder);
  const rudder=control("Rudder_"+suffix,side,[2.59,2.51,-6.62],vertical.map(rudderRib),
    section=>section===4?paint.amber:"#647487");
  return {skin:[...stabilizer,...fin].map(({points,color})=>face(mirrored(points,side),color)),elevator,rudder};
}

function engine(side,suffix){
  const housing=[
    [2.70,1.72,-.36,.710,.54],[2.43,1.75,-.36,.803,.61],[1.55,1.79,-.34,.845,.62],
    [-2.60,1.68,-.20,.933,.73],[-5.76,1.56,-.106,.93,.78],[-6.66,1.56,-.08,.855,.82]
  ];
  const ring=([z,x,y,width,height])=>[
    [x+width,y+height*.45,z],[x+width*.65,y+height,z],[x-width*.68,y+height*.89,z],
    [x-width,y+height*.37,z],[x-width*.95,y-height*.52,z],[x-width*.62,y-height,z],
    [x+width*.67,y-height*.88,z],[x+width,y-height*.43,z]
  ];
  const casing=skin(housing.map(ring),(_,edge)=>edge<3?paint.shoulder:edge<6?paint.lower:paint.edge);
  casing.shift();
  const front=ring(housing[0]),opening=ring([2.73,1.72,-.36,.568,.417]);
  const throat=ring([2.08,1.70,-.36,.403,.30]);
  for(let i=0;i<front.length;i++){
    const next=(i+1)%front.length;
    casing.push(face([front[i],front[next],opening[next],opening[i]],i<3?paint.metal:paint.shoulder));
    casing.push(face([opening[i],opening[next],throat[next],throat[i]],"#151d25"));
  }
  casing.push(face(throat,"#10151c"));
  const circular=(z,r)=>Array.from({length:24},(_,i)=>{
    const a=TAU*(i+.5)/24;
    return [1.56+r*Math.cos(a),-.08+r*Math.sin(a),z];
  });
  const rims=[[-6.58,.831],[-6.89,.80],[-7.09,.778],[-7.42,.718],[-7.43,.566],[-6.99,.458]];
  const nozzle=skin(rims.map(([z,r])=>circular(z,r)),(section,edge)=>{
    if(section===4)return "#72737b";
    if(section===5)return edge%3===2?"#4c3b36":"#29252a";
    return edge%3===2?"#444852":section===2?"#757986":"#5e626d";
  });
  nozzle.shift();
  const center=[1.56,-.08,-7.32],inner=circular(-7.00,.425);
  const hot=[face(mirrored(inner,side),"#72382b",1)];
  return {
    skin:[...casing,...nozzle].map(({points,color})=>face(mirrored(points,side),color)),
    glow:part("EngineGlow_"+suffix,hot,[0,0,0],"engine"),
    socket:part("Nozzle_"+suffix,[],[center[0]*side,center[1],center[2]])
  };
}

function canopy(){
  const stations=[
    [6.88,.10,.81,.10],[6.44,.31,.87,.23],[5.80,.47,.91,.45],[4.84,.62,.98,.63],
    [3.77,.68,1.03,.66],[2.78,.60,1.04,.51],[1.98,.43,1.00,.29],[1.54,.18,.97,.12]
  ];
  const rings=stations.map(([z,width,base,top])=>Array.from({length:13},(_,i)=>{
    const a=Math.PI*i/12;
    return [width*Math.cos(a),base+top*Math.sin(a),z];
  }));
  return skin(rings,(section,edge)=>{
    if(edge===0||edge>=11)return "#4d5966";
    if(section<=2)return "#557384";
    return edge<4||edge>8?"#324957":"#53677a";
  });
}

export function fighterParts(){
  const body=part("Airframe",fuselage());
  const parts=[body,part("Canopy",canopy(),[0,0,0],"canopy")];
  for(const side of [-1,1]){
    const suffix=side<0?"L":"R";
    const mainWing=wing(side,suffix),stabilizers=tail(side,suffix),nacelle=engine(side,suffix);
    body.faces.push(...mainWing.skin,...stabilizers.skin,...nacelle.skin);
    parts.push(mainWing.aileron,stabilizers.elevator,stabilizers.rudder,nacelle.socket,nacelle.glow);
    const tip=mirrored([[9.44,.086,-2.68],[9.68,.063,-2.66],[9.70,.059,-2.97],[9.43,.088,-2.96]],side);
    const lens=side<0?"#e35158":"#69dabc";
    parts.push(part("Navigation_"+suffix,[face(tip,lens,1)],[0,0,0],side<0?"navRed":"navGreen"));
    parts.push(part("Wingtip_"+suffix,[],[9.72*side,.03,-2.95]));
  }
  mounts.forEach((pivot,i)=>{
    const [x,y,z]=pivot;
    const rack=skin([z+.49,z-.55].map(p=>[[x+.13,.14,p],[x-.13,.14,p],[x-.11,y+.09,p],[x+.11,y+.09,p]]),
      (_,edge)=>edge===1||edge===3?paint.lower:paint.shoulder);
    body.faces.push(...rack);
    parts.push(part("Hardpoint_"+i,[],pivot));
  });
  return parts;
}
