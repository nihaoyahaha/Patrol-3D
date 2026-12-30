import * as THREE from "three";
import {makeLegSolver} from "./leg-ik.js";
import {axes,clamp,smooth} from "./math.js";
import {transformPart} from "./models.js";
import {BEAM_END,BEAM_WIND} from "./giant.js";
import {firstContact,STRIKES,strikeOf} from "./giant-combat.js";
import {addActorRim} from "./tokyo-night-look.js";
import {GIANT_FALL_END} from "./defeat.js";

function buildProceduralGiant(){
  const rig=new THREE.Group();
  const surface=(color,metalness,roughness,extra)=>new THREE.MeshStandardMaterial({color,metalness,roughness,...extra});
  const silver=surface(0xc1cdd4,.53,.32),gray=surface(0x718896,.59,.42),graphite=surface(0x263344,.37,.55);
  const red=surface(0x982e42,.39,.29),rim=surface(0x64bfd2,.45,.30);
  const power=surface(0x69ddee,.22,.29,{emissive:0x50d7fa,emissiveIntensity:2.25});
  const frost=surface(0xd5fbff,.25,.23,{emissive:0x70dfff,emissiveIntensity:2.62});
  const paints=[silver,gray,graphite,red,rim,power,frost];
  const reflections=paints.map(m=>[m.emissive.clone(),m.emissiveIntensity]);
  const orb=new THREE.SphereGeometry(1,14,9),cube=new THREE.BoxGeometry(1,1,1);
  function attach(parent,g,mat,x,y,z){
    const m=new THREE.Mesh(g,mat);m.position.set(x,y,z);
    m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;
  }
  function sphere(parent,mat,x,y,z,sx,sy,sz){
    const m=attach(parent,orb,mat,x,y,z);m.scale.set(sx,sy,sz);return m;
  }
  function block(parent,mat,x,y,z,sx,sy,sz,angle=0){
    const m=attach(parent,cube,mat,x,y,z);m.scale.set(sx,sy,sz);m.rotation.z=angle;return m;
  }
  function loft(parent,mat,cuts,x=0,y=0,z=0){
    const verts=[],indices=[],count=14;
    cuts.forEach(([h,w,d,shift],row)=>{
      for(let j=0;j<count;j++){
        const a=(j+.5)*Math.PI*2/count;
        verts.push(w*Math.sin(a),h,shift+d*Math.cos(a));
        if(row===0)continue;
        const k=(row-1)*count+j,k2=(row-1)*count+(j+1)%count;
        indices.push(k,k2,k+count,k2,k2+count,k+count);
      }
    });
    const g=new THREE.BufferGeometry();
    g.setAttribute("position",new THREE.Float32BufferAttribute(verts,3));g.setIndex(indices);g.computeVertexNormals();
    return attach(parent,g,mat,x,y,z);
  }
  const panel=(parent,mat,points)=>{
    const g=new THREE.BufferGeometry();
    g.setAttribute("position",new THREE.Float32BufferAttribute(points.flat(),3));
    g.setIndex(points.length===4?[0,1,2,0,2,3]:[0,1,2]);g.computeVertexNormals();
    return attach(parent,g,mat,0,0,0);
  };
  red.side=rim.side=THREE.DoubleSide;
  function pivot(parent,x,y,z){
    const node=new THREE.Group();node.position.set(x,y,z);parent.add(node);return node;
  }

  const waist=pivot(rig,0,66,0);
  loft(rig,graphite,[[55,0,0,0],[56,14,8,0],[63,17,11,0],[69,14,10,0],[70,0,0,0]]);
  loft(waist,silver,[[0,0,0,0],[1,13,9,0],[10,17,11,0],[25,25,14,-1.2],[34,24,13,0],[40,9,8,1],[41,0,0,1]]);
  loft(waist,gray,[[2,0,0,-1],[4,13.2,10.2,-1],[9,15.2,10.1,-1],[10,0,0,-1]]);
  for(const side of [-1,1]){
    function shell(mat,shape){panel(waist,mat,shape.map(([x,y,z])=>[side*x,y,z]));}
    shell(red,[[5,14,-12.2],[13,13,-11.2],[25,31,-7.2],[21,34,-11.5]]);
    shell(red,[[14,8,-10.1],[19,12,-9.9],[24,24,-7.8],[18,22,-13.1]]);
    shell(rim,[[4,23,-15.9],[14,28,-13.6],[20,34,-11.7],[12,31,-13.6]]);
    shell(red,[[4,14,12.1],[13,13,10.4],[25,30,8.8],[19,33,11.2]]);
    for(let i=0;i<3;i++)block(waist,graphite,side*(11+i*.32),12.5+i*2.3,-11.4-i*.35,4.3,.56,.74,side*.35);
  }
  const coreFrame=attach(waist,new THREE.OctahedronGeometry(6.4),graphite,0,24.7,-14.55);coreFrame.scale.set(1.19,1.18,.44);
  const core=attach(waist,new THREE.OctahedronGeometry(4.8),power,0,24.7,-17.20);core.scale.set(1,1.11,.53);
  attach(waist,new THREE.OctahedronGeometry(1.8),frost,0,24.79,-19.24).scale.set(1,1.75,.48);
  block(waist,graphite,0,35.2,11,3.4,15,2.0,.0);
  for(let i=0;i<4;i++)block(waist,rim,0,36-i*2.3,12.15,2.25,.49,.43);

  const head=pivot(waist,0,39,0);
  sphere(head,graphite,0,1,0,7,5,7);
  loft(head,silver,[[3,0,0,-2],[4,6,5,-2],[10,10.7,8.2,-1],[20,10.4,8.3,0],[27,5.2,6.2,.1],[28,0,0,1]]);
  sphere(head,graphite,0,13,-6.25,8.6,5.6,3.7);
  for(const side of [-1,1]){
    const eye=attach(head,new THREE.OctahedronGeometry(1),frost,side*4.8,16.5,-9.45);
    eye.scale.set(3.88,1.41,.88);eye.rotation.z=side*.25;
    block(head,silver,side*6.4,11.1,-9.2,4.9,1.27,2.0,side*.69);
    sphere(head,gray,side*10.5,15.4,0,2.0,5.3,3.4);
    panel(head,rim,[[side*2.1,27.7,-2.8],[side*4.6,30.5,2.8],[side*3.4,24.9,5.4],[side*1.6,24.5,-4.2]]);
  }
  sphere(head,gray,0,9.2,-8.65,4.3,2.1,2.15);
  block(head,graphite,0,10.4,-10.4,4.8,.56,.61);
  attach(head,new THREE.OctahedronGeometry(1),power,0,22,-8.75).scale.set(1.22,1.78,.68);

  const limbs=[-1,1].map(side=>{
    const shoulder=pivot(waist,side*25,31,0);
    sphere(shoulder,graphite,0,0,0,7.8,8.3,7.3);
    sphere(shoulder,silver,side*2.1,-1.5,-.4,8.4,10.7,7.9);
    loft(shoulder,gray,[[-23,0,0,0],[-22,5.4,5.1,0],[-14,6.2,6.2,0],[-4,7.4,6.4,0],[-2,0,0,0]]);
    const elbow=pivot(shoulder,0,-23.5,0);
    sphere(elbow,graphite,0,0,0,5.4,5.3,5.0);
    loft(elbow,red,[[-19,0,0,0],[-18,5.7,5.9,0],[-9,6.9,6.8,-.6],[-2,6.2,5.8,0],[0,0,0,0]]);
    sphere(elbow,silver,0,-21,0,5.9,5.55,5.75);
    for(let n=-1;n<=1;n++)block(elbow,gray,n*2.1,-22.4,-4.85,1.32,3.4,1.0);
    block(elbow,rim,0,-10.5,-6.55,1.03,8.4,.52);
    const thigh=pivot(rig,side*10.2,64,0);
    loft(thigh,silver,[[-28,0,0,0],[-27,6.6,5.9,.4],[-14,8.1,7.3,0],[-3,8.8,7.4,0],[1,0,0,0]]);
    block(thigh,red,side*5.85,-12,-5.1,3.4,18,3.0,side*-.15);
    const calf=pivot(thigh,0,-28.8,0);
    sphere(calf,graphite,0,0,0,6.1,5.7,5.6);
    sphere(calf,gray,0,-2.0,-4.5,6.25,6.5,2.7);
    loft(calf,silver,[[-27,0,0,0],[-26,4.7,5.2,0],[-14,6.9,6.4,0],[-5,6.75,5.85,0],[-3,0,0,0]]);
    block(calf,red,0,-14.5,-5.45,5.3,13.8,1.6,.0);
    block(calf,rim,0,-10.1,-6.3,1.05,4.9,.59);
    const foot=pivot(calf,0,-28.1,0);
    sphere(foot,silver,0,-3.72,-3.55,6.6,3.62,10);
    block(foot,graphite,0,-6.4,-3.7,11.15,1.09,16.9);
    return {side,shoulder,elbow,thigh,calf,foot};
  });

  const chargeTint=new THREE.Color(0xe6faff);
  return {rig,waist,head,limbs,paint(charge,beam,fall,time){
    paints.forEach((m,i)=>{
      const [color,intensity]=reflections[i];
      m.emissive.copy(color).lerp(chargeTint,charge);
      m.emissiveIntensity=Math.max(charge*2.15,intensity*(1+.78*beam)*(1-.9*fall));
    });
    core.rotation.y=time*.6+beam*.69;
  }};
}

export function createLightGiant(scene,custom){
  const root=new THREE.Group(),art=custom??buildProceduralGiant();
  const {rig,waist,head,limbs,paint,imported}=art;
  const materials=new Set();
  rig.traverse(node=>{if(node.isMesh)for(const mat of [].concat(node.material))materials.add(mat);});
  const rim=addActorRim(materials,.38);
  root.name="光之巨人";root.add(rig);scene.add(root);
  const solveLeg=makeLegSolver();
  let muzzle=null,timer=null,eyes=[],crystal=null,feet=[],specialRig=null;
  const lamp=new THREE.Vector3();
  const marker=(part,x,y,z)=>{part.localToWorld(lamp.set(x,y,z));return [lamp.x,lamp.y,-lamp.z];};
  return {get beamOrigin(){return muzzle;},get timerOrigin(){return timer;},
    get eyes(){return eyes;},get crystal(){return crystal;},get feet(){return feet;},get specialRig(){return specialRig;},
    get animationName(){return art.animationName??null;},update(sim){

    const ice=sim.freeze?.ground?sim.freeze:null;
    const g=ice?.pose??sim.giant,time=ice?.at??sim.time;
    muzzle=timer=crystal=specialRig=null;eyes=[];feet=[];
    rim(sim.tokyoActive);
    root.visible=g.phase==="giant"||g.phase==="down"||sim.awakeningRevealed;
    if(!root.visible){if(art.animationName)art.reset();return;}
    transformPart(root,g.p,axes(g.yaw,0),g.scale);
    if(art.mixamo){
      const pose=art.animate(sim,ice);
      ({beam:muzzle,timer,eyes,crystal,feet,specialRig}=pose);
      if(ice)muzzle=specialRig=null;
      return;
    }
    const down=g.phase==="down";
    const swing=g.swing,def=swing?strikeOf(swing):STRIKES[0],ageStrike=swing?time-swing.at:0;
    const sideHit=swing?.index===0?-1:1;
    const poised=def.windupEnd,impact=firstContact(def);
    const wind=smooth(0,poised*.65,ageStrike)*(1-smooth(poised,impact,ageStrike));
    const punch=smooth(poised,impact,ageStrike)*(1-smooth(impact+.027,def.recoveryEnd,ageStrike));
    const flyingKick=swing?.kick?punch:0;
    const guard=down?0:1;
    const breath=Math.sin(time*2.45)*guard,walk=g.pace*Math.sin(g.stride);
    const lateral=clamp((g.vel[0]*Math.cos(g.yaw)-g.vel[2]*Math.sin(g.yaw))/80,-1,1);
    const twist=sideHit*(punch*.63-wind*.47)+flyingKick*1.12;
    const beamAge=time-g.beamStart;
    const charging=g.beamEnded?0:smooth(.85,1.45,beamAge)*(1-smooth(3.65,BEAM_WIND,beamAge));
    const beam=g.beamEnded?0:smooth(3.70,BEAM_WIND,beamAge)*(1-smooth(BEAM_END-.12,BEAM_END,beamAge));
    const recoil=1-smooth(0,.28,time-g.hit);
    const landing=smooth(0,.075,time-g.landing)*(1-smooth(.08,.30,time-g.landing));
    const airborne=g.air?smooth(0,.13,time-g.jumpAt):1-smooth(0,.14,time-g.landing);
    const fall=down?smooth(.34,GIANT_FALL_END,time-g.fall):0;
    const knees=down?smooth(.06,.54,time-g.fall)*(1-smooth(.70,GIANT_FALL_END,time-g.fall)):0;
    rig.rotation.set(.24*punch-.59*flyingKick+.14*wind+.16*knees,twist*.29+walk*.045,
      recoil*.066-lateral*.068+.24*flyingKick-1.48*fall);
    rig.position.set(walk*1.7-sideHit*wind*3,
      -4*guard+Math.cos(g.stride*2)*g.pace*1.5-4*landing-9*wind-14*knees+5*fall,
      -punch*5);
    waist.rotation.set(.16*recoil+.037*breath-.15*punch+.14*charging,twist*.7-walk*.13,sideHit*(wind*.06-punch*.075));
    if(art.chest)art.chest.rotation.set(-.023*breath,twist*.28-walk*.055,.028*walk);
    head.rotation.set(-.12*beam+.05*wind,-twist*.52+walk*.11,0);
    for(const limb of limbs){
      const {side,collar,shoulder,elbow,hand,thigh,calf,foot}=limb;
      const run=Math.sin(g.stride+side*Math.PI*.5)*g.pace;
      const active=sideHit===side;
      const swingArm=(active?punch-.55*wind:-.31*punch+.22*wind)*(swing?.index===2?.48:1);
      const kick=swing?.index===2&&side>0?punch:0;
      const ready=guard*(1-Math.max(beam,charging));
      if(collar)collar.rotation.set(0,side*(.15*swingArm+.045*ready),side*(.042*breath+.11*swingArm));
      shoulder.rotation.set(.42*ready-.33*run+swingArm*1.49+beam*(imported?.94:1.34)+charging*1.24,
        side*((imported?.62:.53)*beam+.23*ready-.32*swingArm+.60*charging),
        side*((imported?-.08:.17)+swingArm*.11-.66*charging));
      elbow.rotation.x=(imported?.05:.22)+ready*(1.02+.11*side)-swingArm*.92+beam*(imported?.32:.56)+1.32*charging;
      if(hand)hand.rotation.x=-.19*beam+.06*swingArm;
      thigh.rotation.set(.54*run+kick*1.41+airborne*.41+(swing?.kick?wind*.79:0)+.52*knees,0,side*(.076+flyingKick*.25));
      calf.rotation.x=-(Math.max(0,.76*run)*(1-kick)+airborne*.51*(1-kick)+kick*.09+(swing?.index===2&&side>0?wind*.99:0)+.83*knees);
      foot.rotation.x=.25*run;
      if(g.phase==="giant")solveLeg(limb,g.feet?.[side<0?0:1],g.yaw,(1-airborne)*(1-(side>0&&swing?.index===2?Math.max(wind,punch):0)));
    }
    paint(charging*(.24+.15*Math.sin(time*77)),beam,Number(down),time);
    if(!ice&&beam>.05&&art.beamOrigin)muzzle=art.beamOrigin();
    const chest=art.chest??waist;
    timer=down?null:marker(chest,0,art.chest?7:24,-19);
    if(sim.tokyoActive){
      if(!down){
        eyes=[-1,1].map(side=>marker(head,side*4.1,imported?12.5:16.5,imported?-10.7:-10.05));
        crystal=marker(head,0,imported?19:22,imported?-9:-9.25);
      }
      feet=limbs.map(({foot})=>marker(foot,0,imported?-8:-6.2,-5.5));
    }
  }};
}
