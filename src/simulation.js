import {firstContact,giantCombat,strikeOf} from "./giant-combat.js";
import {airBreathAngles,footAnchor,poseImportedTitan,importedGuidance} from "./kaiju-profile.js";
import {add,sub,mul,dot,cross,unit,blend,mix,clamp,smooth,mod,angle,TAU,PI,axes,bone,local} from './math.js';
import {flightConfig,flightGunKey,readFlightKeys} from './flight-config.js';
import {missileNozzle} from './blueprints.js';
import {clipAirframe,clipChaseEye} from './airframe-collision.js';
import {AIRBASE} from './airbase-layout.js';
import {BATTLE_SHORE} from './harbor-layout.js';
import {TOKYO,TCP_AIRBASE,TOKYO_BLOCKS,TOKYO_RAID_SITES,tokyoGround,tokyoRoof,tokyoRubbleHeight,tokyoRoadSurface,tokyoFacade,tokyoBuildingHits} from './tokyo-layout.js';
import {createTokyoDamage} from './tokyo-damage.js';
import {createTokyoTraffic} from './tokyo-traffic.js';
import {TITAN_BREATH_DURATION,RAID_BREATH_ARC,CITY_BREATH_PITCH,breathSweepOffset,breathTargetPoint,breathPitch,
  cityRaidRoute,streetSweep,planStreetBreath,streetBreathAim,sweepHeadPitch} from './tokyo-street-sweep.js';
import {planCityRaid,raidBuildings,raidDistrictViable} from './tokyo-raid.js';
import {awakening,awakeningStand,lightSortie} from './transformation.js';
import {createGiant,GIANT_HP,GIANT_CD,BEAM_WIND,BEAM_END,GROUND_DUEL_GAP,giantFloor,giantHoldGuard,groundKickPoint} from './giant.js';
import {ZEPERION_RECOVERY,ZEPERION_STRIDE,zeperionOrigin} from "./zeperion.js";
import {GIANT_DEFEAT_HOLD,GIANT_VICTORY,TITAN_DEFEAT,sampleGiantFall} from "./defeat.js";
import {tigaConfig} from "./tiga-config.js";
import {BREATH_LOCK,titanCue} from "./titan-cues.js";
import {groundTailAttack,rushAttack,rushBrakeAt,rushCarryTime,rushContact,rushEnd,rushLock,rushMotion,tailContact,
  tailFootsteps,tailLag,tailTurn} from "./titan-melee.js";
import {dorsalAimRay,dorsalAttack,dorsalBow,dorsalCameraLead,dorsalCharge,dorsalCooldown,dorsalFan,dorsalFinPower,
  dorsalFrontDistance,dorsalOrigin,dorsalPlantTime,dorsalShotProgress,dorsalTargetBearing,dorsalTurnEnd} from "./titan-dorsal.js";
import {beginTitanAttack,chooseTitanAttack,createTitanTactics,finishTitanAttack,groundTitanMovement,
  noticeTitanMelee,titanGuard,titanGuardPhase,titanGuardPose,tryTitanGuard,recordTitanOutcome} from "./titan-tactics.js";
import {trackGroundBreath,titanHitReaction,titanState} from "./titan-ai-policy.js";
import {noteGroundTravel,movementPausesAttack,cancelGroundManeuver} from "./titan-movement.js";
import {createTitanRage,updateTitanRage,canRedPulse,spendRedPulse,redPulse,redPulseContact,redPulsePose} from "./titan-rage.js";
import {closeAttacks,isCloseAttack,closePose,closeWindow,stompWave,stompContact,frontContactAllowed,frontWeaponSegment} from "./titan-close.js";

import {createGiantCamera} from "./giant-camera.js";

const AIRFRAME_HP=75;
const GUN_INTERVAL=.075, GUN_SPEED=720, GUN_HIT_LIFE=.62;
const AIR_COUNTER_DELAY=.95, AIR_COUNTER_INTERVAL=9.5;
const AIR_BREATH_TRACK={yawRate:.71,pitchRate:.34,response:4.5,lead:.14,sweep:.11,bodyTurn:1.48};
const GROUND_BREATH_HOLD={hit:1.5,guard:1};
const CITY_TARGETS=[...TOKYO_RAID_SITES,...TOKYO_BLOCKS].filter(b=>b.h>=28&&Math.hypot(b.x,b.z)<1150);
const TITAN_DAMAGE={
  tail:{flight:13,giant:10},
  rush:{giant:12},
  breath:{flight:17,giant:14},
  dorsal:{flight:18,giant:15},
  body:7
};
const battleSpawn=[220,255,-345],arrivalRange=610,arrivalLength=1.62,submergedDepth=184;
const FALL_BODY=[[0,3,17],[3,6,13],[0,9,9],[0,12,9],[3,15,8],[3,18,8]];
const response=(rate,dt)=>1-Math.exp(-rate*dt);
function touchAxis(value,deadZone){
  const travel=clamp((Math.abs(value)-deadZone)/(1-deadZone),0,1);
  return Math.sign(value)*Math.pow(travel,1.18);
}
function approachAngle(current,target,rate,speed,dt){
  return current+clamp((target-current)*response(rate,dt),-speed*dt,speed*dt);
}

// The flight and terrain model uses north as +Z. The Three.js adapters mirror Z.
export function createSimulation(coastGround,soundEvent=()=>{},coastRoof=()=>-Infinity,giantSteps=null,tokyoSortie=false){
 let giantPractice=false;
 const raidSites=new Map(),cityDamage=createTokyoDamage(),traffic=createTokyoTraffic(cityDamage.buildings);
 const cityActive=()=>tokyoSortie||giantPractice;
 const base=tokyoSortie?TCP_AIRBASE:AIRBASE,runwayAxes=axes(base.yaw,0),wheelY=base.height+2.48;
 const atRunway=(side,along)=>add([base.x,wheelY,base.z],local([side,0,along],runwayAxes));
 const ground=(x,z)=>cityActive()?tokyoGround(x,z):coastGround(x,z);
 const roof=(x,z,radius)=>cityActive()?tokyoRoof(x,z,radius,cityDamage.buildings,time):coastRoof(x,z,radius);
 const giantGround=(x,z)=>ground(x,z)+(cityActive()?tokyoRubbleHeight(x,z,cityDamage.buildings,time):0);
 const giantObstacles=(x,z,radius)=>cityActive()?tokyoRoof(x,z,radius,cityDamage.buildings,time,true):coastRoof(x,z,radius);
 const surfaceAt=(x,z,radius=0)=>Math.max(0,ground(x,z),roof(x,z,radius));
 let flying=false, won=false, mode=1,time=0,camera=null,transition=null;
 let frameWidth=1,frameHeight=1,lastExhaust=0,wakeClock=0,impacts=0,recoveries=0;
 const pad=(n,width=3)=>String(Math.round(n)).padStart(width,'0');
 let lastSteer=-Infinity;
 let overheadAltitude=null;
 let bodyEscape=null;
 let airHitAt=-Infinity;
 let airShotAt=-Infinity;
 let rollInput=0,nextRollAt=0;
 let failed=false,hitPause=0,giantFall=null,lastBuildingCrash=-Infinity,flightEmergency=null,sortieLight=null;
 let reentryUntil=-Infinity;
 const groundForm=createGiant(giantGround,giantObstacles,giantSteps,knockbackBuildings),giant=groundForm.hero;
 const giantCamera=createGiantCamera({ground,surfaceAt,
   obstructions:(eye,subject)=>tokyoBuildingHits(eye,subject,2,cityDamage.buildings,time).length});
 function resetButtons(){
   input.left=false;input.pointer=null;input.x=input.y=0;input.boosts.clear();input.gunPointers.clear();input.keys.clear();
   giant.forwardTapAt=input.throwDownAt=input.throwUntil=-Infinity;
 }
 const flight={
  p:atRunway(0,base.start), yaw:base.yaw, pitch:0, bank:0, speed:0, boost:0,hp:AIRFRAME_HP,
  roll:-1, rollSign:1, vertical:0, turn:0, g:1, clearance:2.48, warn:"",gear:1,wheelSpin:0
};
const mission={phase:"briefing",at:0,target:null,side:0,along:base.start,lift:null,raidNext:0,raidWaypoint:1,airProvoked:false,retaliationPending:false,streetSweep:null,raidDorsal:false};
let raidPlan=null,raidScoutAt=0,raidOpeningUntil=0;
const energyOrbs=[],throwProfile=giantSteps?.energyThrow;
let throwReady=0,beamCityHits=null,nextBeamStrike=0,nextCityContact=0;
const inBattle=()=>mission.phase==="combat";
const contactActive=()=>cityActive()||mission.phase==="arrival"||inBattle();
const titanVisible=()=>contactActive()&&(titan.dead<0||time-titan.dead<TITAN_DEFEAT.vanish);
const canLaunchMissile=()=>flying&&giant.phase==="flight"&&!flightEmergency&&!won&&titan.dead<0;
const missileCooldownLeft=()=>clamp(airShotAt+flightConfig.missileCooldown-time,0,flightConfig.missileCooldown);
const armed=()=>inBattle()&&canLaunchMissile();
const airDamageable=()=>canLaunchMissile()&&(inBattle()||mission.phase==="transit"||mission.phase==="arrival");
const canTransform=()=>armed()&&!sortieLight&&flight.hp>0&&flight.hp<AIRFRAME_HP*lightSortie.healthThreshold;
const giantTimeLeft=()=>giant.phase==="giant"&&sortieLight?.expiresAt!=null&&titan.dead<0?
  clamp(sortieLight.expiresAt-time,0,lightSortie.seconds):null;
const giantTimeCritical=()=>{const left=giantTimeLeft();return left!==null&&left<=lightSortie.warning;};
const awakeningAge=()=>flightEmergency?.kind==="light"?time-flightEmergency.at:-Infinity;
const awakeningRevealed=()=>awakeningAge()>=awakening.revealAt;
const hasStanding=Boolean(giantSteps?.standing);
const awakeningReadyAt=awakening.endAt+(hasStanding?awakeningStand.hold:0);
const awakeningDoneAt=awakeningReadyAt+(hasStanding?awakeningStand.blend:0);
function giantPresentation(){
  const age=awakeningAge();
  if(hasStanding&&age>=awakening.revealAt){
    return {kind:"awakening",weight:1-smooth(awakeningReadyAt,awakeningDoneAt,age),
      poseAge:age<awakeningReadyAt?Math.max(0,age-awakening.endAt):null};
  }
  const victoryAge=time-titan.dead-GIANT_VICTORY.portraitAt;
  if(titan.detonation?.giantStanding&&victoryAge>=0){
    return {kind:"victory",weight:smooth(0,GIANT_VICTORY.turn,victoryAge),poseAge:victoryAge};
  }
  return null;
}
const returnAge=()=>flightEmergency?.kind==="return"?time-flightEmergency.at:-Infinity;
const runwayRoll=()=>mission.phase==="takeoff"&&mission.lift===null;
const canFireGun=()=>canLaunchMissile()&&!runwayRoll();
const gunFiring=()=>canFireGun()&&(input.keys.has(flightGunKey)||input.gunPointers.size>0);
const groundCombat=()=>giant.phase==="giant"&&!won&&titan.dead<0;
const missionAge=()=>time-mission.at;
const targetDistance=()=>Math.hypot(mission.target[0]-flight.p[0],mission.target[2]-flight.p[2]);
function advancePhase(phase){mission.phase=phase;mission.at=time;}
const mounts=[[-7.1,-.56,-.9],[-4.55,-.55,1.12],[4.55,-.55,1.12],[7.1,-.56,-.9]];
const rackVisibleAt=mounts.map(()=>0);
let nextRack=0;
const missileAssist={core:-1,direction:null,strength:0,scanAt:0};
const MISSILE_SPEED=690, MISSILE_REACH=2380, MOTOR_RAMP=.28, SMOKE_SPACING=3.5;
const modeNames=["俯视","追尾","驾驶舱"];
const input={x:0,y:0,left:false,pointer:null,boosts:new Set(),gunPointers:new Set(),keys:new Set(),throwDownAt:-Infinity,throwUntil:-Infinity};
const missiles=[], blasts=[], scars=[], wake=[], trails=[[],[]], exhaust=[[],[]];
const wingTips=[null,null];
let nextWingSample=0;
const gunShots=[],gunHits=[];
let nextGunAt=0,lastGunAt=-Infinity;

function jetAxes(){
  const barrel=flight.roll<0?0:flight.rollSign*TAU*smooth(0,1,flight.roll);
  return axes(flight.yaw,flight.pitch,flight.bank+barrel);
}
function gunMuzzle(){
  const p=add(flight.p,local([0,-.95,2.8],jetAxes()));
  p[1]=Math.min(p[1],flight.p[1]-1.12);
  return p;
}
function fireGun(){
  if(!canFireGun()||time+1e-6<nextGunAt)return;
  lastGunAt=time;
  nextGunAt=time+GUN_INTERVAL;
  const p=gunMuzzle();
  gunShots.push({p,top:p[1],born:time});
  if(gunShots.length>64)gunShots.shift();
  soundEvent("gun");
}
function defeatPoint(point,yaw=giant.yaw,origin=giant.p){
  return add(origin,local(mul(point,tigaConfig.scale*giant.scale),axes(yaw,0)));
}
function prepareGiantFall(){
  const profile=giantSteps?.defeat;
  if(!profile)return null;
  const yaw=giant.yaw;
  const frames=[.85,1.38,1.78,2.05,2.4,2.74,3.05,profile.duration]
    .map(age=>sampleGiantFall(profile,age));
  let turn=0,best=Infinity;
  for(const offset of [0,.52,-.52,.94,-.94,1.35,-1.35,1.76,-1.76,2.32,-2.32,PI]){
    let score=Math.abs(offset)*2;
    for(const frame of frames){
      const samples=[[0,18],[3,20],[6,15],[9,9],[12,9],[15,13],[18,13]];
      const points=samples.map(([index])=>index<frame.length?defeatPoint(frame.slice(index,index+3),yaw+offset):null);
      for(const [i,[,radius]] of samples.entries()){
        const p=points[i];
        if(!p)continue;
        if(roof(p[0],p[2],radius*.7)>Math.max(giant.p[1]+9,p[1]-radius*.42))score+=20;
        if(cityActive()){
          const margin=radius+(i<3?23:12);
          const wall=tokyoFacade(p,margin,cityDamage.buildings,time);
          if(wall)score+=Math.max(0,margin-Math.hypot(...sub(p,wall)))*.48;
        }
        for(const {p:q,r} of titan.rig.bodyColliders){
          const overlap=radius+r-Math.hypot(...sub(p,q));
          if(overlap>0)score+=3+overlap*.24;
        }
      }
      if(cityActive()){
        for(const [a,b,r] of [[1,2,27],[1,5,13],[1,6,13]]){
          if(points[b]&&tokyoBuildingHits(points[a],points[b],r,cityDamage.buildings,time).length)score+=22;
        }
      }
      if(score>=best)break;
    }
    if(score<best){turn=offset;best=score;}
    if(score===0)break;
  }
  return {profile,yaw,turn};
}
function giantDefeatFocus(age=time-giant.fall,yaw=giant.yaw){
  if(!giantFall)return add(giant.p,[0,77*giant.scale,0]);
  const frame=sampleGiantFall(giantFall.profile,age);
  return defeatPoint(blend(blend(frame.slice(0,3),frame.slice(3,6),.72),frame.slice(6,9),.15),yaw);
}
function giantCameraScene(){
  if(!flying)return null;
  const victory=titan.detonation!==null;
  if(!victory&&giant.phase==="flight")return null;
  const swing=giant.swing,move=swing?strikeOf(swing):null;
  const reaction=giant.reaction;
  return {
    phase:victory?"victory":giant.phase,
    age:time-(victory?titan.dead:giant.fall),time,city:cityActive(),aspect:frameWidth>1?frameWidth/frameHeight:16/9,
    position:giant.p,yaw:giant.yaw,lookYaw:giant.lookYaw,
    defeatFocus:giant.phase==="down"?giantDefeatFocus():null,
    defeatPath:giantFall?[giantDefeatFocus(1.5,giantFall.yaw+giantFall.turn),
      giantDefeatFocus(giantFall.profile.duration,giantFall.yaw+giantFall.turn)]:null,
    entryEye:camera?.eye,
    bossPosition:titan.base,bossYaw:titan.yaw,bossMouth:titan.rig?.mouth,detonation:titan.detonation,presentation:giantPresentation(),
    launch:reaction?.launch?{age:time-reaction.at,duration:reaction.until-reaction.at}:null,
    melee:move?{at:swing.at,windup:swing.kick?.5:.20,impact:firstContact(move),duration:move.recoveryEnd}:null,
    beam:{active:!giant.beamEnded,startedAt:giant.beamStart,finishedAt:giant.beamFinishAt}
  };
}
function dorsalCameraScene(){
  const attack=titan.attack,rig=titan.rig;
  if(!flying||flightEmergency||titan.dead>=0||attack?.spec.kind!=="dorsal"||!rig.finTips||
    giant.phase==="down")return null;
  if(giant.phase==="giant"&&(!giant.beamEnded||time-giant.beamFinishAt<ZEPERION_RECOVERY))return null;
  const phase=phaseOf(attack);
  if(phase < -dorsalCameraLead||phase>=attack.spec.strike)return null;
  const low=rig.finTips[0],high=rig.finTips.at(-1);
  const focus=blend(blend(low,high,.49),rig.mouth,.18);
  return {attack,phase,duration:attack.spec.strike,position:titan.base,yaw:titan.yaw,focus,
    subjects:[low,rig.finTips[2],high,rig.mouth],city:cityActive(),aspect:frameWidth>1?frameWidth/frameHeight:16/9};
}
function desiredCamera(){
  const {p,yaw,pitch,bank}=flight;
  const base=axes(yaw,0);
  if(!flying){
    const eye=add(p,local([18+Math.sin(time*.18)*2,12,-35],base));
    const focus=add(p,local([-20,7,14],base));
    return {...bone(eye,focus),eye,lens:.55};
  }
  const scene=giantCameraScene();
  if(scene)return giantCamera.frame(scene);
  if(mode===0){
    const target=titan.base, distance=Math.hypot(p[0]-target[0],p[2]-target[2]);
    const fit=contactActive()&&titan.dead<0?smooth(150,505,distance)*(1-smooth(1000,1540,distance)):0;
    const focus=blend(p,[target[0],p[1],target[2]],fit*.416);
    return {eye:add(focus,[0,156+fit*Math.min(406,distance*.55),0]),
      right:[1,0,0],up:[0,0,1],forward:[0,-1,0],lens:.85};
  }
  if(mode===2){
    const a=jetAxes();
    return {...a,eye:add(p,local([0,2.15,3.5],a)),lens:.61};
  }
  const runwayBlend=mission.phase==="takeoff"?1-smooth(.25,1.1,time-(mission.lift??time)):0;
  const chasePitch=pitch*.73-mix(.137,.073,runwayBlend);
  const chase=flightConfig.chaseTarget;
  let lookYaw=yaw,lookPitch=chasePitch,room=0;
  if((armed()||mission.phase==="arrival")&&titan.rig){
    const [dx,dy,dz]=sub(titan.rig.focus,p);
    const distance=Math.hypot(dx,dz);
    const side=angle(Math.atan2(dx,dz)-yaw);
    const flank=Math.abs(side);
    const ahead=1-smooth(1.18,1.68,flank);
    const contact=(1-smooth(chase.range*.68,chase.range,distance))*ahead;
    const close=1-smooth(580,1110,distance);
    const followYaw=clamp(side*.43,-chase.yawLimit,chase.yawLimit);
    const sideYaw=clamp(side*.72,-chase.closeYawLimit,chase.closeYawLimit);
    lookYaw+=mix(followYaw,sideYaw,close)*contact;
    lookPitch+=clamp((Math.atan2(dy,distance)-chasePitch)*.44,-chase.pitchLimit,chase.pitchLimit)*contact;
    room=contact*Math.max(1-smooth(380,925,distance),mix(.54,.88,close)*smooth(.27,.91,flank));
  }
  // Keep the projected boresight in view even when framing a lower target.
  const rollCue=flight.roll<0?0:Math.sin(flight.roll*TAU)*flight.rollSign*.11;
  const viewPitch=clamp(lookPitch,pitch-.33,pitch+.33);
  const a=axes(lookYaw,viewPitch,bank*.29+rollCue);
  // Move around the aircraft as the view pitches, keeping its silhouette in frame.
  const boomPitch=clamp((viewPitch+.137)*.90,-.68,.68)*(1-runwayBlend);
  const boom=axes(yaw,boomPitch);
  const eye=add(p,local([0,mix(10.5,4.6,runwayBlend)+room*4,
    mix(-42,-24,runwayBlend)-flight.boost*4-room*12],boom));
  eye[1]=Math.max(eye[1],surfaceAt(eye[0],eye[2])+mix(8,5.0,runwayBlend));
  return {...a,eye,lens:.575+room*chase.lensGain};
}
function updateCamera(dt,flightStart,giantStart){
  const scene=giantCameraScene();
  if(scene){
    camera=giantCamera.follow(camera,scene,dt,sub(giant.p,giantStart));
    return;
  }
  const target=desiredCamera();
  if(!camera){camera=target;return;}
  if(transition){
    transition.t+=dt;
    const t=smooth(0,1,transition.t);
    const origin=transition.origin;
    const forward=unit(blend(origin.forward,target.forward,t));
    const pole=blend(origin.up,target.up,t);
    const right=unit(cross(pole,forward));
    camera={eye:add(flight.p,blend(transition.offset,sub(target.eye,flight.p),t)),
      right,up:cross(forward,right),forward,lens:mix(origin.lens,target.lens,t)};
    if(t>=1)transition=null;
    return;
  }
  const airborne=flying&&titan.dead<0&&Boolean(flightStart);
  const cockpit=airborne&&mode===2;
  const chase=airborne&&mode===1;
  const weight=response(titan.dead>=0?3.8:flying?flightConfig.chaseCameraResponse:5,dt);
  let forward=unit(blend(camera.forward,target.forward,cockpit?1:weight));
  let eye=target.eye;
  const pitchView=flightConfig.cameraPitch;
  if(cockpit||chase){
    const current=Math.asin(clamp(camera.forward[1],-1,1));
    const desired=Math.asin(clamp(target.forward[1],-1,1));
    const rate=(cockpit?pitchView.cockpitResponse:pitchView.chaseResponse)+
      16*smooth(.12,.35,Math.abs(desired-current));
    const pitch=mix(current,desired,response(rate,dt));
    forward=axes(Math.atan2(forward[0],forward[2]),pitch).forward;
  }
  if(!cockpit){
    const motion=airborne?sub(flight.p,flightStart):[0,0,0];
    if(chase)motion[1]*=pitchView.verticalFollow;
    const followed=add(camera.eye,motion);
    eye=blend(followed,target.eye,weight);
    if(chase){
      const height=mix(followed[1],target.eye[1],response(pitchView.heightResponse,dt));
      eye[1]=Math.max(height,surfaceAt(eye[0],eye[2])+4);
    }
  }
  const right=unit(cross(blend(camera.up,target.up,cockpit?1:weight),forward));
  const lens=mix(camera.lens,target.lens,response(flightConfig.chaseTarget.lensResponse,dt));
  camera={eye,forward,right,up:cross(forward,right),lens};
}
function cycle(){
  if(!flying||flightEmergency||titan.dead>=0||giant.phase!=="flight")return;
  transition={t:0,from:mode,origin:camera,offset:sub(camera.eye,flight.p)};
  mode=(mode+1)%3;
  if(mode===0)overheadAltitude=flight.p[1];
}
function begin(){
  if(flying)return;
  const previous=camera||desiredCamera(),offset=sub(previous.eye,flight.p);
  flying=true;
  resetEncounter(true);camera={...previous,eye:add(flight.p,offset)};
  transition={t:0,origin:camera,offset};
}
function touchOverheadHeading(){
  const center=camera&&(!transition||transition.t>.82)?project(flight.p):null;
  const dx=(input.x+1)*frameWidth*.5-(center?.x??frameWidth*.5);
  const dy=(input.y+1)*frameHeight*.5-(center?.y??frameHeight*.5);
  return Math.hypot(dx,dy)>frameHeight*.035?Math.atan2(dx,-dy):null;
}
function terrainPitchFloor(climb,surface){
  const f=flight, guard=flightConfig.terrain;
  let floor=-Infinity;
  if(climb<0||f.pitch<0||f.p[1]-surface<guard.clearance){
    const ratio=(surface+guard.clearance-f.p[1])/(f.speed*guard.descentLookAhead);
    if(ratio>-1)floor=Math.asin(clamp(ratio,-1,1));
  }
  // Probe farther ahead when the surface rises toward the aircraft.
  for(const fraction of [.27,.53,.78,1]){
    const t=guard.riseLookAhead*fraction;
    const travel=f.speed*t, weight=response(flightConfig.pitchResponse,t*.5);
    const projectedPitch=mix(f.pitch,climb,weight);
    const distance=travel*Math.cos(projectedPitch);
    const bearing=f.yaw+f.turn*t*.5;
    const ahead=surfaceAt(f.p[0]+Math.sin(bearing)*distance,f.p[2]+Math.cos(bearing)*distance,8);
    if(ahead<surface+2.4)continue;
    const rise=ahead+guard.clearance-f.p[1];
    if(travel*Math.sin(projectedPitch)>=rise)continue;
    // Solve for the command that keeps the projected path above the surface.
    const needed=Math.asin(clamp(rise/travel,-1,1));
    floor=Math.max(floor,(needed-f.pitch*(1-weight))/weight);
  }
  return Math.min(1.11,floor);
}
function takeoffTick(dt,controls){
  const f=flight, old=f.p, previousAxes=jetAxes();
  const cfg=flightConfig.takeoff;
  const touch=input.pointer!==null;
  const throttle=controls.boost||input.left||input.boosts.size>0;
  const lateral=controls.steering?controls.lateral:touch?touchAxis(input.x,.055):0;
  const manualLift=controls.vertical*(flightConfig.invertPitch?-1:1)>0||touch&&input.y<-.30;
  f.boost=mix(f.boost,throttle?1:.25,response(3.2,dt));
  f.speed=Math.min(164,f.speed+(23+f.boost*24)*dt);
  const age=mission.lift===null?0:time-mission.lift;
  const steering=smooth(.07,cfg.controlAfter,age);
  f.turn=mix(f.turn,lateral*cfg.steerSpeed*steering,response(15,dt));
  f.yaw=angle(f.yaw+f.turn*dt);
  f.bank=mix(f.bank,-lateral*.58*steering,response(13,dt));
  if(mission.lift===null){
    mission.along+=f.speed*dt;
    mission.side=clamp(mission.side+lateral*f.speed*.043*dt,-3.1,3.1);
    f.p=atRunway(mission.side,mission.along);
    f.wheelSpin+=f.speed*dt/.37;
    f.warn="";
    if(f.speed>=(manualLift?65:84)){
      mission.lift=time;
      soundEvent("liftoff");
    }
  }else{
    f.pitch=approachAngle(f.pitch,manualLift?.47:.30,9,2.1,dt);
    const forward=axes(f.yaw,f.pitch,f.bank).forward;
    f.p=add(old,mul(forward,f.speed*dt));
    f.gear=1-smooth(.23,1.53,age);
    f.warn="正在离地";
    if(age>=cfg.controlAfter&&f.p[1]>wheelY+cfg.controlHeight){
      advancePhase("transit");
      f.warn="";
      if(mode===0)overheadAltitude=f.p[1];
      if(controls.steering||touch)lastSteer=time;
    }
  }
  f.g=1+Math.max(0,f.pitch)*.71;
  return {old,previousAxes,currentAxes:jetAxes()};
}
function flightTick(dt){
  const f=flight, cfg=flightConfig;
  const previousAxes=jetAxes();
  const controls=readFlightKeys(input.keys);
  if(!flying)return {old:f.p,previousAxes,currentAxes:previousAxes};
  if(mission.phase==="takeoff")return takeoffTick(dt,controls);
  const {steering,lateral,vertical,boost}=controls;
  const inControl=flying&&titan.dead<0;
  const keyboard=inControl&&steering;
  const touch=inControl&&!keyboard&&input.pointer!==null;
  const piloting=keyboard||touch;
  const throttle=inControl&&(boost||input.left||input.boosts.size>0);
  f.boost=mix(f.boost,throttle?1:0,response(throttle?cfg.boost.engage:cfg.boost.release,dt));
  f.speed=mix(f.speed,164+f.boost*119,response(throttle?cfg.boost.accelerate:cfg.boost.coast,dt));
  if(piloting)lastSteer=time;
  const surface=surfaceAt(f.p[0],f.p[2],8);
  const turnScale=1-cfg.boost.turnLoss*f.boost,turnLimit=cfg.turnSpeed*turnScale;
  const transit=mission.phase==="transit"||mission.phase==="arrival";
  if(f.gear>0)f.gear=1-smooth(.23,1.53,time-mission.lift);
  let turn=0,climb=0,headingError=null,pilotingPitch=false;
  if(piloting&&mode===0){
    const heading=keyboard?(lateral||vertical?Math.atan2(lateral,vertical):null):touchOverheadHeading();
    if(heading!==null){
      headingError=angle(heading-f.yaw);
      const maxTurn=cfg.overheadTurnSpeed*turnScale;
      turn=clamp(headingError*cfg.overheadHeadingGain,-maxTurn,maxTurn);
    }
    const altitude=overheadAltitude??f.p[1];
    climb=clamp((altitude-f.p[1]-f.vertical*.21)*.0034,-.25,.33);
  }else if(piloting){
    const steer=keyboard?lateral:touchAxis(input.x,.055);
    const pitch=keyboard?vertical:-touchAxis(input.y,.058);
    pilotingPitch=pitch!==0;
    turn=steer*turnLimit;
    climb=pitch*cfg.pitchLimit*(keyboard&&cfg.invertPitch?-1:1);
  }else{
    const idle=smooth(cfg.cruiseDelay,cfg.cruiseDelay+.85,time-lastSteer);
    if(transit){
      const guide=smooth(cfg.routeDelay,cfg.routeDelay+1.12,time-lastSteer);
      const route=angle(Math.atan2(mission.target[0]-f.p[0],mission.target[2]-f.p[2])-f.yaw);
      turn=clamp(route*2.8,-1.60,1.60)*guide+Math.sin(time*.59)*.028*guide;
      const cruiseAltitude=tokyoSortie?Math.min(206,111+targetDistance()*.052):Math.min(152,85+targetDistance()*.041);
      const ceiling=Math.max(surface+110,cruiseAltitude);
      climb=clamp((ceiling-f.p[1])*.0055,-.36,.46)*guide;
    }else if(idle>0){
      turn=Math.sin(time*.31)*.113*idle;
      const patrolAltitude=surface+(tokyoSortie?146:262);
      climb=(clamp((patrolAltitude-f.p[1])*.00135,-.24,.36)+Math.sin(time*.57)*.027)*idle;
    }
  }
  const escape=bodyEscape&&time<bodyEscape.until?bodyEscape:null;
  const escapeAge=escape?time-escape.started:0;
  if(escape){
    const manual=piloting?1-smooth(.12,.39,escapeAge):1;
    const strength=smooth(0,.48,escape.until-time)*manual;
    turn=mix(turn,clamp(angle(escape.heading-f.yaw)*5,-2.9,2.9),strength*.92);
    if(strength>.015)headingError=null;
    if(strength>0)climb=Math.max(climb,strength*.58);
  }
  const emergency=time<protection;
  if(emergency){
    const pull=1-smooth(.15,pilotingPitch?.42:.68,time-playerHit);
    if(pull>0)climb=Math.max(climb,.51*pull);
  }
  const previousTurn=f.turn;
  const rate=turn===0?cfg.turnDamping:turn*previousTurn<0?cfg.turnReverseResponse:cfg.turnResponse;
  const step=response(rate,dt);
  f.turn=mix(previousTurn,turn,step);
  let turnStep=turn*dt+(previousTurn-turn)*step/rate;
  if(headingError!==null&&(
    Math.abs(headingError)<.001||
    (Math.sign(turnStep)===Math.sign(headingError)&&Math.abs(turnStep)>=Math.abs(headingError))
  )){turnStep=headingError;f.turn=0;}
  f.yaw=angle(f.yaw+turnStep);
  const bank=-clamp(f.turn/turnLimit,-1,1)*cfg.bankLimit;
  f.bank=approachAngle(f.bank,bank,turn===0?cfg.rollDamping:cfg.rollResponse,cfg.rollSpeed,dt);
  f.clearance=f.p[1]-surface;
  const rollCfg=cfg.turnRoll;
  const touchGate=rollInput?rollCfg.touchThreshold-.19:rollCfg.touchThreshold;
  const side=keyboard?lateral:touch&&Math.abs(input.x)>=touchGate?Math.sign(input.x):0;
  if(side&&side!==rollInput&&Math.abs(turn)>.18&&f.roll<0&&time>=nextRollAt&&
    f.clearance>=rollCfg.clearance&&!emergency&&!escape){
    f.roll=0;
    f.rollSign=-Math.sign(turn);
    nextRollAt=time+rollCfg.duration+rollCfg.settle;
    soundEvent("roll");
  }
  rollInput=side;
  if(f.p[1]>1530&&!emergency)climb=Math.min(climb,(1600-f.p[1])*.003);
  const pitchFloor=terrainPitchFloor(climb,surface);
  const guarded=pitchFloor>climb+.001;
  f.warn=emergency?"紧急拉起":guarded?"拉起警告":f.clearance<22?"低空警告":"";
  const oldPitch=f.pitch;
  const pullingUp=guarded&&pitchFloor>oldPitch;
  const command=Math.max(climb,pitchFloor);
  const pitchRate=pullingUp?cfg.terrain.pullUpResponse:pilotingPitch||guarded||emergency?cfg.pitchResponse:cfg.pitchDamping;
  const pitchSpeed=pullingUp?cfg.terrain.pullUpSpeed:pilotingPitch&&oldPitch*command<0?cfg.pitchReverseSpeed:cfg.pitchSpeed;
  f.pitch=approachAngle(f.pitch,command,pitchRate,pitchSpeed,dt);
  const a=jetAxes();
  const old=f.p;
  const redirect=escape ? .97*(1-smooth(.14,piloting?.39:.47,time-escape.contactAt)) : 0;
  const travel=escape?blend(a.forward,escape.direction,redirect):a.forward;
  f.p=add(old,mul(travel,f.speed*dt));
  if(f.roll>=0){
    const a0=TAU*smooth(0,1,f.roll),a1=TAU*smooth(0,1,f.roll+dt/rollCfg.duration);
    const radius=2.1+3.6*smooth(12,65,f.clearance);
    const sideways=axes(f.yaw,0).right;
    f.p=add(f.p,add(mul(sideways,(Math.sin(a0)-Math.sin(a1))*f.rollSign*radius),[0,(Math.cos(a0)-Math.cos(a1))*radius,0]));
  }
  const floor=surfaceAt(f.p[0],f.p[2],8)+3.1;
  if(f.p[1]<floor){
    recoveries++;
    const rise=floor-f.p[1];
    if(rise>7){
      f.p=[old[0],Math.min(floor,old[1]+f.speed*dt*.74),old[2]];
      f.yaw=angle(f.yaw+Math.sign(f.turn||1)*dt*.62);
    }else f.p[1]=floor;
    f.pitch=Math.max(f.pitch,.13);
    f.warn="拉起警告";
  }
  f.g=clamp(1/Math.max(.53,Math.cos(f.bank))+(f.pitch-oldPitch)/dt*.53+f.boost*.15,-.2,5.8);
  if(f.roll>=0){f.roll+=dt/rollCfg.duration;if(f.roll>=1)f.roll=-1;}
  return {old,previousAxes,currentAxes:jetAxes()};
}
function sampleWingTrails(a){
  const f=flight;
  const {sampleInterval,lifetime}=flightConfig.wingTrail;
  const roll=smooth(0,.23,f.roll)*(1-smooth(.77,1,f.roll));
  const alpha=.48+.22*smooth(0,flightConfig.turnSpeed,Math.abs(f.turn))+.14*f.boost+.26*roll;
  if(!wingTips[0])nextWingSample=time;
  for(let i=0;i<wingTips.length;i++){
    const side=i===0?-1:1;
    const p=add(f.p,local([side*9.72,.03,-2.95],a));
    const previous=wingTips[i],points=trails[i];
    for(let at=nextWingSample;at<=time+1e-6;at+=sampleInterval){
      const fraction=previous?clamp((at-previous.t)/(time-previous.t),0,1):1;
      points.push({p:previous?blend(previous.p,p,fraction):p,t:Math.min(at,time),
        alpha:previous?mix(previous.alpha,alpha,fraction):alpha});
    }
    wingTips[i]={p,t:time,alpha};
    while(points.length&&time-points[0].t>lifetime)points.shift();
  }
  while(nextWingSample<=time+1e-6)nextWingSample+=sampleInterval;
}
function finishFlight(dt,{old}){
  if(!flying)return;
  const f=flight;
  f.vertical=(f.p[1]-old[1])/dt;
  f.clearance=f.p[1]-surfaceAt(f.p[0],f.p[2],8);
  if(mission.phase==="takeoff"&&mission.lift===null)return;
  const a=jetAxes();
  sampleWingTrails(a);
  if(time-lastExhaust>.035){
    lastExhaust=time;
    for(let i=0;i<2;i++){
      const side=i===0?-1:1;
      if(f.boost>.12)exhaust[i].push({p:add(f.p,local([side*1.62,.02,-7.25],a)),t:time,power:f.boost});
    }
  }
  for(const points of exhaust)while(points.length&&time-points[0].t>.26)points.shift();
  if(f.p[1]<39&&ground(f.p[0],f.p[2])<-1&&time-wakeClock>.06){
    wakeClock=time;
    wake.push({p:[f.p[0],.75,f.p[2]],right:a.right,heading:a.forward,t:time,z:1-f.p[1]/44});
  }
  while(wake.length&&time-wake[0].t>2.1)wake.shift();
}

function nearTitan(p,range){
  return Math.abs(p[0]-titan.base[0])<range&&Math.abs(p[2]-titan.base[2])<range&&
    Math.abs(p[1]-titan.base[1])<range;
}
function collideTitan({old,previousAxes,currentAxes},previousOrbs,orbs=titan.rig.bodyColliders){
  if(!titanVisible())return;
  const f=flight;
  const broadRange=314+f.speed*.1;
  if(!nearTitan(old,broadRange)&&!nearTitan(f.p,broadRange))return;
  const contact=clipAirframe(old,f.p,previousAxes,currentAxes,orbs,previousOrbs,ground);
  if(!contact)return;
  f.p=contact.p;
  const normal=contact.normal;
  if(!bodyEscape||time>=bodyEscape.until){
    const horizontal=Math.hypot(normal[0],normal[2]);
    const outward=horizontal>.19?[normal[0]/horizontal,0,normal[2]/horizontal]:axes(f.yaw,0).forward;
    const tangent=[outward[2],0,-outward[0]];
    const alignment=dot(tangent,currentAxes.forward);
    const side=Math.abs(alignment)>.08?Math.sign(alignment):f.turn<0?-1:1;
    const lift=f.clearance<18?Math.max(.19,normal[1]):normal[1]+.11;
    const course=add(mul(outward,.94),mul(tangent,side*.72));
    const direction=unit([course[0],lift,course[2]]);
    const heading=Math.atan2(direction[0],direction[2]);
    f.speed=Math.max(115,f.speed*.76);
    bodyEscape={direction,heading,started:time,contactAt:time,until:time+.84};
    if(titan.dead<0&&mission.airProvoked)struck(TITAN_DAMAGE.body,true);
  }else{
    // A second part of the moving monster may intersect the original exit course.
    const exit=bodyEscape.direction, projection=dot(exit,normal);
    if(projection<.42){
      bodyEscape.direction=unit(add(exit,mul(normal,.54-projection)));
    }
    bodyEscape.contactAt=time;
    bodyEscape.until=Math.max(bodyEscape.until,time+.32);
  }
  f.warn="碰撞避让";
}

function flightView(){
  return giantCamera.view(camera,time,mode===0);
}
function manualMissileSight(view){
  const forward=jetAxes().forward,range=mode===0?40:mode===2?95:48;
  const point=add(flight.p,mul(forward,range));
  return dot(sub(point,view.eye),view.forward)>1?point:add(view.eye,mul(view.forward,range));
}
function missileRay(view,point){
  const dir=unit(sub(point,view.eye));
  const ahead=mode===0?0:Math.max(0,dot(sub(flight.p,view.eye),dir));
  return {dir,from:add(view.eye,mul(dir,ahead))};
}
function missileSight(view){
  const point=manualMissileSight(view),offset=sub(point,view.eye);
  const {direction,strength}=missileAssist;
  if(!direction||strength<.006||dot(direction,view.forward)<.3)return point;
  return add(view.eye,mul(unit(blend(unit(offset),direction,strength)),Math.hypot(...offset)));
}
function assistCandidate(view,manualDir,manualPitch,core,retained){
  const config=flightConfig.missileAssist,point=titan.rig.cores[core].p;
  const toward=sub(point,flight.p),distance=Math.hypot(...toward);
  const bearing=Math.abs(angle(Math.atan2(toward[0],toward[2])-flight.yaw));
  if(distance<config.minRange||distance>(retained?config.holdRange:config.range)||
    bearing>(retained?config.holdYaw:config.acquireYaw))return null;
  const offset=sub(point,view.eye),depth=dot(offset,view.forward),direction=unit(offset);
  const elevation=Math.asin(clamp(direction[1],-1,1));
  const vertical=dot(offset,view.up),margin=depth*view.lens;
  const aspect=frameWidth>1?frameWidth/frameHeight:16/9;
  // A wider lateral sector still leaves the pilot in charge of climb and dive.
  if((mode!==0&&Math.abs(elevation-manualPitch)>(retained?config.holdPitch:config.acquirePitch))||depth<15||
    Math.abs(dot(offset,view.right))>margin*aspect*.935||
    vertical>margin*.75||vertical<-margin*(mode===2?.35:.75))return null;
  const cosine=mode===0?Math.cos(bearing):dot(direction,manualDir);
  return {point,direction,cosine,core};
}
function updateMissileAssist(dt){
  const state=missileAssist,config=flightConfig.missileAssist;
  let target=null;
  if(armed()&&titan.rig&&(!transition||transition.t>.82)){
    const view=flightView(),manualDir=unit(sub(manualMissileSight(view),view.eye));
    const manualPitch=Math.asin(clamp(manualDir[1],-1,1));
    if(state.core>=0)target=assistCandidate(view,manualDir,manualPitch,state.core,true);
    if(time>=state.scanAt){
      state.scanAt=time+config.scanInterval;
      const clear=point=>{
        const {from}=missileRay(view,point);
        const wall=missileContact(from,point);
        return !wall||wall.t>=1-1e-5;
      };
      if(target&&!clear(target.point))target=null;
      if(!target){
        const options=[1,2,3].map(core=>assistCandidate(view,manualDir,manualPitch,core,false)).filter(Boolean);
        options.sort((a,b)=>b.cosine-a.cosine);
        target=options.find(a=>clear(a.point))??null;
      }
    }
  }
  state.core=target?.core??-1;
  state.strength=mix(state.strength,target?1:0,response(target?config.response:config.release,dt));
  if(target)state.direction=state.direction&&state.strength>.12?
    unit(blend(state.direction,target.direction,response(24,dt))):target.direction;
  else if(state.strength<.006)state.direction=null;
}
function missileSolution(view,fire=false){
  const {dir,from}=missileRay(view,missileSight(view));
  const hit=canTargetTitan()?titanRayContact(from,dir,MISSILE_REACH):null;
  const end=add(from,mul(dir,hit?.distance??MISSILE_REACH));
  const surface=fire||hit?missileContact(from,end):null;
  const lock=Boolean(hit&&(!surface||surface.t>=1-1e-5));
  const focus=titan.rig?.focus;
  const distance=focus?Math.hypot(...sub(focus,flight.p)):Infinity;
  const assisted=lock&&missileAssist.core>=0;
  return {point:lock?end:surface?.point??end,lock,assisted,core:lock?hit.index:null,distance,
    status:lock?"lock":hit?"blocked":distance>MISSILE_REACH?"range":"align"};
}
function releasePoint(m,age){
  const progress=age/m.releaseTime,drop=progress*progress;
  return add(add(m.origin,mul(m.aim,m.speed*age*(1-.18*progress))),
    add(mul(m.outward,drop),[0,-m.drop*drop,0]));
}
function rocketDistance(age,initialSpeed){
  const buildup=Math.min(age,MOTOR_RAMP);
  return initialSpeed*buildup+(MISSILE_SPEED-initialSpeed)*buildup*buildup/(2*MOTOR_RAMP)+
    Math.max(0,age-MOTOR_RAMP)*MISSILE_SPEED;
}
function shoot(){
  if(!canLaunchMissile()||missileCooldownLeft()>0)return;
  const slot=nextRack;
  nextRack=(nextRack+1)%mounts.length;
  const axis=jetAxes(),aim=axis.forward,p=add(flight.p,local(mounts[slot],axis));
  const shot=missileSolution(flightView(),true);
  const target=shot.point;
  const drop=clamp((p[1]-surfaceAt(p[0],p[2]))*.52,.42,6.2);
  const releaseTime=mix(.17,.32,smooth(.7,5,drop));
  const outward=mul(axes(flight.yaw,0).right,Math.sign(mounts[slot][0])*(.5+drop*.33));
  const m={p,axis,aim,origin:p,target,drop,outward,releaseTime,born:time,ignition:time+releaseTime,
    yaw:flight.yaw,pitch:flight.pitch,bank:Math.atan2(axis.right[1],axis.up[1]),
    tracks:shot.lock,aimCore:shot.core,
    aimOffset:shot.lock?sub(target,titan.rig.colliders[shot.core].p):null,
    speed:flight.speed,initialSpeed:Math.max(55,flight.speed*.66),
    lit:false,smokeCarry:0};
  m.release=releasePoint(m,releaseTime);
  m.travel=Math.hypot(...sub(target,m.release));
  const depart=unit(blend(axes(m.yaw,m.pitch-drop*.016).forward,unit(sub(target,m.release)),shot.lock?.72:.45));
  m.depart=depart;
  m.control=add(m.release,mul(depart,m.travel*.40));
  m.endDir=unit(sub(target,m.control));
  rackVisibleAt[slot]=m.ignition+.24;
  missiles.push(m);
  airShotAt=time;
  soundEvent("rackRelease");
}
const smokeBits=[];
function impact(contact,dir){
  const {point:p,building,structure,water}=contact;
  const bits=Array.from({length:water?28:structure?24:22},()=>{
    const a=Math.random()*TAU,r=.3+Math.random()*.7;
    return {vx:Math.cos(a)*(16+54*r),vz:Math.sin(a)*(16+54*r),
      vy:16+Math.random()*(water?114:67),size:.3+Math.random()*2,life:.45+Math.random()*1.8};
  });
  const fxPoint=structure?sub(p,mul(dir,2.4)):p;
  blasts.push({p:fxPoint,t:time,water,bits,building:Boolean(structure),dir});
  if(blasts.length>14)blasts.shift();
  if(structure){
    const state=building?cityDamage.hitBuilding(building,p,56,time):null;
    cityFlash(fxPoint,0xff9353,state?.status==="collapsed"?87000:61000);
    if(Math.hypot(...sub(p,flight.p))<490)giantCamera.impact(state?.status==="collapsed"?.60:.28);
  }else if(!water&&p[1]-ground(p[0],p[2])<1.5){
    scars.push({p,r:23+Math.random()*15,t:time});
    if(scars.length>8)scars.shift();
    strikeCity(p,p,46,30,null,2);
  }
  impacts++;soundEvent(water?"splash":"impact");
}
function downwardContact(from,to){
  const [x,y,z]=from,land=ground(x,z),city=cityActive();
  const bridge=city?tokyoRoadSurface(x,z,cityDamage.buildings,time):roof(x,z);
  const floor=Math.max(0,land,bridge<=y+1e-4?bridge:-Infinity);
  const surface=to[1]<=floor?{
    point:[x,floor,z],t:clamp((y-floor)/(y-to[1]),0,1),
    water:land<.15&&floor<=.15
  }:null;
  const shell=city?tokyoBuildingHits(from,to,0,cityDamage.buildings,time,true)[0]:null;
  return shell&&(!surface||shell.t<=surface.t)?shell:surface;
}
function destroyCar({car,pose},sound){
  const wreck=traffic.destroy(car,pose,time);
  if(!wreck)return;
  const p=add(pose.p,[0,.85,0]);
  cityFlash(p,0xff8a47,9200);
  spawnBits(p,16,23,["#ffe2a8","#ffac68","#b57d65"],.67);
  if(sound)soundEvent("vehicleBlast");
}
function collapseTrafficOnSpan(span){
  for(const {car,pose} of traffic.onSpan(span,time)){
    const [x,,z]=pose.p;
    destroyCar({car,pose:{...pose,p:[x,TOKYO.grade+span.ruin*.65,z],slope:0}},false);
  }
}
function gunTick(dt){
  while(gunHits.length&&time-gunHits[0].t>GUN_HIT_LIFE)gunHits.shift();
  for(let i=gunShots.length-1;i>=0;i--){
    const shot=gunShots[i],step=Math.min(dt,time-shot.born);
    if(step<=0)continue;
    const end=add(shot.p,[0,-GUN_SPEED*step,0]);
    const surface=downwardContact(shot.p,end),titanHit=movingTitanImpact(shot.p,end);
    const stop=Math.min(titanHit??1,surface?.t??1);
    const car=cityActive()?traffic.hit(shot.p,end,time,step,stop):null;
    const hitTitan=!car&&titanHit!==null&&(!surface||titanHit<surface.t);
    if(car||hitTitan||surface){
      const p=car?.point??(hitTitan?blend(shot.p,end,titanHit):surface.point);
      const kind=car?"vehicle":hitTitan?"titan":surface.water?"water":surface.structure?"structure":"ground";
      gunHits.push({p,kind,t:time,top:shot.top,seed:Math.random()*TAU});
      if(car)destroyCar(car,true);
      else if(hitTitan)hurtTitan(.75,p);
      else if(surface.building)cityDamage.hitBuilding(surface.building,p,3.4,time,false);
      gunShots.splice(i,1);
    }else shot.p=end;
  }
  if(gunFiring())fireGun();
}
function ordnanceTick(dt){
  for(let i=missiles.length-1;i>=0;i--){
    const m=missiles[i],age=time-m.born,flightAge=time-m.ignition;
    const previousAxis=m.axis;
    let poweredDistance=0;
    let trailStart=m.p;
    let q;
    if(flightAge<0){
      q=releasePoint(m,age);
      const separation=smooth(0,m.releaseTime,age);
      const falling=axes(m.yaw,m.pitch-m.drop*.016*separation);
      const forward=m.tracks?unit(blend(falling.forward,m.depart,smooth(.36,1,separation))):falling.forward;
      m.axis=axes(Math.atan2(forward[0],forward[2]),Math.asin(clamp(forward[1],-1,1)),m.bank*(1-separation));
    }else{
      poweredDistance=rocketDistance(flightAge,m.initialSpeed);
      if(!m.lit){
        m.lit=true;trailStart=m.release;
        m.axis=axes(Math.atan2(m.depart[0],m.depart[2]),Math.asin(clamp(m.depart[1],-1,1)));
        soundEvent("launch");
      }
      if(m.tracks){
        const step=poweredDistance-rocketDistance(Math.max(0,flightAge-dt),m.initialSpeed);
        q=guideMissile(m,trailStart,Math.min(dt,flightAge),step);
      }else{
        const k=clamp(poweredDistance/Math.max(.001,m.travel),0,1);
        q=k<1?blend(blend(m.release,m.control,k),blend(m.control,m.target,k),k):
          add(m.target,mul(m.endDir,poweredDistance-m.travel));
      }
    }
    const move=sub(q,m.p),dir=unit(move);
    const collision=movingTitanImpact(m.p,q),surface=missileContact(m.p,q);
    const car=cityActive()?traffic.hit(m.p,q,time,dt,Math.min(collision??1,surface?.t??1)):null;
    if(car){
      destroyCar(car,true);
      for(const nearby of traffic.within(car.point,time,11))destroyCar(nearby,false);
      impacts++;missiles.splice(i,1);continue;
    }
    if(collision!==null&&(!surface||collision<surface.t)){
      hurtTitan(10,blend(m.p,q,collision),{missile:true});
      impacts++;missiles.splice(i,1);continue;
    }
    if(surface){
      if(cityActive()&&!surface.water){
        for(const nearby of traffic.within(surface.point,time,11))destroyCar(nearby,false);
      }
      impact(surface,dir);missiles.splice(i,1);continue;
    }
    if(m.lit){
      const motorDirection=unit(sub(q,trailStart));
      if(Math.hypot(...motorDirection)>.1)m.axis=axes(Math.atan2(motorDirection[0],motorDirection[2]),Math.asin(motorDirection[1]));
      const from=add(trailStart,mul(previousAxis.forward,missileNozzle));
      const to=add(q,mul(m.axis.forward,missileNozzle));
      const distance=Math.hypot(...sub(to,from));
      for(let along=SMOKE_SPACING-m.smokeCarry;along<=distance;along+=SMOKE_SPACING){
        smokeBits.push({p:blend(from,to,along/distance),t:time,seed:Math.random()});
      }
      m.smokeCarry=(m.smokeCarry+distance)%SMOKE_SPACING;
    }
    m.p=q;
    if(m.tracks?flightAge>4.6:poweredDistance>m.travel+MISSILE_SPEED*.68)missiles.splice(i,1);
  }
  while(smokeBits.length&&time-smokeBits[0].t>4)smokeBits.shift();
  if(smokeBits.length>480)smokeBits.splice(0,smokeBits.length-480);
}
function project(p){
  const v=sub(p,camera.eye),z=dot(v,camera.forward);
  if(z<=.7)return null;
  const scale=frameHeight/(2*camera.lens*z);
  return {x:frameWidth*.5+dot(v,camera.right)*scale,y:frameHeight*.5-dot(v,camera.up)*scale,z,scale};
}

const TITAN_BREATH_RANGE=2540, WAKE_LIMIT=18;
const titanWake=[], footDust=[];
function plantedFoot(base,yaw,side,ahead=7){
  const rest=titan.nativeRig?titan.nativeRig.footAnchors[side<0?0:1]:
    titan.imported?footAnchor(side):[side*29,0,7];
  const offset=local([rest[0],0,ahead+rest[2]-7],axes(yaw,0));
  const p=add(base,offset);
  p[1]=ground(p[0],p[2])+4;
  return p;
}
function resetTitanGait(){
  const t=titan;
  t.speed=0;t.velocity=[0,0,0];t.tacticalVelocity=null;t.previousColliders=null;
  t.terrainPitch=0;t.stepPhase=0;t.stepRate=0;t.swingFoot=0;t.wakeAt=0;t.turnRate=0;t.lastWound=-Infinity;t.releasing=null;
  t.feet=[-1,1].map(side=>{
    const p=plantedFoot(t.base,t.yaw,side);
    return {p,yaw:t.yaw,pitch:0,start:p.slice(),startYaw:t.yaw,goal:p.slice(),goalYaw:t.yaw};
  });
}
function titanFootfall(p){
  const observer=giant.phase==="flight"?flight.p:giant.p;
  if(Math.hypot(p[0]-observer[0],p[2]-observer[2])>3400)return;
  const height=ground(p[0],p[2]), wet=height<-.1;
  const top=[p[0],Math.max(.52,height+.6),p[2]];
  if(wet){
    spawnBits(top,16,46,["#fff2d8","#dfebe0","#a9cbc5","#e9e8d0"],.78);
    putTitanWake(top,true);
  }else{
    spawnBits(top,7,37,["#b88770","#dbad83","#a47e77"],.58);
    for(let i=0;i<5;i++){
      const a=i*2.39996+titan.stride, reach=10+i*2.2;
      footDust.push({p:add(top,[Math.cos(a)*reach,1,Math.sin(a)*reach]),t:time,
        v:[Math.cos(a)*14,8+i*1.5,Math.sin(a)*14],seed:i+Math.floor(titan.stride),life:.74+i*.09});
    }
  }
}
function putTitanWake(p,foot=false,yaw=titan.yaw){
  titanWake.push({p:[p[0],p[2]],yaw,t:time,foot});
  if(titanWake.length>WAKE_LIMIT)titanWake.shift();
}
function advanceTitanGait(dt,travel,speed){
  const t=titan;
  const pace=Math.max(speed,Math.abs(t.turnRate)*48);
  const starting=t.stepPhase===0;
  if(starting&&pace<4){
    const spacing=t.feet.map((foot,i)=>{
      const rest=plantedFoot(t.base,t.yaw,i===0?-1:1);
      return Math.hypot(rest[0]-foot.p[0],rest[2]-foot.p[2])+Math.abs(angle(t.yaw-foot.yaw))*26;
    });
    if(Math.max(...spacing)<16){t.stepRate=0;return;}
    t.swingFoot=spacing[0]>spacing[1]?0:1;
  }
  const foot=t.feet[t.swingFoot];
  const support=t.feet[1-t.swingFoot].p;
  const reach=Math.hypot(support[0]-t.base[0],support[2]-t.base[2]);
  const pushOff=.72*smooth(38,63,reach)*smooth(95,225,speed);
  const rate=1.38+.98*smooth(9,132,pace)+1.03*smooth(130,270,pace)+pushOff;
  t.stepRate=t.stepRate?mix(t.stepRate,rate,response(rate>t.stepRate?17:8,dt)):rate;
  const phase=Math.min(1,t.stepPhase+dt*t.stepRate);
  if(starting){foot.start=foot.p.slice();foot.startYaw=foot.yaw;}
  if(phase<.81||starting){
    const remaining=(1-phase)/t.stepRate;
    const horizon=remaining+.41/t.stepRate;
    const nextBase=add(t.base,mul(travel,Math.min(horizon/dt,80/Math.max(.001,speed*dt))));
    const yaw=angle(t.yaw+t.turnRate*remaining*.72);
    const goal=plantedFoot(nextBase,yaw,t.swingFoot===0?-1:1);
    const weight=starting?1:response(11,dt);
    foot.goal=blend(foot.goal,goal,weight);
    foot.goalYaw=angle(foot.goalYaw+angle(yaw-foot.goalYaw)*weight);
  }
  const glide=smooth(.025,.95,phase);
  foot.p=blend(foot.start,foot.goal,glide);
  const swing=smooth(.03,.41,phase)*(1-smooth(.47,.97,phase));
  const rise=swing*mix(4,10.5,smooth(4,194,pace));
  foot.p[1]=ground(foot.p[0],foot.p[2])+4+rise;
  foot.yaw=angle(foot.startYaw+angle(foot.goalYaw-foot.startYaw)*glide);
  foot.pitch=-Math.sin(TAU*phase)*swing*.21;
  t.stride=(t.swingFoot+phase)*PI;
  if(phase===1){
    titanFootfall(foot.p);
    t.swingFoot=1-t.swingFoot;t.stepPhase=0;
  }else t.stepPhase=phase;
}
function footAxes(foot){
  const p=foot.p,x=p[0],z=p[2],heading=axes(foot.yaw,0).forward;
  const vx=(ground(x+7,z)-ground(x-7,z))/14,vz=(ground(x,z+7)-ground(x,z-7))/14;
  const normal=unit([-clamp(vx,-.66,.66),1,-clamp(vz,-.66,.66)]);
  const right=unit(cross(normal,heading));
  const forward=cross(right,normal),pitch=foot.pitch||0;
  const c=Math.cos(pitch),s=Math.sin(pitch);
  return {right,up:add(mul(normal,c),mul(forward,-s)),forward:add(mul(forward,c),mul(normal,s))};
}
function dorsalFooting(t,attack){
  if(!attack.footing){
    const target=attack.ground?giant.p:flight.p;
    const face=Math.atan2(target[0]-t.base[0],target[2]-t.base[2]);
    const startYaw=t.yaw;
    const turn=attack.raid?0:clamp(angle(face+attack.side*.98-startYaw),-1.05,1.05);
    const endYaw=angle(startYaw+turn);
    const feet=t.feet.map((foot,i)=>{
      const start=foot.p.slice();
      const goal=turn?plantedFoot(t.base,endYaw,i===0?-1:1,i===0?4:10):
        [start[0],ground(start[0],start[2])+4,start[2]];
      return {start,goal,yaw:foot.yaw,landed:false};
    });
    attack.footing={startYaw,turn,endYaw,feet,walk:t.walk};
  }
  return attack.footing;
}
function plantDorsalFeet(t,stance,age,drift){
  for(const [i,entry] of stance.feet.entries()){
    const foot=t.feet[i],delay=i===t.swingFoot?0:.115;
    const travel=smooth(delay,dorsalPlantTime,age);
    entry.start=add(entry.start,drift);
    entry.goal=add(entry.goal,drift);
    entry.goal[1]=ground(entry.goal[0],entry.goal[2])+4;
    foot.p=blend(entry.start,entry.goal,travel);
    const reposition=Math.hypot(entry.goal[0]-entry.start[0],entry.goal[2]-entry.start[2]);
    foot.p[1]+=Math.sin(travel*PI)*Math.min(5,reposition*.13);
    foot.yaw=angle(entry.yaw+angle(stance.endYaw-entry.yaw)*travel);
    if(!entry.landed&&travel>=1){
      entry.landed=true;
      if(reposition>2||entry.start[1]-entry.goal[1]>1.5)titanFootfall(foot.p);
    }
    foot.start=foot.goal=foot.p;foot.startYaw=foot.goalYaw=foot.yaw;
  }
  t.walk=stance.walk*(1-smooth(0,dorsalPlantTime,age));
  t.stepPhase=0;
}
const dorsalSteps=[0,.34,.68,1.02,1.36,1.71,2.06];
function groundDorsalTurn(t,attack,age,dt){
  if(age>=dorsalTurnEnd)return 0;
  const dx=giant.p[0]-t.base[0],dz=giant.p[2]-t.base[2];
  const frame=axes(t.yaw,0);
  const emitter=sub(dorsalOrigin(t.rig,dorsalAimRay)??t.base,t.base);
  const bearing=dorsalTargetBearing(Math.hypot(dx,dz),dot(emitter,frame.right),dot(emitter,frame.forward));
  const desired=Math.atan2(dx,dz)-bearing;
  let error=angle(desired-t.yaw);
  if(Math.abs(error)>PI-.075&&age<.35)error=attack.side*Math.abs(error);
  const pace=3.05*smooth(0,.18,age)*(1-smooth(1.40,dorsalTurnEnd,age));
  return clamp(error,-pace*dt,pace*dt);
}
function plantGroundDorsalFeet(t,attack,age){
  const step=dorsalSteps.findLastIndex(at=>age>=at);
  t.stepPhase=0;
  if(step<0||step>=dorsalSteps.length-1){t.walk=0;return;}
  const index=(step+Number(attack.side<0))%2,side=index===0?-1:1,foot=t.feet[index];
  t.swingFoot=index;
  if(attack.dorsalStep!==step){
    attack.dorsalStep=step;foot.start=foot.p.slice();foot.startYaw=foot.yaw;
    foot.goal=foot.p.slice();foot.goalYaw=foot.yaw;attack.dorsalStepLanded=false;
  }
  const start=dorsalSteps[step],end=dorsalSteps[step+1];
  const k=smooth(start,end-.045,age);
  if(k<1){
    const landingYaw=t.yaw+t.turnRate*clamp(dorsalTurnEnd-age,0,.16)*(1-k);
    foot.goal=plantedFoot(t.base,landingYaw,side);
    foot.goalYaw=landingYaw;
  }
  const before=sub(foot.start,t.base),after=sub(foot.goal,t.base);
  const bearing=Math.atan2(before[0],before[2]);
  const arc=angle(Math.atan2(after[0],after[2])-bearing);
  const radius=mix(Math.hypot(before[0],before[2]),Math.hypot(after[0],after[2]),k);
  const x=t.base[0]+radius*Math.sin(bearing+arc*k),z=t.base[2]+radius*Math.cos(bearing+arc*k);
  foot.p=[x,ground(x,z)+4+Math.sin(k*PI)*Math.min(6,Math.abs(arc)*8),z];
  foot.yaw=angle(foot.startYaw+angle(foot.goalYaw-foot.startYaw)*k);
  if(k>=1&&!attack.dorsalStepLanded){
    attack.dorsalStepLanded=true;
    if(Math.abs(arc)>.17)titanFootfall(foot.p);
  }
  t.stride=(index+k)*PI;
  t.walk=.42*smooth(.10,1.95,Math.abs(t.turnRate))*(1-smooth(1.40,1.88,age));
}
function plantTurningFeet(t,attack,phase){
  const lead=attack.side>0?0:1,baseYaw=attack.turnFrom;
  if(!attack.turnFeet){
    attack.turnFeet=t.feet.map((foot,i)=>{
      let from=sub(foot.p,t.base),fromYaw=baseYaw+angle(foot.yaw-baseYaw);
      return tailFootsteps[i===lead?0:1].map(([depart,land,turn,lift],number)=>{
        const yaw=baseYaw-attack.side*TAU*turn;
        const target=sub(plantedFoot(t.base,yaw,i===0?-1:1),t.base);
        const entry={from,fromYaw,target,yaw,depart,land,lift,mark:i*3+number};
        from=target;fromYaw=yaw;
        return entry;
      });
    });
  }
  for(const [i,steps] of attack.turnFeet.entries()){
    const foot=t.feet[i];
    const {from,fromYaw,target,yaw,depart,land,lift,mark}=steps.findLast(s=>phase>=s.depart)??steps[0];
    const k=smooth(depart,land,phase);
    const startAngle=Math.atan2(from[0],from[2]);
    let arc=angle(Math.atan2(target[0],target[2])-startAngle);
    if(arc*attack.side>0&&Math.abs(arc)>PI*.8)arc-=attack.side*TAU;
    const bearing=startAngle+arc*k;
    const radius=mix(Math.hypot(from[0],from[2]),Math.hypot(target[0],target[2]),k);
    const p=add(t.base,[Math.sin(bearing)*radius,0,Math.cos(bearing)*radius]);
    p[1]=ground(p[0],p[2])+4+Math.sin(k*PI)*lift;
    foot.p=p;foot.yaw=angle(mix(fromYaw,yaw,k));
    if(k>=1&&!(attack.stepMarks&(1<<mark))){
      attack.stepMarks|=1<<mark;
      titanFootfall(p);giantCamera.impact(lift<11?.16:.25);
    }
    foot.start=foot.goal=p;foot.startYaw=foot.goalYaw=foot.yaw;
  }
  t.stepPhase=0;
}
function advanceTitan(dt,delta,dist,objective=null,marchSpeed=null,breakingCity=false){
  const t=titan, spec=t.attack?.spec, previous=t.base.slice();
  const rushing=spec?.kind==="rush";
  const carrying=rushing&&t.attack.rushCarry&&giant.phase==="giant";
  const turning=t.attack?.ground&&spec.kind==="tail"?t.attack:null;
  const turnPhase=turning?phaseOf(turning):0;
  const release=t.releasing;
  const dorsal=spec?.kind==="dorsal"?t.attack:!spec&&release?.attack.spec.kind==="dorsal"&&time-release.at<release.duration?release.attack:null;
  const age=dorsal?time-dorsal.start:0,stance=dorsal&&!dorsal.ground?dorsalFooting(t,dorsal):null;
  const onFoot=giant.phase!=="flight";
  const airBreath=!onFoot&&spec?.kind==="breath";
  const trackingAircraft=airBreath&&!t.attack.raid;
  const clearance=heading=>{
    const [x,y,z]=t.base,fx=Math.sin(heading),fz=Math.cos(heading);
    const floor=ground(x,z);
    let free=0;
    for(const reach of [24,48,72,100]){
      const px=x+fx*reach,pz=z+fz*reach;
      if(roof(px,pz,18)>floor+12||Math.abs(ground(px,pz)-floor)>18)break;
      // A route cannot cut through the other combatant.
      const gap=Math.hypot(px-giant.p[0],pz-giant.p[2]);
      if(giant.p[1]<floor+108&&gap<Math.min(GROUND_DUEL_GAP,dist)-2)break;
      free=reach;
    }
    return free;
  };
  const plan=onFoot&&!objective?groundTitanMovement(t,time,delta,dist,phaseOf(t.attack),clearance):null;
  const urgency=smooth(110,1700,dist);
  const lead=clamp(dist/flight.speed*.38,.04,1.75);
  const future=objective??(onFoot?add(giant.p,mul(giant.vel,.34*urgency)):add(flight.p,mul(jetAxes().forward,flight.speed*lead*urgency)));
  const tx=dist<135?delta[0]:future[0]-t.base[0],tz=dist<135?delta[2]:future[2]-t.base[2];
  const routeYaw=plan?.yaw??Math.atan2(tx,tz);
  const sight=airBreath?(trackingAircraft?sub(airBreathGoal(phaseOf(t.attack)),t.base):t.attack.dir):null;
  let goal=sight&&Math.hypot(sight[0],sight[2])>.001?Math.atan2(sight[0],sight[2]):routeYaw;
  // Probe the route before committing to a stride beside buildings.
  if(!plan?.tactical&&!airBreath&&!breakingCity&&!rushing&&!dorsal&&(!plan||plan.speed>0)&&roof(t.base[0]+38*Math.sin(goal),t.base[2]+38*Math.cos(goal),18)>t.base[1]+12){
    for(const offset of [.68,-.68,1.32,-1.32,1.75,-1.75]){
      if(roof(t.base[0]+45*Math.sin(goal+offset),t.base[2]+45*Math.cos(goal+offset),18)<=t.base[1]+12){
        goal+=offset;break;
      }
    }
  }
  const turnRate=airBreath?AIR_BREATH_TRACK.bodyTurn:marchSpeed!==null?.78:
    plan?.turn??(spec ? .36 : mix(.96,1.28,1-urgency));
  const error=angle(goal-t.yaw);
  const yawStep=turning?angle(turning.turnFrom+turning.side*tailTurn(turnPhase)-t.yaw):
    dorsal?.ground?groundDorsalTurn(t,dorsal,age,dt):
    stance?angle(stance.startYaw+stance.turn*smooth(0,dorsalPlantTime,age)-t.yaw):
    clamp(error,-turnRate*dt,turnRate*dt);
  t.turnRate=mix(t.turnRate,yawStep/dt,1-Math.exp(-dt*3.8));
  t.yaw=angle(t.yaw+yawStep);
  const fx=Math.sin(t.yaw),fz=Math.cos(t.yaw);
  const y=ground(t.base[0],t.base[2]);
  const slope=(ground(t.base[0]+fx*40,t.base[2]+fz*40)-y)/40;
  const turnDrag=1-.43*smooth(.60,2.1,Math.abs(error));
  const brisk=mix(38,126,urgency)+smooth(2100,4150,dist)*23;
  const attackPace=spec?(spec.kind==="breath"?.72:.49):1;
  const nearPace=mix(.58,1,smooth(35,170,dist));
  const recoil=time<(t.stagger??0)?.16:1;
  const pivotSpeed=airBreath?1-.94*smooth(.28,1.18,Math.abs(error)):1;
  const pace=(marchSpeed??plan?.speed??brisk*attackPace*nearPace)*pivotSpeed;
  const targetSpeed=pace*turnDrag*recoil*(1-.24*smooth(.32,1.15,Math.abs(slope)))*(objective&&marchSpeed===null?.36:1);
  const speedRate=rushing?(targetSpeed<t.speed?15:13):plan&&targetSpeed<t.speed?9:3.1;
  let vx,vz;
  if(plan?.tactical){
    const previousVelocity=t.tacticalVelocity??[fx*t.speed,0,fz*t.speed];
    const heading=plan.travelYaw;
    const weight=response(targetSpeed<.1?12:6.2,dt);
    vx=mix(previousVelocity[0],Math.sin(heading)*targetSpeed,weight);
    vz=mix(previousVelocity[2],Math.cos(heading)*targetSpeed,weight);
    t.tacticalVelocity=[vx,0,vz];
    t.speed=Math.hypot(vx,vz);
  }else{
    // Preserve only forward momentum when a lateral maneuver is interrupted
    // by an attack. Special rush, tail, dorsal and beam movement are unchanged.
    if(t.tacticalVelocity){
      t.speed=Math.max(0,t.tacticalVelocity[0]*fx+t.tacticalVelocity[2]*fz);
      t.tacticalVelocity=null;
    }
    t.speed=dorsal||turning?0:mix(t.speed,targetSpeed,response(speedRate,dt));
    vx=fx*t.speed;vz=fz*t.speed;
  }
  const slide=t.knock??[0,0,0];
  const nextX=t.base[0]+(vx+slide[0])*dt,nextZ=t.base[2]+(vz+slide[2])*dt;
  if(!rushing&&cityActive()&&time>=nextCityContact&&(t.speed>9||Math.hypot(slide[0],slide[2])>20)){
    nextCityContact=time+(breakingCity?.43:.53);
    const shoulder=[previous[0],previous[1]+(breakingCity?26:59),previous[2]];
    const charge=breakingCity?add(shoulder,[fx*30,0,fz*30]):
      add(shoulder,[(nextX-previous[0])*9,0,(nextZ-previous[2])*9]);
    strikeCity(shoulder,charge,breakingCity?34:40,breakingCity?52:Math.hypot(slide[0],slide[2])>37?49:31,null,2);
  }
  if(t.knock)t.knock=mul(t.knock,Math.exp(-dt*4.5));
  const obstacle=breakingCity?giantObstacles:roof;
  if(obstacle(nextX,t.base[2],18)<=y+12)t.base[0]=nextX;
  if(obstacle(t.base[0],nextZ,18)<=y+12)t.base[2]=nextZ;
  if(carrying){
    // The shoulder and the target share the same unobstructed ground step.
    const step=[t.base[0]-previous[0],0,t.base[2]-previous[2]];
    groundForm.move(dt,time,input,previous,mul(step,1/dt));
    const length=dot(step,step);
    if(length>0){
      const fraction=clamp(dot(giant.travel,step)*dt/length,0,1);
      t.base[0]=previous[0]+step[0]*fraction;
      t.base[2]=previous[2]+step[2]*fraction;
    }
  }else if(onFoot&&giant.p[1]<y+108&&
    Math.hypot(t.base[0]-giant.p[0],t.base[2]-giant.p[2])+1e-6<Math.min(GROUND_DUEL_GAP,dist)){
    t.base[0]=previous[0];t.base[2]=previous[2];
  }
  const travel=[t.base[0]-previous[0],0,t.base[2]-previous[2]];
  const travelSpeed=Math.hypot(travel[0],travel[2])/dt;
  if(plan?.tactical){
    noteGroundTravel(t.tactics.movement,time,dt,travel,plan);
    // Do not accumulate velocity against a solid wall.
    if(travelSpeed<2&&t.speed>8&&plan.demand>0){t.tacticalVelocity=[0,0,0];t.speed=0;}
  }
  t.walk=mix(t.walk,smooth(4,marchSpeed!==null?26:90,travelSpeed),response(8.1,dt));
  for(const foot of t.feet)foot.pitch=0;
  if(turning){
    plantTurningFeet(t,turning,turnPhase);
  }else if(dorsal?.ground){
    plantGroundDorsalFeet(t,dorsal,age);
  }else if(stance){
    plantDorsalFeet(t,stance,age,[t.base[0]-previous[0],0,t.base[2]-previous[2]]);
  }else if(Math.hypot(slide[0],slide[2])>12){
    const footShift=[t.base[0]-previous[0],0,t.base[2]-previous[2]];
    for(const foot of t.feet){foot.p=add(foot.p,footShift);foot.start=add(foot.start,footShift);foot.goal=add(foot.goal,footShift);foot.p[1]=ground(foot.p[0],foot.p[2])+4;}
    if(time>t.wakeAt+.10){titanFootfall(t.feet[1-t.swingFoot].p);t.wakeAt=time;}
  }else advanceTitanGait(dt,travel,travelSpeed);
  const center=ground(t.base[0],t.base[2]);
  const standing=t.feet[1-t.swingFoot].p;
  const foothold=ground(standing[0],standing[2]);
  const targetY=mix(center,foothold,.34);
  t.base[1]=mix(t.base[1],targetY,1-Math.exp(-dt*8.6));
  t.terrainPitch=mix(t.terrainPitch,clamp(Math.atan(slope)*.29,-.21,.21),1-Math.exp(-dt*4.9));
  t.velocity=mul(sub(t.base,previous),1/dt);
  if(center<-.3&&t.speed>12&&time>=t.wakeAt){
    t.wakeAt=time+.106;
    const back=add(t.base,[-fx*19,0,-fz*19]);
    if(ground(back[0],back[2])<0)putTitanWake(back);
    if(dist<3150){
      const side=Math.sin(time*58)>0?1:-1;
      const ripple=[t.base[0]+fz*side*22,.66,t.base[2]-fx*side*22];
      if(ground(ripple[0],ripple[2])<0)spawnBits(ripple,5,33+t.speed*.24,["#f7f1da","#d5e6d9","#b9d3c9"],.60);
    }
  }
}
function movingTitanImpact(from,to){
  const t=titan;
  if(!canTargetTitan()||
    (!nearTitan(from,415)&&!nearTitan(to,415)))return null;
  const bodyTravel=sub(to,from);
  let best=1.001;
  for(let i=0;i<t.rig.colliders.length;i++){
    const orb=t.rig.colliders[i],origin=t.previousColliders?.[i]?.p||orb.p;
    const relativeStart=sub(from,origin), relativeMove=sub(bodyTravel,sub(orb.p,origin));
    const a=dot(relativeMove,relativeMove), halfB=dot(relativeStart,relativeMove);
    const c=dot(relativeStart,relativeStart)-(orb.r+.45)*(orb.r+.45);
    if(c<=0){best=0;break;}
    if(a<.0001||halfB>=0)continue;
    const square=halfB*halfB-a*c;
    if(square>=0){
      const hit=(-halfB-Math.sqrt(square))/a;
      if(hit>=0&&hit<best)best=hit;
    }
  }
  return best<=1?best:null;
}
function missileContact(from,to,stride=8){
  const city=cityActive();
  const wall=city?tokyoBuildingHits(from,to,0,cityDamage.buildings,time,true)[0]:null;
  // Resolve the facade independently of the roof height field. Otherwise a
  // missile can hit a phantom vertical column underneath a stepped tower.
  const floor=(x,z)=>Math.max(0,ground(x,z),city?tokyoRoadSurface(x,z,cityDamage.buildings,time):roof(x,z));
  const stop=wall?.t??1;
  const pieces=Math.max(1,Math.ceil(Math.hypot(...sub(to,from))*stop/stride));
  for(let i=1;i<=pieces;i++){
    const part=i/pieces*stop,p=blend(from,to,part);
    if(p[1]>floor(p[0],p[2]))continue;
    let lo=(i-1)/pieces*stop,hi=part;
    for(let j=0;j<6;j++){
      const k=(lo+hi)*.5,q=blend(from,to,k);
      if(q[1]>floor(q[0],q[2]))lo=k;else hi=k;
    }
    const point=blend(from,to,hi);
    const water=ground(point[0],point[2])<.15&&floor(point[0],point[2])<=.15;
    if(water)point[1]=0;
    return {point,water,t:hi};
  }
  return wall??null;
}
function guideMissile(m,from,dt,step){
  if(titan.dead<0)m.target=add(titan.rig.colliders[m.aimCore].p,m.aimOffset);
  const distance=Math.hypot(...sub(m.target,from));
  const lead=titan.dead<0?clamp(distance/MISSILE_SPEED*.86,0,1.12):0;
  const future=add(m.target,[titan.velocity[0]*lead,clamp(titan.velocity[1]*lead,-36,36),titan.velocity[2]*lead]);
  const aim=unit(sub(future,from)),dir=m.axis.forward;
  const change=Math.acos(clamp(dot(aim,dir),-1,1));
  const corrected=change>.001?unit(blend(dir,aim,Math.min(1,dt*2.8/change))):aim;
  return add(from,mul(corrected,step));
}

const TITAN_HP=120, PRACTICE_TITAN_HP=360;
const breathAttack={kind:"breath",label:"原子吐息",wind:1.50,strike:TITAN_BREATH_DURATION,range:TITAN_BREATH_RANGE,ceiling:1780};
const airTailAttack={kind:"tail",label:"巨尾横扫",wind:1.28,strike:.82,range:530,ceiling:180};
const groundAttacks={tail:groundTailAttack,rush:rushAttack,breath:breathAttack,dorsal:dorsalAttack,redPulse,...closeAttacks};
const titan={
  base:[0,0,0],yaw:0,maxHp:TITAN_HP,hp:TITAN_HP,lag:TITAN_HP,flash:0,woundPoint:null,tactics:createTitanTactics(0),rage:createTitanRage(),
  stride:0,walk:0,next:0,attack:null,rig:null,started:0,dead:-1,detonation:null,hits:0
};
let playerHit=-10,protection=-10,breathBeam=null;
const dorsalRays=[];
const battleBits=[], heatRings=[], shockwaves=[],cityFlashes=[],streetCracks=[];
const atomicFalls=new Map();
const atomicBursts=[];
let nextAtomicSound=-Infinity;

function setupTitan(){
  titan.base=mission.target.slice();
  titan.yaw=Math.atan2(flight.p[0]-titan.base[0],flight.p[2]-titan.base[2])+(flying?0:.91);
  resetTitanGait();poseTitan();
}
function phaseOf(a){return a?time-a.start-a.spec.wind:-1;}
function sweepAngle(side,k){
  return side*mix(-.93,1.58,smooth(0,1,k));
}
function poseTitan(){titan.rig=titanPose(titan,time);}
function titanPose(t,time){
  const active=t.attack;
  const activePhase=active?time-active.start-active.spec.wind:-1;
  if(t.imported){
    const guide=poseImportedTitan(t,time,ground,footAxes,activePhase);
    return t.nativeRig?t.nativeRig.pose(t,time,guide):guide;
  }
  const release=!active&&t.dead<0&&t.releasing?.duration?
    1-smooth(0,t.releasing.duration,time-t.releasing.at):0;
  const a=active??(release>0?t.releasing.attack:null);
  const phase=active?activePhase:a?.spec.kind==="rush"?rushEnd(a)+time-t.releasing.at:
    a?a.spec.strike+(a.ground&&a.spec.kind==="tail"?time-t.releasing.at:0):-1;
  const strength=active?1:release;
  const yaw=t.yaw,close=closePose(a?.spec.kind,phase,a?.side),pulse=redPulsePose(a?.spec.kind,phase)*strength;
  const shockAge=time-(t.impactAt??-Infinity),roarAge=time-(a?.roarAt??-Infinity);
  const recoil=(t.impactForce||0)*smooth(0,.075,shockAge)*(1-smooth(.12,.69,shockAge));
  const rear=smooth(0,.19,roarAge)*(1-smooth(.22,.72,roarAge));
  const dorsalChargeAmount=a?.spec.kind==="dorsal"?strength*dorsalCharge(time-a.start):0;
  const bow=a?.spec.kind==="dorsal"?strength*dorsalBow(time-a.start,a.ground):0;
  const load=a?.ground?strength*smooth(0,a.spec.wind,time-a.start):0;
  const tailLoad=a?.spec.kind==="tail"?load:0;
  const rush=a?.spec.kind==="rush"?rushMotion(phase,a.rushHitPhase,a.rushStopped):null;
  const lean=rush?(.11*rush.load+.19*rush.drive-.075*rush.brake)*strength:0;
  const guard=titanGuardPose(t,time);
  const frame=axes(yaw,t.terrainPitch+.35*recoil+.19*rear-.26*bow-.08*guard-lean-.20*close.bite-.09*close.stomp+.13*pulse,(a?.side??0)*.075*tailLoad+.10*(close.left-close.right));
  const to=p=>add(t.base,local(p,frame));
  const list=[], limbs=[],clawPoints=[];
  const addPart=(mesh,pos,b=frame,size=1,energy=0)=>{
    list.push({part:mesh,p:pos,b,size,energy});
  };
  const link=(mesh,p,q)=>{
    const b=bone(p,q);
    b.forward=sub(q,p);
    addPart(mesh,p,b);
  };
  const stride=t.stride, gait=t.walk*15;
  const bob=Math.sin(stride*2)*t.walk*3.2-4*tailLoad-8.5*bow-4*guard-lean*23;
  const charging=a?.spec.kind==="breath"?strength*smooth(0,a.spec.wind,time-a.start):0;
  const breathing=a?.spec.kind==="breath"&&phase>=0;
  const raised=a?.spec.kind==="breath"?charging*(1-smooth(a.spec.strike,a.spec.strike+.35,phase)):0;
  const body=to([0,bob,0]);
  addPart("body",body);
  for(const side of [-1,1]){
    const swing=Math.sin(stride+(side===1?PI:0));
    const foot=t.feet[side===-1?0:1];
    const hip=to([side*18,69+bob,-4]);
    const toe=add(foot.p,[0,side===(a?.side??1)?close.stomp*23:0,0]);
    const knee=add(blend(hip,toe,.48),local([side*6,2,14+Math.max(0,swing)*gait*.55],frame));
    link("thigh",hip,knee);link("shin",knee,toe);
    const footing=footAxes(foot);
    addPart("foot",add(toe,mul(footing.up,-3.8)),footing);
    limbs.push({p:blend(hip,knee,.57),r:14},{p:blend(knee,toe,.57),r:11});

    const shoulder=to([side*28,127+bob,2]);
    let elbow=to([side*42,105+bob,-swing*gait*.62+12]),hand=to([side*48,94+bob,-swing*gait+38]);
    if(guard>0){
      elbow=blend(elbow,to([side*35,112+bob,19]),guard);
      hand=blend(hand,to([side*14,129+bob,26]),guard);
    }
    if(rush){
      const tuck=clamp(lean*4,0,1);
      elbow=blend(elbow,to([side*39,102+bob,15]),tuck);
      hand=blend(hand,to([side*34,108+bob,29]),tuck);
    }
    const swipe=side<0?close.left:close.right;
    if(swipe>0){elbow=blend(elbow,to([side*32,111+bob,40]),swipe);hand=blend(hand,to([side*10,92+bob,76]),swipe);}
    clawPoints.push({from:hand,to:add(hand,mul(unit(sub(hand,elbow)),14))});
    link("arm",shoulder,elbow);link("fore",elbow,hand);
    addPart("claws",hand,bone(elbow,hand));
    limbs.push({p:blend(shoulder,elbow,.66),r:12},{p:blend(elbow,hand,.74),r:10});
  }

  const raidBreath=a?.raid&&a.spec.kind==="breath";
  const airAim=a?.spec.kind==="breath"&&!a.ground?airBreathAngles(a.dir,yaw):null;
  const attackYaw=airAim?.yaw??(breathing?Math.atan2(a.dir[0],a.dir[2]):yaw);
  const breathPitch=breathing?mix(.22,Math.asin(clamp(a.dir[1],-.75,.79)),strength):.22+raised*.31;
  const headTurn=airAim?PI/2:a?.breathAim?.74:.52;
  const headYaw=yaw+clamp(angle(attackYaw-yaw),-headTurn,headTurn);
  const raidPose=raidBreath?strength*smooth(0,.36,time-a.start):0;
  const aimedPitch=raidBreath?Math.asin(clamp(a.dir[1],-.82,.85)):0;
  const headPitch=mix(breathPitch+.42*rear+.26*recoil,aimedPitch,raidPose)-.83*bow-.14*guard-.8*lean-.65*close.bite+.28*pulse;
  const head=axes(headYaw,headPitch);
  const skull=add(to([0,131+bob-8*close.bite,6+12*close.bite]),local([0,24+raised*5,8],
    raidPose>0?axes(yaw+angle(headYaw-yaw)*.32*raidPose,headPitch*.36*raidPose):frame));
  const opened=.07+raised*.38+(breathing?.28*strength:0)+Math.max(0,Math.sin(time*2.7))*.08+.28*rear+.63*close.jaw+.35*pulse;
  const jawPosition=add(skull,local([0,-4,-2],head));
  const jawAxes=axes(headYaw,breathPitch-opened+raidPose*(headPitch-breathPitch)-.83*bow);
  addPart("head",skull,head,1,.47+raised*.53);
  addPart("jaw",jawPosition,jawAxes);
  const mouth=add(skull,local([0,-6,34],head));
  function energy(order){
    if(t.introGlow>0)return .23+t.introGlow*(.52+.24*Math.sin(time*7-order*.62));
    if(a?.spec.kind==="dorsal")return .26+.74*strength*dorsalFinPower(order*.60,time-a.start);
    if(!a||a.spec.kind!=="breath")return .26+.09*Math.sin(time*2-order);
    return mix(.26,.15+.85*smooth(order*.083,order*.083+.20,time-a.start)*(.86+.14*Math.sin(time*30-order)),strength);
  }
  const tail=[to([0,74,-22])];
  const finTips=a?.spec.kind==="dorsal"?[]:null;
  const lengths=[34,39,38,35,30];
  const drop=[-27,-15,-8,-4,-2];
  let bend=Math.sin(time*.73)*.20+Math.sin(stride)*t.walk*.23;
  for(let i=0;i<lengths.length;i++){
    if(a?.spec.kind==="tail"){
      const k=clamp(phase/a.spec.strike-(i<2?0:(i-2)*.056),0,1);
      const bendAngle=a.ground?tailLag(phase,i)*a.side:sweepAngle(a.side,k)*(.35+i*.18);
      bend=bendAngle*strength*smooth(0,a.spec.wind,time-a.start);
    }
    if(close.tail>0)bend=(a?.side??1)*close.tail*(-.9+2.6*(close.tailSweep??0))*(.52+i*.14);
    const localYaw=bend+Math.sin(time*1.17-i*.59)*.13;
    const tailLift=a?.spec.kind==="tail"?strength*smooth(0,a.spec.wind,time-a.start)*(i>1?10:5):0;
    const delta=[Math.sin(localYaw)*lengths[i],drop[i]+tailLift,-Math.cos(localYaw)*lengths[i]];
    const p=tail.at(-1),q=add(p,local(delta,frame));
    q[1]=Math.max(q[1],ground(q[0],q[2])+5);
    link(("tail"+i),p,q);
    const fin=blend(p,q,.55),finBasis=axes(yaw-localYaw,0),size=.85-i*.105;
    addPart("fin",fin,finBasis,size,energy(4-i));
    if(finTips&&i<2)finTips.unshift(add(fin,local(mul([-2,23,-7],size),finBasis)));
    tail.push(q);
  }
  const dorsal=[[0,84,-29],[0,104,-25],[0,123,-19],[0,142,-14]];
  dorsal.forEach((p,i)=>{
    for(const side of [-1,0,1]){
      const offset=side===0?p:[side*13,p[1]-6,p[2]+3];
      addPart("fin",to(offset),frame,(side===0?1.24:.69)+(i===1?.14:0),energy(i+5));
      if(finTips&&side===0)finTips.push(to(add(offset,mul([-2,23,-7],1.24+(i===1?.14:0)))));
    }
  });
  const cores=[
    {p:to([0,75,-4]),r:34},{p:to([0,111,0]),r:34},{p:to([0,138,7]),r:24},
    {p:add(skull,local([0,0,11],head)),r:20}
  ];
  for(let i=0;i<tail.length-1;i++)cores.push({p:blend(tail[i],tail[i+1],.55),r:18-i*2.4});
  const focus=cores[2].p[1]>19?cores[2].p:cores[3].p;
  const bodyColliders=cores.slice(0,4).concat(limbs.map(({p,r})=>({p,r:r+4})));
  bodyColliders.push({p:add(skull,local([0,3,29],head)),r:12},
    {p:add(jawPosition,local([0,-4,24],jawAxes)),r:13});
  for(let i=0;i<tail.length-1;i++){
    const r=20-i*2.7;
    for(const k of [.14,.5,.86])bodyColliders.push({p:blend(tail[i],tail[i+1],k),r});
    bodyColliders.push({p:add(blend(tail[i],tail[i+1],.64),[0,13-i*2,0]),r:r*.86});
  }
  for(const p of dorsal)bodyColliders.push({p:to(add(p,[0,9,-1])),r:19});
  for(const part of list){
    if(part.part==="foot")bodyColliders.push({p:add(part.p,mul(part.b.forward,13)),r:17});
    if(part.part==="claws")bodyColliders.push({p:add(part.p,mul(part.b.forward,8)),r:12});
  }
  const mouthForward=airAim&&active&&breathing?axes(airAim.yaw,airAim.pitch).forward:head.forward;
  return {list,mouth,mouthForward,cores,colliders:cores.concat(limbs),bodyColliders,tail,focus,to,clawPoints,
    finTips,dorsal:dorsalChargeAmount};
}
function canTargetTitan(){
  return Boolean(titan.rig&&(armed()||tokyoSortie&&canLaunchMissile()));
}
function titanRayContact(from,dir,max){
  let nearest=max,index=-1;
  for(let i=0;i<titan.rig.colliders.length;i++){
    const orb=titan.rig.colliders[i];
    const v=sub(orb.p,from), length=dot(v,dir), ds=orb.r*orb.r-dot(v,v)+length*length;
    if(ds<0)continue;
    const root=Math.sqrt(ds);
    const hit=length-root>0?length-root:length+root;
    if(hit>0&&hit<nearest){nearest=hit;index=i;}
  }
  return index>=0?{distance:nearest,index}:null;
}
function rayTitan(from,dir,max){
  return groundCombat()&&titan.rig?(titanRayContact(from,dir,max)?.distance??null):null;
}
function surfaceRay(from,dir,limit,exactCity=false){
  if(exactCity&&cityActive()){
    const wall=tokyoBuildingHits(from,add(from,mul(dir,limit)),0,cityDamage.buildings,time)[0];
    if(wall)limit*=wall.t;
  }
  const delta=dir[1]<-.11?26:44;
  for(let s=9;s<=limit;s+=delta){
    const p=add(from,mul(dir,s)), h=surfaceAt(p[0],p[2]);
    if(p[1]>h)continue;
    let low=Math.max(0,s-delta),high=s;
    for(let i=0;i<5;i++){
      const m=(low+high)*.5,q=add(from,mul(dir,m));
      if(q[1]>surfaceAt(q[0],q[2]))low=m;else high=m;
    }
    return high;
  }
  return limit;
}
function spawnBits(p,count,speed,colors,life=.65){
  for(let i=0;i<count;i++){
    const a=Math.random()*TAU,r=speed*(.22+Math.random()*.78);
    battleBits.push({p,t:time,v:[Math.cos(a)*r,r*(.18+Math.random()*.83),Math.sin(a)*r],life:life*(.38+Math.random()*.62),color:colors[i%colors.length]});
  }
  if(battleBits.length>285)battleBits.splice(0,battleBits.length-285);
}
function strikeCity(from,to,radius,power,move=null,limit=5){
  if(!cityActive())return;
  const hit=cityDamage.strike(from,to,radius,power,time,move,limit);
  if(hit.collapsed){
    const subject=giant.phase==="flight"?flight.p:giant.p;
    if(Math.hypot(from[0]-subject[0],from[2]-subject[2])<535){
      giantCamera.impact(.72);
      soundEvent("impact");
    }
  }
}
function liveBuildingContact(from,to,radius){
  return tokyoBuildingHits(from,to,radius,cityDamage.buildings,time)
    .find(hit=>cityDamage.buildings.get(hit.building.id)?.status!=="collapsed");
}
function collapseBuilding(contact){
  if(!contact||!cityDamage.hitBuilding(contact.building,contact.point,100,time))return false;
  cityFlash(contact.point,0xffa478,42000);
  if(Math.hypot(contact.point[0]-giant.p[0],contact.point[2]-giant.p[2])<535&&time-lastBuildingCrash>.16){
    lastBuildingCrash=time;
    giantCamera.impact(.78);
    soundEvent("impact");
  }
  return true;
}
function fallingBodyBuildings(profile,from,to,previousAge,age,previousYaw,yaw){
  if(!cityActive()||!profile.frames)return;
  const a=sampleGiantFall(profile,previousAge),b=sampleGiantFall(profile,age);
  const old=[],next=[];
  for(let i=0;i<a.length;i+=3){
    old[i]=defeatPoint(a.slice(i,i+3),previousYaw,from);
    next[i]=defeatPoint(b.slice(i,i+3),yaw,to);
  }
  for(const [start,end,radius] of FALL_BODY){
    const contact=liveBuildingContact(next[start],next[end],radius)??
      liveBuildingContact(old[end],next[end],radius);
    collapseBuilding(contact);
  }
}
function knockbackBuildings(from,to,launch,age,dt){
  if(age<.075)return;
  fallingBodyBuildings(launch.profile,from,to,age-dt,age,launch.yaw,launch.yaw);
}
function cityFlash(p,color,power,life=.36){
  cityFlashes.push({p:p.slice(),color,power,t:time,life});
  if(cityFlashes.length>6)cityFlashes.shift();
}
function cityImpact(p,color,power,range=0){
  if(!cityActive())return;
  cityFlash(p,color,power);
  const wall=range?tokyoFacade(p,range,cityDamage.buildings,time):null;
  const at=wall??[p[0],Math.max(0,ground(p[0],p[2]))+1,p[2]];
  if(wall)spawnBits(at,22,60,["#ffdf9c","#ff925f","#c6dfff"],.86);
  for(let i=0;i<7;i++){
    const a=i*2.39996+time;
    footDust.push({p:at,t:time,seed:i,v:[Math.cos(a)*(8+i*5),6+i*2,Math.sin(a)*(8+i*5)],life:.54+i*.07});
  }
}
function pavementImpact(p,radius,force,heading=0){
  if(!cityActive())return;
  const height=ground(p[0],p[2]);
  if(height<=0||p[1]-height>10)return;
  const center=[p[0],height+.46,p[2]];
  streetCracks.push({p:center,t:time,radius,force,heading});
  if(streetCracks.length>14)streetCracks.shift();
  for(let i=0;i<6+force*5;i++){
    const a=i*2.39996+heading,v=(10+radius*.51)*(.54+.46*(i%5)/4);
    footDust.push({p:add(center,[Math.cos(a)*radius*.23,0,Math.sin(a)*radius*.23]),t:time,
      v:[Math.cos(a)*v,6+i*.9,Math.sin(a)*v],seed:i+Math.floor(time*21),life:.26+force*.35+i*.017});
  }
}
function battleScorch(p,r){
  const q=[p[0],Math.max(0,ground(p[0],p[2]))+.4,p[2]];
  scars.push({p:q,r,t:time});
  if(scars.length>8)scars.shift();
}
function startTitanDetonation(){
  const t=titan,{cores,mouth,tail}=t.rig;
  if(!inBattle())advancePhase("combat");
  const center=blend(cores[0].p,cores[2].p,.56);
  const surface=[center[0],Math.max(0,ground(center[0],center[2]))+.65,center[2]];
  const lobes=[
    {p:center,size:126,delay:0,rise:29},
    {p:blend(cores[2].p,mouth,.62),size:84,delay:.035,rise:42},
    {p:blend(cores[0].p,surface,.59),size:111,delay:.025,rise:24},
    {p:tail[1],size:93,delay:.050,rise:28},
    {p:tail[Math.floor(tail.length*.63)],size:78,delay:.070,rise:33},
    {p:tail.at(-1),size:57,delay:.09,rise:37}
  ];
  t.dead=time;
  const giantStanding=hasStanding&&giant.phase==="giant"?{startY:giant.p[1],settled:false}:null;
  t.detonation={center,surface,lobes,burned:false,giantStanding};
  clearTitanAttack();
  t.tactics.guardAt=-Infinity;
  transition=null;
}
function tickTitanDetonation(motion,previousOrbs){
  const t=titan,age=time-t.dead,{center,surface,lobes,giantStanding}=t.detonation;
  if(giant.phase==="flight"&&titanVisible())collideTitan(motion,previousOrbs);
  if(!giant.beamEnded)finishGiantBeam(null);
  if(!t.detonation.burned&&age>=TITAN_DEFEAT.blast){
    t.detonation.burned=true;
    cityFlash(center,0xff9e52,215000,.91);
    shockwaves.push({p:surface,t:time,speed:284,life:1.21});
    for(const [i,{p}] of lobes.entries()){
      spawnBits(p,i<3?28:14,i<3?205:144,["#fff8d3","#ffdb8d","#ff8841","#b94e43"],1.52);
    }
    if(ground(surface[0],surface[2])<-.15)putTitanWake(surface,true,t.yaw);
    else{
      pavementImpact(surface,100,1.20,t.yaw);
      battleScorch(surface,87);
    }
    strikeCity(surface,surface,112,46);
    giantCamera.impact(1.14);
    soundEvent("titanBlast");
  }
  if(giantStanding&&!giantStanding.settled&&age>=TITAN_DEFEAT.vanish){
    const [x,,z]=giant.p;
    const floor=giantFloor(giantGround(x,z));
    giant.p=[x,mix(giantStanding.startY,floor,smooth(TITAN_DEFEAT.vanish,GIANT_VICTORY.landedAt,age)),z];
    if(age>=GIANT_VICTORY.landedAt){
      Object.assign(giant,{air:false,vy:0,vel:[0,0,0],travel:[0,0,0],speed:0,
        swing:null,moveStep:null,forwardRoll:null,throwing:null,reaction:null});
      giantStanding.settled=true;
    }
  }
  const resultAt=giantStanding?GIANT_VICTORY.portraitAt+GIANT_VICTORY.turn+GIANT_VICTORY.hold:TITAN_DEFEAT.result;
  if(age>=resultAt&&!won){won=true;resetButtons();soundEvent("victory");}
}
function hurtTitan(amount,p,{missile=false,guarded=false}={}){
  if(!guarded&&time-(titan.lastWound??-Infinity)>.34)titan.lastWound=time;
  if(titan.dead>=0)return;
  if(canLaunchMissile()){
    if(!inBattle()&&tokyoSortie)openCityEngagement();
    if(!mission.airProvoked){
      mission.airProvoked=true;
      mission.retaliationPending=true;
      titan.next=time+AIR_COUNTER_DELAY;
      const sweep=mission.streetSweep;
      if(sweep&&(sweep.stage==="pending"||sweep.stage==="charging"))sweep.stage="interrupted";
      if(titan.attack?.raid&&phaseOf(titan.attack)<0){
        titan.releasing={attack:titan.attack,at:time};
        titan.attack=null;
        mission.raidNext=time+2.3;
      }
    }
  }
  if(armed())airHitAt=time;
  titan.hp=Math.max(0,titan.hp-amount);
  if(!guarded&&(missile||time>=(titan.nextFlash??0))){
    titan.flash=time+(missile?.135:.085);
    titan.woundPoint=p.slice();
    if(!missile)titan.nextFlash=time+.29;
  }
  if(missile){
    spawnBits(p,29,100,["#fff2b1","#ffd195","#ee8957","#9d5368"],1.0);
    strikeCity(p,p,59,28,null,2);
    heatRings.push({p,t:time,r:35,hot:true});
    battleScorch(p,39);soundEvent("impact");
    giantCamera.impact(.13);
  }
  if(titan.hp===0)startTitanDetonation();
}
function distanceToSegment(p,a,b){
  const ab=sub(b,a),ap=sub(p,a);
  const k=clamp(dot(ap,ab)/Math.max(.001,dot(ab,ab)),0,1);
  return Math.hypot(...sub(ap,mul(ab,k)));
}
function giantStrikeContact(a,b,heights,radius){
  const segment=sub(b,a),lengthSq=Math.max(.001,dot(segment,segment));
  let contact=null;
  for(const height of heights){
    const center=add(giant.p,[0,height,0]);
    const offset=sub(center,a);
    const along=clamp(dot(offset,segment)/lengthSq,0,1);
    const point=add(a,mul(segment,along));
    const distance=Math.hypot(...sub(center,point));
    if(distance<radius&&(!contact||distance<contact.distance))contact={point,distance,head:height>=92};
  }
  return contact;
}
function struck(damage,bodyContact=false){
  if(!airDamageable()||time<reentryUntil||time-playerHit<2.1||!bodyContact&&flight.roll>.12&&flight.roll<.88)return false;
  playerHit=time;protection=time+1.22;titan.hits++;
  flight.hp=Math.max(0,flight.hp-damage);
  giantCamera.impact(.83);
  spawnBits(add(flight.p,mul(jetAxes().forward,8)),22,55,["#f5c198","#ee745f","#eea481"],.73);
  soundEvent("warning");
  if(flight.hp===0){
    endAttackPhase();
    flightEmergency={kind:"crash",at:time,origin:flight.p.slice(),yaw:flight.yaw,pitch:flight.pitch,
      bank:flight.bank,speed:Math.max(110,flight.speed),impactAt:null,nextSpark:time};
    flight.roll=-1;flight.gear=0;
  }
  return true;
}
function hitAircraftWithBeam(attack,{from,end},radius){
  if(attack.hit||!airDamageable()||distanceToSegment(flight.p,from,end)>=radius)return false;
  attack.hit=struck(TITAN_DAMAGE[attack.spec.kind].flight);
  return attack.hit&&flight.hp===0;
}
function clearTitanAttack(){
  titan.attack=titan.releasing=breathBeam=null;
  dorsalRays.length=0;
}
function endAttackPhase(){
  clearTitanAttack();
  titan.tactics.guardAt=-Infinity;
  missiles.length=gunShots.length=0;
  transition=bodyEscape=null;
  giantCamera.reset();
  resetButtons();
}
function requestLight(){
  if(!canTransform())return;
  sortieLight={hp:flight.hp,expiresAt:null,fallY:null};
  endAttackPhase();
  flightEmergency={kind:"light",at:time,revealed:false};
  groundForm.awaken(flight.p,titan.base);
  soundEvent("transform");
}
function giantFootfall(landing=false,at=landing?giant.p:giant.footContact??giant.p){
  const contact=at.slice();
  const h=giantGround(contact[0],contact[2]);
  contact[1]=Math.max(.8,h+1);
  if(h<-.15){
    putTitanWake(contact,true,giant.yaw);
    spawnBits(contact,landing?31:13,landing?98:47,["#fff2d8","#dfebe0","#a9cbc5"],.81);
  }else{
    for(let i=0;i<(landing?11:5);i++){
      const a=giant.stride+i*2.39996;
      footDust.push({p:contact,t:time,v:[Math.sin(a)*27,10+i*2,Math.cos(a)*27],seed:i,life:.68+i*.039});
    }
    spawnBits(contact,landing?18:6,44,["#c7a38a","#e3c6a9"],.60);
  }
  if(landing){
    pavementImpact(contact,giant.swing?.kick?47:38,.85,giant.yaw);
    if(giant.swing?.kick)addShockwave(contact);
    giantCamera.impact(.38);soundEvent("stomp");
  }
}
function awakeningTick(){
  const age=awakeningAge();
  if(awakeningRevealed()&&!flightEmergency.revealed){
    flightEmergency.revealed=true;
    camera=giantCamera.frame(giantCameraScene());
  }
  if(age<awakeningDoneAt)return;
  flightEmergency=null;
  giant.phase="giant";
  sortieLight.expiresAt=time+lightSortie.seconds;
  titan.tactics=createTitanTactics(time);
  titan.next=time+1.06;
}
function beginGiantRetreat(){
  sortieLight.fallY=giant.p[1];
  Object.assign(giant,{phase:"down",fall:time,reaction:null,swing:null,moveStep:null,forwardRoll:null,throwing:null,
    beam:null,clash:null,beamImpact:null,beamEnded:true,beamFinishAt:-Infinity,air:false});
  energyOrbs.length=0;
  giantFall=prepareGiantFall();
  endAttackPhase();
  soundEvent("timer");
}
function restoreAircraft(){
  const [dx,,dz]=sub(giant.p,titan.base);
  const yaw=Math.hypot(dx,dz)>5?Math.atan2(dx,dz):flight.yaw;
  const ahead=axes(yaw,0).forward,spawn=add(giant.p,mul(ahead,115));
  let altitude=190;
  for(const distance of [-52,0,95,190,290,400,520]){
    const point=add(spawn,mul(ahead,distance));
    altitude=Math.max(altitude,surfaceAt(point[0],point[2],22)+108);
  }
  spawn[1]=altitude;
  Object.assign(flight,{p:spawn,yaw,pitch:0,bank:0,turn:0,roll:-1,speed:164,boost:0,gear:0,
    wheelSpin:0,vertical:0,g:1,warn:"",hp:sortieLight.hp,clearance:altitude-surfaceAt(spawn[0],spawn[2],8)});
  groundForm.reset();
  giantFall=null;lastSteer=time;overheadAltitude=altitude;
  rollInput=0;nextRollAt=time;playerHit=protection=-Infinity;
  trails.forEach(q=>q.length=0);exhaust.forEach(q=>q.length=0);wingTips.fill(null);
  Object.assign(missileAssist,{core:-1,direction:null,strength:0,scanAt:time});
  camera=desiredCamera();
}
function returnToFlightTick(dt){
  const age=returnAge();
  if(age>=awakening.revealAt&&!flightEmergency.revealed){
    flightEmergency.revealed=true;
    restoreAircraft();
  }
  if(flightEmergency.revealed){
    const motion=flightTick(dt);
    finishFlight(dt,motion);
    updateCamera(dt,motion.old,giant.p);
  }
  if(age<awakening.endAt)return;
  flightEmergency=null;
  resetButtons();
  reentryUntil=time+lightSortie.returnProtection;
  titan.next=Math.max(titan.next,reentryUntil);
  mission.airProvoked=true;
  mission.retaliationPending=true;
  lastSteer=time;
}
function crashTick(dt){
  const crash=flightEmergency,age=time-crash.at;
  const heading=axes(crash.yaw,0),f=flight;
  if(crash.impactAt===null){
    const next=add(crash.origin,local([age*age*6,age*Math.min(16,Math.sin(crash.pitch)*crash.speed)-age*age*64,
      age*crash.speed*.79],heading));
    const contact=missileContact(add(f.p,[0,-1.7,0]),add(next,[0,-1.7,0]));
    f.pitch=mix(crash.pitch,-1.10,smooth(0,1.5,age));
    f.bank=crash.bank-age*1.6;
    f.boost=0;
    if(contact){
      f.p=add(contact.point,[0,1.7,0]);f.speed=0;crash.impactAt=time;
      impact(contact,unit(sub(next,crash.origin)));
      heatRings.push({p:contact.point,t:time,r:31,hot:!contact.water,big:!contact.water});
      spawnBits(f.p,44,96,contact.water?["#ecfdff","#ccefff"]:["#fff1b8","#ff9b57","#a9584d"],1.3);
      giantCamera.impact(.86);
    }else{
      f.p=next;
      if(time>=crash.nextSpark){
        crash.nextSpark=time+.055;
        smokeBits.push({p:f.p,t:time,seed:Math.random(),wreck:true});
        spawnBits(f.p,3,34,["#ffe7ae","#ef7d45"],.48);
      }
    }
  }
  giantCamera.decay(dt);
  const weight=response(5.4,dt),eye=blend(camera.eye,add(f.p,local([29,22,-63],heading)),weight);
  eye[1]=Math.max(eye[1],surfaceAt(eye[0],eye[2],3)+5);
  const focus=add(f.p,[0,3,0]);
  camera={...bone(eye,focus),eye,lens:mix(camera.lens,.62,weight)};
  if(crash.impactAt!==null&&time-crash.impactAt>=1.12&&!failed){
    failed=true;soundEvent("failure");
  }
}
const giantGuarding=()=>groundCombat()&&groundForm.isGuarding(input);
const canStrikeOnFoot=()=>groundCombat()&&!giant.reaction&&!giant.forwardRoll&&!giant.throwing&&!giantGuarding();
function giantForwardTap(stamp){
  if(groundCombat()&&!giantGuarding()&&groundForm.tapForward(time,stamp))soundEvent("sweep");
}
function giantPunch(){
  if(giant.clash&&groundCombat()){
    if(time-giant.clashTap>=.067){giant.clashTap=time;giant.pressure=Math.min(1,giant.pressure+.23);soundEvent("clash");}
    return;
  }
  if(canStrikeOnFoot()&&groundForm.punch(time))soundEvent("punch");
}
function giantKick(){if(canStrikeOnFoot()&&groundForm.punch(time,"flying"))soundEvent("leap");}
function giantGroundKick(){if(canStrikeOnFoot()&&groundForm.punch(time,"ground"))soundEvent("punch");}
function giantFire(){
  if(canStrikeOnFoot()&&groundForm.fire(time)){
    beamCityHits=new Set();nextBeamStrike=time;
    soundEvent("heroCharge");
  }
}
function giantThrow(){
  if(!canStrikeOnFoot()||time<throwReady||!groundForm.startThrow(time))return;
  throwReady=time+giantCombat.energyThrow.cooldown;
}
function throwPalm(frame){
  const {palms}=throwProfile,last=palms.length-1;
  const at=clamp(frame,0,last),i=Math.floor(at);
  const palm=mul(blend(palms[i],palms[Math.min(i+1,last)],at-i),tigaConfig.scale*giant.scale);
  palm[1]+=tigaConfig.footOffset;
  return add(giant.p,local(palm,axes(giant.yaw,0)));
}
function heldEnergyOrb(){
  const motion=giant.throwing;
  if(!groundCombat()||!motion||motion.released)return null;
  const frame=(time-motion.at)*throwProfile.fps;
  const power=smooth(2,throwProfile.releaseFrame-1,frame);
  return power>0?{p:throwPalm(frame),power}:null;
}
function releaseEnergyOrb(){
  const motion=giant.throwing;
  if(!groundCombat()||!motion||motion.released||time-motion.at+1e-7<throwProfile.releaseFrame/throwProfile.fps)return;
  motion.released=true;
  const facing=axes(giant.yaw,0),from=throwPalm(throwProfile.releaseFrame);
  const target=unit(sub(titan.rig.focus,from));
  const dir=dot(target,facing.forward)>.69?target:facing.forward;
  energyOrbs.push({p:from,to:from,dir,at:time});
  soundEvent("energyThrow");
}
function energyOrbsTick(dt){
  const {speed,damage}=giantCombat.energyThrow;
  for(let i=energyOrbs.length-1;i>=0;i--){
    const b=energyOrbs[i],age=time-b.at;
    if(age>1.55||!groundCombat()){energyOrbs.splice(i,1);continue;}
    if(age<=0)continue;
    const travel=speed*Math.min(age,dt);
    const end=add(b.p,mul(b.dir,travel)),city=cityActive();
    const surface=city?missileContact(b.p,end,8):null;
    const range=city?travel*(surface?.t??1):surfaceRay(b.p,b.dir,travel);
    const next=surface?.point??add(b.p,mul(b.dir,range));
    const floorHit=next[1]<=surfaceAt(next[0],next[2]);
    const titanHit=rayTitan(b.p,b.dir,range);
    if(titanHit!==null||surface||range<travel||floorHit){
      const impact=titanHit===null?next:add(b.p,mul(b.dir,titanHit));
      if(titanHit!==null)hurtTitan(damage,impact);
      else if(surface?.building)collapseBuilding(surface);
      strikeCity(impact,impact,titanHit===null?57:39,titanHit===null?65:42,null,3);
      cityImpact(impact,0x82d9ff,36000,24);
      spawnBits(impact,30,96,["#fff9dd","#a6ecff","#67aafa"],.76);
      heatRings.push({p:impact,t:time,r:26,hot:false});giantCamera.impact(.40);
      soundEvent("impact");energyOrbs.splice(i,1);continue;
    }
    b.p=next;b.to=add(next,mul(b.dir,-Math.min(41,speed*age)));
  }
}
function showGiantShield(){
  if(time>=giant.guardUntil)giant.guardAt=time;
  giant.guardUntil=time+giantCombat.guard.duration;
}
function giantHit(amount,source,contact=null,toss=false,impulse=null){
  if(giantGuarding()){
    showGiantShield();
    if(time-giant.guardHit>.17){giant.guardHit=time;soundEvent("shield");giantCamera.impact(.29);}
    return true;
  }
  const right=axes(giant.yaw,0).right;
  const side=contact?.head?dot(sub(contact.point,giant.p),right):0;
  const lateral=Math.abs(side)>2?side:dot(sub(source,giant.p),right);
  const kind=toss&&giantSteps?.flyingBack?"flyingBack":contact?.head?(lateral<0?"headLeft":"headRight"):"body";
  if(!groundForm.hurt(amount,time,source,kind,impulse))return false;
  playerHit=time;giantCamera.impact(.75);
  const impact=contact?.point??add(giant.p,[0,73,0]);
  spawnBits(impact,24,79,["#ffc47b","#ee9a70","#ff8465"],.70);
  if(giant.hp===0){
    if(sortieLight)beginGiantRetreat();
    else{
      giantFall=prepareGiantFall();
      titan.attack=null;titan.releasing=null;breathBeam=null;resetButtons();
      soundEvent("timer");
    }
  }else soundEvent("warning");
  return true;
}
function giantMelee(){
  const swing=giant.swing;
  if(!swing||!groundCombat())return;
  const move=strikeOf(swing),age=time-swing.at;
  if(age>=move.recoveryEnd){
    giant.swing=null;
    if(swing.queued){
      if(swing.groundKick)giantGroundKick();
      else giantPunch();
    }
    return;
  }
  const contact=move.contacts[swing.contactIndex];
  if(!contact||age<contact.at)return;
  swing.contactIndex++;
  const b=axes(giant.yaw,0);
  const path=swing.groundKick?
    move.arc.map((_,i)=>groundKickPoint(move,i/(move.arc.length-1),giant.p,b)):
    [23,move.reach].map(z=>add(giant.p,local([0,contact.height,z],b)));
  let near=null,contactPoint=null,d=Infinity,bossOrder=Infinity;
  for(const orb of titan.rig.bodyColliders){
    if(dot(sub(orb.p,giant.p),b.forward)<11)continue;
    for(let i=1;i<path.length;i++){
      const start=path[i-1],segment=sub(path[i],start),offset=sub(orb.p,start);
      const k=clamp(dot(offset,segment)/Math.max(.001,dot(segment,segment)),0,1);
      const dist=Math.hypot(...sub(offset,mul(segment,k)))-orb.r;
      if(dist<d){d=dist;near=orb;contactPoint=start;}
      if(dist<=19)bossOrder=Math.min(bossOrder,i-1+k);
    }
  }
  if(cityActive()){
    for(let i=1;i<path.length;i++){
      const wall=liveBuildingContact(path[i-1],path[i],swing.kick?19:swing.groundKick?12:10);
      if(wall&&i-1+wall.t<=bossOrder&&collapseBuilding(wall)){
        swing.hit=true;
        spawnBits(wall.point,25,64,["#ffca94","#eb9b63","#a89290"],.77);
        hitPause=giantCombat.hitStop.final;
        return;
      }
    }
  }
  if(d>19)return;
  swing.hit=true;
  const spot=add(near.p,mul(unit(sub(contactPoint,near.p)),near.r*.8));
  const offset=sub(giant.p,titan.base);
  const frontal=Math.abs(angle(Math.atan2(offset[0],offset[2])-titan.yaw))<titanGuard.frontAngle;
  if(frontal&&titanGuardPhase(titan.tactics,time)==="active"){
    titan.tactics.guardHitAt=time;
    hurtTitan(contact.damage*titanGuard.damageScale,spot,{guarded:true});
    spawnBits(spot,19,74,["#f4fbff","#96d9ff","#ffd982"],.56);
    giantCamera.impact(.38);
    hitPause=giantCombat.hitStop.intermediate;
    soundEvent("titanBlock");
    return;
  }
  if(frontal)noticeTitanMelee(titan.tactics,time);
  const final=swing.contactIndex===move.contacts.length;
  knockTitan(contact.damage,spot,swing.kick?235:94);
  if(swing.kick)strikeCity(spot,spot,67,35);
  giantCamera.impact(swing.kick?1.08:final?.63:.34);hitPause=final?giantCombat.hitStop.final:giantCombat.hitStop.intermediate;
  soundEvent("meleeHit");
}
function knockTitan(damage,spot,force){
  const t=titan;
  hurtTitan(damage,spot);
  t.flash=time+.12;t.woundPoint=spot.slice();
  if(t.dead>=0)return;
  const attack=t.attack,reaction=titanHitReaction(attack,phaseOf(attack),force);
  t.impactAt=time;t.impactForce=clamp(force/230,.25,1.3)*(reaction.resisted?.35:1);
  if(!reaction.resisted)t.stagger=time+.28+force*.002;
  t.knock=mul(unit([t.base[0]-giant.p[0],0,t.base[2]-giant.p[2]]),force*reaction.knockScale);
  if(reaction.interrupt){
    cancelGroundManeuver(t.tactics.movement,time);
    if(attack?.ground)recordTitanOutcome(t.tactics,attack.spec.kind,time,"interrupted");
    clearTitanAttack();
    t.next=time+.75;
    t.tactics.recoverUntil=Math.max(t.tactics.recoverUntil,t.next);
  }
  spawnBits(spot,force>180?58:37,84+force*.25,["#fffadd","#ffe75c","#ffa834","#fff19a"],.85);
  cityImpact(spot,0xffb478,force>180?42000:21000,force>90?104:0);
  heatRings.push({p:spot,t:time,r:27,hot:false});
}
function addShockwave(p){
  const wave={p,t:time,speed:267,life:.72,cityHits:cityActive()?new Set():null,nextCity:time};
  shockwaves.push(wave);
  titanFootfall(p);
  cityImpact(p,0xb7d2ff,24500,112);
}
function shockwaveTick(){
  for(let i=shockwaves.length-1;i>=0;i--){
    const wave=shockwaves[i],age=time-wave.t;
    if(age>=wave.life){shockwaves.splice(i,1);continue;}
    if(wave.cityHits&&time>=wave.nextCity&&age<(wave.redPulse?wave.life:.66)){
      wave.nextCity=time+(wave.redPulse?.18:.13);
      strikeCity(wave.p,wave.p,Math.min(wave.maxRadius??Infinity,17+wave.speed*age),wave.redPulse?48:Math.max(23,72-age*57),wave.cityHits,5);
    }
  }
}
function finishGiantBeam(spot,wonClash=false){
  giant.beamEnded=true;
  giant.beamFinishAt=time;
  giant.beam=giant.clash=null;
  if(!spot)return;
  const {hit,p}=spot;
  giant.beamFinale={p,t:time,clash:wonClash};
  cityImpact(p,0xbbceff,65000,190);
  strikeCity(p,p,wonClash?140:99,wonClash?98:72);
  spawnBits(p,78,166,["#f7fdff","#92e6ff","#ffd078","#ff9b52"],1.24);
  heatRings.push({p,t:time,r:48,hot:true,big:true});
  if(hit&&titan.dead<0)knockTitan(wonClash?37:8,p,wonClash?290:158);
  giantCamera.impact(wonClash?1.20:.89);
  soundEvent("impact");
}
function giantBeamTick(dt){
  if(giant.beamEnded)return;
  giant.beam=giant.clash=null;
  const age=time-giant.beamStart;
  if(!groundCombat()||age>=BEAM_END){finishGiantBeam(giant.beamImpact);return;}
  if(age<BEAM_WIND)return;
  if(!giant.beamReleased){
    giant.beamReleased=true;
    giantFootfall(false,add(giant.p,local([16,0,9+ZEPERION_STRIDE],axes(giant.yaw,0))));
    giantCamera.impact(.64);soundEvent("giantLaser");
  }
  const from=zeperionOrigin(giant,time);
  const hot=breathBeam,target=hot?titan.rig.mouth:titan.rig.focus;
  const dir=unit(sub(target,from)),city=cityActive(),maxRange=1220;
  const surface=city?missileContact(from,add(from,mul(dir,maxRange)),26):null;
  const range=city?maxRange*(surface?.t??1):surfaceRay(from,dir,maxRange),reach=rayTitan(from,dir,range);
  let end=add(from,mul(dir,reach??range)),clashDistance=0;
  const hotLimit=hot?.combatEnd??hot?.end;
  if(hot&&dot(dir,unit(sub(hotLimit,hot.from)))<-.46){
    const length=Math.hypot(...sub(hot.from,from));
    for(const k of [.52,.41,.63,.32,.71,.22,.80]){
      if(length*k>range)continue;
      const point=add(from,mul(dir,length*k));
      if(distanceToSegment(point,hot.from,hotLimit)<hot.r*1.55+9){clashDistance=length;break;}
    }
  }
  if(clashDistance>0){
    if(giant.pressure>=1){finishGiantBeam({hit:true,p:titan.rig.focus},true);return;}
    giant.pressure=Math.max(0,giant.pressure-dt*.085);
    const along=clashDistance*mix(.5,.96,giant.pressure);
    end=add(from,mul(dir,Math.min(range,along)));
    hot.end=end;hot.blocked=true;giant.clash=end;
    giant.beamImpact={hit:false,p:end};
    giantCamera.impact(.36+giant.pressure*.22);
  }else{
    const hit=reach!==null;
    if(hit)hurtTitan(dt*38.88/(BEAM_END-BEAM_WIND),end);
    else if(surface?.building)collapseBuilding(surface);
    giant.beamImpact=hit||range<1217?{hit,p:end}:null;
  }
  const focus=.7+.30*smooth(BEAM_WIND,BEAM_WIND+.085,age)-.49*smooth(BEAM_END-.18,BEAM_END,age);
  giant.beam={from,end,r:(13.5+Math.sin(time*83)*1.40)*focus,spiral:true,zeperion:true,
    opacity:1-.48*smooth(BEAM_END-.09,BEAM_END,age)};
  if(cityActive()&&time>=nextBeamStrike){
    nextBeamStrike=time+.105;
    strikeCity(from,end,15,85,beamCityHits,3);
  }
  if((clashDistance>0||reach!==null||range<1217)&&time>=giant.beamSparks){
    giant.beamSparks=time+.055;
    const counter=clashDistance>0;
    spawnBits(end,counter?23:14,counter?147:105,counter?["#fffbe6","#eeb8ff","#92fbff","#ffae78"]:["#efffff","#84e9fb","#6c9fe8"],.60);
    heatRings.push({p:end,t:time,r:counter?28:10,hot:counter});
  }
}
function startTitanAttack(spec,side,onFoot){
  const t=titan;
  if(spec.kind==="redPulse"&&(!onFoot||!spendRedPulse(t.rage)))return;
  const goal=onFoot?add(add(giant.p,[0,69,0]),mul(giant.vel,spec.wind*.34)):
    add(flight.p,mul(jetAxes().forward,flight.speed*spec.wind*.88));
  t.attack={spec,start:time,dir:unit(sub(goal,t.rig.mouth)),side,contact:null,hit:false,ground:onFoot};
  if(spec.kind==="breath"){
    t.attack.breathAim=t.attack.dir;
    t.attack.sweepSide=nextBreathSide();
  }
  if(spec.kind==="tail"&&onFoot)Object.assign(t.attack,{turnFrom:t.yaw,stepMarks:0});
  if(onFoot)beginTitanAttack(t.tactics,spec.kind,time);
  if(spec.kind==="dorsal")t.dorsalReady=onFoot?t.tactics.ready.dorsal:time+dorsalCooldown;
  soundEvent(spec.kind==="redPulse"?"dorsalCharge":spec.kind==="breath"?"charge":spec.kind==="dorsal"?"dorsalCharge":spec.kind==="rush"?"rushBrace":"windup");
  if(spec.kind==="redPulse"){t.attack.roarAt=time;soundEvent("roar");giantCamera.impact(.55);}
}
function giantBreathTarget(){
  return add(giant.p,[0,69,0]);
}
function airBreathGoal(phase){
  const lead=phase<-BREATH_LOCK?Math.min(1.8,-phase+.26):AIR_BREATH_TRACK.lead;
  return add(flight.p,mul(jetAxes().forward,flight.speed*lead));
}
function aimAttack(dt,dist,height){
  const t=titan,onFoot=giant.phase==="giant";
  if(onFoot&&!t.attack){
    if(titanGuardPhase(t.tactics,time))return;
    const swing=giant.swing,next=swing?strikeOf(swing).contacts[swing.contactIndex]:null;
    if(next&&time>=t.impactAt+.24){
      const offset=sub(giant.p,t.base);
      const bearing=angle(Math.atan2(offset[0],offset[2])-t.yaw);
      if(tryTitanGuard(t.tactics,{time,dist,bearing,contactIn:swing.at+next.at-time})){
        soundEvent("titanBrace");
        return;
      }
    }
  }
  if(!t.attack&&time>=t.next&&dist<TITAN_BREATH_RANGE&&onFoot&&time>=t.stagger&&!movementPausesAttack(t.tactics.movement,time)){
    const offset=sub(giant.p,t.base);
    const basis=axes(t.yaw,0);
    const choice=chooseTitanAttack(t.tactics,{
      time,dist,height,bearing:angle(Math.atan2(offset[0],offset[2])-t.yaw),
      lateral:dot(offset,basis.right),
      canDorsal:time>=t.dorsalReady,
      canPulse:canRedPulse(t.rage,dist,height),
      clearRush:()=>{
        const bearing=Math.atan2(offset[0],offset[2]),heading=axes(bearing,0).forward;
        const lead=add(t.base,mul(heading,Math.min(75,dist*.44)));
        return giantObstacles(lead[0],lead[2],16)<=t.base[1]+12;
      },
      clearBreath:()=>{
        if(t.rig.mouth[1]<2)return false;
        const line=sub(giantBreathTarget(),t.rig.mouth),length=Math.hypot(...line);
        return surfaceRay(t.rig.mouth,unit(line),length,true)>=length-.1;
      }
    });
    if(choice)startTitanAttack(groundAttacks[choice.kind],choice.side,true);
    else t.next=time+.14;
  }else if(!t.attack&&time>=t.next&&dist<TITAN_BREATH_RANGE&&!onFoot&&mission.airProvoked){
    const close=dist<505&&height<240;
    if(mission.retaliationPending&&height<=breathAttack.ceiling&&t.rig.mouth[1]>=2){
      startTitanAttack(breathAttack,1,false);
      mission.retaliationPending=false;
    }else if(!close&&time>=t.dorsalReady&&dist<1350&&height<dorsalAttack.ceiling){
      startTitanAttack(dorsalAttack,1,false);
    }else if(close&&height<=airTailAttack.ceiling&&flight.clearance<=192){
      startTitanAttack(airTailAttack,-1,false);
    }else if(height<=breathAttack.ceiling&&t.rig.mouth[1]>=2)startTitanAttack(breathAttack,1,false);
  }
  const a=t.attack;
  if(!a)return;
  const phase=phaseOf(a);
  if(a.spec.kind==="rush"&&phase>=-rushLock)a.rushYaw??=t.yaw;
  const cue=titanCue(a.spec.kind,phase,a.ground);
  if(cue&&!a.cuePlayed&&groundCombat()){
    a.cuePlayed=true;soundEvent("titanLock");
  }
  if(a.spec.kind==="breath"&&!a.roared&&phase<0&&phase>-.98){
    a.roared=true;a.roarAt=time;giantCamera.impact(.26);soundEvent("roar");
  }
  const shotFinished=a.breathEndsAt===undefined?
    phase>=(a.spec.kind==="rush"?rushEnd(a):a.spec.strike):time>=a.breathEndsAt;
  if(shotFinished){
    const duration=a.ground?finishTitanAttack(t.tactics,a.spec.kind,time,a.hit,a.blocked):a.spec.kind==="dorsal"?.62:null;
    t.releasing={attack:a,at:time,duration};
    t.attack=null;
    t.next=time+(a.ground?duration??(dist<505?2:3.7):AIR_COUNTER_INTERVAL);
    return;
  }
  if(a.breathAim){
    if(a.ground){
      a.breathAim=a.dir=trackGroundBreath(a.breathAim,unit(sub(giantBreathTarget(),t.rig.mouth)),phase,dt,BREATH_LOCK);
      return;
    }
    if(phase<-BREATH_LOCK){
      const goal=airBreathGoal(phase);
      const desired=unit(sub(goal,t.rig.mouth));
      a.breathAim=unit(blend(a.breathAim,desired,1-Math.exp(-dt*3.8)));
    }else if(phase>=0){
      const {yawRate,pitchRate,response:tracking}=AIR_BREATH_TRACK;
      const goal=airBreathGoal(phase);
      const desired=unit(sub(goal,t.rig.mouth));
      const from=airBreathAngles(a.breathAim,t.yaw),to=airBreathAngles(desired,t.yaw);
      a.breathAim=axes(approachAngle(from.yaw,to.yaw,tracking,yawRate,dt),
        approachAngle(from.pitch,to.pitch,tracking,pitchRate,dt)).forward;
    }
    const [x,y,z]=a.breathAim;
    const offset=breathSweepOffset(phase,a.sweepSide,AIR_BREATH_TRACK.sweep)*smooth(-.72,-BREATH_LOCK,phase);
    const aim=airBreathAngles(axes(Math.atan2(x,z)+offset,Math.asin(clamp(y,-1,1))).forward,t.yaw);
    a.dir=axes(aim.yaw,aim.pitch).forward;
  }
}
function attackTick(dt){
  const t=titan,a=t.attack,phase=phaseOf(a);
  breathBeam=null;
  if(!a)return;
  if(a.spec.kind==="dorsal"){dorsalVolleyTick(a,phase);return;}
  if(a.spec.kind==="rush"){rushStrike(a,phase);return;}
  if(isCloseAttack(a.spec.kind)){closeStrike(a,phase,dt);return;}
  if(a.spec.kind==="redPulse"){redPulseStrike(a,phase,dt);return;}
  const previousTail=a.tailPoints;
  if(a.spec.kind==="tail"&&a.ground)a.tailPoints=t.rig.tail;
  if(phase<0)return;
  if(!a.fired){
    a.fired=true;
    soundEvent(a.spec.kind==="breath"?(a.ground?"groundBreath":"breath"):"sweep");
  }
  const damage=TITAN_DAMAGE[a.spec.kind];
  if(a.spec.kind==="breath"){
    const from=t.rig.mouth,aim=a.ground?sub(giantBreathTarget(),from):null;
    const dir=aim?a.breathAim:a.breathAim?t.rig.mouthForward:a.dir;
    const limit=aim?Math.min(TITAN_BREATH_RANGE,Math.hypot(...aim)):TITAN_BREATH_RANGE;
    const length=surfaceRay(from,dir,limit,true),worldHit=length<limit-.01;
    if(aim)t.rig.mouthForward=a.dir=dir;
    const end=add(from,mul(dir,length)),r=10+smooth(0,.24,phase)*8.2;
    const pulse=r*(.86+.14*Math.sin(time*53));
    const city=cityActive();
    breathBeam=city&&!aim?{...cityAtomicLine(from,dir,pulse),combatEnd:end}:
      {from,end,r:pulse,hot:true,piercing:city,contact:worldHit?end:null};
    if(giant.phase==="giant"){
      giantBeamTick(dt);
      if(!breathBeam)return;
      if(giant.clash)breathBeam.contact=null;
      const guarding=giantGuarding();
      if(!guarding)a.blocked=false;
      if(t.attack===a&&!giant.clash&&(!aim||!worldHit)&&!(guarding?a.blocked:a.hit)){
        const contact=giantStrikeContact(from,end,[27,64,100],r*1.47+9);
        if(contact){
          if(giantHit(damage.giant,from,contact,!guarding)){
            if(guarding)a.blocked=true;else a.hit=true;
            if(a.ground)a.breathEndsAt??=Math.min(a.start+a.spec.wind+a.spec.strike,time+GROUND_BREATH_HOLD[guarding?"guard":"hit"]);
          }
        }
      }
      if(a.ground&&a.hit&&a.breathEndsAt&&!worldHit&&!giant.clash&&time>(a.nextBit??0)){
        a.nextBit=time+.095;
        spawnBits(end,7,83,["#ffe5c1","#ffc087","#f87a68"],.49);
      }
      if(t.attack===a&&a.blocked&&guarding){
        const b=axes(giant.yaw,0),center=add(giant.p,local([0,67,42],b));
        const normal=dot(dir,b.forward);
        if(normal<-.12){
          const distance=dot(sub(center,from),b.forward)/normal;
          const p=add(from,mul(dir,distance)),offset=sub(p,center);
          if(distance>0&&distance<length&&Math.hypot(offset[1],dot(offset,b.right))<58){
            breathBeam.end=p;breathBeam.contact=null;breathBeam.blocked=true;
            if(!aim&&breathBeam.piercing)burnCityAlongBeam(a,breathBeam);
            showGiantShield();
            if(time>(a.nextBit||0)){a.nextBit=time+.09;spawnBits(p,15,95,["#f4fbff","#71ddff","#ffc293"],.62);}
            return;
          }
        }
      }
    }
    if(!aim&&breathBeam?.piercing)burnCityAlongBeam(a,breathBeam);
    else if(!giant.clash&&worldHit&&time>(a.nextBit||0)){
      a.nextBit=time+.11;
      spawnBits(end,8,87,["#fff3c6","#ffb560","#f48163","#b84762"],.64);
      if(!a.burned||time-a.burned>.56){
        a.burned=time;battleScorch(end,30);cityImpact(end,0xff7049,35000,80);
        heatRings.push({p:end,t:time,r:19,hot:true,beamDirection:dir.slice()});
        if(breathBeam)strikeCity(end,end,57,49);
      }
    }
    if(!a.ground&&breathBeam)hitAircraftWithBeam(a,breathBeam,r*1.55);
  }else{
    if(a.ground){
      if(!tailContact(phase))return;
      if(!a.wave&&phase>.31){
        a.wave=true;
        titanFootfall(t.rig.tail.at(-2));giantCamera.impact(.34);
      }
    }
    const points=t.rig.tail.slice(1);
    if(cityActive()&&time>=(a.nextCity??0)){
      a.nextCity=time+.09;
      a.cityHits??=new Set();
      for(let i=1;i<points.length;i++){
        strikeCity(points[i-1],points[i],34,76,a.cityHits,2);
      }
    }
    for(let i=1;i<points.length;i++){
      if(a.hit)break;
      const radius=26;
      if(giant.phase==="giant"){
        const heights=[22,57,92];
        const contact=giantStrikeContact(points[i-1],points[i],heights,radius+13)??
          (previousTail?giantStrikeContact(previousTail[i+1],points[i],heights,radius+13):null);
        if(contact){
          let impulse=null;
          if(a.ground&&previousTail){
            const link=sub(points[i],points[i-1]);
            const at=clamp(dot(sub(contact.point,points[i-1]),link)/Math.max(1,dot(link,link)),0,1);
            const before=blend(previousTail[i],previousTail[i+1],at);
            const after=blend(points[i-1],points[i],at);
            const velocity=sub(after,before);velocity[1]=0;
            const outward=unit([giant.p[0]-t.base[0],0,giant.p[2]-t.base[2]]);
            const swing=unit(velocity);
            const tangent=dot(swing,outward)<-.2?outward:swing;
            const pace=Math.hypot(...velocity)/dt;
            const momentum=pace/(pace+285);
            impulse={direction:unit(blend(outward,tangent,.43)),
              strength:.82+.78*momentum*mix(.74,1,i/(points.length-1))};
          }
          a.hit=giantHit(damage.giant,contact.point,contact,Boolean(impulse),impulse);
          if(a.hit&&!giantGuarding()){
            soundEvent("tailImpact");
            giantCamera.impact(impulse?.strength??.86);
            hitPause=.06;
          }
        }
      }else if(distanceToSegment(flight.p,points[i-1],points[i])<radius){
        a.hit=struck(damage.flight);
      }
    }
    if(time>(a.nextBit||0)){
      a.nextBit=time+.085;
      const tip=points.at(-1),y=Math.max(0,ground(tip[0],tip[2]));
      if(tip[1]-y<54)spawnBits([tip[0],y+1,tip[2]],8,46,["#dfb38d","#c7cfb3","#e0d1ad"],.88);
    }
  }
}
// One-shot red pulse. Its expanding ring and damage share a fixed origin.
function redPulseStrike(a,phase,dt){
  const t=titan;
  if(phase<0||!groundCombat()||!a.ground)return;
  if(!a.pulseOrigin){
    const [x,,z]=t.base;
    a.pulseOrigin=[x,ground(x,z),z];
    a.pulseAt=time;t.rage.pulseFired=true;
    const p=a.pulseOrigin;
    shockwaves.push({p,t:time,speed:redPulse.speed,life:redPulse.life,maxRadius:redPulse.range,
      color:"#ff542a",redPulse:true,cityHits:cityActive()?new Set():null,nextCity:time});
    cityImpact(p,0xff5522,65000,300);
    heatRings.push({p,t:time,r:75,hot:true,big:true});
    spawnBits(add(p,[0,40,0]),100,150,["#fff0aa","#ffad56","#ff5431","#b52924"],1.25);
    giantCamera.impact(1.02);soundEvent("impact");
  }
  if(a.pulseResolved)return;
  const origin=a.pulseOrigin,age=time-a.pulseAt;
  const dist=Math.hypot(giant.p[0]-origin[0],giant.p[2]-origin[2]);
  const height=giant.p[1]-giantFloor(giantGround(giant.p[0],giant.p[2]));
  if(!redPulseContact(dist,height,age,dt))return;
  const from=add(origin,[0,34,0]),target=add(giant.p,[0,40,0]);
  if(cityActive()&&liveBuildingContact(from,target,3))return;
  const guarded=giantGuarding();
  if(!giantHit(redPulse.damage,origin,{point:target,head:false},false,{strength:1.65}))return;
  a.pulseResolved=true;
  if(guarded)a.blocked=true;else a.hit=true;
}
// Close combat uses the actual animated claw/mouth/tail positions for all rigs.
function closeStrike(a,phase,dt){
  const t=titan,kind=a.spec.kind,rig=t.rig;
  const snapshot={claws:rig.clawPoints,mouth:rig.mouth,tail:rig.tail};
  const previous=a.closePrevious??snapshot;
  a.closePrevious=snapshot;
  a.closeUsed??=new Set();
  if(phase<0||!groundCombat())return;
  if(kind==="stomp"&&phase>=stompWave.at&&!a.stompOrigin){
    const foot=t.feet[a.side<0?0:1].p;
    a.stompOrigin=[foot[0],ground(foot[0],foot[2]),foot[2]];
    a.stompAt=time;
    addShockwave(a.stompOrigin);
    pavementImpact(a.stompOrigin,36,.9,t.yaw);
    giantCamera.impact(.65);soundEvent("stomp");
  }
  const index=closeWindow(a.spec,phase,a.closeUsed);
  if(index<0)return;
  const {damage}=a.spec.contacts[index];
  const front=kind==="claw"||kind==="bite";
  if(front&&!frontContactAllowed(kind,t.base,t.yaw,giant.p))return;
  const segments=[];
  if(kind==="claw"){
    const arm=(index===0?a.side:-a.side)<0?0:1;
    const now=snapshot.claws?.[arm],old=previous.claws?.[arm];
    if(now){
      segments.push([now.from,now.to,29],frontWeaponSegment(kind,t.base,t.yaw,now.to));
      if(old)segments.push([old.to,now.to,29]);
    }
  }else if(kind==="bite"){
    segments.push([rig.cores[3].p,rig.mouth,30],[previous.mouth,rig.mouth,30],frontWeaponSegment(kind,t.base,t.yaw,rig.mouth));
  }else if(kind==="shortTail"){
    for(let i=1;i<rig.tail.length;i++){
      segments.push([rig.tail[i-1],rig.tail[i],26],[previous.tail[i],rig.tail[i],26]);
    }
  }
  let contact=null;
  if(kind==="stomp"&&a.stompOrigin){
    const [x,y,z]=a.stompOrigin,dist=Math.hypot(giant.p[0]-x,giant.p[2]-z);
    const clearance=giant.p[1]-giantFloor(giantGround(giant.p[0],giant.p[2]));
    if(stompContact(dist,clearance,time-a.stompAt,dt)){
      contact={point:add(giant.p,[0,4,0]),head:false};
    }
  }else for(const [from,to,radius] of segments){
    const hit=giantStrikeContact(from,to,front?[36,70,104,124]:[24,60,96],radius);
    if(!hit)continue;
    // Check the full line to the hero, not merely the part of the weapon
    // segment that lies closest to its hurtbox.
    const target=add(giant.p,[0,hit.head?104:70,0]);
    if(cityActive()&&liveBuildingContact(from,target,3))continue;
    if(!contact||hit.distance<contact.distance)contact=hit;
  }
  if(!contact)return;
  const guarded=giantGuarding();
  // A light first swipe should not push the hero out of the second swipe.
  const impulse=kind==="claw"?{strength:index===0?.12:.65}:null;
  if(!giantHit(damage,t.base,contact,false,impulse))return;
  a.closeUsed.add(index);
  if(guarded)a.blocked=true;else a.hit=true;
  if(t.attack!==a)return;
  if(!guarded){
    giantCamera.impact(kind==="bite"?.65:.35);
    soundEvent(kind==="shortTail"?"tailImpact":"meleeHit");
    hitPause=.035;
  }
}
function rushStrike(attack,phase){
  const t=titan,chest=t.rig.cores[1],yaw=attack.rushYaw??t.yaw;
  const forward=axes(yaw,0).forward;
  const shoulder=add(blend(chest.p,t.rig.cores[2].p,.30),mul(forward,chest.r*.95));
  const from=attack.rushPoint??shoulder;
  attack.rushPoint=shoulder;
  if(phase<0)return;
  if(!attack.fired){
    attack.fired=true;
    titanFootfall(t.feet[1-t.swingFoot].p);
    giantCamera.impact(.38);
    soundEvent("rushDrive");
  }
  const follow=rushMotion(phase,attack.rushHitPhase,attack.rushStopped).follow;
  if(!attack.rushStopped&&(rushContact(phase)||follow>0)){
    if(time>=(attack.nextCity??0)){
      attack.nextCity=time+.11;
      attack.cityHits??=new Set();
      strikeCity(from,add(shoulder,mul(forward,21)),35,89,attack.cityHits,3);
    }
    const contact=!attack.hit&&rushContact(phase)&&giantStrikeContact(from,shoulder,[36,70,104],chest.r+23);
    const guarded=contact&&giantGuarding();
    if(contact&&giantHit(TITAN_DAMAGE.rush.giant,from,{...contact,head:false},false,{direction:forward,strength:0})){
      attack.hit=true;attack.rushStopped=guarded;
      attack.rushHitPhase=phase;
      if(guarded)t.speed=Math.min(t.speed,45);
      titanFootfall(t.feet[t.swingFoot].p);
      if(!guarded){
        if(giant.phase==="giant"){
          attack.rushCarry=true;
          giant.reaction.until=Math.max(giant.reaction.until,time+rushCarryTime+.06);
        }
        giantCamera.impact(.86);
        soundEvent("rushImpact");
      }
    }
  }
  if(attack.rushCarry&&phase>=attack.rushHitPhase+rushCarryTime){
    attack.rushCarry=false;
    if(giant.phase==="giant"){
      groundForm.launchBack(time,forward,1.64);
      spawnBits(add(giant.p,[0,71,0]),28,122,["#ffe1ab","#f9a46c","#ff894d"],.66);
      titanFootfall(t.feet[t.swingFoot].p);
      giantCamera.impact(1.12);soundEvent("rushImpact");
    }
  }
  if(phase>rushBrakeAt(attack)&&!attack.braked){
    attack.braked=true;
    const planted=t.feet[1-t.swingFoot].p;
    titanFootfall(planted);
    pavementImpact(planted,36,.72,yaw);
  }
}
function arrive(motion){
  const t=titan;
  const warningRange=arrivalRange+Math.max(0,flight.speed-172)*1.16;
  if(mission.phase==="transit"&&targetDistance()<=warningRange){
    advancePhase("arrival");
    t.introDepth=submergedDepth;t.introGlow=.22;
    mission.splashAt=time;
    giantCamera.impact(.47);
    soundEvent("contact");
  }
  if(mission.phase!=="arrival")return;
  const age=missionAge(), previousDepth=t.introDepth;
  t.introDepth=submergedDepth*(1-smooth(0,1.42,age));
  t.introGlow=.33+.67*smooth(.17,1.10,age);
  const previous=t.rig.bodyColliders;
  poseTitan();
  if(nearTitan(flight.p,250)){
    const sink=(orbs,d)=>orbs.map(({p,r})=>({p:[p[0],p[1]-d,p[2]],r}));
    collideTitan(motion,sink(previous,previousDepth),sink(t.rig.bodyColliders,t.introDepth));
  }
  if(time>=mission.splashAt&&age<1.30){
    mission.splashAt=time+.15;
    const offset=age*22,p=[t.base[0]+Math.sin(age*13)*offset,.9,t.base[2]+Math.cos(age*13)*offset];
    putTitanWake(p,true);
    spawnBits(p,14,53+age*29,["#eff8e7","#c6e4e0","#a4cbcd"],1.05);
  }
  if(age>=arrivalLength){
    t.introDepth=t.introGlow=0;
    t.started=time;t.next=time+1.12;
    advancePhase("combat");
    giantCamera.impact(.31);
    poseTitan();
  }
}
function openCityEngagement(){
  titan.started=time;
  advancePhase("combat");
  poseTitan();
}
function chooseCityRaid(){
  const t=titan,from=t.rig.mouth;
  const [x,,z]=t.base;
  const candidates=[];
  const targets=raidPlan?raidBuildings:CITY_TARGETS;
  for(const building of targets){
    if(!cityBreathTargetAvailable(building))continue;
    const dx=building.x-x,dz=TOKYO.z+building.z-z,range=Math.hypot(dx,dz);
    if(range<150||range>(raidPlan?1270:980))continue;
    const headingError=Math.abs(angle(Math.atan2(dx,dz)-t.yaw));
    if(headingError>1.23)continue;
    const district=raidPlan?.buildings.includes(building)?130:0;
    const integrity=cityDamage.buildings.get(building.id)?.integrity??100;
    candidates.push({building,weight:Math.abs(range-420)+headingError*125-district-(raidPlan?integrity*.58:0)});
  }
  candidates.sort((a,b)=>a.weight-b.weight);
  const waitingForSweep=mission.streetSweep?.stage==="pending";
  for(const {building} of candidates.slice(0,20)){
    const spot=breathTargetPoint(building,.74);
    const bearing=Math.atan2(spot[0]-from[0],spot[2]-from[2]);
    if(waitingForSweep&&[streetSweep.east,streetSweep.west].some(tower=>{
      const dx=tower.x-from[0],dz=TOKYO.z+tower.z-from[2];
      const margin=Math.atan2(Math.hypot(tower.w,tower.d)*.5+63,Math.hypot(dx,dz));
      return Math.abs(angle(Math.atan2(dx,dz)-bearing))<RAID_BREATH_ARC+margin;
    }))continue;
    const dir=axes(bearing,breathPitch(from,spot)).forward;
    const end=add(from,mul(dir,cityBreathReach(from,dir)));
    const contacts=tokyoBuildingHits(from,end,8,cityDamage.buildings,time);
    if(contacts.some(hit=>cityBreathTargetAvailable(hit.building)))return building;
  }
  return null;
}
function cityBreathTargetAvailable(building){
  return !atomicFalls.has(building.id)&&cityDamage.buildings.get(building.id)?.status!=="collapsed";
}
function advanceCityRaidMarch(dt,speed){
  let [x,z]=cityRaidRoute[mission.raidWaypoint];
  if(Math.hypot(x-titan.base[0],z-titan.base[2])<35){
    mission.raidWaypoint=(mission.raidWaypoint+1)%cityRaidRoute.length;
    [x,z]=cityRaidRoute[mission.raidWaypoint];
  }
  const target=[x,ground(x,z),z],delta=sub(target,titan.base);
  advanceTitan(dt,delta,Math.hypot(delta[0],delta[2]),target,speed);
}
function advanceRaidDistrict(dt,speed){
  const t=titan,buildings=cityDamage.buildings;
  if(raidPlan){
    const next=raidPlan.route[0];
    if(next&&Math.hypot(next[0]-t.base[0],next[1]-t.base[2])<29)raidPlan.route.shift();
  }
  if(time>=raidScoutAt){
    raidScoutAt=time+1.15;
    const stuck=raidPlan&&time-raidPlan.progressAt>3.2;
    if(!raidPlan?.route.length||stuck||!raidDistrictViable(raidPlan,cityBreathTargetAvailable,buildings)){
      const next=planCityRaid(t.base,t.yaw,cityBreathTargetAvailable,buildings,raidPlan?.key);
      raidPlan=next?{...next,progressAt:time,progress:[t.base[0],t.base[2]]}:null;
    }
  }
  const next=raidPlan?.route[0];
  if(!next){advanceCityRaidMarch(dt,speed);return;}
  const delta=[next[0]-t.base[0],0,next[1]-t.base[2]],dist=Math.hypot(delta[0],delta[2]);
  advanceTitan(dt,delta,dist,add(t.base,delta),speed,true);
  const [x,z]=raidPlan.progress;
  if(Math.hypot(x-t.base[0],z-t.base[2])>=18){
    raidPlan.progress=[t.base[0],t.base[2]];
    raidPlan.progressAt=time;
  }
}
function nextBreathSide(){
  titan.breathSide=-(titan.breathSide||-1);
  return titan.breathSide;
}
function startCityRaidAttack(building,distance,underway=false){
  const t=titan,from=t.rig.mouth,spec=breathAttack;
  const spot=breathTargetPoint(building,.74);
  const start=underway?time-spec.wind:time;
  const sweepSide=nextBreathSide(),yaw=Math.atan2(spot[0]-from[0],spot[2]-from[2]);
  const dir=axes(yaw+breathSweepOffset(0,sweepSide,RAID_BREATH_ARC),breathPitch(from,spot)).forward;
  t.attack={spec,start,dir,side:1,raid:building,spot,sweepSide,roared:underway};
  if(distance<1560&&!underway)soundEvent("charge");
}
function igniteAlongBeam(contact,sweep){
  const {building,point,t:depth}=contact;
  if(atomicFalls.has(building.id)||cityDamage.buildings.get(building.id)?.status==="collapsed")return;
  const featured=Boolean(sweep&&(building===streetSweep.east||building===streetSweep.west));
  sweep?.hit.add(building.id);
  const integrity=cityDamage.buildings.get(building.id)?.integrity??100;
  cityDamage.igniteAtomic(building,point,Math.max(0,Math.min(integrity-1,featured?86:79)),time,featured||depth<.39);
  const east=building.x>=titan.base[0];
  const delay=featured?(east?.97:.72):.31+depth*.64+(building.id%5)*.065;
  atomicFalls.set(building.id,{building,point,at:time+delay,side:east?1:-1,featured});
  if(featured){
    cityFlash(point,0xff975c,94000);
    spawnBits(point,27,68,["#fff0b6","#ffae74","#d98f7c"],.95);
  }
}
function scheduleAtomicChain(contacts,attack,sweep){
  if(!contacts.size)return;
  const queue=[...contacts.values()].sort((a,b)=>a.travel-b.travel);
  for(const {building,point,travel} of queue){
    if(!cityBreathTargetAvailable(building))continue;
    const featured=Boolean(sweep&&(building===streetSweep.east||building===streetSweep.west));
    const explodeAt=Math.max(time+.045+travel*.00014,attack.nextAtomicBlast??0);
    // Compress the spacing when a dense avenue lands in one sweep without
    // reversing the order or dropping any contacts.
    attack.nextAtomicBlast=explodeAt+mix(.083,.023,smooth(.36,1.36,explodeAt-time));
    const side=building.x>=titan.base[0]?1:-1;
    const delay=featured?.47:building.kind==="span"?.29:.34;
    atomicFalls.set(building.id,{building,point,explodeAt,at:explodeAt+delay,side,featured});
    sweep?.hit.add(building.id);
  }
}
function showAtomicExplosion(fall){
  const {building,point}=fall;
  const integrity=cityDamage.buildings.get(building.id)?.integrity??100;
  cityDamage.hitBuilding(building,point,Math.min(23,Math.max(0,integrity-1)),time,false);
  const size=clamp(Math.min(building.w,building.d)*.58+building.h*.05,13,55);
  atomicBursts.push({p:point,t:time,size,seed:building.id});
  if(atomicBursts.length>36)atomicBursts.shift();
  cityFlash(point,0xff9247,65000+size*2050,.47);
  spawnBits(point,size>29?19:12,70+size*2.3,["#fff6c6","#ffc374","#ff7532","#d77958"],1.22);
  const observer=giant.phase==="flight"?flight.p:giant.p;
  const distance=Math.hypot(...sub(observer,point));
  if(distance<1050)giantCamera.impact(mix(.46,.15,smooth(160,1050,distance)));
  if(distance<1860&&time>=nextAtomicSound){
    nextAtomicSound=time+.16;
    soundEvent("vehicleBlast");
  }
}
function atomicCollapseTick(){
  const sweep=mission.streetSweep;
  if((sweep?.stage==="charging"||sweep?.stage==="firing")&&!titan.attack?.streetSweep)sweep.stage="interrupted";
  while(atomicBursts.length&&time-atomicBursts[0].t>1.55)atomicBursts.shift();
  for(const [id,fall] of atomicFalls){
    if(fall.explodeAt!==undefined&&!fall.burst&&time>=fall.explodeAt){
      fall.burst=true;
      if(cityDamage.buildings.get(id)?.status!=="collapsed")showAtomicExplosion(fall);
    }
    if(time<fall.at)continue;
    atomicFalls.delete(id);
    const {building,point}=fall;
    if(!cityDamage.igniteAtomic(building,point,100,time,true,fall.featured?fall.side:0))continue;
    if(building.kind==="span")collapseTrafficOnSpan(building);
    if(fall.building.raid!==undefined)raidSites.set(fall.building.raid,time);
    if(!fall.featured)continue;
    const base=[fall.building.x,TOKYO.grade+1.6,TOKYO.z+fall.building.z];
    sweep.dust.push({p:base,t:time,side:-fall.side});
    cityFlash(fall.point,0xffa576,74000);
    spawnBits(fall.point,22,76,["#ffcc95","#df8e68","#b6a9af"],1.18);
    if(giant.phase==="flight"&&targetDistance()<1350){giantCamera.impact(.27);soundEvent("impact");}
  }
}
function cityBreathReach(from,dir,range=streetSweep.range){
  if(dir[1]>=0)return range;
  const land=clamp((from[1]-TOKYO.grade)/-dir[1],0,range);
  if(land===range)return range;
  const probe=add(from,mul(dir,land));
  if(ground(probe[0],probe[2])>=TOKYO.grade)return land;
  const water=clamp(from[1]/-dir[1],0,range);
  const edge=add(from,mul(dir,water));
  if(ground(edge[0],edge[2])<TOKYO.grade)return water;
  // A descending ray can cross the seawall between the land and water planes.
  let lo=land,hi=water;
  for(let i=0;i<7;i++){
    const mid=(lo+hi)*.5,p=add(from,mul(dir,mid));
    if(p[1]>Math.max(0,ground(p[0],p[2])))lo=mid;
    else hi=mid;
  }
  return hi;
}
function dorsalVolleyTick(a,phase){
  const t=titan,sockets=t.rig.finTips;
  if(!sockets||phase<0||phase>=a.spec.strike)return;
  const orientation=axes(t.yaw,0);
  a.cityHits??=new Set();
  a.dorsalImpacts??=dorsalFan.map(()=>0);
  const scan=cityActive()&&a.cityHits.size<42&&time>=(a.nextDorsalImpact??0);
  if(scan)a.nextDorsalImpact=time+.115;
  if(!a.fired){
    a.fired=true;
    const observer=a.ground?giant.p:flight.p,distance=Math.hypot(observer[0]-t.base[0],observer[2]-t.base[2]);
    if(distance<2400){
      giantCamera.impact(a.raid?.29:.55);
      soundEvent("dorsalFire");
    }
  }
  for(const [i,{delay,direction:localDirection}] of dorsalFan.entries()){
    if(phase<delay)continue;
    const from=dorsalOrigin(t.rig,i);
    const age=phase-delay,progress=dorsalShotProgress(phase,delay);
    const direction=local(localDirection,orientation);
    const limit=cityActive()?cityBreathReach(from,direction,a.spec.range):surfaceRay(from,direction,a.spec.range);
    const length=Math.min(limit,dorsalFrontDistance(age)),end=add(from,mul(direction,length));
    const r=4.4+(i%3)*.50;
    const ray={from,end,r,index:i,active:true,piercing:true,age,
      advancing:1-smooth(.82,1,length/Math.max(1,limit)),
      opacity:(.46+.51*smooth(0,.17,age))*(1-.82*smooth(.78,1,progress))};
    dorsalRays.push(ray);
    if(a.ground){
      const guarding=giantGuarding();
      const hit=(guarding||!a.hit)&&giantStrikeContact(from,end,[24,60,96],r+15);
      if(hit){
        if(guarding){
          ray.end=hit.point;
          if(!a.blocked){giantHit(TITAN_DAMAGE.dorsal.giant,from,hit);a.blocked=true;}
          else showGiantShield();
        }else a.hit=giantHit(TITAN_DAMAGE.dorsal.giant,from,hit);
        if(t.attack!==a)return;
      }
    }else if(hitAircraftWithBeam(a,ray,r+9))return;
    if(!scan||a.cityHits.size>=42||a.dorsalImpacts[i]>=2)continue;
    const contacts=tokyoBuildingHits(from,ray.end,r*.79,cityDamage.buildings,time);
    for(const contact of contacts){
      const b=contact.building;
      if(a.cityHits.size>=42||a.dorsalImpacts[i]>=2)break;
      if(dot(sub(contact.point,from),direction)>length+1e-5)continue;
      if(a.cityHits.has(b.id)||!cityBreathTargetAvailable(b))continue;
      a.cityHits.add(b.id);a.dorsalImpacts[i]++;
      igniteAlongBeam(contact,null);
      if(!ray.contact){
        ray.contact=contact.point;
        cityFlash(contact.point,0xdb73ff,44000);
        spawnBits(contact.point,9,95,["#fff0ff","#da9fff","#ffbe8e"],.64);
      }
    }
  }
}
function cityAtomicLine(from,dir,radius){
  const range=cityBreathReach(from,dir),end=add(from,mul(dir,range));
  return {from,end,r:radius,hot:true,piercing:true,groundContact:range<streetSweep.range?end:null};
}
function burnCityAlongBeam(attack,beam,sweep=null){
  const {from,end,r}=beam,vector=sub(end,from),reach=Math.hypot(...vector);
  if(reach<1e-3)return;
  const forward=mul(vector,1/reach),last=attack.cityRay;
  const previous=last&&last.blocked===Boolean(beam.blocked)?last:null;
  const span=previous?Math.max(reach,previous.reach):reach;
  const travel=previous?Math.hypot(...sub(add(previous.from,mul(previous.forward,span)),add(from,mul(forward,span)))):0;
  const samples=clamp(Math.ceil(travel/15),1,20);
  let contacts=[];
  const newHits=new Map();
  for(let i=1;i<=samples;i++){
    const k=i/samples;
    const origin=k===1?from:blend(previous.from,from,k);
    const direction=k===1?forward:unit(blend(previous.forward,forward,k));
    const length=k===1?reach:beam.blocked?mix(previous.reach,reach,k):cityBreathReach(origin,direction);
    const target=k===1?end:add(origin,mul(direction,length));
    contacts=tokyoBuildingHits(origin,target,r*.78,cityDamage.buildings,time)
      .filter(hit=>dot(sub(hit.point,origin),direction)<=length+1e-5);
    for(const contact of contacts){
      const id=contact.building.id;
      if(!cityBreathTargetAvailable(contact.building))continue;
      const travel=contact.t*length;
      if(travel<(newHits.get(id)?.travel??Infinity))newHits.set(id,{...contact,travel});
    }
  }
  scheduleAtomicChain(newHits,attack,sweep);
  attack.cityRay={from,forward,reach,blocked:Boolean(beam.blocked)};
  const live=contacts.filter(hit=>cityDamage.buildings.get(hit.building.id)?.status!=="collapsed");
  beam.impacts=live.slice(0,10).map(hit=>hit.point);
  beam.contact=beam.impacts[0]??(beam.blocked?null:beam.groundContact)??null;
  if(time>=(attack.nextTrace??0)&&beam.contact){
    attack.nextTrace=time+.11;
    cityFlash(beam.contact,0xff8754,52000);
    if(!live.length&&beam.groundContact)spawnBits(beam.contact,7,82,["#ffe5ae","#f3a36f","#b69b9b"],.61);
    if(sweep){
      sweep.trace.push({p:beam.contact,t:time});
      const distant=live.find(hit=>hit.t>.27);
      if(distant)sweep.trace.push({p:distant.point,t:time});
    }
  }
}
function streetSweepTick(dt,distance,canStart){
  const sweep=mission.streetSweep,t=titan;
  if(!sweep||sweep.stage==="spent"||sweep.stage==="interrupted")return false;
  if(sweep.stage==="pending"){
    if(canStart&&!t.attack&&distance<streetSweep.approach&&mission.phase!=="takeoff"){
      const estimate=add(t.rig.mouth,mul(t.velocity,streetSweep.wind));
      const path=planStreetBreath(estimate,CITY_TARGETS,cityBreathTargetAvailable);
      const {yaw,pitch}=streetBreathAim(path,t.rig.mouth,0),dir=axes(yaw,pitch).forward;
      const spec={...breathAttack,wind:streetSweep.wind,strike:streetSweep.strike,range:streetSweep.range};
      t.attack={spec,start:time,dir,path,spot:add(t.rig.mouth,mul(dir,streetSweep.range)),raid:streetSweep.east,streetSweep:true};
      sweep.stage="charging";
      soundEvent("charge");
    }else return false;
  }
  const attack=t.attack,phase=phaseOf(attack);
  if(!attack?.streetSweep){sweep.stage="interrupted";return false;}
  if(phase>=attack.spec.strike){
    t.releasing={attack,at:time,duration:.74};
    t.attack=null;breathBeam=null;
    mission.raidNext=time+(!mission.airProvoked&&!mission.raidDorsal?1.18:4.4);
    sweep.progress=1;
    sweep.stage="spent";
    return true;
  }
  const progress=clamp(phase/attack.spec.strike,0,1);
  advanceCityRaidMarch(dt,phase<0?10.6:14.4);
  const {yaw,pitch}=streetBreathAim(attack.path,add(t.rig.mouth,mul(t.velocity,dt)),progress);
  attack.dir=axes(yaw,sweepHeadPitch(phase,pitch)).forward;
  poseTitan();
  const from=t.rig.mouth,forward=t.rig.mouthForward;
  if(!attack.roared&&phase>=-.93){
    attack.roared=true;attack.roarAt=time;
    soundEvent("roar");
  }
  if(phase<0){breathBeam=null;return true;}
  if(!attack.fired){
    attack.fired=true;
    sweep.stage="firing";
    soundEvent("streetBreath");
  }
  sweep.progress=progress;
  breathBeam=cityAtomicLine(from,forward,12.8+2.1*smooth(0,.24,phase));
  breathBeam.streetSweep=true;
  breathBeam.opacity=1-.67*smooth(attack.spec.strike-.24,attack.spec.strike,phase);
  attack.spot=breathBeam.end;
  burnCityAlongBeam(attack,breathBeam,sweep);
  hitAircraftWithBeam(attack,breathBeam,breathBeam.r*1.55);
  return true;
}
function cityRaidTick(dt,canStart=true){
  const t=titan,distance=targetDistance();
  if(streetSweepTick(dt,distance,canStart))return;
  const towards=dot(sub(mission.target,flight.p),axes(flight.yaw,0).forward)/Math.max(1,distance);
  const approachSoon=mission.streetSweep?.stage==="pending"&&distance<streetSweep.approach+
    Math.max(0,towards)*flight.speed*(breathAttack.wind+breathAttack.strike);
  if(!t.attack&&canStart&&!approachSoon&&time>=mission.raidNext){
    if(!mission.raidDorsal&&!mission.airProvoked&&mission.streetSweep?.stage==="spent"&&time>=t.dorsalReady){
      startTitanAttack(dorsalAttack,1,false);
      t.attack.raid=true;mission.raidDorsal=true;
    }else{
      const building=chooseCityRaid();
      if(building)startCityRaidAttack(building,distance);
      else mission.raidNext=time+.64;
    }
  }
  const attack=t.attack;
  const stage=mission.streetSweep?.stage;
  const opening=stage==="pending"&&time<raidOpeningUntil||
    stage==="spent"&&!mission.raidDorsal&&!mission.airProvoked;
  const planted=attack?.spec.kind==="dorsal"||t.releasing?.attack.spec.kind==="dorsal"&&time-t.releasing.at<t.releasing.duration;
  if(opening||planted)advanceCityRaidMarch(dt,attack?9.6:10.8);
  else advanceRaidDistrict(dt,attack?23:34);
  if(attack?.spec.kind==="dorsal"){
    breathBeam=null;
    poseTitan();
    const phase=phaseOf(attack);
    if(phase<attack.spec.strike)dorsalVolleyTick(attack,phase);
    else{
      t.releasing={attack,at:time,duration:.62};
      t.attack=null;mission.raidNext=time+3.1;
    }
    return;
  }
  if(attack){
    const from=t.rig.mouth,phase=phaseOf(attack);
    const bearing=Math.atan2(attack.spot[0]-from[0],attack.spot[2]-from[2]);
    const offset=breathSweepOffset(phase,attack.sweepSide??0,RAID_BREATH_ARC);
    const tilt=(attack.sweepSide??0)*.11*Math.sin(TAU*clamp(phase/attack.spec.strike,0,1));
    const pitch=clamp(breathPitch(from,attack.spot)+tilt,CITY_BREATH_PITCH.low,CITY_BREATH_PITCH.high);
    attack.dir=axes(bearing+offset,pitch).forward;
  }
  poseTitan();
  breathBeam=null;
  if(!attack)return;
  const phase=phaseOf(attack);
  if(!attack.roared&&phase>-.95){
    attack.roared=true;attack.roarAt=time;
    if(distance<1470)soundEvent("roar");
  }
  if(phase<0)return;
  if(phase>=attack.spec.strike){
    t.releasing={attack,at:time,duration:.54};
    t.attack=null;mission.raidNext=time+3.1;
    return;
  }
  const from=t.rig.mouth;
  if(!attack.fired){
    attack.fired=true;
    if(distance<1850)soundEvent("breath");
  }
  breathBeam=cityAtomicLine(from,t.rig.mouthForward,11+Math.sin(time*52)*1.7);
  burnCityAlongBeam(attack,breathBeam);
  hitAircraftWithBeam(attack,breathBeam,breathBeam.r*1.55);
}
function citySortieTick(dt,motion,previousOrbs){
  cityRaidTick(dt);
  if(flightEmergency?.kind==="crash")return;
  if(nearTitan(flight.p,335))collideTitan(motion,previousOrbs);
  const distance=targetDistance();
  if(mission.phase==="transit"&&distance<815+Math.max(0,flight.speed-170)*.93){
    advancePhase("arrival");
    giantCamera.impact(.22);
    soundEvent("contact");
  }
  if(mission.phase==="arrival"&&missionAge()>.93)openCityEngagement();
}
function titanTick(dt,motion){
  const t=titan;
  dorsalRays.length=0;
  if(!t.rig)return;
  giantCamera.decay(dt);
  if(!flying)return;
  const previousOrbs=t.rig.bodyColliders;
  if(t.detonation){
    tickTitanDetonation(motion,previousOrbs);
  }else if(!inBattle()){
    if(tokyoSortie){t.previousColliders=t.rig.colliders;citySortieTick(dt,motion,previousOrbs);}
    else arrive(motion);
  }else if(giant.phase==="transform"){
    poseTitan();
  }else if(giant.phase==="down"){
    const age=time-giant.fall;
    const profile=giantFall?.profile;
    const old=giant.p;
    if(sortieLight){
      const [x,,z]=giant.p;
      const floor=giantFloor(giantGround(x,z));
      giant.p=[x,mix(sortieLight.fallY,floor,smooth(0,.73,age)),z];
    }
    if(profile){
      const previousYaw=giant.yaw;
      giant.yaw=angle(giantFall.yaw+giantFall.turn*smooth(0,.64,age));
      if(age>.58&&age<=profile.duration){
        fallingBodyBuildings(profile,old,giant.p,age-dt,age,previousYaw,giant.yaw);
      }
      while(giant.defeatStage<profile.cues.length&&age>=profile.cues[giant.defeatStage].at){
        const cue=profile.cues[giant.defeatStage++];
        giantFootfall(false,defeatPoint(cue.point));
        giantCamera.impact(cue.kind==="knee"?.22:.37);
        soundEvent(cue.kind==="knee"?"stomp":"contact");
      }
    }
    const duration=profile?.duration??(sortieLight?1.52:0);
    if(age>=duration+GIANT_DEFEAT_HOLD&&!flightEmergency&&!failed){
      if(sortieLight){
        flightEmergency={kind:"return",at:time,revealed:false};
        soundEvent("liftoff");
      }else{failed=true;soundEvent("failure");}
    }
    poseTitan();
  }else{
    const onFoot=giant.phase==="giant";
    if(onFoot){
      const changed=updateTitanRage(t.rage,t.hp,t.maxHp,time,true);
      t.tactics.combatPhase=t.rage.phase;
      if(changed==="rage"){soundEvent("roar");giantCamera.impact(.45);}
      const before=giant.p;
      const movement=t.attack?.rushCarry?"":groundForm.move(dt,time,input,t.base);
      if(cityActive()&&giant.swing?.kick&&giant.p[1]<before[1]){
        const boots=local([0,4,12],axes(giant.yaw,0));
        collapseBuilding(liveBuildingContact(add(before,boots),add(giant.p,boots),14));
      }
      if(movement)giantFootfall(movement==="land");
      if((giant.hp<GIANT_HP*.30||giantTimeCritical())&&time>=giant.timerAt){
        giant.timerAt=time+.55;soundEvent("timer");
      }
    }
    const player=onFoot?giant.p:flight.p;
    const delta=sub(player,t.base),dist=Math.hypot(delta[0],delta[2]);
    t.previousColliders=t.rig.colliders;
    const canCounter=mission.airProvoked&&dist<TITAN_BREATH_RANGE&&delta[1]<breathAttack.ceiling;
    if(!onFoot&&(t.attack?.raid||!t.attack&&(!canCounter||time<t.next))){
      if(tokyoSortie)cityRaidTick(dt,!canCounter||time+3.45<t.next);
      else {breathBeam=null;poseTitan();}
      if(flightEmergency?.kind!=="crash")collideTitan(motion,previousOrbs);
    }else{
      advanceTitan(dt,delta,dist);
      poseTitan();
      const updated=sub(onFoot?giant.p:player,t.base);
      aimAttack(dt,Math.hypot(updated[0],updated[2]),updated[1]);
      if(t.attack)poseTitan();
      if(!onFoot)collideTitan(motion,previousOrbs);
      attackTick(dt);
      if(onFoot){
        if(t.attack?.spec.kind!=="breath"||phaseOf(t.attack)<0)giantBeamTick(dt);
        giantMelee();
      }
    }
  }
  t.lag=mix(t.lag,t.hp,1-Math.exp(-dt*2.05));
  shockwaveTick();
  for(let i=battleBits.length-1;i>=0;i--)if(time-battleBits[i].t>battleBits[i].life)battleBits.splice(i,1);
  while(heatRings.length&&time-heatRings[0].t>(heatRings[0].big?3.9:.94))heatRings.shift();
  while(titanWake.length&&time-titanWake[0].t>2.25)titanWake.shift();
  for(let i=footDust.length-1;i>=0;i--)if(time-footDust[i].t>footDust[i].life)footDust.splice(i,1);
  while(cityFlashes.length&&time-cityFlashes[0].t>cityFlashes[0].life)cityFlashes.shift();
  while(streetCracks.length&&time-streetCracks[0].t>21)streetCracks.shift();
}
function elapsedText(seconds){
  const s=Math.floor(Math.max(0,seconds));
  return pad(Math.floor(s/60),2)+":"+pad(s%60,2);
}
function resetEncounter(fromBase=false,practice=false){
  const t=titan;
  giantPractice=practice;
  groundForm.reset();failed=false;hitPause=0;giantFall=flightEmergency=sortieLight=null;
  lastBuildingCrash=reentryUntil=-Infinity;
  t.maxHp=practice?PRACTICE_TITAN_HP:TITAN_HP;
  t.hp=t.lag=t.maxHp;t.flash=0;t.stride=t.walk=t.hits=t.breathSide=0;
  t.woundPoint=null;t.lastWound=-Infinity;
  t.dorsalReady=time+4.8;dorsalRays.length=0;
  t.knock=null;t.impactAt=-Infinity;t.impactForce=0;t.stagger=0;
  t.attack=t.releasing=t.detonation=null;t.started=time;t.next=time+3.35;t.dead=-1;
  t.tactics=createTitanTactics(time);t.rage=createTitanRage();
  t.introDepth=t.introGlow=t.stagger=0;t.previousColliders=null;
  t.nextFlash=0;
  breathBeam=null;giantCamera.reset();playerHit=protection=-10;airHitAt=airShotAt=-Infinity;
  Object.assign(missileAssist,{core:-1,direction:null,strength:0,scanAt:time});
  bodyEscape=null;
  rollInput=0;nextRollAt=time;
  missiles.length=blasts.length=smokeBits.length=scars.length=wake.length=battleBits.length=heatRings.length=shockwaves.length=titanWake.length=footDust.length=0;
 cityFlashes.length=energyOrbs.length=0;
  streetCracks.length=0;
 beamCityHits=null;nextBeamStrike=nextCityContact=throwReady=time;
  cityDamage.resetRound();
  atomicFalls.clear();
  atomicBursts.length=0;nextAtomicSound=-Infinity;
  traffic.resetRound();
  gunShots.length=gunHits.length=0;
  nextGunAt=time;lastGunAt=-Infinity;
  raidSites.clear();
  if(tokyoSortie&&!practice){
    raidSites.set(0,time-8);cityDamage.scripted(TOKYO_RAID_SITES[0],time-8);
  }
  trails.forEach(q=>q.length=0);wingTips.fill(null);exhaust.forEach(q=>q.length=0);
  rackVisibleAt.fill(0);nextRack=0;won=false;
  advancePhase(fromBase?"takeoff":"combat");
  mission.side=0;mission.along=base.start;mission.lift=null;mission.raidNext=time;mission.raidWaypoint=1;
  mission.airProvoked=mission.retaliationPending=mission.raidDorsal=false;
  raidPlan=null;raidScoutAt=time;raidOpeningUntil=fromBase?time+52:time;
  mission.streetSweep=tokyoSortie&&fromBase?{stage:"pending",hit:new Set(),trace:[],dust:[],progress:-1}:null;
  const spawn=tokyoSortie?[32,171,TOKYO.titan[1]-665]:battleSpawn;
  Object.assign(flight,{p:fromBase?atRunway(0,base.start):spawn.slice(),
    yaw:fromBase?base.yaw:Math.atan2(mission.target[0]-spawn[0],mission.target[2]-spawn[2]),pitch:fromBase?0:.011,bank:0,speed:fromBase?0:164,boost:0,hp:AIRFRAME_HP,
    roll:-1,rollSign:1,vertical:0,turn:0,g:1,clearance:fromBase?2.48:spawn[1]-surfaceAt(spawn[0],spawn[2]),warn:"",gear:fromBase?1:0,wheelSpin:0});
  overheadAltitude=flight.p[1];
  resetButtons();lastSteer=-Infinity;
  if(practice){
    const [x,z]=TOKYO.giant,[tx,tz]=TOKYO.titan;
    const yaw=Math.atan2(tx-x,tz-z);
    Object.assign(giant,{phase:"giant",scale:1,p:[x,giantFloor(ground(x,z)),z],yaw,lookYaw:yaw});
    t.base=[tx,ground(tx,tz),tz];t.yaw=angle(yaw+Math.PI);
    resetTitanGait();
    poseTitan();
  }else{
    setupTitan();
    if(tokyoSortie&&fromBase){
      const [x,z]=cityRaidRoute[0];
      t.base=[x,ground(x,z),z];t.yaw=PI;
      resetTitanGait();
      t.speed=9.6;t.walk=smooth(4,26,t.speed);
      poseTitan();
      const building=chooseCityRaid();
      if(building){
        startCityRaidAttack(building,targetDistance(),true);
        poseTitan();
      }
    }
  }
}

function sweepPoint(a,k){
  if(titan.imported)return importedGuidance(titan.rig,a,time,titan,ground,k);
  const yaw=sweepAngle(a.side,k),t=titan.rig.to;
  let x=0,y=74,z=-22;
  for(let i=0;i<5;i++){
    const d=[34,39,38,35,30][i],b=yaw*(.35+i*.18)+Math.sin(time*1.17-i*.59)*.13;
    x+=Math.sin(b)*d;y+=[-27,-15,-8,-4,-2][i];z-=Math.cos(b)*d;
  }
  const p=t([x,y,z]);
  p[1]=Math.max(p[1],ground(p[0],p[2])+5);
  return p;
}

 function resize(width,height){frameWidth=width;frameHeight=height;}
 function tick(dt){
   if(hitPause>0){hitPause=Math.max(0,hitPause-dt);return;}
   time+=dt;
   if(flightEmergency?.kind==="crash"){crashTick(dt);atomicCollapseTick();return;}
   if(flightEmergency?.kind==="return"){returnToFlightTick(dt);atomicCollapseTick();return;}
   const startedInFlight=giant.phase==="flight";
   const giantStart=giant.p;
   const motion=startedInFlight?flightTick(dt):null;
   if(giant.phase==="transform")awakeningTick();
   if(giantTimeLeft()===0)beginGiantRetreat();
   titanTick(dt,motion);
   if(flightEmergency?.kind==="crash")return;
   if(startedInFlight&&giant.phase==="flight")finishFlight(dt,motion);
   atomicCollapseTick();ordnanceTick(dt);gunTick(dt);releaseEnergyOrb();energyOrbsTick(dt);
   if(giant.phase!=="transform"||awakeningRevealed())updateCamera(dt,motion?.old,giantStart);
   if(flying&&mode===1&&armed()&&nearTitan(flight.p,360)){
     camera.eye=clipChaseEye(flight.p,camera.eye,titan.rig.bodyColliders);
   }
   giantCamera.updateDorsal(camera,dorsalCameraScene(),dt);
   updateMissileAssist(dt);
 }
 function restart(from="combat"){
   const fromBase=from==="base";
   flying=true;
   const practice=from==="giant";
   if(fromBase||practice)mode=1;
   resetEncounter(fromBase,practice);transition=null;camera=desiredCamera();
 }
 function selectTitanModel(imported,nativeRig=null){
  titan.nativeRig=nativeRig;
  titan.imported=imported||Boolean(nativeRig);
  resetTitanGait();poseTitan();
 }
 const [targetX,targetZ]=tokyoSortie?TOKYO.titan:[BATTLE_SHORE[0],BATTLE_SHORE[2]];
 mission.target=[targetX,ground(targetX,targetZ),targetZ];
 if(tokyoSortie){raidSites.set(0,time-8);cityDamage.scripted(TOKYO_RAID_SITES[0],time-8);}
 setupTitan();camera=desiredCamera();
 return {
   flight,titan,giant,input,rackVisibleAt,mounts,missiles,gunShots,gunHits,blasts,scars,wake,trails,wingTips,exhaust,smokeBits,titanWake,footDust,battleBits,heatRings,shockwaves,cityFlashes,raidSites,cityDamage,traffic,energyOrbs,streetCracks,ground,giantGround,
   get throwReady(){return throwReady},get heldEnergyOrb(){return heldEnergyOrb()},
   radarSurface:(x,z)=>Math.max(ground(x,z),roof(x,z)),
   get time(){return time},get mode(){return mode},get flying(){return flying},get won(){return won},get failed(){return failed},
   get flightEmergency(){return flightEmergency},get awakeningAge(){return awakeningAge()},get awakeningRevealed(){return awakeningRevealed()},
   get giantPresentation(){return giantPresentation()},
   get returnAge(){return returnAge()},get giantTimeLeft(){return giantTimeLeft()},get giantTimeCritical(){return giantTimeCritical()},get canTransform(){return canTransform()},
   get transformingUsed(){return sortieLight!==null},get reentryProtected(){return time<reentryUntil},
   get groundCombat(){return groundCombat()},get giantGuarding(){return giantGuarding()},
   get giantHoldingGuard(){return giantGuarding()&&giantHoldGuard(input);},
   get giantPractice(){return giantPractice},get tokyoActive(){return cityActive()},AIRFRAME_HP,GIANT_HP,GIANT_CD,
   get giantForwardRollAvailable(){return Boolean(giantSteps?.forwardRoll)},get giantThrowAvailable(){return Boolean(throwProfile)},
   get missionPhase(){return mission.phase},get combat(){return inBattle()},get armed(){return armed()},
   get canLaunchMissile(){return canLaunchMissile()},get missileCooldownLeft(){return missileCooldownLeft()},
   get canFireGun(){return canFireGun()},get gunFiring(){return gunFiring()},get lastGunAt(){return lastGunAt},
   get airProvoked(){return mission.airProvoked},
   get titanDebug(){
     const target=giant.phase==="giant"?giant.p:flight.p,offset=sub(target,titan.base);
     return {mode:giant.phase,state:titanState(titan,time,phaseOf(titan.attack),titanGuardPhase(titan.tactics,time)),
       skill:titan.attack?.spec.kind??null,dist:Math.hypot(offset[0],offset[2]),bearing:angle(Math.atan2(offset[0],offset[2])-titan.yaw),
       speed:titan.speed,phase:phaseOf(titan.attack),recover:Math.max(0,titan.tactics.recoverUntil-time),
       cooldown:Object.fromEntries(Object.entries(titan.tactics.ready).map(([k,v])=>[k,Math.max(0,v-time)])),
       decision:titan.tactics.decision,history:titan.tactics.history.slice(),movement:{...titan.tactics.movement},rage:{...titan.rage}};
   },
   get streetSweep(){return mission.streetSweep},atomicBursts,
   get titanVisible(){return titanVisible()},get enRoute(){return flying&&!inBattle()},
   get crossingBay(){return tokyoSortie&&mission.phase==="transit"&&ground(flight.p[0],flight.p[2])<0},
   get runwayRoll(){return runwayRoll()},get phaseAge(){return missionAge()},
   get targetDistance(){return targetDistance()},waypoint:mission.target,
   get camera(){return camera},get view(){return flightView()},get transition(){return transition},
   get dorsalCamera(){return giantCamera.dorsalView(time)},
   get shake(){return giantCamera.intensity},get playerHit(){return playerHit},get protection(){return protection},
   get airHitAt(){return airHitAt},get airShotAt(){return airShotAt},
   get giantDefeatFocus(){return giant.phase==="down"?giantDefeatFocus():null},
   get breathBeam(){return breathBeam},get dorsalRays(){return dorsalRays},get impacts(){return impacts},get recoveries(){return recoveries},modeNames,TITAN_HP,
   poseTitan,resetTitanGait,phaseOf,sweepPoint,surfaceRay,missileSight,missileSolution,
   tick,resize,shoot,fireGun,gunMuzzle,begin,cycle,restart,resetButtons,jetAxes,elapsedText,selectTitanModel,requestLight,
   giantPunch,giantKick,giantGroundKick,giantFire,giantThrow,giantForwardTap
 };
}
