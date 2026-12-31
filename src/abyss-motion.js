import {gripArm,pullMotion} from "./uproot.js";
import {add,blend,mix,mul,smooth,unit} from "./math.js";
import {eruptionAttack,rendAttack} from "./abyss.js";

const envelope=(time,a,b,c,d)=>smooth(a,b,time)*(1-smooth(c,d,time));

// Bend at the hips while keeping the feet on their independent ground anchors.
// Pitch and yaw also drive the skinned hit volumes, not just the visible mesh.
export function abyssMotion(t,time,phase,guard){
  const form=t.abyss;
  if(t.dead>=0)return null;
  // Counterbalance the tail and lead the tackle with one shoulder.
  const melee=t.attack?.ground&&["tail","rush"].includes(t.attack.spec.kind);
  const slam=t.attack?.spec.kind==="breaker"||t.attack?.spec.kind==="eruption";
  if(form?.start==null&&t.attack?.spec.kind!=="uproot"&&!melee&&!slam&&t.attack?.spec.kind!=="rend")return null;
  const age=form.start===null?Infinity:time-form.start,attack=t.attack;
  // Fold under the last hit, then push up from the same stance into the roar.
  const slump=form.revival?envelope(age,-1.07,-.42,-.04,.78):0;
  const brace=envelope(age,0,.72,.96,1.26);
  const roar=envelope(age,.91,1.29,form.timing.roarEnd,form.timing.duration);
  const idle=form.level*(1-guard);
  const motion={
    brace,roar,lift:0,slam:0,cut:null,weight:Math.max(brace,roar,idle*.68),
    pitch:-.255*brace+.19*roar-idle*(.065+.028*t.runLean),
    drop:17*brace+idle*(3+3*t.walk),yaw:.13*brace-.07*roar,roll:.045*brace,
    gaze:.78*roar-.32*brace,open:roar
  };
  if(slump>0){
    motion.weight=mix(motion.weight,1,slump);
    motion.pitch=mix(motion.pitch,-.46,slump);
    motion.drop=mix(motion.drop,27,slump);
    motion.roll=mix(motion.roll,.085,slump);
    motion.gaze=mix(motion.gaze,-.72,slump);
    motion.slump=slump;
  }
  if(!attack)return motion;
  const {kind,wind,strike}=attack.spec;
  if(kind==="uproot")return pullMotion(motion,attack,time-attack.start);
  const power=envelope(phase,-wind,-.32,strike-.44,strike);
  if(melee){
    const sweep=kind==="tail";
    const coil=envelope(phase,-wind,-.24,-.13,.13);
    const drive=envelope(phase,-.15,.2,sweep?.81:.46,strike);
    motion.twist=attack.side*(coil-drive);
    motion.sweep=sweep;
    motion.weight=Math.max(motion.weight,coil,drive*.9);
    motion.drop+=8*coil+drive*4;
    motion.roll=motion.twist*(sweep?.13:.10);
    motion.yaw=(sweep?.22:.14)*motion.twist;
    motion.pitch-=.08*coil;
    motion.open=drive*.66;
  }else if(slam){
    // Compress the crouch and arm lift with the windup, keeping the slam at contact.
    const prep=wind/eruptionAttack.wind;
    const crouch=envelope(phase,-wind,-1.43*prep,-1.32*prep,-.88*prep);
    motion.lift=envelope(phase,-1.32*prep,-.55*prep,-.21,.01);
    motion.slam=envelope(phase,-.23,.005,.27,strike);
    const rebound=envelope(phase,.04,.16,.18,.39);
    motion.pitch-=.13*crouch-.055*rebound;
    motion.drop+=9*crouch-4*rebound;
    motion.roll=.07*attack.side*(crouch-rebound);
    motion.weight=Math.max(motion.weight,motion.lift,motion.slam);
    motion.pitch+=.18*motion.lift-.56*motion.slam;
    motion.drop+=29*motion.slam;
    motion.gaze=.32*motion.lift-.74*motion.slam;
    motion.open=motion.lift*.6;
  }else if(kind==="rend"){
    const first=smooth(-.18,.13,phase),second=smooth(.34,.65,phase);
    const follow=envelope(phase,.56,.73,.76,1.14);
    motion.cut={phase,side:attack.side};
    motion.weight=Math.max(motion.weight,power);
    motion.yaw=attack.side*power*(.42-.88*first+.83*second);
    motion.roll=.32*motion.yaw;
    // Lean into the cut even without the awakened form’s crouching stance.
    const lean=power*(1-form.level);
    motion.pitch-=.12*power-.09*follow+.075*lean;
    motion.drop+=3*lean;
    motion.drop+=power*(5+5*first-7*second);
    motion.gaze=power*(-.18*first+.32*second);
    motion.open=.44*power;
  }
  return motion;
}

// Directions are in the chest frame. Mirror the same shoulder, elbow and wrist
// sequence on the opposite side with a delay for the return stroke.
export function abyssArm(motion,side,step,shoulder,chest,rest){
  const {brace,roar,lift,slam,cut,weight}=motion;
  const segment=(from,dir,len)=>add(from,mul(unit(dir),len));
  const point=(from,v,len)=>segment(from,add(add(mul(chest.right,side*v[0]),mul(chest.up,v[1])),mul(chest.forward,v[2])),len);
  let upper=[.64,-.82,-.24-step*.78],fore=[.06,-.37,.95],finger=[-.15,-.51,.87];
  function pose(a,b,c,strength){
    upper=blend(upper,a,strength);
    fore=blend(fore,b,strength);
    finger=blend(finger,c,strength);
  }
  pose([.45,-.9,.22],[-.68,.12,.94],[-.56,.47,.52],brace);
  if(motion.slump)pose([.36,-.93,.31],[-.22,-.91,.63],[-.17,-.93,.36],motion.slump);
  pose([1,.19,-.14],[.47,.45,.62],[.6,.23,.71],roar);
  pose([.76,.08,.66],[-.08,.96,.37],[-.2,.61,.69],lift);
  pose([.3,-.7,.65],[-.34,-.81,.58],[-.13,-.88,.49],slam);
  if(motion.pull){
    const {reach,dip,strain,hoist,coil,whip}=motion.pull;
    pose([.42,-.63,.84],[-.13,-.29,.98],[-.49,-.34,.86],reach);
    pose([.58,-.74,.48],[-.36,.21,1],[-.54,.18,1],strain+.44*dip);
    pose([.57,.59,.86],[-.16,.83,.79],[-.52,.46,.93],hoist);
    pose([.63,.85,.66],[-.14,.85,.75],[-.48,.42,.9],coil);
    pose([.41,.12,1],[-.04,.12,1],[-.26,-.22,1],whip);
  }
  if(motion.twist!==undefined){
    const reach=motion.twist*side;
    if(motion.sweep){
      pose([.86,-.33,reach*.82],[.32,.14+reach*.58,.85],[-.15,-.25,.88],weight);
    }else{
      pose([.42,-.83,-.16+reach*.52],[-.48,.68,.84],[-.54,.42,.74],weight);
    }
  }
  if(cut){
    const q=cut.phase-(side===cut.side?0:rendAttack.second);
    const pull=envelope(q,-.86,-.34,-.18,-.025);
    const swing=envelope(q,-.19,-.02,.14,.48);
    const cross=smooth(-.12,.14,q);
    // A descending rake followed by a rising backhand.
    const slope=side===cut.side?1:-1;
    const arc=slope*(1-2*cross);
    pose([1,.29*slope,-.5],[.38,.75*slope,.44],[.48,.38*slope,.55],pull);
    pose([mix(.65,-.7,cross),-.2+.51*arc,.9],
      [mix(.32,-.84,cross),-.12+.47*arc,1],[-.36,-.18+.52*arc,.96],swing);
  }
  const elbow=point(shoulder,upper,16);
  const hand=point(elbow,fore,13);
  const tip=point(hand,finger,16);
  const free=[blend(rest[0],elbow,weight),blend(rest[1],hand,weight),blend(rest[2],tip,weight)];
  if(!motion.grip)return free;
  const bound=gripArm(motion.grip,side<0?0:1,shoulder,27,16,10);
  return free.map((p,i)=>blend(p,bound[i],motion.grip.weight));
}
