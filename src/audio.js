import {ZEPERION_WIND,ZEPERION_END} from "./zeperion.js";
import {TITAN_BREATH_DURATION} from "./tokyo-street-sweep.js";
import {dorsalAttack} from "./titan-dorsal.js";

export function createAudio(){
  let context,engine,groundBreath,active=false;
  function setup(){
    const audio=new AudioContext(), output=audio.createGain(),fx=audio.createGain();
    output.gain.value=0;fx.gain.value=0;
    const buffer=audio.createBuffer(1,audio.sampleRate*2,audio.sampleRate);
    const samples=buffer.getChannelData(0);
    let n=0;
    for(let i=0;i<samples.length;i++){n=n*.918+(Math.random()*2-1)*.082;samples[i]=n;}
    const source=audio.createBufferSource(),filter=audio.createBiquadFilter(),tone=audio.createOscillator(),bass=audio.createGain();
    source.buffer=buffer;source.loop=true;filter.type="lowpass";filter.frequency.value=325;
    tone.type="triangle";tone.frequency.value=54;bass.gain.value=.041;
    source.connect(filter);filter.connect(output);tone.connect(bass);bass.connect(output);
    output.connect(audio.destination);fx.connect(audio.destination);
    source.start();tone.start();
    context=audio;engine={buffer,output,fx,filter,tone};
  }
  async function toggle(){
    if(!context)setup();
    active=!active;
    if(active)await context.resume();
    engine.fx.gain.setTargetAtTime(active?.75:0,context.currentTime,.028);
    if(!active)engine.output.gain.setTargetAtTime(0,context.currentTime,.065);
    return active;
  }
  const configs={
    rackRelease:["triangle",260,345,96,.085,.015,.14],
    charge:["sine",38,96,60,.32,1.31,1.50],
    breath:["sawtooth",100,79,42,.18,.16,TITAN_BREATH_DURATION],
    groundBreath:["sawtooth",100,79,42,.18,.16,TITAN_BREATH_DURATION+1.5],
    streetBreath:["sawtooth",82,117,48,.25,.17,TITAN_BREATH_DURATION],
    dorsalCharge:["triangle",34,192,228,.27,1.72,dorsalAttack.wind],
    dorsalFire:["sawtooth",87,161,44,.29,.12,dorsalAttack.strike],
    windup:["triangle",55,112,59,.16,.61,1.05],
    titanLock:["triangle",295,440,140,.16,.026,.24],
    sweep:["triangle",133,82,38,.21,.10,.48],
    warning:["square",735,985,602,.10,.09,.70],
    liftoff:["triangle",67,142,110,.16,.34,.91],
    contact:["sawtooth",39,84,28,.24,.52,1.61],
    transform:["triangle",139,776,391,.30,.67,2.15],
    heroCharge:["triangle",136,1080,910,.20,2.86,ZEPERION_WIND],
    giantLaser:["sawtooth",480,1750,215,.22,.086,ZEPERION_END-ZEPERION_WIND],
    energyThrow:["triangle",480,2160,270,.19,.067,.36],
    roar:["sawtooth",43,129,29,.34,.19,1.19],
    shield:["sine",320,1180,258,.22,.065,.49],
    timer:["square",960,1020,890,.065,.035,.17],
    clash:["triangle",840,1750,162,.24,.10,.48],
    punch:["triangle",194,258,72,.15,.08,.29],
    meleeHit:["sawtooth",131,181,34,.23,.062,.51],
    rushBrace:["triangle",49,96,46,.20,.31,.91],
    rushDrive:["sawtooth",76,115,46,.21,.059,.54],
    rushImpact:["sawtooth",104,146,32,.33,.018,.55],
    tailImpact:["triangle",125,192,39,.28,.025,.42],
    titanBrace:["triangle",83,155,72,.12,.07,.22],
    titanBlock:["triangle",245,520,107,.24,.022,.28],
    stomp:["sine",80,125,32,.23,.067,.63],
    leap:["triangle",116,236,79,.12,.16,.36],
    failure:["triangle",228,256,38,.22,.19,1.34],
    victory:["triangle",150,587,349,.18,.75,1.63]
  };
  function event(type){
    if(!active||context.state!=="running")return;
    const now=context.currentTime,gain=context.createGain(),filter=context.createBiquadFilter(),conf=configs[type];
    filter.type="lowpass";filter.connect(gain);gain.connect(engine.fx);
    if(type==="transform"){
      for(const [delay,hz] of [[0,440],[.13,660],[.31,990]]){
        const start=now+delay,osc=context.createOscillator(),env=context.createGain();
        osc.type="sine";osc.frequency.setValueAtTime(hz*.91,start);
        osc.frequency.exponentialRampToValueAtTime(hz,start+.14);
        env.gain.setValueAtTime(.0001,start);
        env.gain.exponentialRampToValueAtTime(.081,start+.065);
        env.gain.exponentialRampToValueAtTime(.0001,start+1.06);
        osc.connect(env);env.connect(engine.fx);osc.start(start);osc.stop(start+1.08);
        osc.onended=()=>{osc.disconnect();env.disconnect();};
      }
    }
    if(type==="heroCharge"||type==="giantLaser"){
      const discharge=type==="giantLaser",sub=context.createOscillator(),bass=context.createGain();
      const length=discharge?.37:ZEPERION_WIND;
      sub.type=discharge?"triangle":"sine";
      sub.frequency.setValueAtTime(discharge?138:96,now);
      sub.frequency.exponentialRampToValueAtTime(discharge?41:332,now+length);
      bass.gain.setValueAtTime(.001,now);
      bass.gain.exponentialRampToValueAtTime(discharge?.25:.10,now+(discharge?.017:2.86));
      bass.gain.exponentialRampToValueAtTime(.001,now+length);
      sub.connect(bass);bass.connect(engine.fx);
      sub.start(now);sub.stop(now+length+.03);
      sub.onended=()=>{sub.disconnect();bass.disconnect();};
    }
    if(conf){
      const [wave,start,peak,end,volume,rise,length]=conf,source=context.createOscillator();
      source.type=wave;source.frequency.setValueAtTime(start,now);source.frequency.exponentialRampToValueAtTime(peak,now+rise);
      source.frequency.exponentialRampToValueAtTime(end,now+length);
      filter.frequency.value=type==="giantLaser"?4200:type==="contact"?285:1680;
      gain.gain.setValueAtTime(.001,now);gain.gain.exponentialRampToValueAtTime(volume,now+Math.min(.2,rise*.65));
      if(type==="breath"||type==="groundBreath"||type==="streetBreath"||type==="dorsalFire"){
        gain.gain.exponentialRampToValueAtTime(volume*.64,now+length-.31);
      }
      gain.gain.exponentialRampToValueAtTime(.001,now+length);
      source.connect(filter);source.start(now);source.stop(now+length+.04);
      if(type==="groundBreath")groundBreath={source,gain};
      source.onended=()=>{
        if(groundBreath?.source===source)groundBreath=null;
        source.disconnect();filter.disconnect();gain.disconnect();
      };
    }else{
      const source=context.createBufferSource(),titanBlast=type==="titanBlast",big=titanBlast||type==="impact"||type==="splash",gun=type==="gun";
      const car=type==="vehicleBlast",length=titanBlast?1.64:gun?.11:big?1.01:car?.57:.43;
      source.buffer=engine.buffer;source.playbackRate.value=titanBlast?.51:gun?3.2:type==="launch"?2.7:big?.65:car?.9:1.7;
      filter.frequency.setValueAtTime(titanBlast?3900:gun?2450:type==="launch"?3000:type==="splash"?1950:car?1550:860,now);
      filter.frequency.exponentialRampToValueAtTime(titanBlast?39:big?66:135,now+(titanBlast?1.18:gun?.075:big?.68:.36));
      gain.gain.setValueAtTime(.001,now);gain.gain.linearRampToValueAtTime(titanBlast?.72:gun?.17:big?.54:car?.36:.19,now+(gun?.004:.02));
      gain.gain.exponentialRampToValueAtTime(.001,now+length);
      source.connect(filter);source.start(now);source.stop(now+length+.02);
      source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect();};
    }
  }
  function tick(sim){
    if(!active||context.state!=="running")return;
    const time=context.currentTime,f=sim.flight;
    if(groundBreath&&(!sim.breathBeam||!sim.titan.attack?.ground||sim.titan.attack.spec.kind!=="breath")){
      const {source,gain}=groundBreath;
      groundBreath=null;
      gain.gain.cancelScheduledValues(time);
      gain.gain.setTargetAtTime(.001,time,.028);
      source.stop(time+.13);
    }
    const spool=Math.min(1,f.speed/135);
    const emergency=sim.flightEmergency;
    let engineLevel=sim.giant.phase==="flight"?1:0;
    if(emergency){
      engineLevel=0;
      if(emergency.kind==="crash"&&emergency.impactAt===null)engineLevel=.28;
      if(emergency.kind==="return"&&emergency.revealed)engineLevel=.72;
    }
    engine.output.gain.setTargetAtTime((.12+spool*.29+f.boost*.36)*engineLevel,time,.2);
    engine.filter.frequency.setTargetAtTime(132+spool*128+f.boost*1040,time,.155);
    engine.tone.frequency.setTargetAtTime(45+f.speed*.13+f.boost*23,time,.13);
  }
  return {toggle,event,tick,get active(){return active}};
}
