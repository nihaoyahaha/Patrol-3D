import {add,sub,mul,blend,mix,axes,local,clamp,angle,smooth,dot,cross,unit} from "./math.js";
import {dorsalBow,dorsalCharge} from "./titan-dorsal.js";
import {titanGuardPose} from "./titan-tactics.js";
import {rushEnd,rushMotion,tailLag,tailTurn} from "./titan-melee.js";
import {closePose} from "./titan-close.js";
import {redPulsePose} from "./titan-rage.js";

export const MODEL_SCALE=280, MODEL_DEPTH_OFFSET=.047;
export function airBreathAngles(direction,bodyYaw){
  const [x,y,z]=direction;
  const turn=clamp(angle(Math.atan2(x,z)-bodyYaw),-Math.PI/2,Math.PI/2);
  return {yaw:bodyYaw+turn,turn,pitch:clamp(Math.atan2(y,Math.hypot(x,z)),-.78,.83)};
}
const p=(x,h,z)=>[x*MODEL_SCALE,h*MODEL_SCALE,(z-MODEL_DEPTH_OFFSET)*MODEL_SCALE];
const pair=(side,x,y,z)=>p(side*x,y,z);
export const mouthSocket=p(0,.55,.314);
const skull=p(0,.532,.226), hinge=p(0,.531,.256);
const restTail=[
  p(0,.232,-.053),p(0,.133,-.159),p(0,.071,-.284),p(0,.074,-.412),
  p(0,.127,-.536),p(0,.159,-.644),p(0,.148,-.714)
];
const appendages=[-1,1].map(side=>({
  side,id:side<0?"L":"R",
  hip:pair(side,.105,.259,.047),knee:pair(side,.149,.157,.075),ankle:pair(side,.174,.053,.037),
  shoulder:pair(side,.094,.421,.173),elbow:pair(side,.112,.369,.175),wrist:pair(side,.123,.337,.206),
  finger:pair(side,.125,.296,.244)
}));
export const footAnchor=side=>appendages[side<0?0:1].ankle;
const length=(a,b)=>Math.hypot(...sub(b,a));
// Keep the anatomical lateral axis even when a shin or forearm passes vertical.
function limbFrame(a,b,lateral){
  const forward=unit(sub(b,a)),up=unit(cross(forward,lateral));
  return {right:cross(up,forward),up,forward};
}
const link=(name,a,b)=>({part:name,p:a,b:limbFrame(a,b,[1,0,0]),length:length(a,b)});
const sternum=p(0,.32,.079),neckBase=p(0,.459,.173);
export const importedBind=[
  {part:"body",p:[0,0,0],b:axes(0,0)},
  {part:"chest",p:sternum,b:axes(0,0)},
  {part:"neck",p:neckBase,b:axes(0,0)},
  {part:"head",p:skull,b:axes(0,0)},
  {part:"jaw",p:hinge,b:axes(0,0)}
];
for(const a of appendages){
  importedBind.push(link("thigh"+a.id,a.hip,a.knee),link("shin"+a.id,a.knee,a.ankle),
    {part:"foot"+a.id,p:a.ankle,b:axes(0,0)},
    link("arm"+a.id,a.shoulder,a.elbow),link("fore"+a.id,a.elbow,a.wrist),link("hand"+a.id,a.wrist,a.finger));
}
for(let i=0;i<restTail.length-1;i++)importedBind.push(link("tail"+i,restTail[i],restTail[i+1]));
const baseLengths=new Map(importedBind.filter(o=>o.length).map(o=>[o.part,o.length]));
const bindByPart=new Map(importedBind.map(pose=>[pose.part,pose]));
// Blade tips measured in the imported mesh's normalized bind pose, from tail to shoulders.
const finTips=[[-.27,56.2,-72.9],[-.32,90.5,-64.4],[-.49,117,-58],
  [-.29,144.9,-48.6],[-.28,143.8,-38.8],[-.42,165.1,-27.1]];
const finBindings=finTips.map(point=>importedWeights(point).map(([part,weight])=>{
  const bind=bindByPart.get(part),v=sub(point,bind.p);
  return {part,weight,offset:[dot(v,bind.b.right),dot(v,bind.b.up),dot(v,bind.b.forward)]};
}));

function boundFinTips(list){
  const poses=new Map(list.map(pose=>[pose.part,pose]));
  return finBindings.map(bindings=>{
    let position=[0,0,0],total=0;
    for(const {part,weight,offset} of bindings){
      const pose=poses.get(part);
      position=add(position,mul(add(pose.p,local(offset,pose.b)),weight));
      total+=weight;
    }
    return mul(position,1/total);
  });
}

function ellipsoid(center,r){return {p:center,r};}
function motionTail(to,ground,clock,stride,walk,wind,sweep,side,turn=0,whip=false){
  const tail=[to(restTail[0])];
  for(let i=0;i<restTail.length-1;i++){
    const [x,y,z]=sub(restTail[i+1],restTail[i]);
    const sway=Math.sin(clock*1.38-i*.49)*(.12+walk*.15)+Math.sin(stride-i*.61)*walk*.09;
    const arc=whip?sway*.27:sway+turn*(.10+i*.083);
    const latched=smooth(0,1,sweep-i*.039);
    const bend=whip?tailLag(sweep,i):(-1.02+2.34*latched)*(.46+i*.116);
    const turnArc=arc+side*wind*bend;
    const lift=wind*(whip?(1+i*.55)*smooth(.18,.53,sweep)*(1-smooth(.70,1.02,sweep)):3+i*.9);
    const step=to([x+Math.sin(turnArc)*-z,y+lift,Math.cos(turnArc)*z]);
    const q=add(tail.at(-1),sub(step,to([0,0,0])));
    q[1]=Math.max(q[1],ground(q[0],q[2])+5);
    tail.push(q);
  }
  return tail;
}
export function importedGuidance(rig,attack,time,position,ground,k){
  const sweep=attack.ground?k*attack.spec.strike:k;
  const frame=attack.ground?axes(attack.turnFrom+attack.side*tailTurn(sweep),position.terrainPitch):null;
  const from=frame?v=>add(position.base,local(v,frame)):rig.to;
  return motionTail(from,ground,time,position.stride,position.walk,1,sweep,attack.side,position.turnRate,attack.ground).at(-1);
}

export function poseImportedTitan(t,time,ground,footAxes,phase){
  const release=t.releasing&&!t.attack&&t.dead<0?1-smooth(0,t.releasing.duration??.42,time-t.releasing.at):0;
  const a=t.attack||(release>0?t.releasing.attack:null),strength=t.attack?1:release;
  if(!t.attack&&a)phase=a.spec.kind==="rush"?rushEnd(a)+time-t.releasing.at:
    a.spec.strike+(a.ground&&a.spec.kind==="tail"?time-t.releasing.at:0);
  const yaw=t.yaw,close=closePose(a?.spec.kind,phase,a?.side),pulse=redPulsePose(a?.spec.kind,phase)*strength;
  const breath=Math.sin(time*1.42),stride=Math.sin(t.stride)*t.walk;
  const turn=clamp(t.turnRate||0,-1,1);
  const weight=t.walk;
  const shockAge=time-(t.impactAt??-Infinity);
  const reaction=(t.impactForce||0)*smooth(0,.075,shockAge)*(1-smooth(.12,.69,shockAge));
  const roarAge=time-(a?.roarAt??-Infinity);
  const rear=smooth(0,.19,roarAge)*(1-smooth(.22,.72,roarAge))*strength;
  const load=a?.ground?strength*smooth(0,a.spec.wind,time-a.start):0;
  const dorsal=a?.spec.kind==="dorsal"?strength*dorsalCharge(time-a.start):0;
  const bow=a?.spec.kind==="dorsal"?strength*dorsalBow(time-a.start,a.ground):0;
  const tailLoad=a?.spec.kind==="tail"?load:0;
  const rush=a?.spec.kind==="rush"?rushMotion(phase,a.rushHitPhase,a.rushStopped):null;
  const chargeLean=rush?(.11*rush.load+.19*rush.drive-.075*rush.brake)*strength:0;
  const guard=titanGuardPose(t,time);
  const travelSpeed=Math.hypot(t.velocity[0],t.velocity[2]);
  const runningLean=a?0:.057*smooth(72,165,travelSpeed);
  const bodyPitch=t.terrainPitch+.22*reaction+.14*rear-.23*bow-.08*guard-chargeLean-runningLean-.20*close.bite-.09*close.stomp+.13*pulse;
  const roll=(a?.side??0)*.12*tailLoad*(1-2*smooth(.08,.66,phase))+.10*(close.left-close.right);
  const bodyYaw=yaw+.053*stride;
  const frame=axes(bodyYaw,bodyPitch,roll+.038*stride);
  const bob=(-1.8+1.45*Math.cos(t.stride*2))*weight-4*tailLoad-8.5*bow-4*guard-chargeLean*23;
  const body=add(t.base,local([2.6*stride,bob,0],frame)),to=v=>add(body,local(v,frame));
  const phaseTime=a?time-a.start:0;
  const recoil=smooth(0,.07,time-(t.lastWound??-100))*(1-smooth(.07,.48,time-(t.lastWound??-100)));
  const breathing=a?.spec.kind==="breath",charge=breathing?strength*smooth(0,a.spec.wind,phaseTime):0;
  const raidPose=a?.raid&&breathing?strength*smooth(0,.36,phaseTime):0;
  const gaze=yaw+.25*turn-.037*stride,aimWeight=breathing?Math.max(charge,raidPose):0;
  const aim=breathing?gaze+angle(Math.atan2(a.dir[0],a.dir[2])-gaze)*aimWeight:gaze;
  const commandedPitch=breathing?Math.asin(clamp(a.dir[1],-.82,.85)):0;
  const airAim=breathing&&!a.ground?airBreathAngles(a.dir,bodyYaw):null;
  const aimedPitch=airAim?.pitch??clamp(commandedPitch-(a?.breathAim?0:.12),-.57,.61);
  const naturalPitch=t.terrainPitch*(1-aimWeight)+aimedPitch*aimWeight+.16*charge*(1-charge)+.56*rear+.34*reaction;
  const pitch=mix(naturalPitch,commandedPitch,raidPose)-.66*bow-.14*guard-chargeLean*.84-.65*close.bite+.28*pulse;
  const headYaw=airAim?bodyYaw+airAim.turn*aimWeight:yaw+clamp(angle(aim-yaw),-.72,.72);
  const neckYaw=angle(headYaw-yaw)*(airAim?1:raidPose);
  const neckPitch=(pitch-t.terrainPitch)*raidPose;
  const chest=axes(yaw-.095*stride+.10*turn+.10*neckYaw,
    bodyPitch+.019*breath+.062*recoil+.21*reaction+.11*rear+.13*neckPitch-.19*bow,roll-.035*stride);
  const chestOrigin=to(sternum),upper=v=>add(chestOrigin,local(sub(v,sternum),chest));
  const neckFrame=axes(yaw+.19*turn-.035*stride+.31*neckYaw,
    t.terrainPitch+.032*breath+.07*recoil+.39*neckPitch-.43*bow-chargeLean*.65,roll);
  const neckOrigin=upper(add(neckBase,[0,-8*close.bite,10*close.bite]));
  const list=[{part:"body",p:body,b:frame},{part:"chest",p:chestOrigin,b:chest},{part:"neck",p:neckOrigin,b:neckFrame}],limbs=[],bodyColliders=[],clawPoints=[];
  const poseLink=(part,p,q)=>{
    const b=limbFrame(p,q,frame.right);
    b.forward=mul(b.forward,clamp(length(p,q)/baseLengths.get(part),.57,1.52));
    list.push({part,p,b});
  };
  const head=axes(headYaw,pitch,roll);
  const pivot=add(neckOrigin,local(sub(skull,neckBase),neckFrame)),jaw=add(pivot,local(sub(hinge,skull),head));
  const jawPitch=pitch+.29-charge*.36-.70*rear-.63*close.jaw-.40*pulse+Math.sin(time*2.8)*.028;
  const jawAxes=axes(headYaw,jawPitch,roll);
  list.push({part:"head",p:pivot,b:head},{part:"jaw",p:jaw,b:jawAxes});
  const mouth=add(pivot,local(sub(mouthSocket,skull),head));
  const jawCenter=add(jaw,local([0,-4,10],jawAxes));
  bodyColliders.push(ellipsoid(add(pivot,local([0,6,2],head)),22),
    ellipsoid(add(pivot,local([0,8,24],head)),19),ellipsoid(jawCenter,13));
  for(let i=0;i<appendages.length;i++){
    const geometry=appendages[i],{side,id}=geometry,foot=t.feet[i],step=Math.sin(t.stride+i*Math.PI)*t.walk;
    const footing=footAxes(foot),hip=to(geometry.hip);
    const lift=side===(a?.side??1)?close.stomp*23:0;
    const toe=add(add(foot.p,[0,lift,0]),mul(footing.up,geometry.ankle[1]-4));
    const line=sub(toe,hip),span=Math.max(.001,Math.hypot(...line)),dir=mul(line,1/span);
    const thigh=baseLengths.get("thigh"+id),shin=baseLengths.get("shin"+id);
    const pole=add(frame.forward,mul(frame.right,side*.55));
    const bend=unit(sub(pole,mul(dir,dot(pole,dir))));
    const projected=clamp((span*span+thigh*thigh-shin*shin)/(2*span),0,thigh);
    const knee=add(hip,add(mul(dir,span>thigh+shin?span*thigh/(thigh+shin):projected),mul(bend,Math.sqrt(Math.max(0,thigh*thigh-projected*projected)))));
    poseLink("thigh"+id,hip,knee);poseLink("shin"+id,knee,toe);list.push({part:"foot"+id,p:toe,b:footing});
    limbs.push(ellipsoid(blend(hip,knee,.48),16),ellipsoid(blend(knee,toe,.51),11),ellipsoid(add(toe,mul(footing.forward,8)),11));
    bodyColliders.push(ellipsoid(blend(hip,knee,.29),24),ellipsoid(blend(hip,knee,.72),21),
      ellipsoid(blend(knee,toe,.21),19),ellipsoid(blend(knee,toe,.65),21),
      ellipsoid(add(toe,local([side*4,-6,5],footing)),22),ellipsoid(add(toe,local([-side*10,-5,12],footing)),16));
    const shoulder=upper(geometry.shoulder),lag=Math.sin(t.stride+i*Math.PI-.45)*weight;
    let elbow=upper(add(geometry.elbow,[side*Math.abs(step)*2,breath*.8,-step*6]));
    let hand=upper(add(geometry.wrist,[side*1.5,Math.abs(lag)*3,-lag*10]));
    let tip=upper(add(geometry.finger,[side*2,Math.abs(lag)*3+breath,-lag*12]));
    if(guard>0){
      elbow=blend(elbow,upper([side*33,105,48]),guard);
      hand=blend(hand,upper([side*24,114,53]),guard);
      tip=blend(tip,upper([side*16,119,56]),guard);
    }
    if(rush){
      const tuck=clamp(chargeLean*4,0,1);
      elbow=blend(elbow,upper([side*37,98,38]),tuck);
      hand=blend(hand,upper([side*31,103,55]),tuck);
      tip=blend(tip,upper([side*25,104,63]),tuck);
    }
    const swipe=side<0?close.left:close.right;
    if(swipe>0){
      elbow=blend(elbow,upper([side*36,110,51]),swipe);
      hand=blend(hand,upper([side*17,99,76]),swipe);
      tip=blend(tip,upper([side*6,91,91]),swipe);
    }
    clawPoints.push({from:hand,to:tip});
    poseLink("arm"+id,shoulder,elbow);poseLink("fore"+id,elbow,hand);poseLink("hand"+id,hand,tip);
    limbs.push(ellipsoid(blend(shoulder,elbow,.60),11),ellipsoid(blend(elbow,tip,.63),9));
    bodyColliders.push(ellipsoid(blend(shoulder,elbow,.48),12),ellipsoid(blend(elbow,hand,.57),11),
      ellipsoid(blend(hand,tip,.71),14));
  }
  const wind=a?.spec.kind==="tail"?strength*smooth(0,a.spec.wind,time-a.start):0;
  const whip=wind>0&&a.ground;
  const sweep=whip?phase:wind?clamp(phase/a.spec.strike,0,1):0;
  const tail=motionTail(to,ground,time,t.stride,weight,wind||close.tail,wind?sweep:close.tailSweep??0,a?.side??0,t.turnRate,whip);
  const corePoints=[ellipsoid(to(p(0,.245,.014)),34),ellipsoid(upper(p(0,.374,.126)),33),
    ellipsoid(upper(p(0,.467,.191)),24),ellipsoid(add(pivot,local(sub(p(0,.548,.271),skull),head)),17)];
  const tailRadii=[26,22,18,15,14,13];
  for(let i=0;i<tail.length-1;i++){
    poseLink("tail"+i,tail[i],tail[i+1]);corePoints.push(ellipsoid(blend(tail[i],tail[i+1],.54),17-i*2));
    for(const k of [.18,.56,.94])bodyColliders.push(ellipsoid(blend(tail[i],tail[i+1],k),tailRadii[i]));
    if(i>=2)bodyColliders.push(ellipsoid(add(blend(tail[i],tail[i+1],.63),mul(frame.up,9)),tailRadii[i]*.79));
  }
  const dorsalColliders=[[-.014,.47],[-.062,.415],[-.111,.344],[-.156,.275]]
    .map(([z,y])=>ellipsoid((y*MODEL_SCALE>90?upper:to)(p(0,y,z)),13));
  const focus=corePoints[2].p[1]>22?blend(corePoints[2].p,corePoints[3].p,.53):corePoints[3].p;
  // The torso curves forward while the fins extend well behind the weapon hitboxes.
  for(const [y,z,r] of [[50,-22,27],[67,-14,33],[87,-4,40],[106,9,39],[126,19,33],
    [144,26,27],[157,11,22],[77,-48,22],[94,-48,23],[118,-43,21],[144,-34,22],[153,-19,15]]){
    bodyColliders.push(ellipsoid((y>90?upper:to)([0,y,z]),r));
  }
  for(const side of [-1,1]){
    for(const [x,y,z,r] of [[31,88,8,14],[24,116,31,23],[17,126,-25,13],[20,142,20,16],
      [18,151,-17,13],[18,158,-6,12]]){
      bodyColliders.push(ellipsoid((y>90?upper:to)([side*x,y,z]),r));
    }
  }
  const mouthForward=airAim&&t.attack&&phase>=0?axes(airAim.yaw,airAim.pitch).forward:head.forward;
  return {list,mouth,mouthForward,cores:corePoints,colliders:corePoints.concat(limbs,dorsalColliders),bodyColliders,tail,focus,to,upper,clawPoints,
    finTips:a?.spec.kind==="dorsal"?boundFinTips(list):null,dorsal,
    charge:Math.max(charge,dorsal,t.introGlow||0)};
}

function trailIndex(points,q){
  let best=Infinity,at=0;
  for(let i=0;i<points.length-1;i++){
    const v=sub(points[i+1],points[i]),d=sub(q,points[i]);
    const f=clamp((v[0]*d[0]+v[1]*d[1]+v[2]*d[2])/(v[0]**2+v[1]**2+v[2]**2),0,1);
    const value=(d[0]-f*v[0])**2+(d[1]-f*v[1])**2+(d[2]-f*v[2])**2;
    if(value<best){best=value;at=i+f;}
  }
  return at;
}
export function importedWeights(q){
  const [x,y,z]=q,side=x<0?0:1,a=appendages[side],id=a.id;
  const result=new Map();
  const addWeight=(part,value)=>{if(value>.001)result.set(part,(result.get(part)||0)+value);};
  const limbWeights=(parts,where,value)=>{
    const pos=clamp(where-.5,0,parts.length-1),i=Math.floor(pos),j=Math.min(parts.length-1,i+1);
    addWeight(parts[i],(1-(pos-i))*value);addWeight(parts[j],(pos-i)*value);
  };
  let remaining=1;
  const tail=(1-smooth(-63,-24,z))*(1-smooth(65,97,y));
  if(tail>.001){
    const parts=restTail.slice(1).map((_,i)=>"tail"+i);
    limbWeights(parts,trailIndex(restTail,q),tail);
    remaining-=tail;
  }
  const head=smooth(126,151,y)*smooth(22,49,z)*remaining;
  if(head>.001){
    const jaw=smooth(56,70,z)*(1-smooth(151,161,y));
    addWeight("head",head*(1-jaw));addWeight("jaw",head*jaw);remaining-=head;
  }
  const arms=smooth(21,32,Math.abs(x))*smooth(21,35,z)*smooth(73,88,y)*(1-smooth(113,134,y))*remaining;
  if(arms>.001){
    limbWeights(["arm"+id,"fore"+id,"hand"+id],trailIndex([a.shoulder,a.elbow,a.wrist,a.finger],q),arms);
    remaining-=arms;
  }
  const legs=(1-smooth(69,101,y))*smooth(12,24,Math.abs(x))*smooth(-45,-13,z)*remaining;
  if(legs>.001){
    const ahead=add(a.ankle,[0,-13,25]);
    limbWeights(["thigh"+id,"shin"+id,"foot"+id],trailIndex([a.hip,a.knee,a.ankle,ahead],q),legs);
    remaining-=legs;
  }
  const chest=smooth(67,110,y),neck=smooth(116,145,y)*smooth(8,41,z);
  addWeight("body",remaining*(1-chest));
  addWeight("chest",remaining*chest*(1-neck));addWeight("neck",remaining*chest*neck);
  return [...result].sort((a,b)=>b[1]-a[1]).slice(0,4);
}
