import {TAU} from './math.js';
const mounts=[[-7.1,-.56,-.9],[-4.55,-.55,1.12],[4.55,-.55,1.12],[7.1,-.56,-.9]];
export const missileNozzle=-2.29;
function modelBuilder(){
  const faces=[];
  const face=(points,color,_outline=true,glow=0)=>faces.push({points,color,glow});
  return {face,finish:()=>faces};
}
function makeJet(){
  const {face,finish}=modelBuilder();
  const nose=[0,.15,10.7],capTop=[0,.83,7.45], capLeft=[-.91,.03,7.4],capRight=[.91,.03,7.4],capLow=[0,-.65,7.5];
  face([nose,capRight,capTop],"#4c4859");face([nose,capTop,capLeft],"#383348");
  face([nose,capLow,capRight],"#353047");face([nose,capLeft,capLow],"#2a293e");
  const spine=[0,1.38,3.05],mid=[0,.83,-2.8],tail=[0,.41,-5.93],belly=[0,-1.01,.7];
  for(const s of [-1,1]){
    const p=(x,y,z)=>[x*s,y,z],faceSide=(a,c,b=true,g=0)=>face(s<0?a:[...a].reverse(),c,b,g);
    const cap=s<0?capLeft:capRight;
    const chin=p(1.09,-.6,4.66),shoulder=p(1.78,.24,2.9),side=p(2.16,.22,-3.75);
    faceSide([cap,capTop,spine,shoulder],"#aca8ac");
    faceSide([cap,shoulder,chin,capLow],"#746f82");
    faceSide([chin,shoulder,side,belly],"#77788b");
    faceSide([shoulder,spine,mid,side],"#9696a2");
    faceSide([side,mid,tail,p(2.18,.24,-6.95)],"#7b7e90");
    faceSide([side,p(2.18,.24,-6.95),p(2.1,-.57,-6.9),belly],"#56576d");
    const intake1=p(1.03,-.91,2.75),intake2=p(2.05,-.67,2.58),intake3=p(2.35,.03,2.2),intake4=p(1.11,.01,2.52);
    faceSide([intake1,intake2,intake3,intake4],"#3a384c");
    faceSide([intake1,intake2,p(2.39,-.63,-5.35),p(1.01,-.76,-5.68)],"#77798a");
    faceSide([intake2,intake3,p(2.44,.15,-5.38),p(2.39,-.63,-5.35)],"#8b8c96");
    const root=p(1.69,.22,3.03),tip=p(9.7,.08,-1.82),aftTip=p(9.55,.05,-3.37),aftRoot=p(2.08,.20,-4.21);
    const frontPatch=p(4.43,.18,1.34),nearPatch=p(5.37,.147,-.42),farPatch=p(6.81,.127,-.08);
    const rearPatch=p(6.18,.129,-3.53),cut=p(4.78,.16,-2.03),small=p(3.54,.18,-1.85);
    faceSide([root,frontPatch,nearPatch,small,aftRoot],"#a5a6ad",false);
    faceSide([frontPatch,farPatch,nearPatch],"#727d8c",false);
    faceSide([farPatch,tip,aftTip,rearPatch,cut,nearPatch],"#8c909e",false);
    faceSide([small,nearPatch,cut,rearPatch,aftRoot],"#6b788b",false);
    faceSide([aftRoot,rearPatch,aftTip,p(9.52,-.093,-3.37),p(2.13,-.04,-4.21)],"#606277");
    faceSide([root,p(1.68,-.03,3.02),p(9.7,-.05,-1.82),tip],"#b1a9ad");
    faceSide([tip,p(9.7,-.05,-1.82),p(9.52,-.093,-3.37),aftTip],"#525267");
    faceSide([p(1.68,-.03,3.02),p(2.13,-.04,-4.21),p(9.52,-.093,-3.37),p(9.7,-.05,-1.82)],"#73778a");
    faceSide([p(7.98,.108,-1.89),p(8.39,.098,-2.15),p(8.32,.10,-2.73),p(7.9,.11,-2.56)],s<0?"#db7966":"#a2c2b6",false);
    const stabilizer=[p(1.37,.13,-3.56),p(4.88,.04,-5.68),p(4.46,.05,-6.5),p(1.46,.29,-6.88)];
    faceSide(stabilizer,"#9297a5");
    faceSide([p(4.88,.04,-5.68),p(4.46,.05,-6.5),p(1.46,.29,-6.88),p(1.46,.16,-6.88)],"#4f536b");
    const tailBase=p(1.39,.40,-2.54),tipFront=p(2.74,3.68,-5.08),tipBack=p(2.88,3.67,-6.74),back=p(1.78,.40,-7.49);
    const redFront=p(2.51,3.11,-4.65),redBack=p(2.69,3.09,-6.89);
    faceSide([tailBase,redFront,redBack,back],"#737d91");
    faceSide([redFront,tipFront,tipBack,redBack],"#ba5d61");
    faceSide([p(1.52,.43,-2.52),p(2.64,3.09,-4.64),p(2.84,3.07,-6.86),p(1.94,.43,-7.48)],"#9b99a1");
    faceSide([p(2.64,3.09,-4.64),p(2.86,3.68,-5.05),p(2.99,3.66,-6.74),p(2.84,3.07,-6.86)],"#e87b69");
    faceSide([tipFront,p(2.86,3.68,-5.05),p(2.99,3.66,-6.74),tipBack],"#f2967a");
    const rings=(r,z)=>Array.from({length:8},(_,i)=>p(1.55+Math.sin(TAU*i/8)*r,Math.cos(TAU*i/8)*r-.08,z));
    const outer=rings(.78,-6.16),nozzle=rings(.67,-7.23),inside=rings(.50,-7.28);
    for(let i=0;i<8;i++){
      const j=(i+1)%8;
      faceSide([outer[i],outer[j],nozzle[j],nozzle[i]],i%2?"#555369":"#777082",false);
      faceSide([nozzle[i],nozzle[j],inside[j],inside[i]],"#aaa0a3",false);
    }
    faceSide(inside,"#ffd5b4",false,1);
    const bubbleTop=[0,1.97,3.56],bubbleFront=[0,1.10,6.48],bubbleBack=[0,1.09,.88];
    const bubbleEdge=p(.75,1.13,3.6),bubbleRear=p(.54,1.04,1.62);
    faceSide([bubbleFront,bubbleTop,bubbleEdge],"#eeaa63");
    faceSide([bubbleTop,bubbleBack,bubbleRear,bubbleEdge],"#ad7555");
    faceSide([bubbleFront,bubbleEdge,bubbleRear,spine],"#7f505b",false);
    faceSide([bubbleFront,p(.15,1.83,3.7),p(.28,1.66,3.86)],"#ffdab0",false);
    for(const mount of mounts.filter(m=>Math.sign(m[0])===s)){
      const [x,y,z]=mount;
      face([[x-.13,.1,z-.8],[x+.13,.1,z-.8],[x+.13,y,z+.45],[x-.13,y,z+.45]],"#59566e");
    }
  }
  return finish();
}
function makeMissile(){
  const {face,finish}=modelBuilder();
  const segments=10;
  const surfaces=[
    [2.47,.015,"#253341"],[2.19,.13,"#334452"],[1.58,.265,"#51606c"],
    [1.24,.285,"#e1e8e9"],[.90,.285,"#dca554"],[.72,.285,"#e1e8e9"],
    [-1.38,.285,"#a76c4a"],[-1.57,.285,"#cad4db"],[-1.96,.275,"#5b6976"],
    [-2.25,.238,"#a4aeb6"],[missileNozzle,.164,"#26242a"],[-2.13,.13,"#131922"]
  ];
  const rings=surfaces.map(([z,r])=>Array.from({length:segments},(_,i)=>{
    const a=TAU*(i+.5)/segments;
    return [Math.cos(a)*r,Math.sin(a)*r,z];
  }));
  for(let k=1;k<rings.length;k++)for(let i=0;i<segments;i++){
    const j=(i+1)%segments;
    face([rings[k-1][i],rings[k-1][j],rings[k][j],rings[k][i]],surfaces[k][2],false);
  }
  face(rings.at(-1),"#14171c",false);
  for(let i=0;i<4;i++){
    const a=TAU*i/4+TAU/8;
    const fin=(r,z)=>[Math.cos(a)*r,Math.sin(a)*r,z];
    face([fin(.23,-.75),fin(.62,-1.25),fin(.54,-2.01),fin(.24,-1.99)],"#adbac8",false);
    face([fin(.62,-1.25),fin(.92,-1.63),fin(.83,-2.02),fin(.54,-2.01)],"#5a6676",false);
    face([fin(.25,.91),fin(.53,.11),fin(.43,-.31),fin(.25,-.29)],"#bac5cd",false);
  }
  return finish();
}
const BODY=["#353f42","#454f4b","#586258","#30363e"];
const UNDER=["#676b56","#505747","#343d3b","#38423d"];

function loft(builder,rings,colors,axis="y",edges=true,glow=0){
  const sides=12;
  const polygon=([x,y,z,rx,ry])=>Array.from({length:sides},(_,i)=>{
    const angle=(i+.5)*TAU/sides;
    return axis==="y"?[x+rx*Math.cos(angle),y,z-ry*Math.sin(angle)]:
      [x+rx*Math.cos(angle),y+ry*Math.sin(angle),z];
  });
  const sections=rings.map(polygon);
  builder.face([...sections[0]].reverse(),colors[0],edges,glow);
  for(let j=1;j<sections.length;j++){
    const a=sections[j-1], b=sections[j];
    for(let i=0;i<sides;i++){
      const k=(i+1)%sides,c=colors[(Math.floor(i/sides*colors.length)+(j===1?0:j%2))%colors.length];
      builder.face([a[i],a[k],b[k],b[i]],c,edges&&(i%2===0||j===sections.length-1),glow);
    }
  }
  builder.face(sections.at(-1),colors[1],edges,glow);
}
function shape(rings,colors,axis,edges){
  const m=modelBuilder();loft(m,rings,colors,axis,edges);return m.finish();
}
function makeTitan(){
  const body=modelBuilder();
  loft(body,[[0,54,-5,19,22],[0,75,-6,34,27],[0,105,0,32,25],
    [0,130,1,29,24],[0,146,1,17,17],[0,155,6,11,13]],
    ["#414a44","#5b6352","#747661","#4c5245","#364143","#384847","#29383b","#334342"]);
  for(const side of [-1,1]){
    for(let i=0;i<4;i++){
      const y=87+i*10,x=side*(24.5+i*.55),z=18-i*.85;
      body.face([[x,y-4,z+1],[side*11,y-4,z+8],[side*10,y+1,z+9],[x+side*2,y+3,z]],i%2?"#606958":"#4b554a",false);
    }
    body.face([[side*22,117,16],[side*31,125,2],[side*21,141,9]],"#677165",true);
  }
  const head=modelBuilder();
  loft(head,[[0,3,-14,12,11],[0,7,-4,18,13],[0,3,12,15,10],[0,0,30,11,6],[0,0,37,8,4]],
    ["#607063","#3e5148","#283936","#34463f"],"z");
  for(const sign of [-1,1]){
    head.face([[sign*17,10,0],[sign*15.5,9,15],[sign*12,16,6]],"#4d5b55");
    head.face([[sign*17.1,7,7],[sign*14.9,8,15],[sign*15.8,5,14],[sign*17.6,4,8]],"#ffce87",false,2);
    head.face([[sign*13.9,1.8,17],[sign*11.4,2.5,29],[sign*12.5,-5.8,24]],"#172023",false);
    for(let i=0;i<5;i++){
      const z=10+i*5,x=sign*(14-i*.75),y=-4+(i>2?2:0);
      head.face([[x,y,z],[x*.94,y,z+3.8],[x*.92,y-5-i*.3,z+1.6]],i%2?"#b9ad87":"#ded2a7",true);
    }
  }
  const jaw=modelBuilder();
  loft(jaw,[[0,-4,-8,12,8],[0,-6,7,15,7],[0,-6,27,11,5],[0,-4,34,7,3]],
    ["#46584d","#58644f","#263536","#394742"],"z");
  jaw.face([[-12,1,3],[-9,0,28],[9,0,28],[12,1,3]],"#713d4a",false);
  for(const sign of [-1,1])for(let i=0;i<5;i++){
    const z=9+i*4.3,x=sign*(14-i*.9);
    jaw.face([[x,-1,z],[x*.96,-1,z+3],[x*.93,3.4,z+2]],"#b9ad87",true);
  }
  const fin=modelBuilder();
  const plates=[[-5,0,13],[-3,14,4],[-3,10,-1],[-2,23,-7],[-1,12,-9],[-1,19,-20],[0,0,-19]];
  const spine=[0,6,-4];
  for(const sign of [-1,1]){
    const p=plates.map(([x,y,z])=>[x*sign,y,z]);
    for(let i=0;i<p.length-1;i++){
      const color=i===2||i===4?"#d989bb":i===1||i===5?"#a2649f":"#52536c";
      fin.face([p[i],p[i+1],[sign*4,spine[1],spine[2]]],color,true,i>0&&i<6?2:0);
    }
  }
  const limb=(a,b,c,colors=BODY)=>shape([[0,0,-.06,a,a*.86],[0,0,.22,a*1.03,a*.9],
    [0,0,.64,b,b*.9],[0,0,1.035,c,c*.88]],colors,"z",true);
  const foot=modelBuilder();
  loft(foot,[[0,1,-13,10,3],[0,5,-4,15,7],[0,4,13,15,5],[0,2,23,13,2]],BODY,"z");
  for(const x of [-9,0,9])foot.face([[x-2,4,17],[x+3,4,17],[x+2,1,27]],"#a8a48d",true);
  const claws=modelBuilder();
  loft(claws,[[0,0,-5,7,5],[0,0,4,10,5],[0,-2,11,8,4]],BODY,"z");
  for(const x of [-6,0,6])claws.face([[x-2,-1,7],[x+2,-1,9],[x,-5,17]],"#c0b896",true);
  return {
    body:body.finish(),head:head.finish(),jaw:jaw.finish(),fin:fin.finish(),foot:foot.finish(),claws:claws.finish(),
    thigh:limb(16,13,10),shin:limb(10,10,8,UNDER),arm:limb(12,10,8),fore:limb(8,7.5,6,UNDER),
    tail:[limb(20,17,15),limb(15,13,11),limb(11,9,8),limb(8,6,4.5),limb(4.5,3,1.6)]
  };
}

export {makeJet,makeTitan,makeMissile,mounts};
