import * as THREE from "three";
import {TOKYO,cityRandom} from "./tokyo-layout.js";

// Two rows of complete shop windows above a row of vertical signs.
const shops=[
  ["星川書店","BOOKS","#ffb467","#321d25"],["地下音楽","STEREO","#fa5184","#2c112e"],
  ["港マート","24 H","#58ffce","#092b38"],["珈琲室","KISSA","#f49351","#361b1a"],
  ["電脳館","ELECTRIC","#57d9ff","#0b2051"],["空中劇場","CINEMA","#ff5366","#411428"],
  ["月見食堂","DINING","#ffd15d","#381a16"],["青山百貨","AOYAMA","#88adff","#0f2043"]
];
const signs=["映画館","電器街","ホテル","駅前通り"];

function shopAtlas(){
  const canvas=document.createElement("canvas");
  canvas.width=2048;canvas.height=1024;
  const c=canvas.getContext("2d"),random=cityRandom(16738);
  const rect=(color,x,y,w,h)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
  const font=(size)=>{c.font=`bold ${size}px "Yu Gothic","Microsoft YaHei",sans-serif`;};
  c.textAlign="center";c.textBaseline="middle";
  shops.forEach(([name,caption,tint,base],i)=>{
    c.save();c.translate(i%4*512,Math.floor(i/4)*256);
    rect("#111422",0,0,512,256);
    const glass=c.createLinearGradient(0,83,0,246);
    glass.addColorStop(0,base);glass.addColorStop(.31,i%2?"#f5b77e":"#d5eced");glass.addColorStop(1,base);
    rect(glass,8,86,496,160);
    for(let j=0;j<6;j++){
      const x=12+j*82;
      rect("#fff0cb",x+6,102,68,5);
      if(j!==2&&j!==3){
        for(let shelf=0;shelf<3;shelf++){
          const y=164+shelf*24;
          for(let k=0;k<9;k++){
            const h=8+random()*14;
            rect([tint,base,"#c58155","#708590","#ead8af"][Math.floor(random()*5)],x+9*k,y-h,7,h);
          }
          rect("#1a1825",x,y,82,4);
        }
      }else{
        rect("#242432bb",x+4,117,74,109);
        rect(tint,x+5,162,72,9);
        rect("#ddddea",x+(j===2?69:10),174,2,24);
      }
      rect("#10111c",x-2,83,5,165);
      rect("#292535",x+2,224,80,15);
    }
    rect(tint,5,6,502,70);rect(base,10,11,492,60);
    rect(tint,337,8,165,65);rect(tint,8,84,496,6);
    font(46);c.fillStyle="#fff8dc";c.fillText(name,171,43,300);
    font(28);c.fillStyle=base;c.fillText(caption,420,43,141);
    c.restore();
  });
  signs.forEach((text,i)=>{
    c.save();c.translate(i*512,512);
    const [,,tint,base]=shops[[5,4,1,2][i]];
    rect(base,0,0,512,512);rect(tint,14,7,484,498);rect(base,25,12,462,488);
    // A square tile is mapped to a tall, narrow panel in the scene.
    c.scale(4,1);c.fillStyle=tint;
    c.beginPath();c.arc(64,76,38,0,Math.PI*2);c.fill();
    c.fillStyle="#fffdea";font(49);c.fillText(String(i+1).padStart(2,"0"),64,78);
    font(text.length===4?80:90);
    Array.from(text).forEach((ch,j)=>c.fillText(ch,64,134+350*(j+.5)/text.length));
    c.restore();
  });
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=4;
  return map;
}

export function createTokyoArcades({box,batch,metal,lights,wetNeon}){
  const panels=[],grade=TOKYO.grade;
  function panel(tile,x,y,z,w,h,angle){
    box(panels,x,grade+y,z,w,h,1,undefined,angle);
    panels.at(-1).style=tile;
  }
  function add(b){
    const side=Math.sign(-b.x)||1,front=b.x+side*(b.w*.5+.9);
    const length=b.d*(b.form?.70:.88),depth=b.form?b.w*.28:2;
    const count=Math.max(2,Math.round(length/18)),span=length/count;
    const tint=[0x70defe,0xfab667,0xff5480,0x89fff2][b.id%4];
    // Wrap a shallow podium around curved towers so that the shop ends meet the facade.
    box(metal,front-side*depth*.5,grade+4.8,b.z,depth,9.6,length+1,0x252635);
    box(metal,front+side*1.7,grade+9.5,b.z,4.9,1.13,length+2,0x444652);
    box(lights,front+side*4.18,grade+9.3,b.z,.21,.37,length+1,tint);
    for(let j=0;j<count;j++){
      const z=b.z-length*.5+span*(j+.5);
      panel((b.id*3+j*5)%shops.length,front+side*.13,4.7,z,span-.35,8.16,side*Math.PI/2);
      box(metal,front+side*3,grade+4.54,z-span*.5,.56,9,.64,0x676272);
    }
    box(metal,front+side*3,grade+4.54,b.z+length*.5,.56,9,.64,0x676272);
    box(wetNeon,front+side*15,grade+.064,b.z,48,1,length*.56,tint,Math.PI/2);
    if(b.h<40||(!b.central&&b.id%3===1))return;
    const z=b.z-side*length*.376,signWidth=Math.min(8.4,length*.16),h=Math.min(38,b.h*.39);
    const y=9.7+h*.5,x=front+side*.57;
    box(metal,x-side*1.9,grade+y,z,4.8,h+.9,signWidth+.9,0x292632);
    panel(8+b.id%4,x+side*.61,y,z,signWidth,h,side*Math.PI/2);
  }
  function finish(){
    const plane=new THREE.PlaneGeometry(1,1);
    plane.setAttribute("buildingStyle",new THREE.InstancedBufferAttribute(Float32Array.from(panels,p=>p.style),1));
    const material=new THREE.MeshBasicMaterial({map:shopAtlas(),color:new THREE.Color(1.33,1.33,1.33)});
    material.onBeforeCompile=shader=>{
      shader.vertexShader="attribute float buildingStyle;\n"+shader.vertexShader.replace("#include <uv_vertex>",
        `#include <uv_vertex>
          vec2 tileUV=vMapUv*.984+.008;
          float u=(mod(buildingStyle,4.)+tileUV.x)*.25;
          float v=buildingStyle<8.?(3.-floor(buildingStyle*.25)+tileUV.y)*.25:tileUV.y*.5;
          vMapUv=vec2(u,v);`);
    };
    batch("Tokyo shopping arcades",plane,material,panels,false,"glow");
    return {panels,map:material.map};
  }
  return {add,finish};
}
