import * as THREE from "three";
import {smooth} from "./math.js";
import {buildPlates} from "./abyss-plates.js";

export function createAbyssArmor(mesh,joints){
  const level={value:0},power={value:0},pulse={value:0},throat={value:0};
  const material=new THREE.MeshStandardMaterial({
    color:0x152640,metalness:.43,roughness:.31,side:THREE.DoubleSide
  });
  material.onBeforeCompile=shader=>{
    shader.uniforms.abyssLevel=level;
    shader.uniforms.abyssPower=power;
    shader.uniforms.abyssPulse=pulse;
    shader.vertexShader=`
      uniform float abyssLevel;
      attribute vec4 plateRoot;
      attribute vec4 facet;
      varying vec4 vFacet;
      varying vec2 vMineral;
    `+shader.vertexShader.replace("#include <begin_vertex>",`
      #include <begin_vertex>
      float growth=smoothstep(plateRoot.w,plateRoot.w+.36,abyssLevel);
      transformed=mix(plateRoot.xyz,transformed,growth);
      vFacet=facet;
      vMineral=vec2(position.x+.53*position.z,position.y-.76*position.z)*23.;
    `);
    shader.fragmentShader=`
      uniform float abyssPower,abyssPulse;
      varying vec4 vFacet;
      varying vec2 vMineral;
      float iceHash(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1217,.1183,.0973));
        q+=dot(q,q.yzx+19.19);
        return fract((q.x+q.y)*q.z);
      }
      float grain(vec2 p){
        vec2 cell=floor(p), f=fract(p);
        return mix(mix(iceHash(cell),iceHash(cell+vec2(1,0)),f.x),
                   mix(iceHash(cell+vec2(0,1)),iceHash(cell+1.),f.x),f.y);
      }
    `+shader.fragmentShader.replace("#include <emissivemap_fragment>",`
        #include <emissivemap_fragment>
        float t=vFacet.x, u=vFacet.y, shade=vFacet.z;
        float crystal=step(.5,vFacet.w), fang=step(2.5,vFacet.w);
        float heart=step(1.5,vFacet.w)-fang;
        float flare=smoothstep(.12,.92,t);
        float tip=smoothstep(.82,1.,t);
        float sweep=max(0.,1.-abs(t-abyssPulse)*6.);
        float chip=grain(vMineral)+.51*grain(vMineral*3.85)-.755;
        float ridge=abs(u+chip*.074);
        float rim=smoothstep(.85,.99,ridge);
        float spine=1.-smoothstep(.0,.097,ridge);
        // Stepped faults in the ice catch light below the polished surface.
        float cut=t*3.7+u*.48+.56*abs(fract(u*1.4+t)-.5)+.21*chip;
        float line=abs(fract(cut)-.5);
        float width=max(.036,fwidth(cut)*.62);
        float fault=(1.-smoothstep(.0,width,line))*(.036/width);
        float striation=sin(48.*u+13.*t+3.*sin(21.*t+u*10.)+chip*5.);
        float body=(.13+.87*flare)*shade*(.73+.13*striation+.34*line+.68*chip);
        vec3 glass=mix(vec3(.07,.022,.62),vec3(.006,.72,1.84),flare)*body;
        vec3 basalt=vec3(.021,.065,.18)*body;
        float bevel=(rim+.45*spine)*smoothstep(.02,.57,t);
        vec3 glint=vec3(.034,1.24,2.76)*(bevel+.62*fault*(body+.11));
        vec3 energy=mix(basalt,glass,crystal)+glint*mix(.34,1.,crystal);
        energy+=tip*mix(vec3(.018,.17,.54),vec3(.54,2.4,3.6),crystal);
        energy+=heart*(vec3(.008,.13,.87)*shade+vec3(.16,1.23,3.2)*pow(max(0.,1.-ridge),4.));
        energy+=fang*vec3(.13,.51,.86)*(.14+flare);
        diffuseColor.rgb*=.82+chip*.8;
        roughnessFactor=clamp(roughnessFactor+.12*(1.-crystal)+chip*.31,.16,.74);
        totalEmissiveRadiance+=abyssPower*energy*(1.+sweep*(.32+.55*crystal));
      `);
  };
  material.customProgramCacheKey=()=>"patrol-abyss-plates-v2";
  const plates=new THREE.SkinnedMesh(buildPlates(mesh,joints),material);
  plates.name="Abyss crystal mantle";
  plates.bind(mesh.skeleton,mesh.bindMatrix);
  plates.frustumCulled=false;
  plates.visible=false;
  mesh.add(plates);

  // The eyes are part of the head mesh. Use their bind-space centers so
  // the glow follows the actual skinned sockets through every head pose.
  const eyes=joints.eyes.map(eye=>{
    const index=mesh.skeleton.bones.indexOf(eye);
    const bind=mesh.skeleton.boneInverses[index].clone().invert();
    return new THREE.Vector3().setFromMatrixPosition(bind).applyMatrix4(mesh.bindMatrix.clone().invert());
  });
  function patchSkin(shader){
    shader.uniforms.abyssLevel=level;
    shader.uniforms.abyssPower=power;
    shader.uniforms.abyssThroat=throat;
    shader.uniforms.abyssEyes={value:eyes};
    shader.vertexShader="varying vec3 vAbyssBind;\n"+shader.vertexShader.replace(
      "#include <begin_vertex>","#include <begin_vertex>\nvAbyssBind=position;");
    shader.fragmentShader=`
      uniform float abyssLevel,abyssPower,abyssThroat;
      uniform vec3 abyssEyes[2];
      varying vec3 vAbyssBind;
    `+shader.fragmentShader.replace("#include <lights_physical_fragment>",`
        if(abyssLevel>0.){
          vec3 p=vAbyssBind*vec3(4.7,5.2,4.2);
          vec3 seam=abs(fract(p+.32*abs(fract(p.zxy*2.7)-.5)+.058*abs(fract(p.yzx*9.)-.5))-.5);
          float edgeDistance=abs(min(seam.x,seam.z)-seam.y);
          float width=max(.021,fwidth(edgeDistance)*.65);
          float veins=(1.-smoothstep(0.,width,edgeDistance))*(.021/width);
          float radiance=max(max(totalEmissiveRadiance.r,totalEmissiveRadiance.g),totalEmissiveRadiance.b);
          float face=smoothstep(.89,1.14,vAbyssBind.z);
          vec3 crystal=vec3(.008,.46,1.42)*(radiance+.66*veins*(1.-face));
          vec3 socket=vAbyssBind-(vAbyssBind.x>.038?abyssEyes[0]:abyssEyes[1]);
          float iris=length(socket*vec3(.81,1.25,.84));
          crystal+=vec3(.44,4.1,6.7)*(1.-smoothstep(.009,.015,iris));
          crystal+=vec3(.015,.39,1.46)*(1.-smoothstep(.01,.034,iris));
          // Confine the hot core to the palate and the inside of the lower jaw.
          vec3 maw=vAbyssBind-vec3(.038,1.826,1.127);
          maw.y+=.65*maw.z;
          float heat=1.-smoothstep(.08,1.,length(maw*vec3(22.,27.,10.5)));
          crystal+=abyssThroat*heat*vec3(.008,.43,1.82);
          totalEmissiveRadiance=mix(totalEmissiveRadiance,crystal*abyssPower,abyssLevel);
          diffuseColor.rgb*=mix(vec3(1.),vec3(.36,.68,1.06),abyssLevel);
          roughnessFactor=mix(roughnessFactor,.52,abyssLevel);
        }
        #include <lights_physical_fragment>
      `);
  }
  function update(titan,time,charge,defeat){
    level.value=titan.abyss?.level??0;
    plates.visible=level.value>0;
    if(!plates.visible)return;
    const attack=titan.attack;
    const special=attack?.spec.kind==="eruption"||attack?.spec.kind==="rend";
    const phase=special?time-attack.start-attack.spec.wind:0;
    const wind=special?smooth(-attack.spec.wind,-.08,phase)*(1-smooth(0,attack.spec.strike,phase)):0;
    const strike=special?Math.exp(-Math.abs(phase)*13):0;
    const surge=titan.abyss.active?0:Math.sin(level.value*Math.PI);
    power.value=(.86+.10*Math.sin(time*3.7)+.86*Math.max(charge,wind,surge)+strike*1.45)*(1-defeat);
    pulse.value=(time*.46%1)*1.75-.25;
    throat.value=.12+.94*Math.max(titan.rig.motion?.open??0,charge);
  }
  return {patchSkin,update};
}
