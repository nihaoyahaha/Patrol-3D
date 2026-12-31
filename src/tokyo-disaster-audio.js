import {clamp,smooth,TAU} from "./math.js";

// Attenuate at the player, but pan relative to the active camera so the
// sound follows the action across a cut to the monster or a side-on duel.
export function streetPan(view,x,y,z){
  const dx=x-view.eye[0],dy=y-view.eye[1],dz=z-view.eye[2];
  const [sx,sy,sz]=view.right;
  return .84*clamp((dx*sx+dy*sy+dz*sz)/Math.max(24,Math.hypot(dx,dy,dz)),-1,1);
}

// Short mono layers are baked once per context. Keep the original collapse
// and footstep recordings as the main transient.
function impactBuffers(context){
  const rate=24000;
  let seed=8729;
  function noise(){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/2147483648-1;
  }
  function clip(seconds,sample){
    const buffer=context.createBuffer(1,Math.ceil(seconds*rate),rate);
    const pcm=buffer.getChannelData(0);
    for(let i=0;i<pcm.length;i++){
      const t=i/rate;
      pcm[i]=sample(t)*smooth(0,.004,t)*(1-smooth(seconds*.73,seconds,t));
    }
    return buffer;
  }
  function rumble(seconds,pitch){
    let bass=0,air=0;
    return clip(seconds,t=>{
      air+=(noise()-air)*.06;
      bass+=(air-bass)*.017;
      const knock=Math.sin(TAU*(pitch*t+1.9*(1-Math.exp(-24*t))));
      return .51*knock*Math.exp(-9*t)+(.55*air+2.8*bass)*Math.exp(-1.5*t/seconds);
    });
  }
  const steel=clip(1.14,t=>{
    const phase=TAU*(188*t-32*t*t+1.4*Math.sin(11*t));
    const tension=.38*Math.sin(phase)+.23*Math.sin(phase*2.31)+.11*Math.sin(phase*4.07);
    return (tension+.17*noise())*Math.exp(-2.7*t)*(.72+.28*Math.sin(46*t));
  });
  const glass=clip(.61,t=>noise()*.35*Math.exp(-32*t));
  const shards=glass.getChannelData(0);
  for(let n=0;n<48;n++){
    const at=Math.floor(rate*.39*noise()**2),freq=(3200+2100*noise())*TAU/rate;
    const level=(.085+.05*noise())*(1-at/shards.length);
    for(let i=0;i<rate*.14;i++){
      shards[at+i]+=level*Math.exp(-i/(rate*.033))*(Math.sin(freq*i)+.55*noise());
    }
  }
  return {glass,steel,step:rumble(.53,55),collapse:rumble(2.28,39)};
}

export function createDisasterAudio(context,output){
  const samples=impactBuffers(context);
  const voices=new Set(),loops=new Map(),next={};
  let lastDamage,lastShock,lastWindowAt=-Infinity,generation=-1,lastLift=null;
  function play(kind,volume,pan,gap){
    const now=context.currentTime;
    if(volume<.005||voices.size>=8||now<(next[kind]??0))return;
    next[kind]=now+gap;
    const source=context.createBufferSource(),gain=context.createGain(),stereo=context.createStereoPanner();
    source.buffer=samples[kind];
    source.playbackRate.value=.92+.16*Math.random();
    gain.gain.value=volume;
    stereo.pan.value=pan;
    source.connect(gain).connect(stereo).connect(output);
    voices.add(source);
    source.onended=()=>{voices.delete(source);source.disconnect();gain.disconnect();stereo.disconnect();};
    source.start();
  }
  // One distant warning horn and one local vehicle can sound at once.
  function alarm(key,hz,volume,pan){
    const now=context.currentTime;
    let voice=loops.get(key);
    if(!voice){
      if(volume<.0005)return;
      const tone=context.createOscillator(),gain=context.createGain(),stereo=context.createStereoPanner();
      tone.type=key==="district"?"triangle":"sine";
      tone.frequency.value=hz;gain.gain.value=0;stereo.pan.value=pan;
      tone.connect(gain).connect(stereo).connect(output);
      tone.start();
      voice={tone,gain,stereo};
      loops.set(key,voice);
    }
    const tau=key==="district"?.25:.07;
    voice.tone.frequency.setTargetAtTime(hz,now,tau);
    voice.gain.gain.setTargetAtTime(volume,now,tau);
    voice.stereo.pan.setTargetAtTime(pan,now,.15);
  }
  function stop(){
    for(const {tone,gain,stereo} of loops.values()){
      tone.stop();tone.disconnect();gain.disconnect();stereo.disconnect();
    }
    loops.clear();
    for(const source of voices)source.stop();
    voices.clear();
    for(const key in next)delete next[key];
  }
  function update(sim,view,[x,y,z],vehicle){
    if(generation!==sim.cityDamage.generation){
      stop();generation=sim.cityDamage.generation;
      lastDamage=lastShock=null;lastWindowAt=-Infinity;
    }
    const {time,disaster,uproot}=sim;
    if(uproot&&uproot.stage!==lastLift){
      const pan=streetPan(view,...(uproot.impact??uproot.p));
      if(uproot.stage==="grip"||uproot.stage==="burst")play("glass",.47,pan,.12);
      if(uproot.stage==="held"||uproot.stage==="burst")play("steel",.26,pan,.28);
    }
    lastLift=uproot?.stage;
    const [cx,cy,cz]=sim.waypoint;
    const range=Math.hypot(cx-x,cy-y,cz-z);
    const pulse=time%21;
    const horn=smooth(0,2,pulse)*(1-smooth(6,10,pulse));
    const alert=smooth(.006,.20,disaster.severity)*(1-smooth(700,3100,range));
    alarm("district",211+177*horn,alert*horn*.041,streetPan(view,cx,cy,cz)*.54);
    if(vehicle){
      const {pose,level}=vehicle,kind=pose.siren;
      const hz=kind==="ambulance"?(time%1.2<.6?670:875):kind==="fire"?
        526+175*Math.sin(time*2.36):785+211*Math.sin(time*5.3);
      alarm("vehicle",hz,.047*level,streetPan(view,...pose.p));
    }else alarm("vehicle",620,0,0);

    // Several buildings may fail on the same frame. Use the nearest contacts
    // per layer, not a separate sound for every shard or every beam sample.
    const hits=sim.cityDamage.events;
    let glass,steel;
    for(let i=hits.length-1;i>=0;i--){
      const event=hits[i];
      if(event===lastDamage||time-event.hitAt>.35)break;
      const [px,py,pz]=event.point,d=Math.hypot(px-x,py-y,pz-z);
      if(d<640&&(!glass||d<glass.d))glass={d,pan:streetPan(view,px,py,pz)};
      if(event.status==="collapsed"&&d<1000&&(!steel||d<steel.d))steel={d,pan:streetPan(view,px,py,pz)};
    }
    lastDamage=hits.at(-1);
    if(steel)play("steel",.18*(1-smooth(85,1000,steel.d)),steel.pan,.48);

    // A volley breaks windows in a travelling wave. Their contact times
    // depend on the distance to the facade, not the order of the rays.
    const windows=disaster.glass;
    for(let i=windows.length-1;i>=0;i--){
      const event=windows[i];
      if(time-event.t>.85)break;
      if(event.t>time||event.t<=lastWindowAt||time-event.t>.35)continue;
      const [px,py,pz]=event.point,d=Math.hypot(px-x,py-y,pz-z);
      if(d<900&&(!glass||d<glass.d))glass={d,pan:streetPan(view,px,py,pz),wave:true};
    }
    lastWindowAt=time;
    const shocks=disaster.impacts;
    let heavy,step;
    for(let i=shocks.length-1;i>=0;i--){
      const event=shocks[i];
      if(event===lastShock||time-event.t>.35)break;
      const d=Math.hypot(event.x-x,y,event.z-z);
      if(event.kind==="collapse"||event.kind==="landing"){
        if(d<1540&&(!heavy||d<heavy.d))heavy={d,pan:streetPan(view,event.x,0,event.z)};
      }else if(event.kind==="step"||event.kind==="rush"||event.kind==="tail"){
        if(d<850&&(!step||d<step.d))step={d,pan:streetPan(view,event.x,0,event.z)};
      }
    }
    lastShock=shocks.at(-1);
    if(glass)play("glass",(glass.wave?.55:.31)*(1-smooth(65,glass.wave?900:640,glass.d)),glass.pan,.19);
    if(heavy)play("collapse",.46*(1-smooth(90,1540,heavy.d)),heavy.pan*.63,.61);
    if(step)play("step",.33*(1-smooth(75,850,step.d)),step.pan*.74,.24);
  }
  return {update,stop};
}
