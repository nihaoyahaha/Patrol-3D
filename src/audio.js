import {dorsalPlantTime} from "./titan-dorsal.js";
import {distanceToSegment,smooth} from "./math.js";
import {flightConfig} from "./flight-config.js";
import {createDisasterAudio,streetPan} from "./tokyo-disaster-audio.js";

const musicTracks={
  aircraft:new URL("../assets/music/future-gladiator.mp3",import.meta.url).href,
  giant:new URL("../assets/music/big-rock.mp3",import.meta.url).href
};
const effectFiles={
  rackRelease:new URL("../assets/sfx/missile-launch.mp3",import.meta.url).href,
  aircraftTakeoff:new URL("../assets/sfx/aircraft-takeoff.mp3",import.meta.url).href,
  afterburner:new URL("../assets/sfx/afterburner.mp3",import.meta.url).href,
  flightWind:new URL("../assets/sfx/aircraft-flight-wind.mp3",import.meta.url).href,
  radarLock:new URL("../assets/sfx/aircraft-radar-lock.wav",import.meta.url).href,
  aircraftDamageWarning:new URL("../assets/sfx/aircraft-damage-warning.mp3",import.meta.url).href,
  aircraftCrashGround:new URL("../assets/sfx/aircraft-crash-ground.mp3",import.meta.url).href,
  aircraftCrashWater:new URL("../assets/sfx/aircraft-crash-water.mp3",import.meta.url).href,
  missileImpact:new URL("../assets/sfx/missile-impact.mp3",import.meta.url).href,
  gun:new URL("../assets/sfx/aircraft-gun.mp3",import.meta.url).href,
  gunTitanHit:new URL("../assets/sfx/aircraft-gun-titan-hit.mp3",import.meta.url).href,
  vehicleBlast:new URL("../assets/sfx/vehicle-explosion.mp3",import.meta.url).href,
  buildingCollapse:new URL("../assets/sfx/building-collapse.mp3",import.meta.url).href,
  titanBlast:new URL("../assets/sfx/kaiju-defeat-explosion.mp3",import.meta.url).href,
  titanLandStep:new URL("../assets/sfx/kaiju-footstep-land.wav",import.meta.url).href,
  titanWaterStep:new URL("../assets/sfx/kaiju-footstep-water.mp3",import.meta.url).href,
  rushDrive:new URL("../assets/sfx/kaiju-rush-start.mp3",import.meta.url).href,
  rushImpact:new URL("../assets/sfx/kaiju-rush-impact.mp3",import.meta.url).href,
  breathCharge:new URL("../assets/sfx/kaiju-breath-charge.mp3",import.meta.url).href,
  dorsalCharge:new URL("../assets/sfx/kaiju-dorsal-charge.mp3",import.meta.url).href,
  atomicBreath:new URL("../assets/sfx/atomic-breath.wav",import.meta.url).href,
  dorsalFire:new URL("../assets/sfx/kaiju-dorsal-volley.mp3",import.meta.url).href,
  tailSweep:new URL("../assets/sfx/kaiju-tail-sweep.mp3",import.meta.url).href,
  tailImpact:new URL("../assets/sfx/kaiju-tail-impact.mp3",import.meta.url).href,
  giantDefeatKnee:new URL("../assets/sfx/giant-defeat-knee.mp3",import.meta.url).href,
  giantBodyFall:new URL("../assets/sfx/giant-body-fall.mp3",import.meta.url).href,
  timer:new URL("../assets/sfx/giant-low-health-timer.mp3",import.meta.url).href,
  transform:new URL("../assets/sfx/giant-transform.mp3",import.meta.url).href,
  returnToAircraft:new URL("../assets/sfx/giant-return-to-aircraft.mp3",import.meta.url).href,
  energyThrow:new URL("../assets/sfx/giant-orb-throw.mp3",import.meta.url).href,
  energyImpact:new URL("../assets/sfx/giant-orb-impact.mp3",import.meta.url).href,
  giantPunchWhoosh:new URL("../assets/sfx/giant-punch-whoosh.mp3",import.meta.url).href,
  giantKickWhoosh:new URL("../assets/sfx/giant-kick-whoosh.mp3",import.meta.url).href,
  giantGroundKickHit:new URL("../assets/sfx/giant-ground-kick-hit.mp3",import.meta.url).href,
  giantFlyingKickHit:new URL("../assets/sfx/giant-flying-kick-hit.mp3",import.meta.url).href,
  giantForwardRoll:new URL("../assets/sfx/giant-forward-roll.mp3",import.meta.url).href,
  shield:new URL("../assets/sfx/giant-shield-hit.mp3",import.meta.url).href,
  victory:new URL("../assets/sfx/mission-victory.mp3",import.meta.url).href,
  failure:new URL("../assets/sfx/mission-failure.mp3",import.meta.url).href
};
const environmentCues={
  traffic:{url:new URL("../assets/sfx/city-traffic.mp3",import.meta.url).href},
  fire:{url:new URL("../assets/sfx/city-fire-loop.mp3",import.meta.url).href},
  ocean:{url:new URL("../assets/sfx/ocean-ambience.mp3",import.meta.url).href,offset:5.5}
};
const punchCues=[
  {url:new URL("../assets/sfx/giant-punch-3.mp3",import.meta.url).href,offset:.145},
  {url:new URL("../assets/sfx/giant-punch-2.mp3",import.meta.url).href,offset:.15},
  {url:new URL("../assets/sfx/giant-punch-1.mp3",import.meta.url).href,offset:.072}
];
const actionCues={
  aircraftDamageWarning:{offset:0,duration:1.14,volume:.86},
  aircraftCrashGround:{offset:0,duration:1.46,volume:.91},
  aircraftCrashWater:{offset:.13,duration:1.59,volume:1.08},
  gunTitanHit:{offset:.155,duration:.19,volume:.80,gap:.21},
  vehicleBlast:{offset:0,duration:1.48,volume:.62,gap:1.15,scaled:true},
  titanBlast:{offset:.045,duration:1.76,volume:1.13},
  timer:{offset:.045,duration:.22,volume:.49,gap:.25},
  victory:{offset:.045,duration:3.48,volume:1},
  failure:{offset:0,duration:1.45,volume:.82},
  giantPunchWhoosh:{offset:.25,duration:.24,volume:.83},
  giantKickWhoosh:{offset:.22,duration:.43,volume:.54},
  giantGroundKickHit:{offset:.34,duration:.24,volume:1.1},
  giantFlyingKickHit:{offset:.027,duration:.68,volume:.71},
  giantForwardRoll:{offset:0,duration:1.04,volume:.9},
  shield:{offset:.04,duration:.46,volume:.95},
  rushDrive:{offset:.39,duration:.59,volume:.75},
  rushImpact:{offset:0,duration:1.02,volume:.78}
};
const oneShotVolumes={missileImpact:.78,energyImpact:.84};
// Each offset starts a single footfall in the original recording.
const titanStepCues={
  titanLandStep:{offsets:[.73,2.83,5.04,7.04],duration:.69,volume:.82},
  titanWaterStep:{offsets:[.145,1.055],duration:.62,volume:.86}
};
const titanChargeCues={
  breath:{file:effectFiles.breathCharge,start:0,end:2.20,volume:.86,fadeIn:.10},
  dorsal:{file:effectFiles.dorsalCharge,start:dorsalPlantTime,end:9.03,volume:2.5,fadeIn:.32}
};
// The first half-second of this recording is nearly silent.
const takeoffAudioOffset=.5;
// Align each flare's strongest part with the white frame where the camera cuts.
const transformAudioOffsets={transform:1.02,returnToAircraft:.10};
const afterburnerCue={offset:.075,loopStart:2.17,loopEnd:4.26,volume:.95};
const musicVolume=.40;
const effectsVolume=.65;
const breathLoopStart=2.7;
const gunAudioOffset=.02,gunLoopEnd=1.4,collapseAudioOffset=.035,collapseChainGap=1.25;
const roarFiles=Array.from({length:10},(_,i)=>{
  const number=String(i+1).padStart(2,"0");
  return new URL(`../assets/sfx/kaiju-roar-${number}.wav`,import.meta.url).href;
});
const roarSilence=10,ambientRoarSilence=20,roarEntryDelay=4;

function musicCue(sim){
  if(!sim?.flying||sim.won||sim.failed||sim.titan.dead>=0||sim.flightEmergency)return null;
  if(sim.giant.phase==="giant")return "giant";
  if(sim.giant.phase==="flight")return "aircraft";
  return null;
}

function streetSound(sim,[x,y,z]){
  const {traffic}=sim;
  const poses=traffic.frame(sim.time);
  let density=0,vehicle=null;
  for(let i=0;i<poses.length;i++){
    const pose=poses[i];
    if(traffic.wrecks.has(i)||traffic.roadClosed(pose))continue;
    const [px,py,pz]=pose.p;
    const distance=Math.hypot(px-x,(py-y)*1.7,pz-z);
    if(distance>=680)continue;
    density+=(1-smooth(95,680,distance))*(.18+.82*smooth(0,14,pose.speed));
    const level=1-smooth(60,510,distance);
    if(pose.siren&&level>(vehicle?.level??0))vehicle={pose,level};
  }
  const grid=sim.disaster.powerAt(x,z,sim.time);
  const trafficVolume=.74*Math.min(1,density/3)*(.42+.58*grid)*(1-.78*sim.disaster.severity);
  return {trafficVolume,vehicle};
}

function fireSound(sim,[x,y,z],view){
  const distance=([px,py,pz])=>Math.hypot(px-x,(py-y)*1.25,pz-z);
  let strength=0,weight=0,pan=0;
  function source(p,level){
    if(level<=0)return;
    strength=Math.max(strength,level);
    weight+=level*level;
    pan+=streetPan(view,...p)*level*level;
  }
  for(const {fireAt,point} of sim.cityDamage.buildings.values()){
    if(fireAt==null)continue;
    const level=smooth(0,.55,sim.time-fireAt)*(1-smooth(50,515,distance(point)));
    source(point,level);
  }
  for(const {pose,t} of sim.traffic.wrecks.values()){
    const age=sim.time-t;
    if(age>=8.5)continue;
    const level=smooth(.10,.55,age)*(1-smooth(3.8,8.5,age))*(1-smooth(45,320,distance(pose.p)));
    source(pose.p,level);
  }
  return {level:.59*strength,pan:.7*pan/Math.max(.01,weight)};
}

function oceanLevel(sim,[x,y,z]){
  const height=1-smooth(40,320,y);
  if(height===0)return 0;
  const shore=sim.ground(x,z)>=0;
  const water=shore?.11*[[280,0],[-280,0],[0,280],[0,-280]]
    .filter(([dx,dz])=>sim.ground(x+dx,z+dz)<0).length:1;
  return .53*height*water;
}

export function createAudio(music){
  let context,effectsGain,masterLimiter,active=true,track=null,musicRequest=null,musicBlocked=false,effectsRound=0;
  let gunVoice=null,afterburnerVoice=null,lastCollapseAt=-Infinity,collapseEndsAt=-Infinity;
  let breathVoice=null,chargeVoice=null,roarVoice=null,roarIndex=0;
  let nextRoarAt=-Infinity,nextAmbientRoarAt=null;
  let windVoice=null,radarVoice=null,radarLatched=false,lastRadarLockAt=-Infinity;
  let nextEnvironmentAt=-Infinity,disasterAudio=null;
  let rackReleaseUntil=null;
  const titanStepIndex={titanLandStep:0,titanWaterStep:0};
  const effectBuffers=new Map(),playingEffects=new Set(),nextActionAt=new Map(),environmentLayers=new Map();
  function setup(){
    const audio=new AudioContext(),gain=audio.createGain();
    masterLimiter=audio.createDynamicsCompressor();
    masterLimiter.threshold.value=-3.5;
    masterLimiter.knee.value=0;
    masterLimiter.ratio.value=16;
    masterLimiter.attack.value=.001;
    masterLimiter.release.value=.09;
    masterLimiter.connect(audio.destination);
    gain.gain.value=musicVolume;
    audio.createMediaElementSource(music).connect(gain);
    gain.connect(masterLimiter);
    effectsGain=audio.createGain();
    effectsGain.gain.value=effectsVolume;
    effectsGain.connect(masterLimiter);
    disasterAudio=createDisasterAudio(audio,effectsGain);
    context=audio;
  }
  function loadEffect(url){
    if(!effectBuffers.has(url)){
      const clip={buffer:null,failed:false};
      clip.ready=fetch(url,{signal:AbortSignal.timeout(3000)}).then(response=>{
        if(!response.ok)throw new Error(`音效加载失败 (${response.status})`);
        return response.arrayBuffer();
      }).then(data=>context.decodeAudioData(data)).then(buffer=>{
        clip.buffer=buffer;
        return buffer;
      }).catch(error=>{
        clip.failed=true;
        console.warn("音效无法播放",url,error);
        return null;
      });
      effectBuffers.set(url,clip);
    }
    return effectBuffers.get(url);
  }
  function playEffect(buffer,{offset=0,volume=1,loopStart=offset,loopEnd=0,output=effectsGain}={}){
    const source=context.createBufferSource(),gain=context.createGain();
    source.buffer=buffer;
    if(loopEnd>0){
      source.loop=true;
      source.loopStart=loopStart;
      source.loopEnd=loopEnd;
    }
    gain.gain.value=volume;
    source.connect(gain);
    gain.connect(output);
    playingEffects.add(source);
    source.onended=()=>{playingEffects.delete(source);source.disconnect();gain.disconnect();};
    source.start(0,offset);
    return {source,gain,startedAt:context.currentTime};
  }
  function playTimedEffect(buffer,offset,duration,volume){
    const {source,gain,startedAt}=playEffect(buffer,{offset,volume:0});
    gain.gain.setValueAtTime(0,startedAt);
    gain.gain.linearRampToValueAtTime(volume,startedAt+.008);
    gain.gain.setTargetAtTime(0,startedAt+duration-.08,.02);
    source.stop(startedAt+duration);
    return startedAt;
  }
  function updateRackRelease(){
    if(performance.now()>rackReleaseUntil){rackReleaseUntil=null;return;}
    const {buffer,failed}=loadEffect(effectFiles.rackRelease);
    if(failed){rackReleaseUntil=null;return;}
    if(!buffer)return;
    rackReleaseUntil=null;
    playEffect(buffer,{volume:.98});
  }
  function releaseGun(){
    const {source,gain,startedAt}=gunVoice;
    const fadeAt=Math.max(context.currentTime,startedAt+.07);
    gain.gain.setTargetAtTime(0,fadeAt,.018);
    source.stop(fadeAt+.075);
    gunVoice=null;
  }
  function updateAfterburner(boosting){
    if(boosting){
      if(afterburnerVoice)return;
      const {buffer}=loadEffect(effectFiles.afterburner);
      if(buffer)afterburnerVoice=playEffect(buffer,afterburnerCue);
    }else if(afterburnerVoice){
      const {source,gain}=afterburnerVoice;
      const now=context.currentTime;
      gain.gain.setTargetAtTime(0,now,.035);
      source.stop(now+.14);
      afterburnerVoice=null;
    }
  }
  function updateFlightWind(sim,advancing){
    const emergency=sim.flightEmergency;
    const inAir=advancing&&sim.flying&&!sim.won&&!sim.failed&&sim.giant.phase==="flight"&&!sim.runwayRoll&&
      (!emergency||emergency.kind==="crash"&&emergency.impactAt===null);
    const now=context.currentTime;
    if(!inAir){
      if(windVoice){
        const {source,gain}=windVoice;
        gain.gain.setTargetAtTime(0,now,.05);
        source.stop(now+.19);
        windVoice=null;
      }
      return;
    }
    if(!windVoice){
      const {buffer}=loadEffect(effectFiles.flightWind);
      if(!buffer)return;
      windVoice={...playEffect(buffer,{offset:.04,loopEnd:buffer.duration-.04,volume:0}),level:0};
    }
    const level=(.23+.52*smooth(52,282,sim.flight.speed))*(sim.mode===2?.62:1);
    if(Math.abs(level-windVoice.level)>.004){
      windVoice.gain.gain.setTargetAtTime(level,now,.16);
      windVoice.level=level;
    }
  }
  function pauseEnvironmentLayer(layer){
    layer.request=null;
    layer.media.pause();
  }
  function setEnvironmentLevel(kind,level,pan=0){
    if(level<.006)level=0;
    let layer=environmentLayers.get(kind);
    if(!layer){
      if(!level)return;
      const {url,offset}=environmentCues[kind];
      const media=new Audio(),gain=context.createGain();
      media.loop=true;
      if(offset)media.addEventListener("loadedmetadata",()=>{media.currentTime=offset;},{once:true});
      media.src=url;
      gain.gain.value=0;
      context.createMediaElementSource(media).connect(gain);
      const stereo=kind==="fire"?context.createStereoPanner():null;
      if(stereo)gain.connect(stereo).connect(effectsGain);
      else gain.connect(effectsGain);
      layer={media,gain,stereo,level:0,pauseAt:Infinity,request:null,blocked:false};
      environmentLayers.set(kind,layer);
    }
    const now=context.currentTime;
    if(layer.stereo&&level)layer.stereo.pan.setTargetAtTime(pan,now,.16);
    if(level!==layer.level){
      layer.level=level;
      layer.gain.gain.setTargetAtTime(level,now,.24);
      layer.pauseAt=level?Infinity:now+1.2;
    }
    if(!level){
      if(layer.request&&now>=layer.pauseAt)pauseEnvironmentLayer(layer);
      return;
    }
    if(layer.request||layer.blocked)return;
    const request=layer.media.play();
    layer.request=request;
    request.catch(error=>{
      if(layer.request!==request)return;
      layer.request=null;
      layer.blocked=true;
      if(error.name!=="NotAllowedError"&&error.name!=="AbortError")console.warn("环境音无法播放",layer.media.src,error);
    });
  }
  function updateEnvironment(sim,advancing){
    const now=context.currentTime;
    if(now<nextEnvironmentAt)return;
    nextEnvironmentAt=now+.12;
    const playing=advancing&&sim.flying&&!sim.failed&&!sim.won;
    const city=playing&&sim.tokyoActive;
    const observer=sim.giant.phase==="flight"?sim.flight.p:sim.giant.p;
    if(city){
      const view=sim.dorsalCamera?.view??sim.view;
      const {trafficVolume,vehicle}=streetSound(sim,observer);
      const fire=fireSound(sim,observer,view);
      setEnvironmentLevel("traffic",trafficVolume);
      setEnvironmentLevel("fire",fire.level,fire.pan);
      disasterAudio.update(sim,view,observer,vehicle);
    }else{
      setEnvironmentLevel("traffic",0);
      setEnvironmentLevel("fire",0);
      disasterAudio.stop();
    }
    setEnvironmentLevel("ocean",playing?oceanLevel(sim,observer):0);
  }
  function updateRadarLock(locked){
    const now=context.currentTime;
    if(!locked){
      if(now-lastRadarLockAt>=flightConfig.lockReacquireDelay)radarLatched=false;
      return;
    }
    lastRadarLockAt=now;
    if(radarLatched)return;
    const {buffer}=loadEffect(effectFiles.radarLock);
    if(!buffer)return;
    if(radarVoice&&playingEffects.has(radarVoice.source)){
      radarVoice.gain.gain.setTargetAtTime(0,now,.008);
      radarVoice.source.stop(now+.032);
    }
    radarVoice=playEffect(buffer,{volume:.93});
    radarLatched=true;
  }
  function updateBreath(sim,advancing){
    const beam=advancing?sim.breathBeam:null;
    if(beam){
      const observer=sim.giant.phase==="flight"?sim.flight.p:sim.giant.p;
      const distance=distanceToSegment(observer,beam.from,beam.end);
      const proximity=1-smooth(140,1900,distance);
      if(!breathVoice){
        if(!proximity)return;
        const {buffer}=loadEffect(effectFiles.atomicBreath);
        if(!buffer)return;
        breathVoice={...playEffect(buffer,{
          loopStart:breathLoopStart,loopEnd:buffer.duration,volume:0,output:masterLimiter
        }),level:-1};
      }
      const level=.46*proximity;
      if((level===0&&breathVoice.level!==0)||Math.abs(level-breathVoice.level)>.004){
        const now=context.currentTime;
        breathVoice.gain.gain.setTargetAtTime(level,now,.045);
        effectsGain.gain.setTargetAtTime(effectsVolume*(1-.09*proximity),now,.055);
        breathVoice.level=level;
      }
    }else if(breathVoice){
      const {source,gain}=breathVoice;
      const now=context.currentTime;
      gain.gain.setTargetAtTime(0,now,.015);
      source.stop(now+.06);
      breathVoice=null;
      effectsGain.gain.setTargetAtTime(effectsVolume,now,.10);
    }
  }
  function updateTitanCharge(sim,advancing){
    const attack=advancing?sim.titan.attack:null;
    const cue=titanChargeCues[attack?.spec.kind];
    const age=cue?sim.time-attack.start:0;
    const remaining=cue?attack.spec.wind-age:0;
    if(chargeVoice&&(chargeVoice.attack!==attack||remaining<=0)){
      const {source,gain}=chargeVoice;
      const now=context.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0,now,.009);
      source.stop(now+.045);
      chargeVoice=null;
    }
    if(chargeVoice||!cue||age<cue.start||remaining<=.06)return;
    const observer=sim.giant.phase==="flight"?sim.flight.p:sim.giant.p;
    const base=sim.titan.base;
    const distance=Math.hypot(observer[0]-base[0],(observer[1]-base[1])*.5,observer[2]-base[2]);
    if(distance>=2400)return;
    const {buffer}=loadEffect(cue.file);
    if(!buffer)return;
    // Use the portion that builds into the firing frame, even if playback starts late.
    const offset=Math.max(0,cue.end-remaining);
    const voice=playEffect(buffer,{offset,volume:0});
    const level=cue.volume*(1-distance/2400);
    voice.gain.gain.linearRampToValueAtTime(level,voice.startedAt+Math.min(cue.fadeIn,remaining));
    chargeVoice={...voice,attack};
  }
  function playRoar(){
    const now=context.currentTime;
    if(roarVoice||now<nextRoarAt)return;
    const url=roarFiles[roarIndex];
    const {buffer,failed}=loadEffect(url);
    if(!buffer&&!failed)return;
    roarIndex=(roarIndex+1)%roarFiles.length;
    if(failed){
      effectBuffers.delete(url);
      nextRoarAt=now+.25;
      return;
    }
    const {source,startedAt}=playEffect(buffer,{volume:.34});
    roarVoice=source;
    const end=startedAt+buffer.duration;
    nextRoarAt=end+roarSilence;
    nextAmbientRoarAt=end+ambientRoarSilence;
    source.addEventListener("ended",()=>{if(roarVoice===source)roarVoice=null;},{once:true});
    loadEffect(roarFiles[roarIndex]);
  }
  function updateRoar(sim,advancing){
    const now=context.currentTime,phase=sim.giant.phase;
    const [x,,z]=phase==="giant"?sim.giant.p:sim.flight.p;
    const [titanX,,titanZ]=sim.titan.base;
    const near=Math.hypot(x-titanX,z-titanZ)<1700;
    if(!advancing||!sim.flying||sim.won||sim.failed||sim.flightEmergency||
      sim.titan.dead>=0||!sim.titanVisible||phase==="down"||!near){
      if(roarVoice){roarVoice.stop();roarVoice=null;}
      nextAmbientRoarAt=Math.max(nextAmbientRoarAt??-Infinity,now+roarEntryDelay);
      return;
    }
    nextAmbientRoarAt??=now+roarEntryDelay;
    if(!sim.titan.attack&&now>=nextAmbientRoarAt)event("roar");
  }
  function stopEffects(){
    effectsRound++;
    disasterAudio?.stop();
    for(const source of playingEffects)source.stop();
    playingEffects.clear();
    gunVoice=afterburnerVoice=breathVoice=chargeVoice=roarVoice=windVoice=radarVoice=null;
    rackReleaseUntil=null;
    radarLatched=false;
    lastRadarLockAt=-Infinity;
    nextActionAt.clear();
    nextEnvironmentAt=-Infinity;
    for(const layer of environmentLayers.values()){
      pauseEnvironmentLayer(layer);
      layer.level=0;
      layer.gain.gain.cancelScheduledValues(context.currentTime);
      layer.gain.gain.setValueAtTime(0,context.currentTime);
    }
    titanStepIndex.titanLandStep=titanStepIndex.titanWaterStep=0;
    if(effectsGain)effectsGain.gain.setValueAtTime(effectsVolume,context.currentTime);
    lastCollapseAt=collapseEndsAt=-Infinity;
  }
  function event(type,detail=0){
    if(type==="roundReset"){
      stopEffects();
      nextRoarAt=-Infinity;
      nextAmbientRoarAt=null;
      roarIndex=0;
      return;
    }
    if(type==="rackRelease"){
      if(!context||!active||document.hidden)return;
      const url=effectFiles.rackRelease;
      if(effectBuffers.get(url)?.failed)effectBuffers.delete(url);
      // Give the first shot time to decode or resume audio without replaying stale shots.
      rackReleaseUntil=performance.now()+350;
      if(context.state==="running")updateRackRelease();
      return;
    }
    if(!active||context?.state!=="running"||document.hidden)return;
    if(type==="roar"){playRoar();return;}
    const punch=type==="giantPunchHit"?punchCues[detail%punchCues.length]:null;
    const url=punch?.url??effectFiles[type];
    if(!url)return;
    const clip=loadEffect(url);
    if(punch){
      if(clip.buffer)playEffect(clip.buffer,{offset:punch.offset,volume:.92});
      return;
    }
    const step=titanStepCues[type],action=actionCues[type]??step;
    if(action){
      if(!clip.buffer||action.gap&&context.currentTime<(nextActionAt.get(type)??-Infinity))return;
      const {duration}=action;
      const offset=step?step.offsets[titanStepIndex[type]++%step.offsets.length]:action.offset;
      const volume=action.volume*(step||action.scaled?detail:1);
      const startedAt=playTimedEffect(clip.buffer,offset,duration,volume);
      if(action.gap)nextActionAt.set(type,startedAt+action.gap);
      return true;
    }
    if(type==="aircraftTakeoff"){
      // Tell the flight update to keep rolling while the cue is still loading.
      if(!clip.buffer)return clip.failed;
      playEffect(clip.buffer,{offset:takeoffAudioOffset});
      return;
    }
    const transformOffset=transformAudioOffsets[type];
    if(transformOffset!==undefined){
      if(!clip.buffer)return;
      const {gain,startedAt}=playEffect(clip.buffer,{offset:transformOffset,volume:0});
      gain.gain.setValueAtTime(0,startedAt);
      gain.gain.linearRampToValueAtTime(1,startedAt+.012);
      return;
    }
    if(type==="energyThrow"){
      if(!clip.buffer)return;
      // Keep the first burst so the sample's second swell doesn't follow the hit.
      const {source,gain,startedAt}=playEffect(clip.buffer,{volume:.78});
      gain.gain.setTargetAtTime(0,startedAt+.34,.05);
      source.stop(startedAt+.55);
      return;
    }
    if(type==="gun"){
      if(clip.buffer&&!gunVoice){
        gunVoice=playEffect(clip.buffer,{offset:gunAudioOffset,loopEnd:gunLoopEnd,volume:.72});
      }
      return;
    }
    if(type==="buildingCollapse"){
      if(!clip.buffer)return;
      const now=context.currentTime;
      const sameChain=now-lastCollapseAt<collapseChainGap;
      lastCollapseAt=now;
      if(sameChain||now<collapseEndsAt)return;
      const volume=.86*(.82-.60*Math.min(1,detail/2000));
      playEffect(clip.buffer,{offset:collapseAudioOffset,volume});
      collapseEndsAt=now+clip.buffer.duration-collapseAudioOffset;
      return;
    }
    if(type==="tailSweep"||type==="tailImpact"){
      if(clip.buffer)playEffect(clip.buffer,{volume:type==="tailImpact"?1.45:1.2});
      return;
    }
    const volume=oneShotVolumes[type]??1;
    if(clip.buffer){
      playEffect(clip.buffer,{volume});
      return;
    }
    const round=effectsRound;
    clip.ready.then(buffer=>{
      if(!buffer||round!==effectsRound||context.state!=="running")return;
      playEffect(buffer,{volume});
    });
  }
  function pauseMusic(){
    if(!musicRequest)return;
    music.pause();
    musicRequest=null;
  }
  function pause(){
    pauseMusic();
    stopEffects();
  }
  function updateMusic(sim){
    const next=musicCue(sim);
    if(next!==track){
      pauseMusic();
      track=next;
      if(track)music.src=musicTracks[track];
    }
    if(!track||musicRequest||musicBlocked||document.hidden)return;
    const request=music.play();
    musicRequest=request;
    request.catch(error=>{
      if(musicRequest!==request)return;
      if(error.name==="NotAllowedError"){
        musicRequest=null;
        musicBlocked=true;
      }else if(error.name!=="AbortError")console.warn("背景音乐无法播放",error);
    });
  }
  function preloadEffects(){
    for(const url of [...Object.values(effectFiles),...punchCues.map(cue=>cue.url),roarFiles[roarIndex]]){
      if(effectBuffers.get(url)?.failed)effectBuffers.delete(url);
      loadEffect(url);
    }
  }
  async function start(sim){
    if(!active)return;
    if(!context){
      setup();
      preloadEffects();
    }
    const resumed=context.state==="running"?null:context.resume();
    musicBlocked=false;
    updateMusic(sim);
    for(const [kind,layer] of environmentLayers){
      if(!layer.blocked)continue;
      layer.blocked=false;
      if(!document.hidden)setEnvironmentLevel(kind,layer.level);
    }
    await resumed;
  }
  async function toggle(sim){
    active=!active;
    if(!active){
      pause();
      return false;
    }
    try{
      if(context)preloadEffects();
      await start(sim);
    }catch(error){
      if(error.name==="NotAllowedError")return active;
      active=false;
      pause();
      throw error;
    }
    return active;
  }
  function tick(sim,advancing=true,missileLocked=false){
    if(!active||context?.state!=="running")return;
    if(advancing&&rackReleaseUntil!==null)updateRackRelease();
    if(gunVoice&&(!advancing||!sim.gunFiring))releaseGun();
    updateAfterburner(advancing&&sim.afterburnerActive);
    updateFlightWind(sim,advancing);
    updateEnvironment(sim,advancing);
    updateRadarLock(advancing&&missileLocked);
    updateTitanCharge(sim,advancing);
    updateBreath(sim,advancing);
    updateMusic(sim);
    updateRoar(sim,advancing);
  }
  return {start,toggle,tick,event,pause,get active(){return active}};
}
