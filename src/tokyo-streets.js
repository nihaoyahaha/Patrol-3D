import * as THREE from "three";
import {TOKYO,cityRandom,tokyoRoof} from "./tokyo-layout.js";
import {streetTreeGeometry} from "./vegetation.js";

function roadDecalAtlas(){
  const canvas=document.createElement("canvas"),size=128;
  canvas.width=size*4;canvas.height=size*2;
  const c=canvas.getContext("2d");
  function tile(i,draw){
    c.save();
    c.translate(i%4*size,Math.floor(i/4)*size);
    c.fillStyle=c.strokeStyle="#dcd7c8";
    c.lineCap=c.lineJoin="round";
    draw();
    c.restore();
  }
  function shape(coords){
    c.beginPath();
    coords.forEach(([x,y],i)=>i===0?c.moveTo(x,y):c.lineTo(x,y));
    c.closePath();c.fill();
  }
  tile(0,()=>shape([[56,113],[56,46],[37,46],[64,15],[91,46],[72,46],[72,113]]));
  tile(1,()=>shape([[32,111],[32,57],[44,43],[78,43],[78,26],[107,51],[78,76],[78,59],
    [52,59],[48,65],[48,111]]));
  tile(2,()=>{
    for(const y of [16,64])shape([[23,y+32],[64,y],[105,y+32],[105,y+45],[64,y+14],[23,y+45]]);
  });
  tile(3,()=>{
    for(const x of [28,100]){
      c.lineWidth=5;c.beginPath();c.arc(x,83,17,0,Math.PI*2);c.stroke();
    }
    c.lineWidth=5;c.beginPath();c.moveTo(28,83);c.lineTo(53,52);c.lineTo(82,52);
    c.lineTo(63,83);c.lineTo(28,83);c.moveTo(53,52);c.lineTo(63,83);c.moveTo(100,83);
    c.lineTo(80,38);c.lineTo(91,33);c.moveTo(44,48);c.lineTo(57,48);c.stroke();
  });
  tile(4,()=>{
    for(const [r,tone] of [[49,"#222631"],[45,"#76767a"],[39,"#363943"]]){
      c.fillStyle=tone;c.beginPath();c.arc(64,64,r,0,Math.PI*2);c.fill();
    }
    c.save();c.beginPath();c.arc(64,64,38,0,Math.PI*2);c.clip();
    for(let i=-6;i<=6;i++)for(let j=-6;j<=6;j++){
      c.fillStyle=(i+j)%2===0?"#5c5b60":"#44444d";c.fillRect(60+i*9,60+j*9,5,5);
    }
    c.restore();
  });
  tile(5,()=>{
    c.fillStyle="#252730";c.fillRect(14,16,100,96);
    c.fillStyle="#777577";c.fillRect(19,21,90,86);
    c.fillStyle="#44444a";c.fillRect(22,25,84,78);
    c.fillStyle="#16191f";for(let i=0;i<7;i++)c.fillRect(28,29+i*10,72,5);
  });
  for(const [i,label] of [[6,"50"],[7,"BUS"]])tile(i,()=>{
    c.font="900 57px monospace";c.textAlign="center";c.textBaseline="middle";
    c.fillText(label,64,66,108);
    if(i===6){c.lineWidth=5;c.strokeRect(7,24,114,80);}
  });
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
  return texture;
}

function reflectedStreetLight(shader,gain){
  shader.fragmentShader=shader.fragmentShader.replace("#include <emissivemap_fragment>",
    `#include <emissivemap_fragment>
    totalEmissiveRadiance+=diffuseColor.rgb*${gain};`);
}

function pavementMaterial(){
  const material=new THREE.MeshLambertMaterial();
  material.onBeforeCompile=shader=>{
    shader.vertexShader="varying vec2 paving;\n"+shader.vertexShader.replace("#include <begin_vertex>",
      "#include <begin_vertex>\npaving=(instanceMatrix*vec4(position,1.)).xz;");
    shader.fragmentShader="varying vec2 paving;\n"+shader.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
      vec2 q=paving/vec2(1.72,3.08);q.x+=mod(floor(q.y),2.)*.5;
      vec2 edge=abs(fract(q)-.5);
      float joint=max(edge.x,edge.y),fade=1.-smoothstep(.30,.85,length(fwidth(q)));
      float grout=smoothstep(.465,.5,joint)*fade;
      vec2 c=floor(q);float tile=fract((c.x*17.37+c.y*11.71)*(c.x*.067-c.y*.019));
      diffuseColor.rgb*=(.81+tile*.21)*mix(1.,.54,grout);`);
    reflectedStreetLight(shader,.07);
  };
  return material;
}

export function createTokyoStreets({batch,box,concrete,metal,lights,markings,haze,contacts,junctions}){
  const y=TOKYO.grade,random=cityRandom(22418);
  const paving=[],decals=[],detailed=[],standard=[],waterfront=[],shrubs=[];
  const floor=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
  const tint=[0xffffff,0xd6e2cc,0xf6e8b7,0xadccc8],hedge=[0x334836,0x4e5637,0x465745,0x706342];
  const pick=array=>array[Math.floor(random()*array.length)];
  const crosses=(z,margin=32)=>junctions.some(j=>Math.abs(z-j)<margin);
  const free=(x,z,r=0)=>tokyoRoof(x,z+TOKYO.z,r)===-Infinity;
  let treeCount=0;
  function tree(x,z,detail,scale=1,ground=y+.29){
    if(!free(x,z,4.25))return;
    const s=(3.35+random()*1.65)*scale,slender=.86+random()*.36;
    const grove=x<TOKYO.waterfront+54?waterfront:detail?detailed:standard;
    box(grove,x,ground,z,s*slender,s*(.94+random()*.15),s,pick(tint),random()*Math.PI*2);
    box(contacts,x,ground+.037,z,4+s*2.7,1,5+s*2.8,0x0a120d);
    treeCount++;
  }
  function plot(x,z,w,d){
    box(concrete,x,y+.235,z,w,.47,d,0x625e56);
    box(concrete,x,y+.376,z,w-.70,.29,d-.70,0x242c25);
    for(let i=0;i<Math.max(2,Math.floor(d/10));i++){
      const a=(random()-.5)*(w-1.75),b=(random()-.5)*(d-1.9);
      const s=.8+random()*2.9;
      box(shrubs,x+a,y+.49+s*.25,z+b,s*1.50,s*.71,s,pick(hedge),random()*Math.PI);
    }
  }
  function stamp(tile,x,z,w,d,angle=0,color=0xf5ede0){
    box(decals,x,y+.049,z,w,1,d,color,angle);
    decals.at(-1).tile=tile;
  }
  function bench(x,z,sign){
    box(metal,x,y+.55,z,1.63,.28,4.8,0x5f6062);
    box(metal,x+sign*.68,y+1.32,z,.27,1.41,4.6,0x5b5666);
    box(concrete,x,y+.24,z-1.70,1.29,.47,.44,0x3f4149);
    box(concrete,x,y+.24,z+1.70,1.29,.47,.44,0x3f4149);
  }
  function shelter(x,z,sign){
    if(!free(x,z,6))return;
    box(metal,x,y+4.56,z,4.6,.44,14.4,0x404651);
    box(lights,x-sign*2.23,y+4.31,z,.32,.20,13.9,0x9cddf1);
    for(const k of [-6.4,6.4]){
      box(metal,x+sign*1.87,y+2.16,z+k,.39,4.3,.39,0x64616a);
      box(metal,x-sign*1.79,y+2.16,z+k,.39,4.3,.39,0x575962);
    }
    bench(x+sign*.65,z,sign);
    box(metal,x+sign*1.96,y+1.79,z-4.1,.25,3.15,2.4,0x313c46);
    box(lights,x+sign*1.79,y+2.10,z-4.1,.12,1.01,1.88,0x67aabd);
    box(haze,x-sign*1.9,y+.259,z,11,1,23,0x4f8192);
  }

  const blocks=[[-950,-781],[-743,-579],[-543,-402],[-386,-303],[-232,-65],[8,138],[211,297],[372,534]];
  for(const side of [-1,1]){
    const inward=side*80.3,x=side*91.4;
    for(const [start,end] of blocks){
      const z=(start+end)*.5,length=end-start;
      box(concrete,x,y+.105,z,22.0,.21,length,0x565663);
      box(paving,x,y+.217,z,21.89,1,length-.14,side<0?0x5b5658:0x4b4c58);
      box(concrete,inward,y+.15,z,.71,.30,length,0x898078);
      box(paving,side*74.6,y+.023,z,7.1,1,length,0x2d453f);
      for(let at=start+13;at<end-10;at+=19){
        box(markings,side*70.55,y+.046,at,.25,1,9.8,0x8aa990);
        if(Math.floor(at/12)%3===0)stamp(5,side*78.9,at-.44,1.7,2.5,0,0x9a9aa2);
      }
      for(let at=start+22;at<end-14;at+=34.5){
        if(crosses(at)||!free(x+side*4.6,at,4))continue;
        plot(x+side*4.6,at,7,10.2);
        tree(x+side*4.6,at,at>-480&&at<299,1.03,y+.48);
      }
      if(length>58)stamp(3,side*74.8,z-8,4.8,6.7,side<0?0:Math.PI,0x93b3a6);
    }
    shelter(x-side*2.36,-198,side);
    shelter(x-side*2.36,250,side);
    for(const z of [-225,-73,33,116,221,291]){
      if(!free(x,z,4))continue;
      box(metal,x-side*3,y+.57,z-4.4,1.15,1.15,1.03,0x4b5059);
      if(!crosses(z,22))bench(x-side*2.1,z+3.4,side);
    }
    for(const z of junctions){
      // Flush tactile pads and low amber markers frame the crossings.
      for(const d of [-28,28]){
        const sidePath=side*83.25,zebra=z+d;
        box(paving,sidePath,y+.244,zebra,6.8,1,4.1,0xa6854e);
        for(let i=0;i<8;i++){
          const stripe=zebra-1.4+i*.4;
          box(markings,sidePath,y+.251,stripe,6.2,1,.10,0xb39a62);
        }
        box(metal,side*81.55,y+.59,zebra+4.45,.48,1.16,.48,0x4f4b59);
        box(lights,side*81.55,y+1.20,zebra+4.45,.43,.20,.43,0xc9a276);
      }
      const heading=side<0?0:Math.PI;
      stamp(0,side*35,z+side*49,5.6,13,heading,0xd9cfc1);
      stamp(1,side*60,z+side*48,6.1,12.3,heading,0xdfd0bb);
    }
    stamp(7,side*60,-349,8.4,14.2,side<0?0:Math.PI,0xd1ae73);
    stamp(6,side*43,-502,8.2,11,side<0?0:Math.PI,0x9c9a98);
    for(let z=-936;z<500;z+=65){
      if(crosses(z,25))continue;
      stamp(4,side*(23+random()*27),z,2.4,2.4,random()*Math.PI,0x96949c);
    }
  }

  // Low planting islands divide traffic while leaving broad gaps at the combat spawn and junctions.
  for(const [center,length,width] of [[-880,118,18],[-714,102,20],[-553,109,18],
    [-382,91,20],[-197,61,18],[109,66,18],[259,56,21],[426,68,18]]){
    plot(0,center,width,length);
    for(let a=-length*.36;a<length*.40;a+=21){
      const x=(random()-.5)*(width*.26);
      tree(x,center+a,center>-430,1.14,y+.47);
    }
    for(const end of [-1,1]){
      const z=center+end*(length*.5-1.02);
      box(metal,0,y+.57,z,2.9,1.13,.69,0x53545c);
      box(lights,0,y+.83,z+end*.39,2.31,.26,.13,0xd79c51);
      stamp(2,0,z+end*9.4,8.5,14,end<0?0:Math.PI,0xbaa37f);
    }
  }

  const parks=[[-184,-277,26,31],[-184,170,26,31],[187,170,26,31],[242,-277,26,31],
    [135,-56,32,41],[-148,-92,30,34]];
  for(const [x,z,w,d] of parks){
    if(![-.5,0,.5].every(dx=>[-.5,0,.5].every(dz=>free(x+dx*w,z+dz*d,3))))continue;
    plot(x,z,w,d);
    box(paving,x,y+.527,z-d*.13,w-.75,1,3.6,0x6c685c);
    tree(x-w*.25,z-d*.28,true,1.24,y+.48);
    tree(x+w*.22,z+d*.23,false,1.07,y+.48);
    bench(x+Math.sign(x)*w*.34,z-d*.04,Math.sign(x));
  }
  for(let z=-570;z<=1490;z+=32){
    if(Math.abs(z-TOKYO.bridge.z)<38)continue;
    const x=TOKYO.waterfront+16+random()*5;
    if(free(x,z,5)){
      plot(x,z,9,9);
      tree(x,z,false,.99,y+.47);
    }
  }
  for(const [x,z,a,d] of [[-410,-745,0,180],[469,-699,0,144],[-524,568,Math.PI/2,160],[551,447,Math.PI/2,156]]){
    for(let w=0;w<d;w+=24){
      const px=x+w*Math.sin(a),pz=z+w*Math.cos(a);
      if(free(px,pz,5.5))tree(px,pz,false,.94,y+.05);
    }
  }

  batch("Tokyo pedestrian paving and cycle lanes",floor,pavementMaterial(),paving,true);
  const stencil=floor.clone();
  stencil.setAttribute("decalTile",new THREE.InstancedBufferAttribute(Float32Array.from(decals,m=>m.tile),1));
  const stencils=new THREE.MeshLambertMaterial({map:roadDecalAtlas(),alphaTest:.38,depthWrite:false});
  stencils.onBeforeCompile=shader=>{
    shader.vertexShader="attribute float decalTile;\n"+shader.vertexShader.replace("#include <uv_vertex>",`#include <uv_vertex>
      vMapUv=(vMapUv*.96+.02+vec2(mod(decalTile,4.),1.-floor(decalTile/4.)))*vec2(.25,.5);`);
    reflectedStreetLight(shader,.16);
  };
  batch("Tokyo asphalt stencils and iron covers",stencil,stencils,decals,true);
  const leaves=new THREE.MeshLambertMaterial({vertexColors:true});
  leaves.onBeforeCompile=shader=>reflectedStreetLight(shader,.24);
  const closeTree=streetTreeGeometry(true),farTree=streetTreeGeometry();
  const canopies=batch("Tokyo boulevard canopies",closeTree,leaves,detailed,true);
  canopies.castShadow=true;
  canopies.computeBoundingSphere();
  const streetTrees=batch("Tokyo neighborhood trees",farTree,leaves,standard,true);
  const shoreTrees=batch("Tokyo promenade trees",farTree,leaves,waterfront,true);
  const brush=new THREE.IcosahedronGeometry(.5,0);
  const hedgeMaterial=new THREE.MeshLambertMaterial();
  hedgeMaterial.onBeforeCompile=leaves.onBeforeCompile;
  const hedges=batch("Tokyo verge shrubs",brush,hedgeMaterial,shrubs,true);
  return {treeCount,decals:decals.length,update(x,y,z,detailed){
    const distance=Math.hypot(x,z);
    const close=detailed&&y<360&&distance<1360;
    const geometry=close?closeTree:farTree;
    if(canopies.geometry!==geometry){canopies.geometry=geometry;canopies.castShadow=close;}
    canopies.visible=streetTrees.visible=hedges.visible=distance<3800;
    shoreTrees.visible=x< -680||y>330;
  }};
}
