import * as THREE from "three";
import {add,axes,blend,clamp,dot,local,mul,smooth,sub,unit} from "./math.js";
import {TOKYO,cityRandom,tokyoBuildingMasses} from "./tokyo-layout.js";
import {fracturedSlab} from "./tokyo-wreckage.js";
import {stumpHeight,uprootAttack} from "./uproot.js";

// Shared facade atlas. Each chunk gets two outer faces and two torn internal
// faces. Window lights remain on the geometry as it rolls and peels apart.
function cladding(){
  const sheet=document.createElement("canvas");
  sheet.width=512;sheet.height=512;
  const c=sheet.getContext("2d"),rng=cityRandom(370);
  c.fillStyle="#252a37";c.fillRect(0,0,512,512);
  for(let y=0;y<12;y++){
    const top=y*32;
    for(let x=0;x<16;x++){
      const left=x*32,lit=rng();
      const pane=lit<.105?"#f6cf92":lit<.19?"#bce5ff":lit<.33?"#b2937b":lit<.59?"#465874":"#23314a";
      c.fillStyle=pane;c.fillRect(left+2,top+3,28,19);
      c.fillStyle="rgba(6,10,24,.53)";
      c.fillRect(left+14,top+3,2,20);
      c.fillRect(left,top+16+rng()*4,32,5);
      c.fillStyle="#646676";c.fillRect(left,top+24,32,2);
      if(x%4===0){c.fillStyle="#72798a";c.fillRect(left,top,3,32);}
    }
  }
  c.fillStyle="#676572";c.fillRect(0,384,512,128);
  for(let i=0;i<2300;i++){
    c.fillStyle=rng()<.44?"#383b44":"#868388";
    c.fillRect(rng()*512,384+rng()*128,1+rng()*5,1+rng()*2);
  }
  const tex=new THREE.CanvasTexture(sheet);
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.anisotropy=4;
  return tex;
}
const vec=p=>new THREE.Vector3(...p);
const turn=(x,y,z)=>new THREE.Quaternion().setFromEuler(new THREE.Euler(x,y,z,"YXZ"));
const identity=new THREE.Quaternion();
const slate=0x79747a,iron=0x494655;

// Resolve the moving building's first contact in its own floor coordinates.
// A broadside impact splits the wave in two. A roof strike runs down to the
// base even if the direction of travel is almost tangent to the facade.
function crushFloors(u,blocks,frame){
  const {p,impact,dir}=u,levels=blocks.length/4,rise=blocks[0].rise;
  const hit=clamp(Math.round(dot(sub(impact,p),frame.up)/rise+(levels-1)*.5),0,levels-1);
  const interval=.245/Math.max(hit,levels-1-hit,1);
  const forward=unit([dir[0],0,dir[2]]),side=[forward[2],0,-forward[0]];
  const pieces=[];
  for(const {i,index,q,seed,spin,w,d,sx,sz} of blocks){
    // Keep one pair of adjacent bays on alternating floors together as a
    // recognisable half-floor. Its walls and girders tumble on one pivot.
    const band=Math.abs(i-hit);
    const big=band%2===1&&Math.floor(index/2)===Math.floor(i/2)%2;
    const other=blocks[i*4+(index^1)];
    const pivot=big?blend(q,other.q,.5):q;
    const origin=add(p,local(pivot,frame));
    const bay=big?index&2:index;
    const phase=big?blocks[i*4+bay].seed:seed;
    const delay=band*interval+phase*.01;
    const depth=Math.max(0,dot(sub(impact,origin),dir));
    // The trailing mass keeps moving until the crush front reaches it.
    const inertia=add(mul(dir,Math.min(104,depth*1.52)),mul(frame.up,(hit-i)*rise*.73));
    const at=add(origin,mul(inertia,delay));
    const a=i*2.4+bay*Math.PI*.5+phase*.63;
    const speed=(big?85:136)*(1+phase*.47);
    const velocity=add(mul(forward,Math.cos(a)*speed+25),mul(side,Math.sin(a)*speed*.79));
    velocity[1]=Math.sin(a*1.71)*(big?57:93)+(big?42:29);
    const floor=TOKYO.grade+(big?6:3);
    const land=(velocity[1]+Math.sqrt(velocity[1]**2+560*Math.max(0,at[1]-floor)))/280;
    const edge=local([q[0]+sx*(w*.5-1),q[1],q[2]+sz*(d*.5-1)],frame);
    pieces.push({origin,inertia,delay,big,offset:sub(q,pivot),phase,velocity,land,floor,
      rotation:big?blocks[i*4+bay].spin:spin,
      vent:add(add(p,edge),mul(inertia,delay))});
  }
  return pieces;
}

function crushPose(piece,rootTurn,age){
  const {delay,inertia,origin,velocity,offset,rotation,phase,land,floor,big}=piece;
  const t=Math.max(0,age-delay),fly=Math.max(0,t-.022);
  const press=smooth(0,.056,t),after=Math.max(0,fly-land);
  const center=add(origin,mul(inertia,Math.min(age,delay)));
  const travel=Math.min(fly,land+.25);
  const drift=travel*(1-.26*Math.min(travel,1.45));
  center[0]+=velocity[0]*drift;
  center[2]+=velocity[2]*drift;
  center[1]=after>0?floor+Math.max(0,after*(.25*(280*land-velocity[1])-140*after)):
    center[1]+fly*(velocity[1]-140*fly);
  const angle=Math.min(fly,land+.16)*(big?.9:1.87);
  const orientation=turn(...rotation.map(n=>n*angle)).multiply(rootTurn);
  const size=(1-(big?.09:.35)*smooth(.018,.26,t))*(1-smooth(1.49+phase*.49,2.75+phase*.41,t));
  const point=vec(offset).multiplyScalar(size).applyQuaternion(orientation).add(vec(center));
  return {center:point.toArray(),rotation:orientation,size,breakTime:t,
    squeeze:1-press*(big?.19:.48),peel:big?0:smooth(.044,.113+phase*.096,t)};
}

function surfaceGeometry(sx,sz){
  const g=new THREE.BoxGeometry(),uv=g.attributes.uv;
  for(let face=0;face<6;face++){
    const exterior=face===(sx>0?0:1)||face===(sz>0?4:5);
    const row=(face+(sx>0?1:2)+(sz>0?2:0))%4;
    for(let i=face*4;i<face*4+4;i++){
      const u=uv.getX(i),v=uv.getY(i);
      uv.setXY(i,u*.5+(face%2?.5:0),exterior?.25+(row+v)*.1875:.01+.22*v);
    }
  }
  return g;
}

function dustMaterial(){
  // Orient smoke toward the camera in the vertex stage. Growth, drift and
  // extinction are driven by simulation seconds so pause and hit-stop agree.
  return new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,
    vertexShader:`
      varying vec2 coord;
      varying vec3 tint;
      varying float alpha;
      void main(){
        vec4 eye=modelViewMatrix*instanceMatrix[3];
        eye.xy+=position.xy*instanceMatrix[0].x;
        gl_Position=projectionMatrix*eye;
        coord=uv-.5;tint=instanceColor;alpha=instanceMatrix[1].y;
      }`,
    fragmentShader:`
      varying vec2 coord;
      varying vec3 tint;
      varying float alpha;
      float hash(vec2 p){return fract(sin(dot(p,vec2(42.73,98.23)))*21345.217);}
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
          mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
      }
      void main(){
        float n=.57*noise(coord*7.)+.28*noise(coord*17.)+.15*noise(coord*42.);
        float body=1.-smoothstep(.045,.5,length(coord)+.22*(.61-n));
        gl_FragColor=vec4(tint*(.6+.66*n-.46*coord.y),body*alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}

export function createUprootEffects(scene,signs){
  const group=new THREE.Group();
  group.name="Uproot / floor fracture";group.scale.z=-1;group.visible=false;
  scene.add(group);
  const pools=[],matrix=new THREE.Matrix4(),color=new THREE.Color();
  function pool(geometry,material,size){
    const mesh=new THREE.InstancedMesh(geometry,material,size);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0,color);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled=false;mesh.count=0;group.add(mesh);pools.push(mesh);
    return (p,q,w,h,d,tint,light=1)=>{
      if(mesh.count>=size||w<.001)return;
      const index=mesh.count++;
      matrix.compose(p,q,new THREE.Vector3(w,h,d));
      mesh.setMatrixAt(index,matrix);
      mesh.setColorAt(index,color.set(tint).multiplyScalar(light));
    };
  }
  const atlas=cladding(),shells=[];
  for(const sx of [-1,1])for(const sz of [-1,1]){
    const surface=new THREE.MeshStandardMaterial({map:atlas,emissive:0xffffff,emissiveMap:atlas,
      emissiveIntensity:.42,roughness:.55,metalness:.19});
    shells.push(pool(surfaceGeometry(sx,sz),surface,16));
  }
  const box=new THREE.BoxGeometry();
  const solid=pool(box,new THREE.MeshStandardMaterial({metalness:.16,roughness:.75,emissive:0x10101a}),600);
  const slab=pool(fracturedSlab(),new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:.84,metalness:.07,emissive:0x171721}),75);
  const light=pool(box,new THREE.MeshBasicMaterial(),545);
  const mist=pool(new THREE.PlaneGeometry(),dustMaterial(),70);
  const shard=pool(new THREE.IcosahedronGeometry(1,0),new THREE.MeshStandardMaterial({
    roughness:.68,metalness:.16,flatShading:true,emissive:0x161523}),240);
  const panels=[];
  function attachSigns(b){
    const list=signs.get(b.id)??[];
    for(const mesh of panels)mesh.visible=false;
    list.forEach(({panel,map,tile},i)=>{
      let mesh=panels[i];
      if(!mesh){
        mesh=new THREE.Mesh(new THREE.PlaneGeometry(),new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
        panels.push(mesh);group.add(mesh);
      }
      const uv=mesh.geometry.attributes.uv;
      for(let j=0;j<4;j++){
        const x=j%2,y=j<2?1:0;
        uv.setXY(j,tile===null?x:(tile+.008+x*.984)*.25,tile===null?y:.004+y*.492);
      }
      uv.needsUpdate=true;
      mesh.material.map=map;
      mesh.scale.set(panel.w,panel.h,1);
      mesh.visible=true;
      mesh.userData={angle:-(panel.rotation||0),
        offset:[panel.x-b.x,panel.y-TOKYO.grade-(b.h+stumpHeight)*.5,panel.z-b.z]};
    });
  }
  function moveSigns(u,t,frame,rotation){
    for(const [i,panel] of panels.entries()){
      if(!panel.visible)continue;
      const {angle,offset}=panel.userData;
      const pos=add(u.p,local(offset,frame));
      const spin=Math.max(0,t-.04);
      pos[0]+=spin*(i%2?61:-58);
      pos[1]+=spin*(53-124*spin);
      pos[2]+=spin*(u.dir?.[2]??0)*92;
      panel.visible=pos[1]>TOKYO.grade&&t<1.6;
      panel.position.set(...pos);
      panel.quaternion.copy(rotation).multiply(turn(spin*4,angle+spin*5,spin*(i+2)));
      panel.material.color.setScalar(1.36*(1-smooth(.08,.62,t)));
    }
  }
  let active=null,blocks=[],particles=[],trail=[],lastTrail=0,fracture=null;
  function assemble(u){
    active=u;blocks=[];particles=[];trail=[];lastTrail=-1;fracture=null;
    const b=u.building,h=b.h-stumpHeight;
    attachSigns(b);
    const rng=cityRandom(b.id+557),levels=Math.round(h/13);
    const tier=b.raid===undefined?tokyoBuildingMasses(b):[{...b,y:TOKYO.grade}];
    // Unequal seams keep broken edges distinct. Each floor section owns its
    // floor slab, spandrel, facade, columns and exposed reinforcement.
    for(let i=0;i<levels;i++){
      const rise=h/levels,mid=stumpHeight+(i+.5)*rise;
      const part=tier.findLast(p=>mid>=p.y-TOKYO.grade)??tier[0];
      const seamX=(rng()-.5)*.19,seamZ=(rng()-.5)*.18;
      let index=0;
      for(const sx of [-1,1])for(const sz of [-1,1]){
        const w=part.w*(.5-seamX*sx),d=part.d*(.5-seamZ*sz);
        const q=[part.x-b.x+(part.w-w)*sx*.5,(i+.5)*rise-h*.5,part.z-b.z+(part.d-d)*sz*.5];
        blocks.push({i,sx,sz,w,d,rise,q,index:index++,roof:i===levels-1,
          band:i===0||i===levels-1||i===Math.floor(levels*.6),
          seed:rng(),spin:[rng()-.5,rng()-.5,rng()-.5].map(n=>n*8)});
      }
    }
    // Preallocate deterministic trajectories, including sparks torn from the
    // footing and a separate splash of fine glass, chunks and structural steel.
    for(let i=0;i<510;i++){
      const a=i*2.399963,r=rng();
      particles.push({i,radial:[Math.cos(a),0,Math.sin(a)],r,f:rng(),j:rng(),y:rng(),
        spin:turn(rng()*6,rng()*6,rng()*6),color:[0xbbaea1,0x91888a,0x646477,0x878189][i%4]});
    }
  }
  const longAxis=new THREE.Vector3(0,1,0);
  function splinters(origin,age,blue,count,speed){
    // Narrow, high-velocity glints lead the slower concrete and dust.
    for(let i=0;i<count;i++){
      const {r,f,radial,j,y}=particles[i];
      const t=age-r*.08+.03;
      if(t<0||t>.49)continue;
      const ray=unit([radial[0],f*2.6-1.18,radial[2]]);
      const distance=(6+t*speed)*(.51+j);
      const p=add(origin,mul(ray,distance));
      p[1]-=71*t*t;
      const width=(.37+.77*r)*(1-smooth(.09,.49,t));
      if(p[1]<3)continue;
      const axis=new THREE.Quaternion().setFromUnitVectors(longAxis,vec(ray));
      light(vec(p),axis,width,width*(6+16*y),width*.74,blue||i%3?0xc0efff:0xff9742,4.7-7*t);
    }
  }
  function scatter(u,age){
    const {impact,dir,building:b}=u;
    const blue=u.result==="intercept"||u.result==="shield";
    const deflect=u.result==="shield"?-1:1;
    if(age<.6)splinters(impact,age,blue,fracture?98:154,304);
    for(const {i,radial,r,f,j,y,spin,color} of particles){
      const dust=i<46,stone=i>=46&&i<196,bar=i>=196&&i<220;
      // Glass bursts out of each individual corner as its wall gives way.
      // Keep the dust behind the much faster leading edges of the slabs.
      const face=fracture?.[i%fracture.length];
      if(face&&dust&&i%2)continue;
      const delay=face?face.delay+(dust?.13+.12*f:.043*f):f*(dust?.26:.145);
      const t=age-delay,life=(dust?1.12:stone?1.62:.79)+r*.75;
      if(t<0||t>life)continue;
      const speed=(dust?36:stone||bar?109:208)*(.47+j);
      const start=face?face.vent:blend(impact,u.p,f*.92);
      const shift=face?mul(face.velocity,t*(dust?.17:.52)):mul(dir,deflect*t*(dust?14:32+87*r));
      const p=add(add(start,shift),mul(radial,(face?2:dust?17:9)+t*speed));
      p[1]+=(y-.4)*(face?11:b.h*.46)+t*(dust?24:(y-.27)*169);
      const fade=1-smooth(life*.57,life,t);
      if(dust){
        const size=(face?19+31*f:28+47*f)*(1+t*1.54);
        mist(vec(p),identity,size,(face?.26:.48)*fade*smooth(0,.13,t),1,blue?0x8ea6c0:0x9a8680,.45+r*.36);
        continue;
      }
      p[1]-=t*t*115;
      const size=(stone?1.4+5.2*r*r:bar?.65:.48+r*1.62)*fade;
      if(p[1]<TOKYO.grade+size){
        const bounce=t*(y+.28)*48-t*t*34;
        p[1]=TOKYO.grade+size+Math.max(0,bounce);
      }
      const rot=turn(t*(4+f*8),t*(6+r*9),t*7).multiply(spin);
      if(stone)shard(vec(p),rot,size*1.3,size*.63,size,color,face?1.43+.99*(1-smooth(.02,.21,t)):1.1);
      else if(bar)solid(vec(p),rot,size,8+15*f,size,face?0xb1a497:iron,1.6);
      else{
        const hot=!blue&&i%4===0;
        const glint=.46+Math.pow(Math.abs(Math.sin(t*13+j*17)),8)*4;
        light(vec(p),rot,size*.6,size*(hot?4.4:1.7),size*.14,hot?0xffb158:0xb9eaff,glint);
      }
    }
  }
  function footing(u,time){
    const b=u.building,age=time-u.start;
    if(age>3.6)return;
    const base=[b.x,TOKYO.grade+stumpHeight,TOKYO.z+b.z];
    if(age-uprootAttack.grab<.55){
      for(const contact of u.grips)splinters(contact,age-uprootAttack.grab,false,38,141);
    }
    // Torn reinforcement bridges the gap briefly before springing free.
    if(age>uprootAttack.tear&&age<uprootAttack.tear+.54){
      const pull=age-uprootAttack.tear;
      for(let i=0;i<26;i++){
        const {r,radial,y}=particles[i];
        const foot=add(base,[radial[0]*b.w*.39,0,radial[2]*b.d*.39]);
        const length=Math.max(0,u.p[1]-b.h*.5-5);
        const stretch=Math.min(length,11+r*29);
        const snapped=length>stretch;
        const lean=snapped?r*.84:.23;
        const height=stretch*(1-smooth(.28+y*.19,.54,pull));
        solid(vec(add(foot,[0,height*.45,0])),turn(radial[0]*lean,0,radial[2]*lean),.67,height,.65,0x998777);
      }
    }
    for(let i=0;i<155;i++){
      const {radial,r,f,j,y,spin,color}=particles[i];
      const off=mul(radial,.49/Math.max(Math.abs(radial[0])/b.w,Math.abs(radial[2])/b.d));
      const origin=add(base,off);
      const second=i%4!==0;
      const t=age-(second?uprootAttack.tear:.96)-j*.14;
      if(t<0||t>1.64)continue;
      const p=add(origin,mul(radial,t*(second?69:31)*(.32+r)));
      const fade=1-smooth(.55,1.64,t);
      if(i<32){
        const size=(second?41:24)*(1+t*1.4)*(.68+f);
        p[1]+=t*(14+y*23);
        mist(vec(p),identity,size,.61*fade,1,0xa19088,.46+.34*j);
      }else{
        p[1]+=t*((second?65:29)*(y+.59)-85*t);
        if(p[1]<TOKYO.grade)continue;
        const s=(.65+f*2.05)*fade;
        if(i%3)shard(vec(p),spin,s,s*.73,s*1.42,color);
        else light(vec(p),spin,.33,4*s,.44,0xffb660,3.6*fade);
      }
    }
  }
  function shedding(u,time,frame){
    if(u.stage!=="burst"&&time-lastTrail>.028){
      const flying=u.stage==="flight";
      lastTrail=time;
      for(let k=0;k<(flying?10:4);k++){
        const n=particles[(Math.floor(time*97)+k*37)%particles.length];
        const edge=[(n.r-.5)*u.building.w,-(u.building.h-stumpHeight)*.5,(n.f-.5)*u.building.d];
        trail.push({p:add(u.p,local(edge,frame)),t:time,v:mul(n.radial,14+25*n.y),n});
      }
    }
    while(trail.length&&time-trail[0].t>1)trail.shift();
    for(const {p,t,v,n} of trail){
      const age=time-t,pos=add(p,mul(v,age));
      pos[1]-=age*(104*age+13);
      if(pos[1]<TOKYO.grade)continue;
      const s=(.51+1.47*n.r)*(1-age*age);
      if(n.i%3)shard(vec(pos),n.spin,s,s*.8,s*1.8,n.color);
      else light(vec(pos),n.spin,s*.42,s*1.56,s*.28,0xc3eeff,.58+2.9*Math.abs(Math.sin(age*11)));
    }
  }
  function drawBlocks(u,time,frame){
    const b=u.building,burst=u.stage==="burst",age=time-u.burstAt;
    const rootTurn=turn(u.pitch,u.yaw,u.roll);
    if(burst&&u.result==="giant"&&!fracture)fracture=crushFloors(u,blocks,frame);
    moveSigns(u,burst?age:0,frame,rootTurn);
    const accent=[0xffa556,0x52d8ff,0xf99272,0xffb389][b.style];
    for(const part of blocks){
      const {q,w,d,rise,sx,sz,i,index,seed,spin}=part;
      const offset=local(q,frame);
      let center=add(u.p,offset),rotation=rootTurn,size=1,breakTime=0,squeeze=1,peel=0;
      if(fracture){
        ({center,rotation,size,breakTime,squeeze,peel}=crushPose(fracture[i*4+index],rootTurn,age));
        if(size<=0)continue;
      }else if(burst){
        // The impact face stops first. The following floors overrun it,
        // compress, tumble apart and settle at separate points on the road.
        const depth=Math.max(0,dot(sub(u.impact,center),u.dir));
        const delay=clamp((depth-14)/343,0,.31)+seed*.026;
        breakTime=Math.max(0,age-delay);
        const t=breakTime,travel=Math.min(1.18,t);
        const radial=unit(sub(offset,mul(u.dir,dot(offset,u.dir))));
        const kick=u.result==="shield"?-75:-28+seed*115;
        center=add(center,mul(u.dir,Math.min(age,delay)*188+travel*kick));
        center=add(center,mul(radial,travel*(39+100*seed)));
        const vy=18+seed*75+radial[1]*46;
        const floor=TOKYO.grade+rise*.42;
        const land=(vy+Math.sqrt(vy*vy+500*Math.max(0,center[1]-floor)))/250;
        center[1]=t<land?center[1]+t*(vy-125*t):floor+Math.max(0,(t-land)*(vy*.33+18-125*(t-land)));
        const angular=Math.min(t,land+.19);
        rotation=turn(...spin.map(value=>value*angular)).multiply(rootTurn);
        size=(1-.34*smooth(.02,.42,t))*(1-smooth(1.55+seed*.56,2.85+seed*.32,t));
        if(size<=0)continue;
      }
      const p=vec(center);
      const place=(x,y,z)=>new THREE.Vector3(x,y,z).multiplyScalar(size).applyQuaternion(rotation).add(p);
      const piece=(emit,x,y,z,width,height,depth,tint,brightness=1)=>
        emit(place(x,y,z),rotation,width*size,height*size,depth*size,tint,brightness);
      const top=rise*.5*squeeze,x=sx*(w*.5-2),z=sz*(d*.5-2);
      // Alternately peel the long and short curtain walls back to their
      // exterior edge. The exposed decks and bent steel remain in silhouette.
      const wall=b.style===2?0xb18d89:0xaaaab6;
      if(peel>0){
        const lostWidth=seed>.5?(w-1.7)*peel:0,lostDepth=seed>.5?0:(d-1.7)*peel;
        piece(shells[index],sx*lostWidth*.5,0,sz*lostDepth*.5,w-lostWidth,top*2,d-lostDepth,wall);
      }else shells[index](p,rotation,w*size,top*2*size,d*size,wall);
      if(fracture&&breakTime>0&&breakTime<.092){
        const glow=1-smooth(.013,.092,breakTime);
        piece(light,0,top-.49,sz*(d*.5+.61),w,.82,.76,0xffc77e,4.6*glow);
        piece(light,sx*(w*.5+.61),top-.49,0,.76,.82,d,0xffe1a6,3.7*glow);
      }
      if(!breakTime&&b.raid!==undefined){
        piece(solid,x,0,sz*d*.5,1.46,rise,1.58,iron);
        piece(solid,sx*w*.5,0,z,1.58,rise,1.46,iron);
      }
      piece(solid,0,top-.43,0,w+.8,part.roof?1.95:.85,d+.8,slate);
      piece(solid,x,0,z,2.5,top*2,2.5,iron);
      if(part.band){
        piece(solid,0,top-1.68,0,w+1.9,1.92,d+1.9,iron);
        if(breakTime<.14+seed*.18)piece(light,0,top-1.96,0,w+2.02,.47,d+2.02,accent,2.14);
      }
      if(part.roof){
        piece(solid,x*.51,top+2,z*.31,w*.48,3.5,d*.37,0x434959);
        piece(light,x,top+2.1,z,.8,1.2,.8,0xff4932,3.4);
      }
      if(i===0||breakTime>0){
        for(let k=0;k<4;k++){
          const length=4+((seed*17+k*5)%9);
          piece(solid,(k-1.5)*w*.24,-top-length*.41,z,.47,length,.49,0x948273);
        }
        piece(slab,0,-top-.45,0,w+4.1,3.8+seed*2,d+3.6,0xc3b3a6);
        piece(solid,0,-top-1.5,z,w*.94,2.8,2.9,iron);
        piece(solid,x,-top-1.5,0,2.9,2.8,d*.94,iron);
        piece(solid,x,-top-2.3,z,3.2,6+seed*5,3.2,slate);
      }
    }
  }
  return function update(sim){
    const u=sim.uproot;
    group.visible=Boolean(u);
    if(!u){active=null;return;}
    if(active!==u)assemble(u);
    for(const mesh of pools)mesh.count=0;
    const frame=axes(u.yaw,-u.pitch,u.roll);
    drawBlocks(u,sim.time,frame);
    if(u.stage==="burst")scatter(u,sim.time-u.burstAt);
    footing(u,sim.time);
    shedding(u,sim.time,frame);
    for(const mesh of pools){
      mesh.visible=mesh.count>0;
      mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    }
  };
}
