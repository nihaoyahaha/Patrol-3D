import * as THREE from "three";
import {TOKYO,TOKYO_BLOCKS,TOKYO_RAID_SITES,cityRandom} from "./tokyo-layout.js";
import {streetHeatSize,streetFireStep} from "./tokyo-street-fire.js";

// Two low-resolution elevation strips stand in for the storefronts on each
// side of the avenue. This avoids rendering the city a second time per frame.
function avenueLights(){
  const width=2048,height=256,random=cityRandom(12846);
  const canvas=document.createElement("canvas");
  canvas.width=width;canvas.height=height*2;
  const c=canvas.getContext("2d"),owners=new Int32Array(width*2).fill(-1);
  const frontage=b=>Math.abs(b.x)-b.w/2;
  const sites=[...TOKYO_BLOCKS,...TOKYO_RAID_SITES].filter(b=>frontage(b)<330&&Math.abs(b.z)<width/2+b.d)
    .sort((a,b)=>frontage(b)-frontage(a));
  c.fillStyle="#000";c.fillRect(0,0,width,height*2);
  for(const b of sites){
    const side=b.x<0?0:1;
    const left=Math.round(width/2+b.z-b.d*.5),right=Math.round(left+b.d);
    const tint=["#38dcff","#9895ff","#ffc379","#ff4198"][b.style];
    owners.fill(b.id,side*width+Math.max(0,left),side*width+Math.min(width,right));
    c.save();
    c.translate(left,side*height);
    c.beginPath();c.rect(0,0,b.d,height);c.clip();
    c.fillStyle="#000";c.fillRect(0,0,b.d,height);
    c.globalAlpha=frontage(b)>182?.42:1;
    for(let y=17;y<Math.min(b.h,height);y+=5){
      const on=random();
      c.fillStyle=on<.44?"#ffa75a":"#9ad8ff";
      for(let x=2;x<b.d;x+=5)if(random()<.17+on*.26)c.fillRect(x,y,4,3);
    }
    c.fillStyle=tint;
    c.fillRect(b.d*.07,9,b.d*.86,2.5);
    c.fillRect(b.d*(b.id%2?.21:.68),12,6,Math.min(56,b.h*.4));
    for(let x=3;x<b.d-4;x+=12){
      c.fillStyle=random()>.5?"#ffb363":"#96deff";
      c.fillRect(x,2,8,5);
    }
    c.restore();
  }
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;map.flipY=false;
  const spans=[];
  for(let i=0,j;i<owners.length;i=j){
    j=i+1;
    while(j<owners.length&&owners[j]===owners[i])j++;
    if(owners[i]>=0)spans.push({id:owners[i],start:i,end:j});
  }
  const values=new Uint8Array(owners.length).fill(255);
  const power=new THREE.DataTexture(values,width,2,THREE.RedFormat);
  power.minFilter=power.magFilter=THREE.LinearFilter;
  power.needsUpdate=true;
  const centers=new Map(sites.map(b=>[b.id,b]));
  let revision=-1,generation=-1,refreshAt=-Infinity;
  function update(damage,time){
    const grid=damage.disaster;
    if(damage.revision===revision&&generation===damage.generation&&
      (!grid||time<refreshAt||refreshAt>grid.changedAt+2.82))return;
    refreshAt=time+.085;
    revision=damage.revision;generation=damage.generation;
    let changed=false;
    for(const {id,start,end} of spans){
      const state=damage.buildings.get(id);
      const b=centers.get(id);
      const feed=grid?.powerAt(b.x,b.z+TOKYO.z,time)??1;
      const level=Math.round(255*feed*((state?.integrity??100)/100)**2);
      if(level!==values[start]){values.fill(level,start,end);changed=true;}
    }
    if(changed)power.needsUpdate=true;
  }
  return {map,power,update,width,height};
}

function aggregate(){
  const n=256,random=cityRandom(4471),pixels=new Uint8Array(n*n*4);
  for(let i=0;i<pixels.length;i++)pixels[i]=random()*256;
  const texture=new THREE.DataTexture(pixels,n,n);
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.generateMipmaps=true;texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;texture.needsUpdate=true;
  return texture;
}

export function createTokyoAsphalt(streetHeat){
  const lights=avenueLights(),grit=aggregate();
  const material=new THREE.MeshStandardMaterial({color:0x282d3b,roughness:.54,metalness:.12});
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{roadGrain:{value:grit},roadWindows:{value:lights.map},
      roadPower:{value:lights.power},roadHeat:{value:streetHeat}});
    shader.vertexShader="varying vec2 asphalt;\n"+shader.vertexShader.replace("#include <begin_vertex>",
      `#include <begin_vertex>\nasphalt=vec2(position.x,-position.z)+vec2(modelMatrix[3].x,-modelMatrix[3].z-${TOKYO.z}.);`);
    shader.fragmentShader=`varying vec2 asphalt;
      uniform sampler2D roadGrain,roadWindows,roadPower,roadHeat;
      `+shader.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
      vec2 streetRay=asphalt-vec2(cameraPosition.x,-cameraPosition.z-${TOKYO.z}.);
      float roadRange=max(1.,length(streetRay));
      vec2 laneDir=streetRay/roadRange;
      float slope=max(0.,cameraPosition.y-${TOKYO.grade.toFixed(1)})/roadRange;
      float wetAngle=1.-smoothstep(.22,1.55,slope);
      float central=(1.-smoothstep(99.,202.,abs(asphalt.x)))*(1.-smoothstep(810.,1080.,abs(asphalt.y)));
      vec4 fine=texture2D(roadGrain,asphalt/71.);
      vec4 coarse=texture2D(roadGrain,asphalt/1680.);
      vec4 scatter=texture2D(roadGrain,asphalt/310.);
      float damp=smoothstep(.26,.77,coarse.r*.55+scatter.r*.31+fine.r*.14);
      float seam=1.-smoothstep(.025,.095+fwidth(asphalt.x),abs(mod(asphalt.x+91.,9.8)-4.9+.04*scatter.b));
      diffuseColor.rgb*=(.74+.52*fine.b+.19*(scatter.b-.5)-damp*.24)*(1.-seam*.26);
      vec3 roadLight=vec3(.006,.012,.023)*(.48+damp*.52)*wetAngle;
      if(central>.001){
        float side=step(0.,laneDir.x);
        float reach=(140.-asphalt.x*sign(laneDir.x))/max(.11,abs(laneDir.x));
        vec2 jitter=(fine.rg-.5)*vec2(4.,21.)+(scatter.ag-.5)*vec2(3.,13.);
        vec2 hit=vec2(asphalt.y+reach*laneDir.y,reach*slope)+jitter;
        float column=.5+hit.x/${lights.width}.;
        float row=clamp(hit.y/${lights.height}.,.01,.99);
        vec2 sampleUV=vec2(column,.5*(side+row));
        vec3 frontage=textureLod(roadWindows,sampleUV,1.7+1.5*row).rgb;
        float power=textureLod(roadPower,vec2(column,.25+.5*side),0.).r;
        float valid=smoothstep(.13,.54,abs(laneDir.x))*(1.-smoothstep(.83,.99,row))
          *(1.-smoothstep(.455,.5,abs(column-.5)))*smoothstep(-7.,7.,hit.y);
        float shoulder=mix(.48,1.,smoothstep(18.,78.,abs(asphalt.x)));
        roadLight+=frontage*power*valid*central*wetAngle*shoulder*(.057+.31*damp)*(.82+fine.a*.36);
        // Pools from the rows of lamps stretch towards a low, approaching camera.
        float lateral=abs(asphalt.x+laneDir.x*min(130.,10.5/max(.04,slope))+.56*jitter.x);
        float strip=exp(-.055*abs(lateral-81.));
        float streak=smoothstep(.26,.76,scatter.g*.6+fine.g*.4);
        roadLight+=vec3(.16,.075,.031)*strip*streak*damp*wetAngle*central;
      }
      vec2 heatUv=(asphalt/${streetFireStep.toFixed(1)}+${(streetHeatSize*.5+.5).toFixed(1)})/${streetHeatSize}.;
      float roadFire=texture2D(roadHeat,heatUv).r;
      roadLight+=vec3(.59,.117,.014)*roadFire*(.23+damp)*(.43+fine.a);`);
    shader.fragmentShader=shader.fragmentShader.replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,.29,damp*.84);`);
    shader.fragmentShader=shader.fragmentShader.replace("#include <lights_fragment_end>",`#include <lights_fragment_end>
      reflectedLight.indirectSpecular*=.35;
      reflectedLight.directSpecular*=.64;
      reflectedLight.indirectDiffuse+=roadLight;`);
  };
  return {material,update:lights.update};
}
