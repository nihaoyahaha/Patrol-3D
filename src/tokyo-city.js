import * as THREE from "three";
import {TOKYO,TOKYO_BLOCKS,TOKYO_CHAMFER,TOKYO_DISTRICTS,TOKYO_EXPRESSWAYS,TOKYO_RAID_SITES,TOKYO_SEA_MARKERS,
  TOKYO_LINK_STRUCTURES,TOKYO_TOWER_STRUCTURES,TOKYO_BRIDGE_TOWERS,TOKYO_BRIDGE_CABLES,TOKYO_VESSELS,TOKYO_SPAN_ROUTES,
  cityRandom,roadAltitude,tokyoSpanAt,hasTokyoRoofPlant,tokyoBuildingMasses,tokyoRoofPlant} from "./tokyo-layout.js";
import {tokyoLandmark} from "./tokyo-forms.js";
import {createTokyoStreets} from "./tokyo-streets.js";
import {addTokyoRooftops} from "./tokyo-rooftops.js";
import {createTokyoAsphalt} from "./tokyo-asphalt.js";
import {createTokyoArcades} from "./tokyo-arcades.js";
import {createExposedFloors} from "./tokyo-exposed-floors.js";
import {createTokyoDamageLook,createTokyoFire} from "./tokyo-damage-effects.js";
import {skylineFireLimit} from "./tokyo-street-fire.js";
import {buildingHeat} from "./tokyo-fire-cycle.js";
import {addTokyoHaze,createTokyoFooting} from "./tokyo-night-look.js";
import {add,clamp,mul,smooth,sub} from "./math.js";
import {carChassisClearance,tokyoCars} from "./tokyo-traffic.js";
import {sweepLampCut} from "./tokyo-street-sweep.js";
import {createStreetImpact} from "./tokyo-street-impact.js";

function facadeMaterial(){
  const mat=new THREE.MeshStandardMaterial({metalness:.22,roughness:.53});
  mat.onBeforeCompile=shader=>{
    // Addresses are constant per instance. Interpolating them before hashing makes
    // neighboring pixels in a single office switch lights as the camera moves.
    shader.vertexShader=`attribute float buildingStyle;flat varying float districtStyle;
      varying vec3 building,face;flat varying vec3 dimensions;flat varying vec2 facadeKey;\n`+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace("#include <begin_vertex>",`#include <begin_vertex>
      dimensions=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      building=(position+.5)*dimensions;face=normal;
      facadeKey=instanceMatrix[3].xz;districtStyle=buildingStyle;`);
    shader.fragmentShader=`varying vec3 building,face;flat varying vec3 dimensions;flat varying vec2 facadeKey;flat varying float districtStyle;
      float suite(vec2 key){
        vec3 k=fract(key.xyx*.1031);k+=dot(k,k.yzx+33.33);return fract((k.x+k.y)*k.z);
      }\n`+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
      float across=abs(face.x)>.5?building.z:building.x;
      float width=abs(face.x)>.5?dimensions.z:dimensions.x;
      float address=suite(facadeKey)*435.1;
      float residential=1.-step(.35,abs(2.-districtStyle));
      float retail=step(2.65,districtStyle);
      float office=1.-step(.35,abs(1.-districtStyle));
      float narrow=suite(facadeKey-89.);
      vec2 tile=vec2(across/mix(mix(3.8,5.6,narrow),5.8,office),building.y/mix(4.3,5.45,office));
      vec2 cell=floor(tile),f=fract(tile);
      vec2 deriv=fwidth(tile),edge=clamp(deriv*.66,vec2(.016),vec2(.24));
      float border=smoothstep(.7,3.,min(across,width-across))*step(3.6,building.y)*step(building.y,dimensions.y-1.1);
      float gap=mix(.22,.055,office),sill=.22+.12*residential-.06*office;
      float glass=(1.-smoothstep(.5-gap-edge.x,.5-gap+edge.x,abs(f.x-.5)))
        *smoothstep(sill-edge.y,sill+edge.y,f.y)*(1.-smoothstep(.84-edge.y,.84+edge.y,f.y))*border*(1.-abs(face.y));
      float glazing=glass;
      float story=suite(vec2(cell.y,address));
      float room=suite(vec2(floor(cell.x/mix(1.,2.4,office)),cell.y)+vec2(address,2.31*address)+round(face.xz)*9.);
      float distant=smoothstep(.37,1.49,max(deriv.x,deriv.y));
      float ventilation=smoothstep(.86,.92,fract((building.y+address*.06)/mix(32.,53.,office)))*step(15.,dimensions.y);
      float pier=smoothstep(.40,.48,abs(fract(across/mix(15.,23.,office))-.5))*(1.-distant);
      float podium=1.-smoothstep(7.,10.,building.y);
      float drips=abs(fract(across*.29)-.5)*suite(vec2(cell.x,address));
      float lightSet=mix(.72,.81-.28*story,office);
      float mullion=smoothstep(.012,.032+edge.x,abs(f.x-.5));
      float shade=1.-.55*step(.88,story)*(1.-smoothstep(.32,.63,f.y));
      float ceiling=smoothstep(.61-edge.y,.72+edge.y,f.y);
      float lit=glass*step(.16,story)*step(lightSet,room)*(1.-ventilation*.90)*(1.-pier*.66);
      lit*=mix(.43,1.,mullion)*shade*(.46+.83*ceiling);
      lit=mix(lit,border*(1.-abs(face.y))*mix(.039,.115,office),distant);
      vec3 windowColor=mix(vec3(1.,.54,.26),vec3(.42,.75,1.),smoothstep(.24,.83,office*.52+story*.66+.31*narrow-residential*.19));
      float metalRib=.63+.37*smoothstep(.035,.19,f.y);
      float serviceGrille=.62+.26*smoothstep(.27,.59,fract(building.y*1.4))*(1.-distant);
      float cladding=mix(metalRib,serviceGrille,ventilation)*mix(1.,.68,pier)*(.90+room*.13);
      diffuseColor.rgb*=mix(cladding*(1.-drips*.37),.29+.11*office,glass);
      float sky=smoothstep(3.,210.,building.y);
      float reflectBand=smoothstep(.16,.9,cos((across+address)*.093))*.55+.45;
      diffuseColor.rgb+=glass*vec3(.009,.020,.035)*reflectBand*(.7+sky);
      diffuseColor.rgb*=1.+podium*(.18+.38*retail);`);
    shader.fragmentShader=shader.fragmentShader.replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
      totalEmissiveRadiance+=windowColor*lit*mix(.14+.69*room*room,.31,distant);
      totalEmissiveRadiance+=vec3(.013,.032,.061)*glass*reflectBand*(.19+.86*sky);`);
  };
  return mat;
}

function emissive(tone=1){
  return new THREE.MeshBasicMaterial({color:new THREE.Color().setRGB(tone,tone,tone)});
}

function landmarkMesh(parts){
  const vertices=[],coordinates=[],indices=[],colors=[],seams=[],owners=[];
  const center=ring=>ring.reduce((p,v)=>add(p,mul(v,1/ring.length)),[0,0,0]);
  const length=(a,b)=>Math.hypot(...sub(a,b));
  for(const {rings,color,tube,owner} of parts){
    const start=vertices.length/3,count=rings[0].length,stride=count+1;
    const hue=new THREE.Color(color),hueArray=hue.toArray();
    function vertex([x,y,z],u,v){vertices.push(x,y,-z);coordinates.push(u,v);colors.push(...hueArray);owners.push(owner);}
    const measure=Math.max(...rings.map(ring=>ring.reduce((sum,p,i)=>sum+length(p,ring[(i+1)%count]),0)));
    let along=0,last=center(rings[0]);
    for(const [i,ring] of rings.entries()){
      const next=center(ring);
      along+=length(last,next);
      last=next;
      for(let j=0;j<=count;j++){
        vertex(ring[j%count],j/count*measure,along);
        if(i===0||j===count)continue;
        const a=start+(i-1)*stride+j,b=a+stride;
        indices.push(a,a+1,b,a+1,b+1,b);
      }
      seams.push([start+i*stride,start+i*stride+count]);
    }
    if(tube)continue;
    for(const [n,ring] of [rings[0],rings.at(-1)].entries()){
      const base=vertices.length/3;
      vertex(center(ring),0,-1);
      for(const point of ring)vertex(point,0,-1);
      for(let i=0;i<count;i++){
        const a=base+1+i,b=base+1+(i+1)%count;
        indices.push(base,n===0?b:a,n===0?a:b);
      }
    }
  }
  const shape=new THREE.BufferGeometry();
  shape.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  shape.setAttribute("uv",new THREE.Float32BufferAttribute(coordinates,2));
  shape.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  shape.setAttribute("cityBuilding",new THREE.Float32BufferAttribute(owners,1));
  shape.setIndex(indices);shape.computeVertexNormals();
  const normals=shape.getAttribute("normal"),a=new THREE.Vector3(),b=new THREE.Vector3();
  for(const [left,right] of seams){
    a.fromBufferAttribute(normals,left).add(b.fromBufferAttribute(normals,right)).normalize();
    normals.setXYZ(left,a.x,a.y,a.z);normals.setXYZ(right,a.x,a.y,a.z);
  }
  const glass=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.39,metalness:.21});
  glass.onBeforeCompile=shader=>{
    shader.vertexShader="varying vec2 architectureUv;flat varying float tower;\n"+shader.vertexShader.replace(
      "#include <begin_vertex>","#include <begin_vertex>\narchitectureUv=uv;tower=cityBuilding;");
    shader.fragmentShader=`varying vec2 architectureUv;flat varying float tower;
      float roomSeed(vec2 p){
        vec3 v=fract(vec3(p.xyx)*.1031);v+=dot(v,v.yzx+33.33);
        return fract((v.x+v.y)*v.z);
      }
    `+shader.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
      vec2 t=architectureUv/vec2(4.25,4.75),c=floor(t),f=fract(t);
      vec2 derivative=fwidth(t),fuzz=clamp(derivative*.65,vec2(.02),vec2(.20));
      float side=step(0.,architectureUv.y);
      float pane=side*(1.-smoothstep(.431-fuzz.x,.431+fuzz.x,abs(f.x-.5)))*
        (1.-smoothstep(.338-fuzz.y,.338+fuzz.y,abs(f.y-.55)));
      float room=roomSeed(c+vec2(3.7,1.91)*tower),floorLight=roomSeed(vec2(c.y,tower));
      float distanceFade=smoothstep(.38,1.33,max(derivative.x,derivative.y));
      vec2 panel=fract(architectureUv/vec2(32.,45.));
      float bracing=smoothstep(.32,.46,abs(panel.x-.5));
      float machineDeck=smoothstep(.83,.90,panel.y);
      float maintenance=max(bracing*.58,machineDeck);
      float glazing=pane*(1.-maintenance);
      float lit=mix(pane*step(.87-.40*floorLight,room)*step(.18,floorLight)*(1.-maintenance*.96),side*.109,distanceFade);
      vec3 light=mix(vec3(.44,.80,1.),vec3(1.,.64,.33),step(.81,floorLight));
      float slat=smoothstep(.625-fuzz.y,.765+fuzz.y,f.y);
      float edge=1.-clamp(dot(normalize(vNormal),normalize(vViewPosition)),0.,1.);
      float band=pow(.5+.5*cos(architectureUv.x*.133+tower),4.);
      float sheen=side*pane*(.26+band*.76+edge*edge*1.15);
      diffuseColor.rgb*=mix(.8-machineDeck*.4,.14,pane*(1.-maintenance));
      diffuseColor.rgb+=vec3(.022,.018,.016)*maintenance*(.59+.41*step(.42,fract(architectureUv.x*.58)));
      diffuseColor.rgb+=vec3(.024,.041,.069)*sheen;
    `).replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
      totalEmissiveRadiance+=light*lit*mix((.12+.62*room)*(.42+slat*.93),.33,distanceFade)
        +sheen*mix(vec3(.019,.047,.092),vec3(.086,.023,.053),smoothstep(.74,1.,band));`);
  };
  const mesh=new THREE.Mesh(shape,glass);
  mesh.name="Tokyo sculptural towers";
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}

function signTexture(title,caption,accent,index){
  const canvas=document.createElement("canvas");canvas.width=512;canvas.height=144;
  const context=canvas.getContext("2d"),paper=index===0;
  if(index===2){
    const panel=context.createLinearGradient(0,0,510,140);
    panel.addColorStop(0,"#132d48");panel.addColorStop(.6,"#122235");panel.addColorStop(1,"#391938");
    context.fillStyle=panel;context.fillRect(0,0,512,144);
    context.strokeStyle="#58e7fc";context.lineWidth=2.6;
    context.shadowColor="#5adeff";context.shadowBlur=10;
    context.strokeRect(8,8,496,128);
    context.beginPath();
    context.moveTo(383,99);context.lineTo(410,48);context.lineTo(474,48);
    context.moveTo(405,105);context.lineTo(433,71);context.lineTo(475,71);
    context.stroke();
    context.shadowBlur=13;context.fillStyle="#e8feff";
    context.font="700 50px 'Yu Gothic UI','Microsoft YaHei',sans-serif";
    context.fillText(title,24,78,351);
    context.shadowColor="#ee6fbb";context.shadowBlur=7;context.fillStyle="#ffc9eb";
    context.font="700 21px monospace";context.fillText(caption,26,112,352);
    context.fillRect(378,121,105,2);
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
    return texture;
  }
  context.fillStyle=paper?"#d7e0e4":"#142334";context.fillRect(0,0,512,144);
  context.fillStyle=accent;
  context.strokeStyle=paper?"#3a495b":"#e2e6ed";context.lineWidth=3;
  if(index===0||index===3){
    for(let i=0;i<5;i++){
      context.beginPath();context.moveTo(403+i*16,-10);context.lineTo(326+i*17,110);context.lineTo(525,110+i*9);
      context.lineWidth=6;context.strokeStyle=i%2?accent:(paper?"#4d667e":"#b3b6d6");context.stroke();
    }
  }else if(index===1){
    context.beginPath();context.ellipse(426,76,68,92,-.8,0,Math.PI*2);context.fill();
    for(let i=0;i<4;i++){
      context.beginPath();context.ellipse(426,76,80-i*12,32+i*6,-.54,0,Math.PI*2);context.stroke();
    }
  }
  context.fillStyle=paper?"#1a2836":"#f0e5d6";context.font="700 49px 'Yu Gothic UI','Microsoft YaHei',sans-serif";
  context.fillText(title,27,80,300);
  context.font="700 20px monospace";context.fillText(caption,31,113,274);
  context.fillStyle=paper?"#f5f9ff":"#647484";
  for(let y=0;y<144;y+=5)context.fillRect(0,y,512,.65);
  const result=new THREE.CanvasTexture(canvas);result.colorSpace=THREE.SRGBColorSpace;
  return result;
}

const screenColors=["#438ccb","#ef544b","#e2ab43","#a75dc8"];
const labels=[["辰環網絡","ORIGINAL SIGNALS"],["雲脈義体","NEURAL REPAIR"],["新宿電気街","SHINJUKU SIGNAL"],["巡界運輸","BAY FREIGHT"]];

const neonPalette=[
  {tone:"#fa409f",light:"#ffe7fa",dark:"#2b0b32",title:"星屿",tag:"夜街電脳商会"},
  {tone:"#63e5ff",light:"#f2ffff",dark:"#09283c",title:"深藍",tag:"東京電気街"},
  {tone:"#ff934e",light:"#fff4ce",dark:"#311627",title:"月環",tag:"深夜劇場"},
  {tone:"#a58aff",light:"#f6efff",dark:"#160a3f",title:"環都",tag:"中央高速線"}
];

function neonTexture(i){
  const {tone,light,dark,title,tag}=neonPalette[i];
  const canvas=document.createElement("canvas");canvas.width=256;canvas.height=448;
  const c=canvas.getContext("2d"),gradient=c.createLinearGradient(0,0,200,448);
  gradient.addColorStop(0,dark);gradient.addColorStop(.46,i===1?"#174d67":"#592350");gradient.addColorStop(1,dark);
  c.fillStyle=gradient;c.fillRect(0,0,256,448);
  c.lineWidth=4;c.strokeStyle=tone;c.strokeRect(6,6,244,436);
  c.fillStyle=light;c.font="700 17px monospace";c.fillText("TOKYO / 0"+(i+2),18,34);
  c.save();c.translate(128,157);
  c.shadowBlur=14;c.shadowColor=tone;
  c.strokeStyle=tone;c.lineWidth=4;
  if(i===0){
    for(let n=0;n<6;n++){
      c.strokeStyle=n%2?light:tone;c.lineWidth=n%2?2:5;
      c.beginPath();c.ellipse(0,0,105-n*12,49+n*6,n*.34,0,Math.PI*2);c.stroke();
    }
    c.fillStyle=light;c.beginPath();c.arc(0,0,13,0,Math.PI*2);c.fill();
  }else if(i===1){
    for(let n=0;n<7;n++){
      const w=118-n*12;
      c.strokeRect(-w*.5,-w*.5,w,w);
      c.rotate(.23);
    }
    c.fillStyle=light;c.fillRect(-15,-15,30,30);
  }else if(i===2){
    const moon=c.createLinearGradient(0,-77,0,77);
    moon.addColorStop(0,light);moon.addColorStop(1,tone);
    c.fillStyle=moon;c.beginPath();c.arc(0,0,66,0,Math.PI*2);c.fill();
    c.clip();c.fillStyle=dark;
    for(let n=0;n<8;n++)c.fillRect(-85,5+n*8,170,2+n*.4);
  }else{
    for(let n=0;n<4;n++){
      c.strokeStyle=n%2?light:tone;
      c.beginPath();c.moveTo(-83,47-n*18);c.lineTo(0,-26-n*18);c.lineTo(83,47-n*18);c.stroke();
    }
  }
  c.restore();
  c.textAlign="center";c.shadowBlur=11;c.shadowColor=tone;
  c.fillStyle=light;c.font="900 80px 'Yu Gothic UI','Microsoft YaHei', sans-serif";c.fillText(title,128,319,230);
  c.fillStyle=tone;c.font="700 25px 'Yu Gothic UI','Microsoft YaHei',sans-serif";c.fillText(tag,128,365,220);
  c.shadowBlur=0;c.fillStyle=tone;
  for(let n=0;n<11;n++)c.fillRect(24+n*9,390,3+n%3,24);
  c.fillStyle=light;c.font="700 26px monospace";c.fillText("0"+(i+2),206,414);
  c.fillStyle="#ebedff";
  c.globalAlpha=.11;
  for(let y=0;y<448;y+=4)c.fillRect(0,y,256,1);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  texture.anisotropy=4;
  return texture;
}

function roadGlow(wet=false){
  const size=wet?128:64,mid=size/2;
  const canvas=document.createElement("canvas");canvas.width=size;canvas.height=size;
  const c=canvas.getContext("2d"),gradient=c.createRadialGradient(mid,mid,0,mid,mid,mid-1);
  gradient.addColorStop(0,"rgba(255,255,255,.72)");gradient.addColorStop(.38,"rgba(255,255,255,.23)");
  gradient.addColorStop(1,"rgba(255,255,255,0)");c.fillStyle=gradient;c.fillRect(0,0,64,64);
  if(wet){
    c.clearRect(0,0,size,size);
    const random=cityRandom(3201);
    for(let i=0;i<175;i++){
      const x=random()*size,y=random()*size,l=6+random()**2*57;
      c.fillStyle=`rgba(255,255,255,${.17+random()*.59})`;
      c.fillRect(x-l/2,y,l,1+random()*3);
    }
    c.globalCompositeOperation="destination-in";c.fillStyle=gradient;c.fillRect(0,0,size,size);
  }
  return new THREE.CanvasTexture(canvas);
}

function nightSky(){
  const direction=new THREE.Vector3(.075,.32,-.945).normalize();
  const right=new THREE.Vector3(0,1,0).cross(direction).normalize();
  const up=new THREE.Vector3().crossVectors(direction,right);
  const mat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{
    city:{value:0},moonDirection:{value:direction},moonRight:{value:right},moonUp:{value:up},
    fireClock:{value:0},disaster:{value:0},fireDistricts:{value:Array.from({length:skylineFireLimit},()=>new THREE.Vector4())},
    fireLayers:{value:Array.from({length:skylineFireLimit},()=>new THREE.Vector3())}
  },
    vertexShader:`varying vec3 direction;void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 direction;uniform float city;uniform vec3 moonDirection,moonRight,moonUp;
      uniform float fireClock,disaster;
      uniform vec4 fireDistricts[${skylineFireLimit}];
      uniform vec3 fireLayers[${skylineFireLimit}];
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 f=fract(p),i=floor(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);}
      float crater(vec2 p,vec2 center,float radius){
        vec2 q=(p-center)/radius;float r=length(q);
        float rim=(smoothstep(.76,.95,r)-smoothstep(.98,1.17,r))*(.55+.30*clamp(q.x-q.y,-1.,1.));
        return rim*.13-(1.-smoothstep(.20,.87,r))*.11;
      }
      void main(){
        vec3 d=normalize(direction);float h=max(d.y,0.);
        float town=max(0.,dot(d.xz,vec2(-.55,-.83)));
        vec3 color=mix(vec3(.031,.033,.051),vec3(.0032,.0054,.012),smoothstep(.0,.62,pow(h,.66)));
        color+=mix(vec3(.004,.008,.022),vec3(.046,.014,.042)*city+vec3(.014,.009,.017),town)*exp(-abs(d.y)*16.);
        vec2 p=d.xz/max(.12,d.y+.30)*2.7;
        float cloud=smoothstep(.30,.92,noise(p)*.72+noise(p*2.1)*.22+noise(p*5.3)*.06);
        color+=vec3(.012,.013,.023)*cloud*smoothstep(.01,.19,h)*(1.-smoothstep(.35,.86,h));
        float firelight=0.,smokeLight=0.,ash=0.;
        if(d.y>-.28&&d.y<.61){
          vec2 heading=d.xz/max(.001,length(d.xz));
          for(int i=0;i<${skylineFireLimit};i++){
            vec3 layer=fireLayers[i];
            if(layer.x<.005)continue;
            vec4 district=fireDistricts[i];
            float bearing=smoothstep(district.z,district.w,dot(heading,district.xy));
            float intensity=layer.x*mix(bearing,1.,layer.z);
            if(intensity<.005)continue;
            float above=d.y-layer.y;
            float band=(1.-smoothstep(.014,.126,abs(above-.018)));
            float lit=exp(-max(0.,above)*9.5)*smoothstep(-.11,.018,above);
            float column=smoothstep(.027,.19,above)*(1.-smoothstep(.22,.49,above));
            firelight+=intensity*band;
            smokeLight+=intensity*lit;
            ash+=intensity*column;
          }
        }
        if(firelight+smokeLight+ash>.004){
          vec2 plumeUV=vec2(atan(d.z,d.x)*5.5,d.y*13.);
          vec2 drift=vec2(fireClock*.041,-fireClock*.062);
          float billow=noise(plumeUV+drift);
          float detail=noise(plumeUV*2.4+drift*1.5+vec2(2.6,3.));
          float curls=smoothstep(.24,.84,billow*.72+detail*.28);
          float underglow=(1.-exp(-firelight*1.30))*(.37+.55*curls);
          float scatter=(1.-exp(-smokeLight*1.38))*(.19+.40*curls);
          ash=(1.-exp(-ash*1.20))*smoothstep(.14,.78,billow*.66+detail*.34);
          color=mix(color,vec3(.013,.008,.007),ash*.72);
          color+=vec3(1.17,.277,.032)*underglow+vec3(.54,.143,.035)*scatter;
        }
        if(disaster>.01&&h<.67){
          float ceiling=cloud*.7+.3*noise(p*1.4-vec2(.04,.018)*fireClock);
          float bounce=disaster*city*(1.-smoothstep(.03,.67,h));
          color=mix(color,vec3(.018,.008,.009),bounce*ceiling*.62);
          color+=vec3(.143,.024,.005)*bounce*(.26+.85*ceiling);
        }
        // Advected smoke crosses the disc as fires grow beyond the skyline.
        vec2 drift=p*1.27-vec2(.064,.02)*fireClock;
        float driftMask=cloud*.32+noise(drift)*.44+noise(drift*2.4+2.7)*.24;
        float veil=smoothstep(.33,.76,driftMask)*disaster*city*(1.-smoothstep(.18,.81,h));
        color=mix(color,vec3(.035,.012,.015)+.14*color,.57*veil);
        float facing=max(0.,dot(d,moonDirection));
        color+=(vec3(.027,.047,.078)*pow(facing,240.)+vec3(.008,.012,.022)*pow(facing,47.))*(1.-ash*.63);
        if(facing>.991){
          vec2 q=vec2(dot(d,moonRight),dot(d,moonUp))/.101;
          float r=length(q);
          float rim=max(.005,fwidth(r)*.78);
          float disc=1.-smoothstep(1.-rim,1.+rim,r);
          if(disc>0.){
            float shade=sqrt(max(0.,1.-r*r));
            vec2 surface=q+q*shade*.19;
            float salt=noise(surface*4.3+vec2(3.7,2.8))*.63+
              noise(surface*9.4-vec2(1.8,4.9))*.25+noise(surface*23.+2.)*.12;
            float basin=smoothstep(.28,.70,salt);
            float textureDetail=noise(surface*77.+vec2(1.8,9.3))*.065;
            textureDetail+=crater(q,vec2(-.29,-.42),.19);
            textureDetail+=crater(q,vec2(.31,.28),.135);
            textureDetail+=crater(q,vec2(-.55,.37),.089);
            textureDetail+=crater(q,vec2(.28,-.23),.058);
            vec3 moon=mix(vec3(.29,.34,.44),vec3(1.65,1.53,1.32),.33+.64*basin+textureDetail);
            moon*=.83+.17*shade;
            color=mix(color,moon,disc*(1.-cloud*.065)*(1.-ash*.76)*(1.-.95*veil));
          }
        }
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
  // Draw after opaque streets and water so depth testing skips hidden sky.
  const dome=new THREE.Mesh(new THREE.SphereGeometry(12000,28,16),mat);dome.frustumCulled=false;dome.renderOrder=4;
  return dome;
}

function nightWater(){
  const {bridge}=TOKYO,glints=[];
  const bayRoad=TOKYO_SPAN_ROUTES.at(-1);
  for(const {x,id} of TOKYO_BRIDGE_TOWERS)for(const side of [-14,14])glints.push([x,bridge.towerHeight,bridge.z+side,1,id]);
  for(let n=1;n<=5;n++){
    const x=bridge.start+(bridge.end-bridge.start)*n/6;
    glints.push([x,48,bridge.z,2,tokyoSpanAt(bayRoad,x).id]);
  }
  for(const z of [-360,-132,180,358,916,1120,1300])glints.push([TOKYO.waterfront-2,23,z,0]);
  const sources=glints.map(([x,h,z,kind])=>new THREE.Vector4(x,h,-z-TOKYO.z,kind));
  const brightness=new Float32Array(sources.length).fill(1);
  const material=new THREE.ShaderMaterial({uniforms:{clock:{value:0},sources:{value:sources},brightness:{value:brightness}},
    vertexShader:`varying vec3 world;void main(){world=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}`,
    fragmentShader:`uniform float clock;uniform vec4 sources[${sources.length}];uniform float brightness[${sources.length}];varying vec3 world;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 f=fract(p),i=floor(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);}
      void main(){
        vec3 delta=world-cameraPosition;
        float range=length(delta.xz),dist=length(delta),eye=max(1.,cameraPosition.y);
        vec2 waterRay=delta.xz/max(range,1.),across=vec2(-waterRay.y,waterRay.x);
        vec2 p=mat2(.79,.61,-.61,.79)*world.xz;
        float broad=noise(p*.025+vec2(clock*.21,-clock*.15))-.5;
        float swell=noise(p*vec2(.13,.32)+vec2(-clock*.54,clock*.30));
        float detail=noise(mat2(.55,-.83,.83,.55)*p*vec2(.33,.64)+vec2(.28,.69)*clock);
        float wave=.54*swell+.34*detail+.12*broad;
        float fresnel=.06+.94*pow(1.-max(0.,normalize(-delta).y),3.6);
        vec3 water=mix(vec3(.0038,.006,.013),vec3(.018,.022,.038),fresnel*(.63+wave*.48));
        vec3 reflection=vec3(0.);
        for(int i=0;i<${sources.length};i++){
          vec4 source=sources[i];vec2 ray=source.xz-cameraPosition.xz;
          float height=eye*(dot(ray,waterRay)/max(1.,range)-1.);
          if(height<=-3.||height>=source.y)continue;
          float crossRay=abs(dot(ray,across)+broad*13.+(swell-.5)*(4.+height*.16));
          float width=source.w==1.?4.4:6.5;
          float spill=exp(-crossRay*crossRay/(width*width+max(0.,height)*2.5));
          spill*=smoothstep(-3.,3.,height)*(1.-smoothstep(source.y*.67,source.y,height));
          vec3 tint=source.w==1.?vec3(.47,.58,.75):source.w==2.?vec3(.24,.31,.45):vec3(.31,.16,.07);
          reflection+=tint*spill*brightness[i];
        }
        float flicker=smoothstep(.06,.76,wave)*.72+.16;
        water+=reflection*flicker*fresnel;
        float fog=1.-exp(-dist*.00026);
        gl_FragColor=vec4(mix(water,vec3(.024,.026,.040),fog*.74),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(16000,16000).rotateX(-Math.PI/2),material);
  mesh.renderOrder=3;
  let revision=-1;
  return {mesh,update(sim,clock){
    material.uniforms.clock.value=clock;
    if(revision===sim.cityDamage.revision)return;
    revision=sim.cityDamage.revision;
    glints.forEach(([, , , , id],i)=>{
      brightness[i]=(sim.cityDamage.buildings.get(id)?.integrity??100)/100;
    });
  }};
}

export function createTokyoCity(scene,runwayLight){
  const root=new THREE.Group();root.name="Tokyo Night";root.position.z=-TOKYO.z;root.visible=false;scene.add(root);
  const fire=createTokyoFire(root),damageLook=createTokyoDamageLook(fire.heatTexture),footing=createTokyoFooting(root);
  const exposed=createExposedFloors(root,damageLook);
  const sky=nightSky(),water=nightWater();root.add(sky,water.mesh);
  const boxShape=new THREE.BoxGeometry(1,1,1),rodShape=new THREE.CylinderGeometry(.5,.5,1,6);
  const corner=.5-TOKYO_CHAMFER;
  const outline=[[-corner,-.5],[corner,-.5],[.5,-corner],[.5,corner],
    [corner,.5],[-corner,.5],[-.5,corner],[-.5,-corner]];
  const cutShape=new THREE.Shape(outline.map(([x,z])=>new THREE.Vector2(x,z)));
  const prism=new THREE.ExtrudeGeometry(cutShape,{depth:1,bevelEnabled:false,steps:1})
    .rotateX(-Math.PI/2).translate(0,-.5,0);
  const planeShape=new THREE.PlaneGeometry(1,1),floorShape=planeShape.clone().rotateX(-Math.PI/2);
  const pos=new THREE.Vector3(),scale=new THREE.Vector3(),q=new THREE.Quaternion(),tilt=new THREE.Quaternion(),matrix=new THREE.Matrix4();
  const col=new THREE.Color(),up=new THREE.Vector3(0,1,0),acrossAxis=new THREE.Vector3(1,0,0),forwardAxis=new THREE.Vector3(0,0,1),direction=new THREE.Vector3();
  const random=cityRandom(8972);
  const shells=[],towerSections=[],towerTrim=[],concrete=[],metal=[],lights=[],markings=[],rods=[],haze=[],wetNeon=[],buildingContact=[];
  const signs=labels.map(()=>[]),neon=neonPalette.map(()=>[]),seaBeacons=[];
  const sculpted=[];
  let owner=-1;
  function box(list,x,y,z,w,h,d,color,rotation=0){
    list.push({x,y,z,w,h,d,color,rotation,owner});
  }
  function beam(list,a,b,w,color){
    list.push({x:(a[0]+b[0])/2,y:(a[1]+b[1])/2,z:(a[2]+b[2])/2,w,h:Math.hypot(...sub(b,a)),d:w,color,axis:sub(b,a),owner});
  }
  function write(mesh,i,e){
    pos.set(e.x,e.y,-e.z);scale.set(e.w,e.h,e.d);
    if(e.axis)q.setFromUnitVectors(up,direction.set(e.axis[0],e.axis[1],-e.axis[2]).normalize());
    else{
      q.setFromAxisAngle(up,e.rotation||0);
      if(e.pitch)q.multiply(tilt.setFromAxisAngle(acrossAxis,e.pitch));
      if(e.roll)q.multiply(tilt.setFromAxisAngle(forwardAxis,e.roll));
    }
    mesh.setMatrixAt(i,matrix.compose(pos,q,scale));
    if(e.color!==undefined)mesh.setColorAt(i,col.set(e.color));
  }
  const damageMaterials=new Map();
  function batch(name,shape,material,items,shadows=false,kind=null){
    const breakable=kind&&items.some(e=>e.owner>=0);
    if(breakable){
      shape=shape.clone();
      shape.setAttribute("cityBuilding",new THREE.InstancedBufferAttribute(Float32Array.from(items,e=>e.owner??-1),1));
      if(!damageMaterials.has(material)){
        const template=material.clone();
        template.onBeforeCompile=material.onBeforeCompile;
        damageMaterials.set(material,template);
        damageLook.materialDamage(material,kind);
      }
    }
    const mesh=new THREE.InstancedMesh(shape,material,items.length);mesh.name=name;
    if(breakable)mesh.customDepthMaterial=kind==="wall"?damageLook.wallDepth:damageLook.depth;
    items.forEach((e,i)=>write(mesh,i,e));
    mesh.instanceMatrix.needsUpdate=true;mesh.receiveShadow=shadows;root.add(mesh);
    if(breakable)damageLook.register(mesh,kind,root,damageMaterials.get(material));
    return mesh;
  }
  function masonry(name,shape,material,items,shadows=true){
    const geometry=shape.clone();
    geometry.setAttribute("buildingStyle",new THREE.InstancedBufferAttribute(Float32Array.from(items,e=>e.style??1),1));
    const mesh=batch(name,geometry,material,items,shadows,"wall");
    mesh.castShadow=shadows;
    mesh.computeBoundingSphere();
    return mesh;
  }
  function facadeDistricts(material,items){
    const districts=new Map();
    for(const item of items){
      const key=item.z>1930?"north":item.z< -1450?"shore":item.x< -1450?"west":item.x>1450?"east":"center";
      if(!districts.has(key))districts.set(key,[]);
      districts.get(key).push(item);
    }
    for(const [key,facades] of districts){
      masonry("Tokyo facade "+key,boxShape,material,facades,key==="center");
    }
  }
  const grade=TOKYO.grade;
  const asphalt=createTokyoAsphalt(fire.heatTexture);
  const groundMat=asphalt.material;
  for(const [left,right,near,far] of TOKYO_DISTRICTS){
    const w=right-left,d=far-near,x=(right+left)/2,z=(near+far)/2;
    const ground=new THREE.Mesh(new THREE.PlaneGeometry(w,d).rotateX(-Math.PI/2),groundMat);
    ground.position.set(x,grade,-z);
    ground.receiveShadow=true;root.add(ground);
    for(const edge of [left,right])box(concrete,edge,.2,z,5,4.8,d,0x46494d);
    for(const edge of [near,far])box(concrete,x,.2,edge,w,4.8,5,0x46494d);
  }

  const styles=[0x394852,0x303b43,0x545354,0x47434a];
  const panels=[0x6c6d5f,0x6d8790,0x7e756b,0x73585a];
  // Separate groups of storeys share one existing facade draw call. During a
  // fall the crush plane can reach each band independently of the roof.
  function stackedWall(list,x,y,z,w,h,d,tone,style,detail){
    const bands=detail?Math.min(9,Math.max(1,Math.ceil(h/24))):1;
    const rise=h/bands;
    for(let level=0;level<bands;level++){
      box(list,x,y+(level+.5)*rise,z,w,rise,d,tone);
      list.at(-1).style=style;
    }
  }
  const districtLights=[0x5dd5b7,0x9cdbf0,0xf4a642,0xf76db0];
  const arcades=createTokyoArcades({box,batch,metal,lights,wetNeon});
  function storefront(b,index){
    const side=b.x<0?1:-1,x=b.x+side*b.w*.49,z=b.z-b.d*.055;
    const lit=b.x<0?0xffb050:0x65d5ee;
    const trace=b.style===3?0xff65a4:lit,length=b.d*.60;
    box(metal,x+side*1.45,grade+8.8,z,4.8,1.65,length,0x45434a);
    box(lights,x+side*3.95,grade+8.86,z,.27,.44,length*.96,trace);
    for(let i=0;i<5;i++){
      const lane=z+(i-2)*length/5;
      box(concrete,x,grade+4.7,lane,1.3,8.1,length*.18,0x353138);
      box(lights,x+side*.70,grade+4.05,lane,.24,3.2,length*.12,i%3===2?trace:0xce9c65);
      box(metal,x+side*2.85,grade+4.2,lane-length*.083,.46,8.45,.57,0x67616a);
    }
    const label=(index+b.style)%labels.length;
    box(metal,x+side*1.17,grade+13,z,1.92,7.7,Math.min(29,length*.78),0x332e35);
    box(signs[label],x+side*2.16,grade+13.1,z,Math.min(28,length*.76),6.8,1,undefined,side*Math.PI/2);
    box(wetNeon,x+side*13,grade+.064,z,44,1,length*.71,trace,Math.PI/2);
  }

  function services(part,style,index,near){
    const {x,y,z,w,h,d}=part,top=y+h;
    const paint=panels[style],marker=districtLights[style];
    const setback=index%2===0?1:-1;
    const {x:cx,z:cz,h:plant}=tokyoRoofPlant(part,index);
    box(concrete,cx,top+plant*.46,cz,w*.37,plant,d*.34,0x45454c);
    box(metal,cx,top+plant*.94,cz,w*.40,.76,d*.37,paint);
    if(near){
      for(const side of [-1,1]){
        box(metal,cx+side*w*.112,top+plant*.99,cz,.086*w,1.66,d*.19,0x393f48);
        box(metal,x+side*w*.32,top+1.20,z+d*.24,w*.16,2.36,d*.23,0x55545b);
      }
      box(lights,cx,top+plant*.85,cz-d*.171,w*.29,.37,.57,marker);
    }
    if(index%4===0&&h>8){
      const mast=8+(index%5)*2.2,ax=x+setback*w*.24,az=z+d*.18;
      beam(rods,[ax,top+.19,az],[ax,top+mast,az],Math.max(.60,w*.023),0x686771);
      box(lights,ax,top+mast,az,1.36,.90,1.36,0xff5a4d);
      if(near)beam(metal,[ax-3.8,top+mast*.62,az],[ax+3.8,top+mast*.62,az],.55,paint);
    }
  }

  function facadeServices(b,index){
    const side=b.x<0?1:-1,x=b.x+side*b.w*.505,span=b.d*.46;
    const z=b.z+(index%2===0?-.09:.08)*b.d;
    const top=grade+Math.min(67,b.h*.30),lower=grade+12.3;
    const trim=b.x<0?0xb08855:0x607e8a;
    const riser=z+span*.49;
    for(const [i,offset] of [-3.2,0,3.2].entries()){
      const tube=x+side*(1.2+i*.92),y=top+offset,w=1.2+i*.19;
      beam(rods,[tube,lower,riser+i*1.1],[tube,y-2,riser+i*1.1],w,trim);
      beam(rods,[tube,y-2,riser+i*1.1],[tube,y,riser+i*1.1-2.1],w,trim);
      beam(rods,[tube,y,riser+i*1.1-2.1],[tube,y,riser-span*.71],w,trim);
      box(metal,tube,lower+5.4,riser+i*1.1,w+1.3,.8,w+1.1,0x484858);
    }
    box(metal,x+side*1.30,lower+1.4,riser,2.97,4.1,7.8,0x34343d);
    box(lights,x+side*2.85,lower+1.6,riser,.32,.57,2.45,0xffaa61);
    if(index>3)return;
    const panel=(index===0||index===3)?2:0,h=14+index%2*3;
    const along=z-span*.14,y=top+11;
    const front=x+side*(1.43+index%2*.9),width=Math.min(49,b.d*.42);
    box(metal,front,y,along,2.7,h+3,width+3,0x24272f);
    box(signs[panel],front+side*1.42,y,along,width,h,1,undefined,side*Math.PI/2);
    box(lights,front+side*1.43,y-h*.55,along,.36,.39,width,b.x<0?0xefb246:0x81c6df);
    for(const a of [-1,1]){
      beam(metal,[front,y-h*.44,along+a*width*.30],[front-side*b.w*.19,y-h*.84,along+a*width*.25],1.37,0x5c5b62);
    }
  }

  function flank(part,style,index){
    const {x,y,z,w,h,d}=part,top=y+h;
    const face=z-d*.5,steel=panels[style],residential=style===2,marker=districtLights[style];
    if(h<12)return;
    for(const side of [-1,1]){
      const a=x+side*w*.354,throat=x+side*(w*.5+.60);
      box(metal,a,y+h*.54,face-.69,w*(residential?.080:.049),h*.93,1.8,steel);
      if(!residential)box(lights,a,y+h*.64,face-1.62,.49,h*.49,.61,marker);
      box(metal,throat,y+h*.53,z-d*.31,1.14,h*.92,1.45,steel);
      box(metal,throat,y+h*.52,z+d*.26,.83,h*.90,.93,0x383943);
    }
    const pace=residential?9.4:Math.max(17,h*.32);
    for(let level=y+pace*.73;level<top-2;level+=pace){
      box(concrete,x,level,face-.62,w*.93,.74,2.25,steel);
      if(residential)box(metal,x,level+.84,face-1.69,w*.89,.34,.63,0x4b4a4f);
    }
    if(residential||index%3===0){
      const sign=index%labels.length,a=x+w*.11,level=y+Math.min(h*.62,37);
      box(metal,a,level,face-1.05,w*.76,Math.min(13,h*.45),2.05,0x33323a);
      box(signs[sign],a,level,face-2.13,w*.70,Math.min(11,h*.39),1);
    }
  }
  function industrialTower(b,index){
    const parts=tokyoBuildingMasses(b),front=Math.sign(-b.x)||1,focal=index<12;
    const scheme=focal?(b.x<0?0:1):(index%3+1),primary=neonPalette[scheme].tone;
    const secondary=neonPalette[(scheme+2)%4].tone;
    const cladding=[0x51586b,0x485160,0x535971,0x615763];
    box(concrete,b.x,grade+.26,b.z,b.w+10,.52,b.d+12,0x4e4c57);
    if(focal)box(buildingContact,b.x,grade+.025,b.z,b.w+31,1,b.d+35,0x09090e);
    for(const [i,part] of parts.entries()){
      const {x,y,z,w,d,h}=part,top=y+h;
      const tint=i%3===1?cladding[b.style]:styles[b.style];
      stackedWall(towerSections,x,y,z,w,h,d,tint,b.style,focal);
      box(towerTrim,x,top-.44,z,w+2.25,2.7,d+2.25,0x484950);
      if(i===0||i===2||i===parts.length-1){
        const border=(u,v)=>[x+u*(w+2.3),top+.83,z+v*(d+2.3)];
        for(let j=0;j<outline.length;j++){
          if((j+i)%3===1)continue;
          const a=border(...outline[j]),c=border(...outline[(j+1)%outline.length]);
          beam(lights,a,c,focal?.56:.38,i%3===2?secondary:primary);
        }
      }
      if(focal&&i>0&&i%2===0){
        for(const side of [-1,1]){
          const u=x+front*(w/2-.8),v=z+side*d*.24;
          box(metal,u,y+h*.53,v,1.7,h*.92,2.4,0x848697);
          box(lights,u+front*.9,y+h*.83,v,.4,h*.20,.64,primary);
          box(metal,x+side*w*.28,top+1.05,z-d*.21,w*.15,2.1,d*.25,0x3c4354);
        }
      }
    }
    // The exposed braces carry the projecting sections back to their narrower cores.
    if(focal&&b.form!=="fork"){
      const core=parts[1],pod=parts[2],y=pod.y-.28;
      for(const side of [-1,1]){
        const p=[core.x+front*core.w*.50,core.y+1.6,core.z+side*core.d*.29];
        const q=[pod.x+front*(pod.w*.5+1.15),y,pod.z+side*pod.d*.30];
        beam(metal,p,q,2.55,0x8a8e9d);
        beam(metal,[p[0]-front*3,p[1]+3,p[2]+side*4],[q[0],q[1]-.57,q[2]+side*3.4],1.45,0x4d5773);
        beam(lights,[q[0]+front*.58,q[1]+1.6,q[2]],[q[0]+front*.58,q[1]+1.6,q[2]+side*5.6],.43,secondary);
      }
      if(b.form==="brace"){
        const x=b.x+front*parts[0].w*.47;
        for(const dir of [-1,1]){
          const left=b.z-dir*b.d*.32,right=b.z+dir*b.d*.32;
          beam(metal,[x,grade+11,left],[x+front*1.2,b.h*.77,right],2.20,0x727e91);
          const k=.37;
          beam(lights,[x+front*.75,b.h*.77*k,left+(right-left)*.32],
            [x+front*1.61,b.h*.77*.69,left+(right-left)*.68],.50,primary);
        }
      }
    }
    const peak=parts.reduce((roof,p)=>p.top>roof.top?p:roof);
    if(focal||b.h>173){
      for(const [k,side] of [-1,1].entries()){
        const rise=5+b.h*(k===0?.07:.046),x=peak.x+side*peak.w*.27,z=peak.z+peak.d*.09;
        beam(rods,[x,peak.top-.3,z],[x,peak.top+rise,z],k===0?1.25:.68,0x57677c);
        box(lights,x,peak.top+rise,z,1.4,.73,1.4,k===0?0xff5a61:primary);
      }
    }
    if(focal&&(b.form==="fork"||b.form==="brace")){
      const hm=Math.max(1.5,b.h*.014);
      for(const side of [-1,1]){
        const x=peak.x+side*peak.w*.27,z=peak.z-peak.d*.17;
        box(metal,x,peak.top+hm*.5,z,peak.w*.22,hm,peak.d*.37,0x566275);
        box(lights,x,peak.top+hm*.86,z-peak.d*.188,peak.w*.11,.55,.63,side<0?primary:secondary);
        for(let vane=-1;vane<=1;vane++){
          box(metal,x+vane*peak.w*.056,peak.top+hm*.8,z,.36,hm*.57,peak.d*.34,0x7c8391);
        }
      }
    }
    const base=parts[0],street=base.x+front*(base.w*.5+.27),near=base.z-base.d*.5;
    box(metal,street+front*1.7,grade+10.8,b.z,4,1.05,base.d*.64,0x424458);
    box(lights,street+front*3.61,grade+10.65,b.z,.39,.44,base.d*.63,primary);
    for(let j=0;j<(focal?6:3);j++){
      const spacing=base.d*(focal?.108:.20),z=b.z+(j-(focal?2.5:1))*spacing;
      box(metal,street,grade+4.9,z,.56,7.2,spacing*.86,0x48545f);
      box(lights,street+front*.35,grade+4.8,z,.21,4.6,spacing*.60,j%3===1?secondary:0x96a0a6);
    }
    if(focal){
      const panel=parts[b.form==="fork"?1:2],panelX=panel.x+front*(panel.w*.50+.42);
      const y=panel.y+panel.h*.48,z=panel.z+panel.d*.11;
      const w=Math.min(36,panel.d*.40),h=Math.max(15,Math.min(56,panel.h*.84));
      box(metal,panelX,y,z,1.32,h+2.5,w+2.5,0x202631);
      box(neon[scheme],panelX+front*.73,y,z,w,h,1,undefined,front*Math.PI/2);
      box(neon[(scheme+2)%4],base.x+base.w*.095,base.y+base.h*.54,near-.21,
        base.w*.45,base.h*.73,1);
      box(wetNeon,street+front*17,grade+.062,b.z,62,1,base.d*.63,primary,Math.PI/2);
      box(wetNeon,base.x,grade+.064,near-11,base.w*.98,1,51,secondary);
      if(b.form==="superblock"||b.style===2)facadeServices(b,index);
    }
    services(peak,b.style,index,focal);
  }

  TOKYO_BLOCKS.forEach((b,i)=>{
    owner=b.id;
    const model=tokyoLandmark(b,grade);
    if(model){
      sculpted.push(...model.parts.map(part=>({...part,owner})));
      for(const rail of model.rails)for(let j=1;j<rail.points.length;j++){
        beam(rail.frame?metal:lights,rail.points[j-1],rail.points[j],rail.width,rail.color);
      }
      if(i<12){
        const scheme=b.x<0?0:1,tone=neonPalette[scheme].tone,sign=b.x<0?1:-1;
        // The lower ring bulges beyond the tower footprint. Mount the screen
        // clear of the curved glass and above the shopping arcade's canopy.
        const x=b.x+sign*(b.w*.53+1.8),z=b.z-sign*b.d*.035;
        box(metal,x,grade+23.5,z,1.38,24,18,0x464353);
        box(neon[scheme],x+sign*.82,grade+23.5,z,16,21,1,undefined,sign*Math.PI/2);
        for(const y of [13,34]){
          beam(metal,[x,grade+y,z],[x-sign*b.w*.25,grade+y,z],1.35,0x657280);
        }
        box(wetNeon,x+sign*18,grade+.062,z,57,1,b.d*.72,tone,Math.PI/2);
        box(buildingContact,b.x,grade+.025,b.z,b.w+32,1,b.d+35,0x0a0a10);
        arcades.add(b);
        facadeServices(b,i);
      }
      return;
    }
    if(b.form){industrialTower(b,i);return;}
    const close=b.x>-670&&b.x<725&&b.z>-730&&b.z<1080;
    const mid=Math.abs(b.x)<1330&&b.z>-1460&&b.z<1660;
    const parts=tokyoBuildingMasses(b),peak=parts.at(-1),base=parts[0];
    for(const [tier,part] of parts.entries()){
      const {x,y,z,w,h,d}=part;
      const tint=tier===1||(!mid&&tier===0)?styles[b.style]:panels[b.style];
      stackedWall(shells,x,y,z,w,h,d,tint,b.style,close);
      if(close||mid&&tier===0)box(concrete,x,y+h-.21,z,w+.99,Math.min(2.1,1.07+h*.013),d+.99,0x47474e);
    }
    if(hasTokyoRoofPlant(b,i))services(peak,b.style,i,close);
    if(close){
      box(concrete,b.x,grade+.26,b.z,b.w+12,.52,b.d+12,0x4e4d52);
      box(buildingContact,b.x,grade+.025,b.z,32+b.w,1,35+b.d,0x09090e);
      flank(parts[1]??base,b.style,i);
      if(Math.abs(b.x)<412&&Math.abs(b.z)<720)arcades.add(b);
      else if(b.style===3||i%8===1)storefront(b,i);
      else box(concrete,b.x,grade+7.4,b.z,b.w+1.4,1.35,b.d+1.4,panels[b.style]);
    }
  });
  owner=-1;
  addTokyoRooftops({batch,metal,lights});

  for(const {id,x,y,z,w,h,d} of TOKYO_LINK_STRUCTURES){
    owner=id;
    box(shells,x,y+h*.52,z,w,h*.60,d,0x46596e);
    box(metal,x,y+h*.07,z,w+1.5,2,d,0x424957);
    box(metal,x,y+h*.90,z,w+.8,2.2,d,0x687686);
    for(const side of [-1,1]){
      const wall=x+side*w*.51;
      box(lights,wall,y+h*.27,z,.53,.46,d*.99,side>0?0x8fbfe6:0x4bbaac);
      box(metal,wall,y+h*.64,z,.33,.55,d,0x536170);
      beam(rods,[wall-side*.62,y-1.1,z-d*.49],[wall-side*.62,y-1.1,z+d*.49],.86,
        side>0?0x877973:0x5e7176);
      for(let along=-d*.46;along<d*.46;along+=11){
        box(metal,wall,y+h*.50,z+along,.51,h*.83,.61,0x7c8994);
      }
      for(let along=-d*.40;along<d*.44;along+=32){
        beam(metal,[wall,y+h*.12,z+along],[wall,y+h*.86,z+along+9],1.29,0x717c87);
        box(metal,wall,y-1,z+along,1.64,1.58,.64,0x424651);
      }
    }
  }
  owner=-1;

  const junctions=[-263,-29,174,333];
  const paint=(x,z,w,d,color=0xb8b3b0)=>box(markings,x,grade+.038,z,w,1,d,color);
  for(const x of [-71,-45,-17,17,45,71]){
    for(let z=TOKYO.south+40;z<481;z+=23){
      if(junctions.some(c=>Math.abs(z-c)<40))continue;
      const edge=Math.abs(x)===71;
      paint(x,z,edge?.67:.42,edge?21:9,Math.abs(x)===17?0xd29c65:0x9a9b9a);
    }
  }
  for(const z of junctions){
    for(const offset of [-24,24])for(let x=-68;x<=68;x+=5.1)paint(x,z+offset,2.49,10);
    for(const x of [-82,82])for(let t=-17;t<=17;t+=5.1)paint(x,z+t,9,2.49);
    for(const side of [-1,1]){
      paint(side*37,z-side*34,62,.65);
      paint(side*93,z,1,34);
      for(let j=0;j<5;j++){
        const r=j*2.4;
        paint(side*(68+r),z-side*37,.55,8-(j%3)*1.25,0xdca980);
      }
    }
  }
  for(let x=-412;x<1600;x+=99){
    if(Math.abs(x)<95)continue;
    for(let z=-1340;z<1900;z+=30)paint(x,z,.36,11,0x8e887e);
  }
  for(let z=-1344;z<1850;z+=123){
    for(let x=-505;x<1910;x+=24)if(Math.abs(x)>95)paint(x,z,8,.36,0x8e887e);
  }
  for(const x of [-88,88]){
    for(const z of [-396,-147,65,277]){
      box(concrete,x,grade+.33,z,5,.66,79,0x53545a);
      for(const side of [-1,1])paint(x+side*2.8,z,.29,76,0x77716c);
    }
  }
  const streetImpact=createStreetImpact({rods,metal,lights,haze});
  function lamp(x,z,y,side){
    const top=y+10.5;
    // Elevated masts already follow their individual bridge spans.
    const finish=owner<0?streetImpact.start("lamp",x,z,sweepLampCut(x,z,y)):null;
    beam(rods,[x,y,z],[x,top,z],.36,0x484852);
    beam(rods,[x,top-1,z],[x+side*3.6,top,z],.23,0x585963);
    box(metal,x+side*3.6,top+.18,z,1.8,.5,.91,0x535461);
    box(lights,x+side*3.6,top-.12,z,1.64,.21,.78,0xffc77b);
    box(haze,x+side*4.2,y+.048,z,25,1,29,0xa66c45);
    finish?.();
  }
  for(const x of [-86,86])for(let z=-1217;z<=927;z+=68){
    if(junctions.some(c=>Math.abs(z-c)<32))continue;
    lamp(x,z,grade,-Math.sign(x));
  }
  for(const x of [-75,75])for(let z=TOKYO.south+97;z<-1240;z+=103)lamp(x,z,grade,-Math.sign(x));
  for(const x of [-90,90])for(const z of junctions){
    const side=Math.sign(x);
    const finish=streetImpact.start("signal",x,z-31);
    beam(rods,[x,grade,z-31],[x,grade+10,z-31],.38,0x565762);
    beam(rods,[x,grade+10,z-31],[x-side*13,grade+10,z-31],.29,0x444851);
    box(metal,x-side*13,grade+9.4,z-31,2.5,1.08,.55,0x333438);
    box(lights,x-side*12.2,grade+9.4,z-31.32,.54,.64,.24,z>0?0x54c69c:0xff3f3f);
    box(haze,x-side*12.2,grade+.067,z-31,7,1,14,z>0?0x226d66:0x913730);
    finish();
    box(metal,x+side*3,grade+.85,z+34,3.6,1.7,1.2,0x50515d);
    for(let j=0;j<9;j++){
      const corner=z+44+j*2.5;
      box(rods,x+side*2.8,grade+.67,corner,.26,1.34,.26,0x717186);
      if(j===0||j===8)box(lights,x+side*2.8,grade+1.38,corner,.32,.12,.34,0xb3e6e1);
    }
  }
  for(const z of [-530,-359,-170,93,189,347,843,1092,1312,1498]){
    const x=TOKYO.waterfront+12;
    lamp(x,z,grade,1);
    box(metal,x-7,grade+1.5,z,1.1,.29,159,0x66636c);
    for(let d=-62;d<=62;d+=22)box(rods,x-7,grade+.75,z+d,.27,1.5,.27,0x646168);
  }
  const streets=createTokyoStreets({batch,box,concrete,metal,lights,markings,haze,
    contacts:buildingContact,junctions,streetImpact});
  // Small pools of warm light mark arterials in the wider city, without per-lamp light objects.
  for(const [left,right,near,far] of TOKYO_DISTRICTS.slice(0,4)){
    const routes=[left+17,left+(right-left)*.43,right-21];
    for(const x of routes)for(let z=near+30;z<far-27;z+=66){
      if(x===left+17&&left===TOKYO.waterfront&&Math.abs(z-TOKYO.bridge.z)<41)continue;
      const finish=streetImpact.start("pool",x,z);
      box(lights,x,grade+9,z,1.1,.39,1.34,0xffac65);
      box(haze,x,grade+.048,z,21,1,53,0xc58254);
      finish();
    }
    for(const z of [near+20,far-17])for(let x=left+41;x<right-20;x+=80){
      const finish=streetImpact.start("pool",x,z);
      box(lights,x,grade+9,z,1.37,.34,1.1,0xffad72);
      box(haze,x,grade+.048,z,59,1,24,0xb6714d);
      finish();
    }
  }

  const tower=TOKYO.tower,TW=tower.width;
  owner=TOKYO_TOWER_STRUCTURES[0].id;
  const tiers=[[6,1],[35,.81],[69,.66],[105,.53],[139,.43],[170,.35],[208,.29],[236,.23],
    [265,.17],[296,.125],[326,.095],[350,.069],[371,.045],[402,.031],[433,.018],[449,.012]]
    .map(([y,w])=>[y*tower.height/449,w*TW]);
  const corners=[[-1,-1],[1,-1],[1,1],[-1,1]];
  const node=(n,[y,w])=>[tower.x+corners[n][0]*w/2,grade+y,tower.z+corners[n][1]*w/2];
  box(concrete,tower.x,grade+3,tower.z,TW+16,6,TW+16,0x534842);
  box(concrete,tower.x,grade+8,tower.z,TW*.59,16,TW*.45,0x514e50);
  const amber=[0xc13925,0xe57732,0xffa34e,0xff9c4a,0xffb662];
  for(let i=1;i<tiers.length;i++)for(let k=0;k<4;k++){
    const k2=(k+1)%4,a=node(k,tiers[i-1]),b=node(k,tiers[i]),c=node(k2,tiers[i]),d=node(k2,tiers[i-1]);
    const width=Math.max(.5,4.8-i*.28),color=amber[Math.min(4,Math.floor(i/3))];
    beam(lights,a,b,width,color);
    beam(lights,b,c,width*.49,i<4?0xae4226:0xc48048);
    beam(lights,a,c,width*.43,i<4?0xb34828:0xe89d60);
    beam(lights,d,b,width*.32,i<4?0x983d2f:0xdc864b);
    box(lights,b[0],b[1]+.3,b[2],width*1.25,.8,width*1.25,i<3?0xe65d36:0xffbc67);
  }
  for(const [u,w,h] of [[.435,47,12],[.765,25,8]]){
    const y=grade+tower.height*u;
    box(concrete,tower.x,y,tower.z,w,h,w,0x686462);
    box(shells,tower.x,y+.9,tower.z,w+.2,h*.65,w+.2,0x59545a);
    box(lights,tower.x,y+h*.45,tower.z,w+1,.62,w+1,0xffb57d);
    box(lights,tower.x,y-h*.41,tower.z,w+1,.52,w+1,0xff9453);
  }
  box(lights,tower.x,grade+tower.height,tower.z,2,1.7,2,0xff351f);
  box(haze,tower.x,grade+.043,tower.z,164,1,148,0xb97447);

  // A slender broadcast tower echoes the cool-lit landmark in the aerial reference.
  const second=TOKYO.skyTower;
  owner=TOKYO_TOWER_STRUCTURES[1].id;
  const levels=[[0,27],[.17,22],[.36,17],[.51,11],[.69,8],[.82,6],[.94,3],[1,1.35]];
  function mastPoint([h,r],side){
    const azimuth=side*Math.PI/3;
    return [second.x+Math.cos(azimuth)*r,grade+h*second.height,second.z+Math.sin(azimuth)*r];
  }
  for(let i=1;i<levels.length;i++)for(let k=0;k<6;k++){
    const a=mastPoint(levels[i-1],k),b=mastPoint(levels[i],k),c=mastPoint(levels[i],k+1);
    beam(lights,a,b,Math.max(.46,2.4-i*.24),i<4?0x8588be:0xb6cef0);
    beam(metal,a,c,Math.max(.4,1.8-i*.19),0x747c95);
  }
  for(const [h,r] of [[.65,19],[.81,12]]){
    const y=grade+h*second.height;
    box(rods,second.x,y,second.z,2*r,8,2*r,0x61707e);
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6,b=(i+1)*Math.PI/6;
      beam(lights,[second.x+r*Math.cos(a),y+3,second.z+r*Math.sin(a)],
        [second.x+r*Math.cos(b),y+3,second.z+r*Math.sin(b)],1.25,0xd0e0f7);
    }
  }
  box(lights,second.x,grade+second.height,second.z,1.75,4,1.75,0xe3eeff);

  for(const road of TOKYO_SPAN_ROUTES.slice(0,2)){
    const {axis,cross,start,end,width,accent,spans}=road,across=axis==="x";
    const altitude=along=>roadAltitude(road,along);
    function alongBox(list,along,y,side,l,h,w,color){
      const [x,z]=across?[along,cross+side]:[cross+side,along];
      box(list,x,y,z,across?l:w,h,across?w:l,color);
    }
    function rampBox(list,a,b,offset,side,h,w,color){
      const mid=(a+b)*.5,dy=altitude(b)-altitude(a),height=altitude(mid);
      const [x,z]=across?[mid,cross+side]:[cross+side,mid];
      box(list,x,height+offset,z,w,h,Math.hypot(b-a,dy)+.22,color,across?Math.PI/2:0);
      list.at(-1).pitch=Math.atan2(dy*(across?-1:1),b-a);
    }
    for(const {a,b,id} of spans){
      owner=id;
      rampBox(concrete,a,b,-2.45,0,4.9,width,0x343844);
      rampBox(metal,a,b,-5.50,0,1.9,width*.65,0x56576b);
      rampBox(concrete,a,b,.59,0,1.18,1.56,0x565162);
    }
    for(const side of [-1,1]){
      for(const {a,b,id} of spans){
        owner=id;
        rampBox(metal,a,b,.84,side*(width*.5-.69),1.68,1.38,0x8d839b);
        rampBox(lights,a,b,-.27,side*(width*.5+.11),.44,.5,accent);
      }
      for(let i=start+18;i<end-17;i+=23){
        owner=tokyoSpanAt(road,i).id;
        rampBox(markings,i-5.5,i+5.5,.037,side*10.2,1,.42,0xd8ccc8);
        alongBox(concrete,i,altitude(i)-1.38,side*width*.36,1.6,2.6,width*.15,0x666578);
      }
      for(let i=start+46;i<end-30;i+=77){
        owner=tokyoSpanAt(road,i).id;
        const x=across?i:cross+side*width*.45,z=across?cross+side*width*.45:i;
        const deck=altitude(i);
        if(side<0)lamp(x,z,deck,across?1:-side);
        alongBox(lights,i,deck-4.97,side*width*.32,5.8,.41,.67,side<0?accent:0xa553c7);
        alongBox(wetNeon,i,grade+.055,side*width*.32,21,1,56,accent);
      }
    }
    for(let i=start+52;i<end-42;i+=102){
      const deck=altitude(i);
      if(across&&Math.abs(i)<102||!across&&Math.abs(i-TOKYO_EXPRESSWAYS[0].cross)<34)continue;
      if(deck<=grade+6)continue;
      owner=tokyoSpanAt(road,i).id;
      alongBox(concrete,i,(deck+grade)*.5-3,0,7.8,deck-grade-6,8.2,0x535766);
      alongBox(concrete,i,deck-6,0,12,3,width*.71,0x575763);
      alongBox(metal,i,grade+1.45,0,12,2.9,15,0x333741);
    }
    for(let i=start+155;i<end-50;i+=470){
      owner=tokyoSpanAt(road,i).id;
      const deck=altitude(i);
      alongBox(metal,i,deck+5.1,0,.87,.87,width,0x79738a);
      for(const side of [-1,1])alongBox(metal,i,deck+2.65,side*width*.47,.6,5.35,.58,0x756d80);
      for(const side of [-1,1])alongBox(lights,i,deck+4.7,side*9.7,.6,.88,5.3,side<0?0x67f3d4:0xf19a68);
    }
  }
  owner=-1;

  for(const [i,[x,z]] of TOKYO_SEA_MARKERS.entries()){
    box(rods,x,.25,z,5.5,1.2,5.5,0x503b36);
    box(rods,x,1.55,z,1.4,2.8,1.4,0x666573);
    const color=i%2===0?0xff6352:0x62e9ce;
    box(seaBeacons,x,3.1,z,1.26,.72,1.26,color);
    box(wetNeon,x,.09,z,19,1,24,color);
  }
  // Cargo and ferry silhouettes provide scale during the crossing.
  for(const {x,z,side,id} of TOKYO_VESSELS){
    owner=id;
    box(concrete,x,2.34,z,25,5.1,131,0x343745);
    box(concrete,x,2.32,z+side*65,21,4.6,15,0x383f4e,side*Math.PI/15);
    box(metal,x,5.35,z,23,1.8,122,0x4a515d);
    for(let i=0;i<6;i++){
      box(concrete,x+side*.9,8.6,z+side*(42-i*12),18,5.2,9,[0x56424a,0x465665,0x5f5358][i%3]);
    }
    box(concrete,x,13.1,z-side*44,16,12.9,22,0x7d8290);
    box(lights,x,17.4,z-side*55.08,13,.83,.42,0xdbd9bd);
    box(lights,x+11.2,7,z-side*9,1.15,.84,.84,0xff6560);
    box(lights,x-11.2,7,z-side*9,1.15,.84,.84,0x74ead1);
    box(wetNeon,x, .09,z-side*43,54,1,61,0xc6956b);
  }

  const {bridge}=TOKYO,{start,end,z:bridgeZ,deck,towerHeight}=bridge;
  const bayRoad=TOKYO_SPAN_ROUTES.at(-1);
  for(const {a,b,x,id} of bayRoad.spans){
    owner=id;
    const length=b-a;
    box(concrete,x,deck-2,bridgeZ,length,4,36,0x4b4d54);
    box(metal,x,deck-4,bridgeZ,length,1.3,29,0x62656d);
    for(const edge of [-18,18]){
      box(metal,x,deck+1.4,bridgeZ+edge,length,1.8,1.08,0x7d808a);
      box(lights,x,deck+.38,bridgeZ+edge,length,.23,.36,0xb0b7c8);
    }
  }
  for(let x=start+30;x<end-18;x+=71){
    owner=tokyoSpanAt(bayRoad,x).id;
    lamp(x,bridgeZ+17,deck,-1);
    box(markings,x,deck+.031,bridgeZ,21,1,.37,0xb7a38c);
  }
  for(const {x,id} of TOKYO_BRIDGE_TOWERS){
    owner=id;
    box(concrete,x,1.1,bridgeZ,33,4,56,0x626271);
    for(const side of [-1,1]){
      const z=bridgeZ+side*14,y=towerHeight-4;
      box(concrete,x,15.3,z,13,29,11,0x545664);
      box(concrete,x,(deck+y)/2,z,9.3,y-deck+4,6.8,0xa6aab7);
      box(lights,x+4.6,(deck+y)/2,z,.52,y-deck+4,5.2,0xbfc7df);
      box(lights,x-4.6,(deck+y)/2,z,.52,y-deck+4,5.2,0xc5d2ea);
      box(lights,x,(deck+y)/2,z+side*3.4,7.8,y-deck+4,.5,0xb0bdd5);
      box(lights,x,y+5,z,1.65,1,1.65,0xff5443);
    }
    box(concrete,x,towerHeight-8,bridgeZ,9.4,8,32,0xb4b9c3);
    box(lights,x,towerHeight-9,bridgeZ,9.8,1.6,32,0xcdd8ed);
    for(const y of [18,66])box(concrete,x,y,bridgeZ,8.8,4.7,28,0x808698);
  }
  for(const {p,q,owner:span,hanger} of TOKYO_BRIDGE_CABLES){
    owner=span.id;
    beam(metal,p,q,1.5,0x778096);
    beam(lights,[p[0],p[1]+.65,p[2]],[q[0],q[1]+.65,q[2]],.56,0x9cabca);
    if(hanger)beam(metal,[p[0],deck,p[2]],p,.55,0x9aa1b3);
  }
  for(const site of TOKYO_RAID_SITES){
    const {x,z,w,d,h,style}=site;
    owner=site.id;
    stackedWall(shells,x,grade,z,w,h,d,styles[style],style,true);
    box(concrete,x,grade+h-.7,z,w+1,2,d+1,0x555964);
    box(concrete,x-7,grade+h+1.1,z-d*.22,w*.32,2.1,d*.27,0x393c44);
    // The three towers bordering the opening encounter are seen from both
    // the bay and the avenue. Keep trim, signage and podium on their damage id.
    const side=Math.sign(-x),wall=x+side*w/2,south=z-d/2;
    const accent=[0xffa556,0x52d8ff,0xf99272][style];
    const steel=[0x61535d,0x3c5365,0x635767][style];
    arcades.add(site);
    for(const band of [.12,.65,.965]){
      const level=grade+h*band;
      box(metal,x,level,z,w+3.5,band>.9?4.1:1.9,d+3.5,steel);
      box(lights,x,level-.77,south-1.82,w*.98,.42,.24,accent);
      box(lights,wall+side*1.82,level-.77,z,.24,.42,d*.97,accent);
    }
    const y=grade+h*.53;
    for(const edge of [-1,1]){
      const xx=x+edge*w*.428,zz=z+edge*d*.443;
      box(metal,xx,y,south-.72,2.7,h*.96,2.55,steel);
      box(metal,wall+side*.78,y,zz,2.69,h*.96,2.4,steel);
      for(let k=0;k<3;k++){
        const py=grade+h*(.32+.083*k);
        box(lights,xx,py,south-2.08,.59,h*.064,.29,accent);
        box(lights,wall+side*2.15,py,zz,.29,h*.064,.59,accent);
      }
    }
    if(style===1){
      // Recessed media wall and asymmetrical illuminated ribs on the bay side.
      const xPanel=x-w*.115,yPanel=grade+h*.404;
      box(metal,xPanel,yPanel,south-1,w*.435,h*.456,2.7,0x1e2331);
      box(neon[1],xPanel,yPanel,south-2.42,w*.393,h*.42,1);
      for(let n=0;n<4;n++){
        const xFin=x+w*(.185+n*.053),rise=h*(.84-.087*n);
        box(metal,xFin,grade+h-rise*.50,south-1.18,1.3,rise,3.27,0x62849b);
        box(lights,xFin,grade+h-rise*.23,south-2.86,.51,rise*.43,.15,accent);
      }
    }else{
      const level=grade+h*.77;
      box(metal,wall+side*.83,level,z,2.45,14,d*.70,0x171926);
      box(signs[style===2?3:0],wall+side*2.18,level,z,d*.65,12,1,undefined,side*Math.PI/2);
      for(let i=0;i<5;i++){
        const r=grade+h*(.24+i*.081);
        box(metal,wall+side*.92,r,z,2.4,.78,d*.84,steel);
        box(metal,x,r,south-.92,w*.84,.78,2.4,steel);
      }
    }
  }
  owner=-1;
  // Keep references to the original illuminated panels for lifted buildings.
  const towerSigns=new Map();
  function rememberSign(panel,map,tile=null){
    if(panel.owner<0||panel.y<grade+11)return;
    if(!towerSigns.has(panel.owner))towerSigns.set(panel.owner,[]);
    towerSigns.get(panel.owner).push({panel,map,tile});
  }
  const arcade=arcades.finish();
  for(const panel of arcade.panels)if(panel.style>=8)rememberSign(panel,arcade.map,panel.style-8);
  const windows=facadeMaterial(),sculpture=landmarkMesh(sculpted);
  damageLook.register(sculpture,"wall",root,sculpture.material);
  damageLook.materialDamage(sculpture.material,"wall");
  sculpture.customDepthMaterial=damageLook.wallDepth;root.add(sculpture);
  facadeDistricts(windows,shells);
  masonry("Tokyo chamfered tower sections",prism,windows,towerSections);
  batch("Tokyo raised roof edges",prism,new THREE.MeshStandardMaterial({metalness:.33,roughness:.56}),towerTrim,true,"structure");
  batch("Tokyo concrete and sidewalks",boxShape,new THREE.MeshStandardMaterial({roughness:.77,metalness:.12}),concrete,true,"structure");
  const furniture=batch("Tokyo street furniture",boxShape,new THREE.MeshStandardMaterial({metalness:.42,roughness:.47}),metal,false,"structure");
  batch("Tokyo roadway paint",floorShape,new THREE.MeshStandardMaterial({roughness:.63,metalness:.10}),markings,false,"structure");
  const masts=batch("Tokyo tower and lamp structure",rodShape,new THREE.MeshStandardMaterial({roughness:.53,metalness:.30}),rods,false,"structure");
  const lightFixtures=batch("Tokyo architectural lighting",boxShape,emissive(1.67),lights,false,"glow");
  const beaconMaterial=emissive(2.3);
  batch("Tokyo Bay navigation beacons",boxShape,beaconMaterial,seaBeacons);
  labels.forEach(([title,caption],i)=>{
    if(!signs[i].length)return;
    const material=new THREE.MeshBasicMaterial({map:signTexture(title,caption,screenColors[i],i),
      color:new THREE.Color().setScalar(i===2?1.83:1.30),side:THREE.DoubleSide});
    batch("Tokyo illuminated signs",planeShape,material,signs[i],false,"glow");
    for(const panel of signs[i])rememberSign(panel,material.map);
  });
  const neonMaterials=neon.map((entries,i)=>{
    const material=new THREE.MeshBasicMaterial({map:neonTexture(i),side:THREE.DoubleSide});
    batch("Tokyo media facade "+(i+1),planeShape,material,entries,false,"glow");
    for(const panel of entries)rememberSign(panel,material.map);
    return material;
  });
  const glowMaterial=new THREE.MeshBasicMaterial({map:roadGlow(),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,opacity:.62});
  const reflections=batch("Tokyo wet road reflections",floorShape,glowMaterial,haze,false,"glow");
  reflections.renderOrder=6;
  const updateSweepLamps=streetImpact.update;
  const pavementGlow=new THREE.MeshBasicMaterial({map:roadGlow(true),transparent:true,depthWrite:false,
    blending:THREE.AdditiveBlending,opacity:.91,color:new THREE.Color(1.17,1.17,1.17)});
  batch("Tokyo neon puddle reflections",floorShape,pavementGlow,wetNeon,false,"glow").renderOrder=6;
  const contacts=batch("Tokyo building contact shadows",floorShape,new THREE.MeshBasicMaterial({map:glowMaterial.map,
    transparent:true,depthWrite:false,opacity:.75}),buildingContact);
  contacts.renderOrder=5;
  streetImpact.bind({metal:furniture,rods:masts,lights:lightFixtures,haze:reflections,contacts});
  const count=tokyoCars.length;
  const traffic=new THREE.InstancedMesh(prism,new THREE.MeshStandardMaterial({metalness:.24,roughness:.39}),count);
  const glass=boxShape.clone(),vertices=glass.attributes.position;
  for(let i=0;i<vertices.count;i++){
    if(vertices.getY(i)>0)vertices.setXYZ(i,vertices.getX(i)*.82,vertices.getY(i),vertices.getZ(i)*.74);
  }
  glass.computeVertexNormals();
  const cabins=new THREE.InstancedMesh(glass,new THREE.MeshStandardMaterial({metalness:.38,roughness:.29}),count);
  const wheels=new THREE.InstancedMesh(new THREE.CylinderGeometry(.5,.5,1,10).rotateZ(Math.PI/2),
    new THREE.MeshStandardMaterial({color:0x303642,roughness:.84}),count*4);
  const responders=tokyoCars.filter(car=>car.service).length;
  // Reserve the end of the existing light batches for roof bars and their
  // road reflections. They never allocate point lights.
  const lamps=new THREE.InstancedMesh(boxShape,emissive(4.6),count*4+responders*2);
  const tails=new THREE.InstancedMesh(floorShape,glowMaterial.clone(),count*2+responders*2);
  const equipment=new THREE.InstancedMesh(boxShape,new THREE.MeshStandardMaterial({roughness:.47}),responders*6);
  const debris=new THREE.InstancedMesh(prism,new THREE.MeshStandardMaterial({roughness:.97,metalness:.09}),count*2);
  const shadows=new THREE.InstancedMesh(floorShape,new THREE.MeshBasicMaterial({color:0x07060a,map:glowMaterial.map,
    transparent:true,depthWrite:false,opacity:.84,polygonOffset:true,polygonOffsetFactor:-1}),count);
  const batches=[[traffic,"Tokyo traffic",1],[cabins,"Tokyo traffic cabins",1],[wheels,"Tokyo traffic wheels",4],
    [lamps,"Tokyo traffic lights",4],[tails,"Tokyo traffic trails",2],[debris,"Tokyo vehicle wreckage",2],
    [shadows,"Tokyo vehicle shadows",1],[equipment,"Tokyo rescue fleet",0]];
  for(const [mesh,name] of batches){
    mesh.name=name;mesh.frustumCulled=false;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);root.add(mesh);
  }
  tails.renderOrder=7;shadows.renderOrder=5;
  const hiddenPart={x:0,y:-100,z:0,w:0,h:0,d:0};
  // Undefined = never drawn, null = driving, hiddenPart = closed span, or a wreck.
  const carStates=[],signals=[],rolling=new Set();
  let lastTrafficTime=-1,lastWreckCount=-1,lastGeneration=-1;
  function trafficFrame(sim,camera){
    const {time}=sim,{wrecks,frame,roadClosed}=sim.traffic;
    const distance=Math.hypot(camera.position.x,camera.position.z+TOKYO.z);
    // Only throttle the distant meshes. Traffic simulation and hit tests
    // continue at the simulation rate, and new wrecks appear immediately.
    const refreshInterval=distance>3150?1/15:0;
    const changedDetail=wheels.visible!==(distance<2300);
    wheels.visible=distance<2300;
    const age=time-lastTrafficTime;
    if(!changedDetail&&(age===0||age>0&&age<refreshInterval)&&
        lastWreckCount===wrecks.size&&lastGeneration===sim.cityDamage.generation)return;
    lastTrafficTime=time;lastWreckCount=wrecks.size;lastGeneration=sim.cityDamage.generation;
    const poses=frame(time);
    let appearanceDirty=false,lightDirty=false;
    tokyoCars.forEach(({id:i,sign,crosswise,truck,length,width,body,cabin,cabinLength,cabinShift,color,service,slot})=>{
      const wreck=wrecks.get(i);
      const state=wreck??(roadClosed(poses[i])?hiddenPart:null);
      const changed=carStates[i]!==state;
      if(state&&!changed&&!rolling.has(i)&&!changedDetail)return;
      carStates[i]=state;
      appearanceDirty||=changed;
      const at=wreck?.pose??poses[i],z=at.p[2]-TOKYO.z;
      const blink=at.hazard&&(time*1.8+i*.119)%1<.50;
      const redFirst=at.siren&&(time*3.7+i*.18)%1<.50;
      const signal=(blink?1:0)+(at.braking?2:0)+(at.siren?(redFirst?4:8):0);
      const refresh=changed||signals[i]!==signal;
      lightDirty||=refresh;
      signals[i]=signal;
      if(state&&service){
        for(let j=0;j<6;j++)write(equipment,slot*6+j,hiddenPart);
        for(let j=0;j<2;j++){
          write(lamps,count*4+slot*2+j,hiddenPart);
          write(tails,count*2+slot*2+j,hiddenPart);
        }
      }
      if(state===hiddenPart){
        for(const [mesh,,stride] of batches){
          for(let j=0;j<stride;j++)write(mesh,i*stride+j,hiddenPart);
        }
        return;
      }
      const {p:[x,y],slope}=at;
      const rotation=crosswise?Math.PI/2:0,pitch=Math.atan(slope)*(crosswise?-1:1);
      const side=i%2?1:-1;
      const flip=wreck&&Math.abs(at.flip)>.5;
      const phase=flip?clamp((time-wreck.t)/.82,0,1):0;
      if(flip&&phase<1)rolling.add(i);else rolling.delete(i);
      const roll=flip?-at.flip*(1.55*smooth(0,.90,phase)+Math.sin(phase*Math.PI*3)*.095):
        wreck?0:at.shake*.105*Math.sin(time*26+i);
      const lift=flip?width*.30*phase+3.4*Math.sin(Math.PI*phase):0;
      function part(along,across,height,w,h,d,color,lean=0,heading=0,pitchOffset=0,lit=false){
        if(roll&&height>.1){
          const c=Math.cos(roll),s=Math.sin(roll),dy=height-.70;
          height=.70+dy*c+across*s+lift;
          across=across*c-dy*s;
          lean+=roll;
        }
        return {x:x+(crosswise?along:across),y:y+slope*along+height,z:z+(crosswise?across:along),
          w,h,d,color:(lit?refresh:changed)?color:undefined,rotation:rotation+heading,pitch:pitch+pitchOffset,roll:lean};
      }
      write(traffic,i,part(0,0,body*.5+(wreck?.16:carChassisClearance),width,wreck?body*.72:body,length,
        wreck?0x514348:color,wreck?side*.14:0));
      write(cabins,i,part(cabinShift,wreck?side*.16:0,carChassisClearance+body+(wreck?.08:cabin*.5),
        width*.87,wreck?cabin*.46:cabin,cabinLength,wreck?0x332d36:service==="ambulance"?color:service?0x203049:truck?color:0x435969,wreck?side*.27:0,wreck?.10:0));
      write(shadows,i,part(0,0,.057,width*(wreck?2.25:1.46),1,length*(wreck?1.44:1.14),wreck?0x070306:0x1d1721));
      if(service&&!wreck){
        const fire=service==="fire",medic=service==="ambulance",roof=carChassisClearance+body+cabin;
        const stripe=medic?0xf13429:fire?0xffdda7:0x132032;
        const bar=fire?cabinShift:medic?sign*1.57:0;
        for(let j=0;j<2;j++){
          const side=j?1:-1,lit=at.siren&&Boolean(redFirst)===(j===0),tone=j?0x218eff:0xff1532;
          write(lamps,count*4+slot*2+j,part(bar,side*.55,roof+.13,1,.33,.63,lit?tone:0x160f17,0,0,0,true));
          write(tails,count*2+slot*2+j,lit?part(bar,side*2.15,.071,11,1,18,tone,0,0,0,true):hiddenPart);
          write(equipment,slot*6+j,part(0,width*.5*side,body*.67+.26,.088,fire?.23:.44,length*.92,stripe));
        }
        if(fire){
          write(equipment,slot*6+2,part(-sign*1.8,0,roof-.98,width*.92,1.42,6.56,0xc62d22));
          for(let j=0;j<2;j++)write(equipment,slot*6+3+j,part(-sign*1.8,(j-.5)*1.2,roof-.16,.21,.35,6.29,0xdad4c9));
        }else{
          write(equipment,slot*6+2,part(0,0,roof-.04,width*.70,.14,cabinLength*.74,color));
          if(medic){
            write(equipment,slot*6+3,part(-sign,0,roof+.08,.56,.10,1.84,0xd32323));
            write(equipment,slot*6+4,part(-sign,0,roof+.08,1.85,.11,.56,0xd32323));
          }else{
            for(let j=0;j<2;j++)write(equipment,slot*6+3+j,part((j-.5)*length*.89,0,.54,width,.39,.35,stripe));
          }
        }
        write(equipment,slot*6+5,part(cabinShift+sign*cabinLength*.46,0,roof-cabin*.46,width*.68,cabin*.58,.19,0x21344d));
      }
      for(let j=0;j<2;j++){
        const axle=(j===0?1:-1)*length*.32,tire=truck?1.17:.94;
        if(wheels.visible)for(let l=0;l<2;l++){
          const across=(l===0?-1:1)*width*.43;
          write(wheels,i*4+j*2+l,part(axle,across,tire*(wreck?.40:.50),.43,tire,tire,undefined,
            wreck?side*.17:0,wreck&&l===j?side*.20:0));
        }
        if(changed)write(debris,i*2+j,wreck?part(j===0?length*.47:-length*.34,side*(j===0?1:-1)*width*.64,
          j===0?.49:.36,width*.67,.19,length*.23,j===0?0x51434a:0x435258,side*.32,side*(j===0?.48:-.32),j===0?-.32:.19):hiddenPart);
        const front=j===0,dir=front?sign:-sign,hue=blink?0xffad10:front?0xfff2db:at.braking?0xff3a26:0xc91a18;
        for(let l=0;l<2;l++){
          write(lamps,i*4+j*2+l,wreck?hiddenPart:part(dir*length*.503,(l-.5)*width*.67,
            carChassisClearance+body*.57,.63,blink||(!front&&at.braking)?.42:.25,.31,hue,0,0,0,true));
        }
        const trail=dir*(length*.5+(front?4.3:5.5));
        write(tails,i*2+j,wreck?hiddenPart:part(trail,0,.057,front?5.24:at.braking?5.3:3.41,1,front?17:16,
          blink?0xff9919:front?0xffd9ac:at.braking?0xff2239:0xbb1a2c,0,0,0,true));
      }
    });
    for(const [mesh] of batches){
      if(mesh.visible&&(mesh!==debris||appearanceDirty))mesh.instanceMatrix.needsUpdate=true;
      if((appearanceDirty||lightDirty&&(mesh===lamps||mesh===tails))&&mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    }
  }
  // The same small light pool illuminates actors, asphalt and nearby façades.
  const flashes=Array.from({length:3},()=>new THREE.PointLight(0xffffff,0,420,2));
  root.add(...flashes);
  function illuminate(sim,camera,lookTime){
    const events=[];
    for(const item of [sim.giant.beam,sim.breathBeam]){
      if(item)events.push({p:item.piercing?(item.contact??add(item.from,mul(sub(item.end,item.from),.06))):
        add(item.from,mul(sub(item.end,item.from),.59)),
        color:item.frost?0x3ddfff:item.piercing?0xa849ff:item.hot?0xff7950:0x59bfff,power:108000});
    }
    const dorsal=sim.titan.attack?.spec.kind==="dorsal"?sim.dorsalRays.find(ray=>ray.active):null;
    if(dorsal)events.push({p:dorsal.from,color:sim.titan.abyss.active?0x54dfff:0xd381ff,power:96000});
    if(sim.giant.clash)events.unshift({p:sim.giant.clash,color:0xc1a1ff,power:204000});
    for(let i=sim.cityFlashes.length-1;i>=0;i--){
      const e=sim.cityFlashes[i],k=1-smooth(.035,e.life,sim.time-e.t);
      if(k>0)events.unshift({p:e.p,color:e.color,power:e.power*k});
    }
    // Use the remaining light slots for the strongest visible fire on each
    // fighter. Light from a distant explosion must not mask a nearby flame.
    const player=sim.giant.phase==="flight"?sim.flight.p:sim.giant.p;
    const boss=sim.titan.base;
    if(runwayLight&&Math.hypot(camera.position.x-runwayLight.p[0],camera.position.z+runwayLight.p[2])<1000){
      events.unshift(runwayLight);
    }
    let first=null,second=null;
    function bounceLight(p,other){
      let best=null,score=.015,heat=0;
      for(const state of fire.visibleFires){
        if(other===state||state.fireAt>sim.time)continue;
        const b=state.building;
        const distance=Math.hypot(b.x-p[0],TOKYO.z+b.z-p[2]);
        if(distance>395)continue;
        const energy=buildingHeat(state,sim.time,sim.disaster.severity)*smooth(0,.58,sim.time-state.fireAt);
        const weight=energy*(1-smooth(65,395,distance))/(1+distance*.006);
        if(weight>score){best=state;score=weight;heat=energy;}
      }
      if(!best)return null;
      const b=best.building,breach=best.status==="collapsed"?null:best.breaches?.[0];
      const pulse=1+.13*Math.sin(lookTime*9+b.id)+.11*Math.cos(lookTime*17+b.id*3);
      events.push({p:breach?[breach.x+breach.nx*12,breach.y+4,TOKYO.z+breach.z+breach.nz*12]:
        [b.x,best.status==="collapsed"?36:b.h+10,TOKYO.z+b.z],color:0xff772d,
        power:33500*heat*pulse*smooth(.015,.20,score)});
      return best;
    }
    if(events.length<flashes.length)first=bounceLight(player,null);
    if(events.length<flashes.length&&sim.titanVisible&&(!first||Math.hypot(player[0]-boss[0],player[2]-boss[2])>85))
      second=bounceLight(boss,first);
    for(const [id,at] of sim.raidSites){
      if(first?.building===TOKYO_RAID_SITES[id]||second?.building===TOKYO_RAID_SITES[id]||sim.time-at>=73)continue;
      const site=TOKYO_RAID_SITES[id],age=sim.time-at;
      events.push({p:[site.x,site.ruin+8,TOKYO.z+site.z],color:0xf87937,
        power:(8400+2550*Math.sin(sim.time*13+id)+1730*Math.cos(sim.time*24+id*3))*(1-smooth(44,73,age))});
    }
    const district=1-smooth(440,1060,Math.hypot(camera.position.x,camera.position.z+TOKYO.z));
    if(district>.001){
      events.push({p:[-95,35,TOKYO.z-66],color:0xfb55a8,power:4600*district*sim.disaster.powerAt(-95,TOKYO.z-66,sim.time)});
      events.push({p:[111,42,TOKYO.z+105],color:0x78dafe,power:5200*district*sim.disaster.powerAt(111,TOKYO.z+105,sim.time)});
    }
    for(let i=0;i<flashes.length;i++){
      const light=flashes[i],event=events[i];
      light.intensity=event?.power??0;
      light.distance=event?.range??420;
      if(event){
        light.color.set(event.color);
        light.position.set(event.p[0],event.p[1],TOKYO.z-event.p[2]);
      }
    }
  }
  addTokyoHaze(root);
  function update(sim,camera,streetDetail,heroFeet,tracking,lookTime=sim.time){
    sky.position.copy(camera.position).sub(root.position);
    streets.update(camera.position.x,camera.position.y,camera.position.z+TOKYO.z,streetDetail);
    sky.material.uniforms.city.value=1-smooth(2300,6800,Math.hypot(camera.position.x,camera.position.z+TOKYO.z));
    water.update(sim,lookTime);
    const beacon=2.4+1.7*Math.pow(Math.max(0,Math.sin(sim.time*2.7)),16);
    beaconMaterial.color.setRGB(beacon,beacon,beacon);
    neonMaterials.forEach((m,i)=>{
      const light=1.82+.31*Math.sin(sim.time*.73+i*1.47)+.05*Math.sin(sim.time*27+i);
      m.color.setRGB(light,light,light);
    });
    trafficFrame(sim,camera);
    updateSweepLamps(sim);
    footing.update(sim,heroFeet);
    damageLook.update(sim.cityDamage,sim.time);
    asphalt.update(sim.cityDamage,sim.time);
    damageLook.updateView(sim,camera,tracking,heroFeet);
    exposed.update(sim.cityDamage,sim.time,camera);
    fire.update(sim,camera,lookTime,streetDetail);
    if(tracking)fire.clearSight(camera,sim,tracking);
    const skyUniforms=sky.material.uniforms;
    skyUniforms.fireClock.value=lookTime;
    skyUniforms.disaster.value=sim.disaster.severity;
    for(const [i,channel] of skyUniforms.fireDistricts.value.entries()){
      const source=fire.skyline[i];
      const layer=skyUniforms.fireLayers.value[i];
      if(!source){layer.x=0;continue;}
      const x=source.x-camera.position.x,z=-TOKYO.z-source.z-camera.position.z;
      const range=Math.max(1,Math.hypot(x,z)),width=Math.atan2(source.radius,Math.max(240,range));
      channel.set(x/range,z/range,Math.cos(width*1.52),Math.cos(width*.46));
      layer.set(source.strength,clamp((86-camera.position.y)/Math.max(860,range),-.21,.11),
        .52*(1-smooth(30,430,range)));
    }
    illuminate(sim,camera,lookTime);
  }
  return {root,update,towerSigns,buildingCount:TOKYO_BLOCKS.length,trafficCount:tokyoCars.length,streets,heatSources:fire.heatSources};
}
