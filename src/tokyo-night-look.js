import * as THREE from "three";
import {clamp,smooth} from "./math.js";
import {TOKYO,cityRandom} from "./tokyo-layout.js";
import {createPavement,markCount} from "./tokyo-pavement.js";

function patchMaterial(material,key,apply){
  const previous=material.onBeforeCompile,cacheKey=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>cacheKey+key;
  material.onBeforeCompile=(shader,renderer)=>{
    previous.call(material,shader,renderer);
    apply(shader);
  };
}

export function addTokyoHaze(root){
  const materials=new Set();
  root.traverse(node=>{
    if(node.isMesh)for(const material of [].concat(node.material)){
      if(material.fog&&!material.isShaderMaterial)materials.add(material);
    }
  });
  for(const material of materials)patchMaterial(material,":tokyo-height-haze",shader=>{
    const varying="\n#ifdef USE_FOG\nvarying float streetAltitude;\n#endif\n";
    shader.vertexShader=varying+shader.vertexShader.replace("#include <fog_vertex>",`#include <fog_vertex>
      #ifdef USE_FOG
        streetAltitude=dot(mvPosition.xyz,viewMatrix[1].xyz)+cameraPosition.y;
      #endif`);
    shader.fragmentShader=varying+shader.fragmentShader.replace("#include <fog_fragment>",`#include <fog_fragment>
      #ifdef USE_FOG
        float heightSample=max(0.,mix(cameraPosition.y,streetAltitude,.57));
        float streetMist=(1.-exp(-max(0.,vFogDepth)*.00067*exp(-heightSample*.0056)));
        streetMist*=smoothstep(175.,640.,vFogDepth)*.81;
        gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor+vec3(.026,.031,.058),streetMist);
      #endif`);
  });
}

export function addActorRim(materials,strength){
  const enabled={value:0};
  for(const material of materials){
    if(!material.isMeshStandardMaterial)continue;
    patchMaterial(material,":tokyo-actor-rim:"+strength,shader=>{
      shader.uniforms.actorRim=enabled;
      shader.fragmentShader="uniform float actorRim;\n"+shader.fragmentShader.replace("#include <emissivemap_fragment>",`
        #include <emissivemap_fragment>
        vec3 rimView=normalize(vViewPosition);
        vec3 moonEdge=normalize(mat3(viewMatrix)*vec3(-.48,.61,-.57));
        vec3 streetEdge=normalize(mat3(viewMatrix)*vec3(.83,.32,.42));
        float edge=pow(1.-clamp(dot(normal,rimView),0.,1.),3.);
        float cool=smoothstep(-.12,.69,dot(normal,moonEdge));
        float violet=smoothstep(.17,.91,dot(normal,streetEdge));
        totalEmissiveRadiance+=actorRim*${strength.toFixed(3)}*edge*(cool*vec3(.20,.49,.93)+violet*vec3(.35,.20,.66)*.41);
      `);
    });
  }
  return night=>{enabled.value=night?1:0;};
}

function fissureTexture(){
  const canvas=document.createElement("canvas");canvas.width=canvas.height=256;
  const ctx=canvas.getContext("2d"),random=cityRandom(5753);
  const segments=[];
  for(let i=0;i<10;i++){
    const angle=(i+(random()-.5)*.67)*Math.PI*.2,reach=53+random()*65;
    let turn=angle,from=[128+Math.cos(angle)*3,128+Math.sin(angle)*3];
    for(let step=0;step<7;step++){
      turn=turn*.66+angle*.34+(random()-.5)*1.05;
      const span=reach*(.118+.052*random());
      const next=[from[0]+Math.cos(turn)*span,from[1]+Math.sin(turn)*span];
      const width=3.8*(1-step/7)*(.64+random()*.51);
      segments.push([from,next,width]);
      if(step>0&&step<6&&random()<.65){
        const bend=turn+(i%2===0?1:-1)*(.48+random()*.47);
        const split=[next[0]+Math.cos(bend)*span,next[1]+Math.sin(bend)*span];
        const tip=[split[0]+Math.cos(bend-.31)*span*.68,split[1]+Math.sin(bend-.31)*span*.68];
        segments.push([next,split,width*.55],[split,tip,width*.26]);
      }
      from=next;
    }
  }
  function stroke(from,to,width,color,offset){
    ctx.beginPath();ctx.moveTo(from[0]+offset,from[1]+offset);ctx.lineTo(to[0]+offset,to[1]+offset);
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  for(const [from,to,width] of segments)stroke(from,to,width+1,"#9a8790a0",1.55);
  for(const [from,to,width] of segments)stroke(from,to,width,"#14121aeb",0);
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

// Scuffed asphalt in the direction of travel. Pale ridges sit beside the
// dark grooves so they remain readable on both wet and unlit paving.
function slideTexture(){
  const canvas=document.createElement("canvas");canvas.width=canvas.height=256;
  const ctx=canvas.getContext("2d"),random=cityRandom(1763);
  for(let i=0;i<94;i++){
    const x=28+200*random(),y=36+214*random(),w=.8+5*random();
    const length=y*(.3+random()*.65);
    ctx.fillStyle="#a28e8066";ctx.fillRect(x+w*.58,y-length,1.5,length);
    ctx.fillStyle="#09090fc7";ctx.fillRect(x,y-length,w,length);
  }
  ctx.globalCompositeOperation="destination-in";
  const edge=ctx.createRadialGradient(128,128,37,128,128,126);
  edge.addColorStop(0,"#fff");edge.addColorStop(1,"#fff0");
  ctx.fillStyle=edge;ctx.fillRect(0,0,256,256);
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

function groundBatch(root,name,count,shadow){
  const shape=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
  const weight=new THREE.InstancedBufferAttribute(new Float32Array(count*2),2).setUsage(THREE.DynamicDrawUsage);
  shape.setAttribute("contactWeight",weight);
  const material=new THREE.ShaderMaterial({transparent:true,depthWrite:false,
    uniforms:shadow?{}:{cracks:{value:fissureTexture()},skid:{value:slideTexture()}},
    vertexShader:`attribute vec2 contactWeight;varying vec2 style,v;
      void main(){
        v=uv;style=contactWeight;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`varying vec2 v,style;
      ${shadow?"":"uniform sampler2D cracks,skid;"}
      void main(){
        vec2 q=(v-.5)*2.;
        float d=dot(q,q);
        ${shadow?`
        float shape=(.64*exp(-d*2.62)+.36*(1.-smoothstep(.06,.56,d)))*(1.-smoothstep(.54,1.,d));
        gl_FragColor=vec4(.0006,.0007,.0017,style.x*shape);
        `:`
        vec4 paint=style.y>.5?texture2D(skid,v):texture2D(cracks,v);
        float dent=1.-smoothstep(.075,.32,d+.036*sin(q.x*21.)*cos(q.y*24.));
        float alpha=paint.a+dent*.79*(1.-paint.a);
        vec3 rgb=mix(vec3(.003,.003,.006),paint.rgb,paint.a/max(.001,alpha));
        gl_FragColor=vec4(rgb,alpha*style.x);
        `}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh=new THREE.InstancedMesh(shape,material,count);
  mesh.name=name;mesh.count=0;mesh.frustumCulled=false;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.renderOrder=shadow?8.1:7.8;root.add(mesh);
  return {mesh,weight};
}

export function createTokyoFooting(root){
  const shadow=groundBatch(root,"Tokyo foot contact shadows",6,true);
  const decals=groundBatch(root,"Tokyo impact fissures",markCount,false);
  const pavement=createPavement(root);
  const transform=new THREE.Object3D();
  function write(batch,i,p,w,d,yaw,strength,lift,slide=false){
    transform.position.set(p[0],p[1]+lift,TOKYO.z-p[2]);
    transform.rotation.y=-yaw;transform.scale.set(w,1,d);transform.updateMatrix();
    batch.mesh.setMatrixAt(i,transform.matrix);batch.weight.setXY(i,strength,slide?1:0);
  }
  function finish(batch,count){
    batch.mesh.count=count;
    if(!count)return;
    batch.mesh.instanceMatrix.needsUpdate=true;batch.weight.needsUpdate=true;
  }
  function update(sim,heroFeet){
    let count=0;
    function contact(p,w,d,yaw,power,clearance,offset,terrain=sim.ground){
      if(!p)return;
      const floor=terrain(p[0],p[2]);
      if(floor<=0)return;
      const lift=clamp((p[1]-floor-clearance)/offset,0,1);
      if(lift>=1)return;
      write(shadow,count++,[p[0],floor,p[2]],w*(1+lift*.33),d*(1+lift*.33),yaw,power*(1-smooth(0,1,lift)),.24);
    }
    if(heroFeet.length){
      const g=sim.giant,fallen=sim.giantDefeatFocus,launch=g.reaction?.launch;
      if(fallen)contact(fallen,81,118,g.yaw,.89,15,49,sim.giantGround);
      else if(launch){
        const [x,y,z]=g.p,dir=launch.direction;
        const grounded=smooth(launch.profile.landingAt-.16,launch.profile.landingAt,sim.time-g.reaction.at);
        contact([x+dir[0]*9,y,z+dir[2]*9],68,98,g.yaw,.43+.42*grounded,0,86,sim.giantGround);
      }else contact(g.p,88,76,g.yaw,.53,0,84,sim.giantGround);
      for(const p of heroFeet)contact(p,33,52,g.yaw,.98,3.3,27,sim.giantGround);
    }
    if(sim.titanVisible){
      const t=sim.titan,fall=t.dead<0?0:smooth(.15,1.9,sim.time-t.dead);
      contact(t.base,148,122,t.yaw,.64,0,89);
      for(const foot of t.feet){
        const p=foot.p,yaw=foot.yaw;
        const anchor=[p[0]+Math.sin(yaw)*9,p[1],p[2]+Math.cos(yaw)*9];
        contact(anchor,58,81,yaw,.99*(1-fall),4,35);
      }
    }
    finish(shadow,count);
    count=0;
    pavement(sim,(p,w,d,yaw,strength,slide)=>write(decals,count++,p,w,d,yaw,strength,0,slide));
    finish(decals,count);
  }
  return {update};
}
