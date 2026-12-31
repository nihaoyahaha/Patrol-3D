import {FLY_KICK,GROUND_KICKS,STRIKES,giantCombat,hitReactions,firstContact,lastContact,strikeOf} from "./giant-combat.js";
import {add,angle,axes,blend,clamp,dot,local,mix,mul,smooth,sub,unit} from "./math.js";
import {bridgeTop} from "./harbor-layout.js";
import {tigaConfig} from "./tiga-config.js";
import {ZEPERION_WIND as BEAM_WIND,ZEPERION_END as BEAM_END} from "./zeperion.js";

export const GIANT_HP=100, GIANT_CD=10;
export {BEAM_WIND,BEAM_END};
export const giantFloor=height=>Math.max(-18,height);
export const GROUND_DUEL_GAP=92; // Combined horizontal clearance during ground combat.
export function groundKickPoint(move,k,origin,basis){
  const last=move.arc.length-1,position=clamp(k,0,1)*last,i=Math.min(Math.floor(position),last-1);
  const toe=mul(blend(move.arc[i],move.arc[i+1],position-i),tigaConfig.scale);
  toe[1]+=tigaConfig.footOffset;
  return add(origin,local(toe,basis));
}

const stepHeadings={forward:0,back:Math.PI,left:-Math.PI/2,right:Math.PI/2};
const moveKeys={forward:"ArrowRight",back:"ArrowLeft",left:"ArrowUp",right:"ArrowDown"};
export const giantMoveKeyCodes=new Set(Object.values(moveKeys));
export const giantHoldGuard=input=>input.keys.has(moveKeys.back)&&input.keys.has(moveKeys.right);

function stepDistance(profile,frame){
  const positions=profile.distance,last=positions.length-1,stride=positions[last];
  const cycles=Math.floor(frame/last),phase=frame-cycles*last;
  const i=Math.floor(phase);
  return cycles*stride+mix(positions[i],positions[Math.min(i+1,last)],phase-i);
}

function launchSample(values,frame){
  const at=clamp(frame,0,values.length-1),i=Math.floor(at);
  return mix(values[i],values[Math.min(i+1,values.length-1)],at-i)*tigaConfig.scale;
}

export function createGiant(ground,roof=()=>-Infinity,stepProfiles=null,onKnockback=()=>{},onKnockbackLand=()=>{}){
  const hero={};
  const rollProfile=stepProfiles?.forwardRoll,throwProfile=stepProfiles?.energyThrow;
  function reset(){
    Object.assign(hero,{phase:"flight",hp:GIANT_HP,p:[0,0,0],yaw:0,lookYaw:0,scale:0,
      stride:0,pace:0,speed:0,vy:0,air:false,guardSlideUntil:-Infinity,vel:[0,0,0],travel:[0,0,0],feet:null,leadFoot:0,gait:0,footContact:null,moveStep:null,
      jumpAt:-Infinity,landing:-Infinity,knockedBack:false,forwardTapAt:-Infinity,forwardRoll:null,throwing:null,
      hit:-Infinity,reaction:null,fall:-1,defeatStage:0,guardUntil:0,guardBrokenUntil:0,guardAt:-Infinity,guardHit:-Infinity,push:[0,0,0],
      combo:0,punchHits:0,groundKickIndex:0,swing:null,nextPunch:0,nextChain:0,beam:null,beamStart:-Infinity,
      beamReady:0,beamSparks:0,beamImpact:null,beamFinale:null,beamFinishAt:-Infinity,
      beamEnded:true,beamReleased:false,clash:null,pressure:0,clashTap:-Infinity,
      timerAt:0});
  }
  function stand(x,z){return giantFloor(ground(x,z));}
  function fits(x,z,y,radius){
    return Math.max(roof(x,z,radius),bridgeTop(x,z,radius))<=y;
  }
  function stepFeet(dt,landed){
    const g=hero,basis=axes(g.yaw,0);
    const lateral=dot(g.travel,basis.right);
    const moving=g.speed>3;
    const goal=(i,lead)=>{
      const stance=mix(15,2,smooth(5,44,g.speed));
      const p=add(g.p,local([i?15:-15,0,i?-stance:stance],basis));
      p[0]+=g.travel[0]*lead;p[2]+=g.travel[2]*lead;
      if(!fits(p[0],p[2],g.p[1]+9,4)){p[0]=g.p[0]+basis.right[0]*(i?11:-11);p[2]=g.p[2]+basis.right[2]*(i?11:-11);}
      p[1]=stand(p[0],p[2])+9;
      return p;
    };
    const finishingStep=g.feet?.some(foot=>foot.step);
    g.gait=mix(g.gait,g.air?0:Math.max(g.pace,finishingStep?.67:0),1-Math.exp(-dt*(moving?13:8)));
    if(g.air)return "";
    if(!g.feet||landed||Math.hypot(g.feet[0].p[0]-g.p[0],g.feet[0].p[2]-g.p[2])>75){
      g.feet=[0,1].map(i=>({p:goal(i,0),yaw:g.yaw,step:null}));
      g.leadFoot=lateral<0?0:1;
      return landed?"land":"";
    }
    let i=g.leadFoot;
    const displaced=k=>Math.hypot(...sub(g.feet[k].p,goal(k,0)));
    if(!g.feet[i].step&&displaced(i)<8&&displaced(1-i)>12)i=1-i;
    const f=g.feet[i];
    if(!f.step){
      if(displaced(i)<(moving?7:8)&&Math.abs(angle(g.yaw-f.yaw))<.28)return "";
      const duration=mix(.44,.29,smooth(4,62,g.speed));
      g.leadFoot=i;
      f.step={from:f.p.slice(),target:goal(i,duration*.94),yaw:f.yaw,endYaw:g.yaw,progress:0,duration};
    }
    const s=f.step;
    s.progress=Math.min(1,s.progress+dt/s.duration);
    if(s.progress<.68){
      const lead=s.duration*Math.max(.15,1.04-s.progress);
      s.target=blend(s.target,goal(i,lead),1-Math.exp(-dt*13));
      s.endYaw=g.yaw;
    }
    const k=smooth(0,1,s.progress);
    f.p=blend(s.from,s.target,k);
    f.p[1]=Math.max(stand(f.p[0],f.p[2])+9,f.p[1])+Math.sin(Math.PI*s.progress)**2*(5+10*g.pace);
    f.yaw=s.yaw+angle(s.endYaw-s.yaw)*k;
    if(s.progress<1)return "";
    f.step=null;g.leadFoot=1-i;g.footContact=f.p;
    return "step";
  }
  function landingPoint(from,boss){
    let best=null,grade=Infinity;
    const gap=Math.hypot(from[0]-boss[0],from[2]-boss[2]);
    const center=gap>850?blend(from,boss,.56):boss;
    for(const radius of [158,213,276,354])for(let i=0;i<26;i++){
      const a=i*Math.PI/13,x=center[0]+Math.sin(a)*radius,z=center[2]+Math.cos(a)*radius;
      const h=ground(x,z),step=Math.hypot(ground(x+14,z)-ground(x-14,z),ground(x,z+14)-ground(x,z-14))/28;
      const gapToBoss=Math.hypot(x-boss[0],z-boss[2]);
      if(gapToBoss<139||h<-26||step>.74||!fits(x,z,stand(x,z)+7,20))continue;
      const travel=Math.hypot(x-from[0],z-from[2]);
      const score=travel*.65+gapToBoss*.29+step*160+Math.abs(h-2)*.64;
      if(score<grade){best=[x,stand(x,z),z];grade=score;}
    }
    if(best)return best;
    const dir=unit([from[0]-boss[0]+.01,0,from[2]-boss[2]]),yaw=Math.atan2(dir[0],dir[2]);
    for(const radius of [215,275,360])for(const turn of [0,.62,-.62,1.24,-1.24,Math.PI]){
      const p=add(boss,mul(axes(yaw+turn,0).forward,radius));
      p[1]=stand(p[0],p[2]);
      if(fits(p[0],p[2],p[1]+7,20))return p;
    }
    return [from[0],stand(from[0],from[2]),from[2]];
  }
  function awaken(from,boss){
    const end=landingPoint(from,boss);
    hero.phase="transform";hero.scale=1;hero.p=end;
    hero.lookYaw=hero.yaw=Math.atan2(boss[0]-end[0],boss[2]-end[2]);
  }
  function direction(input){
    const {keys}=input;
    const left=keys.has(moveKeys.left);
    const right=keys.has(moveKeys.right);
    const forward=keys.has(moveKeys.forward);
    const back=keys.has(moveKeys.back);
    if(right&&back)return [0,0,0];
    const steering=left||right||forward||back;
    const x=steering?Number(right)-Number(left):input.pointer!==null?input.x:0;
    const z=steering?Number(forward)-Number(back):input.pointer!==null?-input.y:0;
    const magnitude=Math.hypot(x,z);
    if(magnitude<.11)return [0,0,0];
    return local([x/Math.max(1,magnitude),0,z/Math.max(1,magnitude)],axes(hero.lookYaw,0));
  }
  function planStep(dt,inputMove,speed){
    const bound=axes(hero.lookYaw,0),x=dot(inputMove,bound.right),z=dot(inputMove,bound.forward);
    const lateral=x<0?"left":"right",longitudinal=z<0?"back":"forward";
    const old=hero.moveStep;
    const margin=old?.key===lateral?-.12:old?.key===longitudinal?.12:0;
    const key=Math.abs(x)>Math.abs(z)+margin?lateral:longitudinal;
    const profile=stepProfiles[key],span=profile.distance.length-1;
    const step=old?.key===key?old:{key,clip:profile.clip,frame:0,first:profile.first,fps:profile.fps,blocked:0};
    hero.moveStep=step;
    const normalSpeed=profile.distance[span]*tigaConfig.scale*profile.fps/span;
    const frame=step.frame+profile.fps*dt*clamp(speed/normalSpeed,.55,1.70)*Math.hypot(x,z);
    const distance=(stepDistance(profile,frame)-stepDistance(profile,step.frame))*tigaConfig.scale;
    const yaw=Math.atan2(inputMove[0],inputMove[2])-stepHeadings[key];
    return {profile,span,step,frame,distance,yaw};
  }
  function finishStep(plan,before,heading,dt,landed){
    const {step,profile,span,distance,frame}=plan;
    const advance=Math.max(0,dot(sub(hero.p,before),heading));
    const fraction=distance>.001?clamp(advance/distance,0,1):1;
    const old=step.frame,now=mix(old,frame,fraction);
    step.frame=now%span;
    step.blocked=fraction<.4?step.blocked+dt:0;
    if(landed)return "land";
    const mark=profile.contacts.find(([at])=>at>old&&at<=now||at+span>old&&at+span<=now);
    if(!mark)return "";
    hero.footContact=add(hero.p,local([mark[1]*tigaConfig.scale,0,mark[2]*tigaConfig.scale],axes(hero.yaw,0)));
    return "step";
  }
  function isGuarding(input,time){
    if(time<hero.guardBrokenUntil)return false;
    const touchBack=input.pointer!==null&&input.y>.28&&input.y>=Math.abs(input.x);
    return hero.phase==="giant"&&!hero.air&&!hero.swing&&!hero.throwing&&!hero.reaction&&!hero.forwardRoll&&hero.beamEnded&&
      (input.keys.has(moveKeys.back)||touchBack);
  }
  function tapForward(time,stamp){
    if(!rollProfile||hero.phase!=="giant"||hero.air||hero.swing||hero.throwing||hero.reaction||hero.forwardRoll||!hero.beamEnded){
      hero.forwardTapAt=-Infinity;
      return false;
    }
    const gap=stamp-hero.forwardTapAt;
    const doubleTap=gap>=0&&gap<=giantCombat.forwardRoll.tapWindow;
    hero.forwardTapAt=doubleTap?-Infinity:stamp;
    if(!doubleTap)return false;
    hero.forwardRoll={at:time,yaw:hero.lookYaw};
    hero.yaw=hero.lookYaw;
    hero.moveStep=hero.feet=null;
    hero.push=[0,0,0];
    return true;
  }
  function startThrow(time){
    if(!throwProfile||hero.phase!=="giant"||hero.air||hero.swing||hero.throwing||hero.reaction||
      hero.forwardRoll||!hero.beamEnded)return false;
    hero.throwing={at:time,yaw:hero.lookYaw,released:false};
    hero.yaw=hero.lookYaw;
    hero.moveStep=hero.feet=null;
    hero.push=[0,0,0];
    return true;
  }
  function punch(time,kind){
    if(hero.phase!=="giant"||hero.air||hero.throwing||hero.reaction||hero.forwardRoll||!hero.beamEnded)return false;
    const kick=kind==="flying",groundKick=kind==="ground";
    if(hero.swing){
      const current=hero.swing,age=time-current.at;
      if(!current.kick&&!kick&&current.groundKick===groundKick&&age>(groundKick?firstContact(strikeOf(current)):giantCombat.punchBufferAfter))current.queued=true;
      return false;
    }
    if(time<hero.nextPunch)return false;
    if(kick||groundKick){
      hero.swing={at:time,kick,groundKick,variant:hero.groundKickIndex,
        hit:false,contactIndex:0,queued:false,lift:hero.p[1]-stand(hero.p[0],hero.p[2])};
      if(groundKick)hero.groundKickIndex=(hero.groundKickIndex+1)%GROUND_KICKS.length;
      if(kick){hero.air=true;hero.jumpAt=time;}
      hero.nextPunch=time+strikeOf(hero.swing).recoveryEnd;hero.nextChain=0;
      return true;
    }
    const chaining=time<hero.nextChain;
    hero.combo=chaining?(hero.combo+1)%STRIKES.length:0;
    if(!chaining)hero.punchHits=0;
    hero.swing={at:time,index:hero.combo,groundKick:false,hit:false,contactIndex:0,queued:false};
    const {recoveryEnd}=STRIKES[hero.combo];
    hero.nextPunch=time+recoveryEnd;hero.nextChain=hero.nextPunch+giantCombat.chainGrace;
    return true;
  }
  function fire(time){
    if(hero.phase!=="giant"||hero.air||hero.throwing||hero.reaction||hero.forwardRoll||time<hero.beamReady||hero.swing)return false;
    hero.beamStart=time;hero.beamReady=time+GIANT_CD;hero.beamSparks=time;
    hero.beamImpact=hero.beamFinale=null;hero.beamFinishAt=-Infinity;
    hero.beamEnded=false;hero.beamReleased=false;hero.pressure=0;hero.clashTap=-Infinity;
    return true;
  }
  function hurt(amount,time,source,kind="body",impulse=null){
    if(hero.phase!=="giant"||time-hero.hit<giantCombat.hitProtection)return false;
    if(hero.forwardRoll){
      const {invulnerableFrom,invulnerableUntil}=giantCombat.forwardRoll;
      const {at}=hero.forwardRoll;
      if(time>=at+invulnerableFrom&&time<at+invulnerableUntil)return false;
    }
    hero.hp=Math.max(0,hero.hp-amount);hero.hit=time;
    const d=impulse?.direction??unit([hero.p[0]-source[0]+.001,0,hero.p[2]-source[2]]);
    const force=impulse?.strength??1;
    hero.push=mul(d,86*force);
    hero.swing=hero.moveStep=hero.forwardRoll=hero.throwing=null;
    hero.forwardTapAt=-Infinity;
    hero.nextPunch=time;hero.nextChain=0;
    hero.vel=[0,0,0];
    hero.beam=hero.clash=hero.beamImpact=null;
    hero.beamEnded=true;hero.beamFinishAt=-Infinity;
    if(hero.hp===0){
      hero.fall=time;hero.phase="down";hero.reaction=null;hero.knockedBack=false;
    }else if(kind==="flyingBack"&&stepProfiles?.flyingBack){
      launchBack(time,d,force,impulse?Math.atan2(-d[0],-d[2]):hero.yaw);
    }else{
      const {clip,duration}=hitReactions[kind];
      hero.reaction={clip,at:time,until:time+duration};
    }
    return true;
  }
  function launchBack(time,direction,force,yaw=Math.atan2(-direction[0],-direction[2])){
    const profile=stepProfiles?.flyingBack;
    hero.air=true;hero.knockedBack=true;hero.vel=[0,0,0];hero.push=[0,0,0];hero.vy=0;
    if(profile){
      hero.reaction={clip:profile.clip,at:time,until:time+profile.duration,launch:{
        profile,direction,force,yaw,lift:Math.max(0,hero.p[1]-stand(hero.p[0],hero.p[2]))
      }};
    }else{
      hero.reaction={clip:hitReactions.body.clip,at:time,until:time+.9};
      hero.push=mul(direction,200*force);
      hero.vy=63;
    }
  }
  function knockbackHeight(launch,age,p){
    const {lift,fps,landingAt}=launch.profile;
    return stand(p[0],p[2])+launchSample(lift,age*fps)*Math.sqrt(launch.force)+launch.lift*(1-smooth(0,landingAt,age));
  }
  function move(dt,time,input,boss,carriedVelocity=null){
    if(hero.reaction&&time>=hero.reaction.until)hero.reaction=null;
    // Hold the world transform too, including mid-kick height. Resume gravity on thaw.
    if(hero.reaction?.frozen)return "";
    const launch=hero.reaction?.launch,roll=hero.forwardRoll,forwardMove=roll??hero.throwing;
    const launchAge=launch?time-hero.reaction.at:0;
    const forwardAge=forwardMove?time-forwardMove.at:0;
    const forwardProfile=roll?rollProfile:throwProfile;
    const before=hero.p;
    const to=sub(boss,before),gap=Math.hypot(to[0],to[2]);
    const facing=gap>.1?Math.atan2(to[0],to[2]):hero.yaw;
    const turn=angle(facing-hero.lookYaw);
    hero.lookYaw=angle(hero.lookYaw+clamp(turn,-1.85*dt,1.85*dt));
    const shooting=!hero.beamEnded;
    const guarding=isGuarding(input,time),holdGuard=guarding&&giantHoldGuard(input);
    if(time<hero.guardUntil&&!guarding)hero.guardUntil=Math.min(hero.guardUntil,time+.12);
    const depth=Math.max(0,-stand(before[0],before[2]));
    const inputMove=hero.reaction||carriedVelocity?[0,0,0]:direction(input);
    const strafe=dot(inputMove,axes(hero.lookYaw,0).right);
    const swing=hero.swing,age=swing?time-swing.at:0;
    const speed=mix(64,43,smooth(0,18,depth));
    const plan=stepProfiles&&!swing&&!shooting&&!forwardMove&&!hero.air&&Math.hypot(...inputMove)>.12?
      planStep(dt,inputMove,speed):null;
    if(!plan)hero.moveStep=null;
    const heading=launch?.yaw??forwardMove?.yaw??plan?.yaw??facing+(stepProfiles||swing||shooting?0:strafe*.42);
    hero.yaw=angle(hero.yaw+clamp(angle(heading-hero.yaw),-5.5*dt,5.5*dt));
    const forward=axes(hero.yaw,0).forward;
    const stepDirection=plan?axes(hero.yaw+stepHeadings[plan.step.key],0).forward:null;
    let want=plan?mul(stepDirection,plan.distance/dt):mul(inputMove,speed);
    if(shooting)want=[0,0,0];
    if(swing){
      const move=strikeOf(swing),impact=firstContact(move),last=lastContact(move);
      const {windupEnd,recoveryEnd}=move;
      const burst=smooth(windupEnd,windupEnd+.055,age)*(1-smooth(impact-.02,impact+.10,age));
      const retreat=smooth(last+.03,last+.14,age)*(1-smooth(recoveryEnd-.08,recoveryEnd,age));
      const follow=move.contacts.length>1&&age>impact&&age<last?Math.min(45,Math.max(0,gap-91)*3):0;
      want=mul(forward,follow+burst*Math.min(swing.kick?425:342,Math.max(0,gap-88)*16)-retreat*(swing.kick?35:96));
    }
    if(launch){
      const {travel,fps}=launch.profile;
      const distance=launchSample(travel,launchAge*fps)-launchSample(travel,(launchAge-dt)*fps);
      want=mul(launch.direction,distance*launch.force/dt);
    }
    if(forwardMove){
      const {travel,fps}=forwardProfile;
      const distance=launchSample(travel,forwardAge*fps)-launchSample(travel,(forwardAge-dt)*fps);
      want=mul(forward,distance/dt);
    }
    hero.vel=carriedVelocity??(holdGuard||plan||launch||forwardMove?want:blend(hero.vel,want,1-Math.exp(-dt*(swing?32:stepProfiles?19:11))));
    hero.push=(holdGuard&&time>=hero.guardSlideUntil)||carriedVelocity?[0,0,0]:mul(hero.push,Math.exp(-dt*7.6));
    let p=add(before,mul(add(hero.vel,hero.push),dt));
    const offset=[p[0]-boss[0],0,p[2]-boss[2]],dist=Math.hypot(...offset);
    const low=before[1]<boss[1]+108;
    if(dist<GROUND_DUEL_GAP&&low){
      const away=dist>.1?mul(offset,1/dist):mul(forward,-1);
      p=[boss[0]+away[0]*GROUND_DUEL_GAP,p[1],boss[2]+away[2]*GROUND_DUEL_GAP];
    }
    if(launch&&launchAge<=launch.profile.landingAt+.16){
      p[1]=knockbackHeight(launch,launchAge,p);
      onKnockback(before,p,launch,launchAge,dt);
    }
    const radius=roll?26:16;
    const clearance=(x,z)=>(hero.air?Math.min(before[1],p[1]):Math.min(before[1],stand(x,z)))+4;
    if(!fits(p[0],before[2],clearance(p[0],before[2]),radius))p[0]=before[0];
    if(!fits(p[0],p[2],clearance(p[0],p[2]),radius))p[2]=before[2];
    if(low&&Math.hypot(p[0]-boss[0],p[2]-boss[2])+1e-6<Math.min(gap,GROUND_DUEL_GAP)){
      p[0]=before[0];p[2]=before[2];
    }
    const floor=stand(p[0],p[2]),rise=floor-stand(before[0],before[2]);
    if(rise>Math.max(2.6,Math.hypot(p[0]-before[0],p[2]-before[2])*1.16)&&p[1]<floor){
      p[0]=before[0];p[2]=before[2];
    }
    const settled=stand(p[0],p[2]);
    if(launch){
      p[1]=knockbackHeight(launch,launchAge,p);
    }else if(swing?.kick&&age<FLY_KICK.landingAt){
      const top=Math.max(68,swing.lift+39);
      const height=mix(swing.lift,top,smooth(0,.38,age))*(1-smooth(FLY_KICK.windupEnd,FLY_KICK.landingAt,age));
      p[1]=settled+height;hero.vy=0;
    }else if(hero.air){hero.vy-=149*dt;p[1]=Math.max(settled,before[1]+hero.vy*dt);}
    else p[1]=settled;
    const stuck=hero.air&&(launch?launchAge>=launch.profile.landingAt:p[1]<=settled+.001&&hero.vy<=0);
    hero.p=p;
    if(stuck){
      hero.air=false;hero.vy=0;hero.landing=time;
      if(hero.knockedBack){hero.knockedBack=false;onKnockbackLand();}
    }
    hero.travel=[(p[0]-before[0])/dt,0,(p[2]-before[2])/dt];
    const travel=Math.hypot(p[0]-before[0],p[2]-before[2]);
    hero.speed=travel/dt;hero.pace=mix(hero.pace,clamp(hero.speed/60,0,1),1-Math.exp(-dt*11));
    hero.stride+=travel*.061;
    if(forwardMove&&forwardAge>=forwardProfile.duration){
      hero.forwardRoll=hero.throwing=null;
      hero.forwardTapAt=-Infinity;
      hero.vel=[0,0,0];
    }
    if(stepProfiles){
      hero.gait=0;hero.feet=null;
      return plan?finishStep(plan,before,stepDirection,dt,stuck):stuck?"land":"";
    }
    if(swing||shooting){
      hero.feet=null;
      hero.gait*=Math.exp(-dt*14);
      return stuck?"land":"";
    }
    return stepFeet(dt,stuck);
  }
  reset();
  return {hero,reset,awaken,move,tapForward,startThrow,punch,fire,hurt,launchBack,isGuarding};
}
