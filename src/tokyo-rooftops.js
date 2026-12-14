import * as THREE from "three";
import {TOKYO,TOKYO_BLOCKS,TOKYO_RAID_SITES,tokyoBuildingMasses,tokyoRoofPlant} from "./tokyo-layout.js";

// One atlas for slab joints, fan guards, cooling fins and helipad paint.
function roofAtlas(){
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=512;
  const c=canvas.getContext("2d");
  function rect(x,y,w,h,color){
    c.fillStyle=color;c.fillRect(x,y,w,h);
  }
  function disc(r,color){
    c.fillStyle=color;c.beginPath();c.arc(0,0,r,0,Math.PI*2);c.fill();
  }
  rect(0,0,256,256,"#383e4b");
  for(let i=0;i<8;i++)for(let j=0;j<8;j++){
    rect(i*32+1,j*32+1,31,31,["#525968","#555d69","#4d5665"][(i*i+j*7+i*j)%3]);
  }
  for(const z of [154,169])rect(17,z,222,1.6,"#bc9d62");
  for(let i=0;i<12;i++)rect(20+i*18,161,9,1.7,"#b7bcbc");
  for(const x of [28,176]){
    rect(x,39,52,56,"#1a1c2577");
    rect(x+3,42,46,50,"#292f3b");
    for(let j=0;j<5;j++)rect(x+5,44+j*10,42,7,"#586477");
  }
  rect(256,0,256,256,"#79818c");
  c.save();c.translate(384,128);
  disc(111,"#292f3d");disc(105,"#939cac");disc(99,"#161924");
  for(let j=0;j<8;j++){
    c.rotate(Math.PI/4);
    c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(7,-72,48,-81);
    c.lineTo(82,-43);c.quadraticCurveTo(35,-45,0,0);
    c.fillStyle="#4b5365";c.fill();
    rect(-1,0,2,104,"#9ba4ac");
  }
  for(let r=30;r<99;r+=14){
    c.beginPath();c.arc(0,0,r,0,Math.PI*2);c.strokeStyle="#98a3ad";c.lineWidth=2;c.stroke();
  }
  disc(21,"#acb3b8");disc(15,"#555c66");c.restore();

  rect(0,256,256,256,"#626a76");
  rect(16,268,224,232,"#161c28");
  for(let j=0;j<29;j++)rect(22,270+8*j,212,3,"#8c93a0");
  rect(121,267,14,234,"#667283");

  rect(256,256,256,256,"#2f414e");
  c.save();c.translate(384,384);
  disc(102,"#ffd474");disc(95,"#384b56");
  for(const side of [-1,1])rect(side*31-10,-57,20,114,"#f3f4e4");
  rect(-31,-10,62,20,"#f3f4e4");
  for(let j=0;j<4;j++){
    c.rotate(Math.PI/2);
    rect(-114,-114,55,5,"#e0dfc9");rect(-114,-114,5,55,"#e0dfc9");
    rect(-4,-119,8,23,"#ffd474");
  }
  c.restore();
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
  return map;
}

export function addTokyoRooftops({batch,metal,lights}){
  const tiles=[];
  function roof(owner,x,y,z,w,d){
    function box(x,y,z,w,h,d,color,lit=false){
      (lit?lights:metal).push({x,y,z,w,h,d,color,owner});
    }
    function tile(style,x,y,z,w,d){
      tiles.push({style,x,y:y+.028,z,w,h:1,d,owner});
    }
    tile(0,x,y,z,w,d);
    for(const side of [-1,1]){
      box(x+side*w*.5,y+.35,z,.48,.76,d+.48,0x777c86);
      box(x,y+.35,z+side*d*.5,w-.48,.76,.48,0x777c86);
    }
    function helipad(px,pz,size){
      box(px,y+.24,pz,size,.50,size,0x666c76);
      tile(3,px,y+.49,pz,size,size);
      for(const i of [-1,1])for(const j of [-1,1]){
        box(px+i*size*.46,y+.59,pz+j*size*.46,.76,.26,.76,0x59ffcd,true);
      }
    }
    return {box,tile,helipad};
  }
  // Match the rectangular roof cap and existing units placed by services().
  // Bespoke towers have their own roof shapes and antenna arrays.
  TOKYO_BLOCKS.forEach((b,i)=>{
    if(b.form||b.x<=-670||b.x>=725||b.z<=-730||b.z>=1080)return;
    const peak=tokyoBuildingMasses(b).at(-1),{x,y,z,w,h,d}=peak;
    const top=y+h,deck=top-.21+Math.min(2.1,1.07+h*.013)*.5;
    const plant=tokyoRoofPlant(peak,i);
    const {box,tile,helipad}=roof(b.id,x,deck,z,w,d);
    const fan=Math.min(.155*w,.21*d);
    for(const side of [-1,1]){
      tile(2,plant.x+side*w*.112,top+plant.h*.99+.83,plant.z,.085*w,.189*d);
      tile(1,x+side*w*.32,top+2.38,z+d*.24,fan,fan);
    }
    const size=Math.min(.40*w,.38*d);
    if(i%4!==0&&i%7===1&&size>13){
      helipad(x,z+d*.25,size);
    }else{
      // Raised service duct, from the plant room to both condensers.
      box(x,deck+.48,z+d*.24,w*.49,.86,1.45,0x838994);
      box(x,deck+.48,z+d*.12,1.36,.86,d*.24,0x838994);
      for(const side of [-1,1])box(x+side*w*.14,deck+.49,z+d*.24,.45,1,1.58,0x414954);
    }
  });
  for(const b of TOKYO_RAID_SITES){
    const {x,z,w,h,d}=b,top=TOKYO.grade+h;
    const {tile,helipad,box}=roof(b.id,x,top+.3,z,w,d);
    for(const side of [-1,1]){
      tile(1,x-7+side*5.3,top+2.15,z-d*.22,9.7,9.7);
      box(x+w*.32,top+1.45,z-d*.2+side*5.1,12,2.4,9,0x535e72);
      tile(2,x+w*.32,top+2.65,z-d*.2+side*5.1,11,8);
    }
    helipad(x+5,z+d*.21,d*.42);
  }
  const geometry=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
  // The camera-fade pass also copies buildingStyle for partially obscured roofs.
  geometry.setAttribute("buildingStyle",new THREE.InstancedBufferAttribute(Float32Array.from(tiles,t=>t.style),1));
  const material=new THREE.MeshLambertMaterial({map:roofAtlas(),polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  material.onBeforeCompile=shader=>{
    shader.vertexShader="attribute float buildingStyle;\n"+shader.vertexShader.replace("#include <uv_vertex>",
      "#include <uv_vertex>\nvMapUv=(vMapUv*.96+.02+vec2(mod(buildingStyle,2.),1.-floor(buildingStyle*.5)))*.5;");
  };
  batch("Tokyo rooftop equipment and landing pads",geometry,material,tiles,true,"structure");
}
