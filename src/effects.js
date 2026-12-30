import * as THREE from "three";
import {add,sub,mul,unit,cross,dot,blend,axes,local,clamp,smooth} from "./math.js";
import {BEAM_WIND} from "./giant.js";
import {transformationCue} from "./transformation.js";
import {ZEPERION_WIND,zeperionPose} from "./zeperion.js";
import {TOKYO,TOKYO_RAID_SITES} from "./tokyo-layout.js";
import {titanCue} from "./titan-cues.js";
import {missileNozzle} from "./blueprints.js";
import {flightConfig} from "./flight-config.js";
import {dorsalFan} from "./titan-dorsal.js";
import {TITAN_DEFEAT} from "./defeat.js";

const colors=new Map();
function ink(value){
  if(!colors.has(value))colors.set(value,new THREE.Color(value));
  return colors.get(value);
}
// drawRange limits rasterization only. Upload just the live prefix of each pool.
function commitPool(mesh,vertices){
  const geometry=mesh.geometry;
  geometry.setDrawRange(0,vertices);
  mesh.visible=vertices>0;
  if(!vertices)return;
  for(const attribute of Object.values(geometry.attributes)){
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0,vertices*attribute.itemSize);
    attribute.needsUpdate=true;
  }
}
function pointCloud(scene,limit,glow){
  const coords=new Float32Array(limit*3),tints=new Float32Array(limit*4),radii=new Float32Array(limit);
  const geom=new THREE.BufferGeometry();
  for(const [name,data,components] of [["position",coords,3],["tint",tints,4],["radius",radii,1]]){
    geom.setAttribute(name,new THREE.BufferAttribute(data,components).setUsage(THREE.DynamicDrawUsage));
  }
  const mat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:glow?THREE.AdditiveBlending:THREE.NormalBlending,
    uniforms:{height:{value:680},type:{value:glow?1:0}},
    vertexShader:`
    attribute vec4 tint;attribute float radius;
    uniform float height,type;
    varying vec4 vTint;varying float vSalt;
    void main(){
      vec4 p=modelViewMatrix*vec4(position,1.);
      vSalt=position.x*.23+position.z*.091;vTint=tint;
      gl_Position=projectionMatrix*p;
      gl_PointSize=clamp(radius*height*projectionMatrix[1][1]/max(1.,-p.z),.65,mix(185.,138.,type));
    }`,fragmentShader:`
    varying vec4 vTint;varying float vSalt;uniform float type;
    void main(){
      vec2 p=gl_PointCoord-.5;float r=length(p)*2.;
      float radial=1.-smoothstep(.08,1.,r);
      if(type<.5){
        float w=cos(p.x*12.+vSalt)*cos(p.y*15.+vSalt*.41);
        radial*=smoothstep(-.7,1.,.5-r+w*.58);
      }else radial=exp(-r*r*4.4)*(1.-smoothstep(.60,1.,r));
      if(radial*vTint.a<.006)discard;
      gl_FragColor=vec4(vTint.rgb,radial*vTint.a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
  const points=new THREE.Points(geom,mat);points.frustumCulled=false;points.renderOrder=glow?9:7;scene.add(points);
  let n=0;
  function emit(p,r,paint,alpha=1,gain=1){
    if(n>=limit||alpha<.006)return;
    const c=ink(paint);coords.set([p[0],p[1],-p[2]],n*3);tints.set([c.r*gain,c.g*gain,c.b*gain,alpha],n*4);radii[n++]=r;
  }
  function commit(height){
    commitPool(points,n);
    if(n)mat.uniforms.height.value=height;
    n=0;
  }
  return {emit,commit};
}
function ribbons(scene,limit){
  const geometry=new THREE.BufferGeometry();
  const coords=new Float32Array(limit*18),rgba=new Float32Array(limit*24),coverage=new Float32Array(limit*12);
  const xyz=new THREE.BufferAttribute(coords,3).setUsage(THREE.DynamicDrawUsage), tint=new THREE.BufferAttribute(rgba,4).setUsage(THREE.DynamicDrawUsage);
  const band=new THREE.BufferAttribute(coverage,2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position",xyz);geometry.setAttribute("tint",tint);geometry.setAttribute("band",band);
  const material=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,
    vertexShader:`attribute vec4 tint;attribute vec2 band;varying vec4 c;varying vec2 edge;
      void main(){c=tint;edge=band;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec4 c;varying vec2 edge;void main(){
      gl_FragColor=c;
      if(edge.y<.999)gl_FragColor.a*=1.-smoothstep(max(0.,edge.y*2.-1.),1.,abs(edge.x));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
  const mesh=new THREE.Mesh(geometry,material);mesh.frustumCulled=false;mesh.renderOrder=6;scene.add(mesh);
  const signs=[-1,1,1,-1,1,-1];
  let n=0;
  function quad(a,b,c,d,inner0,inner1,alpha0,alpha1,color,gain){
    const startOpacity=alpha0*Math.min(1,inner0*2.2),endOpacity=alpha1*Math.min(1,inner1*2.2);
    [a,b,c,a,c,d].forEach((p,i)=>{
      const vid=n*6+i,start=i===0||i===1||i===3;
      coords.set([p[0],p[1],-p[2]],vid*3);
      rgba.set([color.r*gain,color.g*gain,color.b*gain,start?startOpacity:endOpacity],vid*4);
      coverage[vid*2]=signs[i];coverage[vid*2+1]=start?inner0:inner1;
    });
    n++;
  }
  function segment(from,to,r0,r1,paint,alpha,eye,gain=1,endAlpha=alpha,feather0=0,feather1=0){
    if(n>=limit||alpha<.004)return;
    const side=unit(cross(sub(to,from),sub(eye,from)));
    const width0=r0+feather0,width1=r1+feather1;
    const a=add(from,mul(side,width0)),b=add(from,mul(side,-width0)),c=add(to,mul(side,-width1)),d=add(to,mul(side,width1));
    const inner0=feather0?r0/width0:1,inner1=feather1?r1/width1:1;
    quad(a,b,c,d,inner0,inner1,alpha,endAlpha,ink(paint),gain);
  }
  function wingTrail(points,tip,view,time,pixels){
    if(!points.length)return;
    const {lifetime}=flightConfig.wingTrail;
    const color=ink("#dce8f7"),feather=1.55*view.lens/pixels;
    const count=points.length+(tip&&tip.t-points.at(-1).t>1e-5?1:0);
    const point=i=>points[i]??tip;
    let previous=null,lastSide=null;
    for(let i=0;i<count&&n<limit;i++){
      const {p,t,alpha}=point(i),age=time-t;
      const tangent=sub(point(Math.min(count-1,i+1)).p,point(Math.max(0,i-1)).p);
      const sight=sub(view.eye,p);
      let side=unit(cross(tangent,sight));
      if(dot(side,side)<.5)side=lastSide??view.up;
      if(lastSide&&dot(side,lastSide)<0)side=mul(side,-1);
      lastSide=side;
      const depth=-dot(sight,view.forward);
      const radius=.055+age*.13+Math.max(0,alpha-.48)*.22;
      const width=radius+Math.max(0,depth)*feather;
      const offset=mul(side,width);
      const section={left:add(p,offset),right:sub(p,offset),inner:radius/width,
        alpha:alpha*(1-smooth(.10,lifetime,age))*smooth(6,22,depth)};
      // Adjacent quads share the same cross-section, including its opacity.
      if(previous&&Math.max(previous.alpha,section.alpha)>.004){
        quad(previous.left,previous.right,section.right,section.left,previous.inner,section.inner,
          previous.alpha,section.alpha,color,1.45);
      }
      previous=section;
    }
  }
  function commit(){
    commitPool(mesh,n*6);
    n=0;
  }
  return {segment,wingTrail,commit};
}
function beamMesh(scene,hot,capacity=1){
  const dorsal=capacity>1,geometry=new THREE.BufferGeometry();
  const pos=new Float32Array(capacity*18),style=new Float32Array(capacity*24),uvs=new Float32Array(capacity*12);
  for(let i=0;i<capacity;i++)uvs.set([0,0,1,0,1,1,0,0,1,1,0,1],i*12);
  geometry.setAttribute("position",new THREE.BufferAttribute(pos,3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute("beamStyle",new THREE.BufferAttribute(style,4).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute("uv",new THREE.BufferAttribute(uvs,2));
  geometry.setDrawRange(0,0);
  const uniforms={hot:{value:hot?1:0},clock:{value:0},softEnds:{value:0},zeperion:{value:0},
    streetFire:{value:0},dorsal:{value:dorsal?1:0},frost:{value:0}};
  const material=new THREE.ShaderMaterial({side:THREE.DoubleSide,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms,
    vertexShader:`attribute vec4 beamStyle;varying vec2 v;varying vec4 beam;void main(){
      v=uv;beam=beamStyle;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
    fragmentShader:`
    varying vec2 v;varying vec4 beam;uniform float hot,clock,softEnds,zeperion,streetFire,dorsal,frost;
    void main(){
      float x=abs(v.x-.5)*2.;
      float along=mix(v.y,v.y*beam.w*.001,dorsal);
      float flow=.89+.15*sin(along*158.-clock*39.+beam.y)+.08*sin(along*310.+clock*49.-beam.y);
      float core=exp(-x*x*(hot>.5?mix(78.,49.,dorsal):mix(94.,35.,zeperion)));
      float shell=exp(-x*x*mix(14.,23.,hot))*(1.-smoothstep(.45,1.,x));
      float glow=exp(-x*x*4.5)*(1.-smoothstep(.59,1.,x))*mix(.44,.21,hot);
      vec3 hue=mix(vec3(.064,.86,2.55),vec3(2.75,.29,.14),hot);
      vec3 white=mix(vec3(2.4,4.25,5.2),vec3(5.9,3.65,2.),hot);
      hue=mix(hue,vec3(1.38,.25,2.72),streetFire);
      white=mix(white,vec3(5.8,4.5,6.3),streetFire);
      hue=mix(hue,vec3(2.25,.018,.12),dorsal);
      white=mix(white,vec3(3.6,.17,.33),dorsal);
      if(frost>0.){
        float streak=sin(v.y*62.-clock*26.+x*7.);
        float edge=exp(-32.*abs(x-.45-.07*streak));
        hue=vec3(.015,.92,3.25);
        white=vec3(1.12,3.8,5.6);
        core=exp(-x*x*92.);
        shell=1.05*exp(-x*x*13.)+edge*.58;
        glow*=1.65;
        flow=frost*(.94+.10*streak);
      }
      float envelope=mix(1.,smoothstep(0.,.13,v.y)*(1.-smoothstep(.62,1.,v.y)),softEnds);
      float corona=exp(-10.*abs(x-.45))*(.44+.42*sin(v.y*87.-clock*29.));
      float tip=(v.y-.93)*15.;
      float front=beam.z*exp(-tip*tip-x*x*9.);
      float a=max(core,max(shell*mix(.86,.57,hot),glow*.57+corona*zeperion*.49))*envelope*beam.x*
        (1.-streetFire*smoothstep(.965,1.,v.y))*(1.+front*.28);
      // Fade the near end when a strafing pass crosses the chase camera.
      if(frost>0.)a*=mix(.13,1.,smoothstep(35.,165.,1./gl_FragCoord.w));
      if(a<.007)discard;
      gl_FragColor=vec4((white*(core*1.21+front*.55)+hue*(shell*mix(1.51,1.14,hot)+glow)+vec3(.30,.29,2.2)*corona*zeperion)*flow,a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
  const mesh=new THREE.Mesh(geometry,material);
  if(dorsal)mesh.name="泰坦背鳍齐射";
  mesh.visible=false;
  mesh.frustumCulled=false;mesh.renderOrder=10;scene.add(mesh);
  return (source,eye,time)=>{
    const rays=dorsal?source:(source?[source]:[]);
    let count=0;
    for(const ray of rays){
      if(dorsal&&!ray.active)continue;
      const {from,end,r}=ray,offset=sub(end,from),side=unit(cross(offset,sub(eye,from))),w=r*(dorsal?3.58:hot?2.25:3.07);
      const advancing=ray.advancing??0,tip=w*(1-.62*advancing);
      const a=add(from,mul(side,-w*.58)),b=add(from,mul(side,w*.58)),c=add(end,mul(side,tip)),d=add(end,mul(side,-tip));
      [a,b,c,a,c,d].forEach((p,i)=>{
        const index=count*6+i;
        pos.set([p[0],p[1],-p[2]],index*3);
        style.set([ray.opacity??1,(ray.index??0)*1.6,advancing,dorsal?Math.hypot(...offset):0],index*4);
      });
      count++;
    }
    mesh.visible=count>0;
    geometry.setDrawRange(0,count*6);
    if(!count)return;
    geometry.attributes.position.needsUpdate=geometry.attributes.beamStyle.needsUpdate=true;
    uniforms.clock.value=time;
    uniforms.softEnds.value=source.softEnds??0;
    uniforms.zeperion.value=source.zeperion?1:0;
    uniforms.streetFire.value=dorsal||source.piercing&&!source.frost?1:0;
    uniforms.frost.value=source.frost?1+source.crest*.24:0;
  };
}
function surfaceMarks(scene,max,ring){
  const pool=Array.from({length:max},()=>{
    const geometry=new THREE.PlaneGeometry(2,2,ring?20:8,ring?20:8).rotateX(-Math.PI/2);
    const reference=geometry.attributes.position.array.slice();
    const material=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,
      uniforms:{color:{value:new THREE.Color()},alpha:{value:0},kind:{value:ring?1:0}},
      vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 v;uniform vec3 color;uniform float alpha,kind;
      void main(){
        float r=length(v-.5)*2.;
        float noise=fract(sin(dot(floor(v*vec2(37.,31.)),vec2(41.9,64.1)))*14321.8);
        float soot=(1.-smoothstep(.30,.98,r+noise*.14-.055))*(.81+.19*noise);
        float edge=1.-smoothstep(.014,.097,abs(r-.92));
        float a=mix(soot,edge,kind)*alpha;
        if(a<.007)discard;
        gl_FragColor=vec4(color,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
    const mesh=new THREE.Mesh(geometry,material);
    mesh.visible=false;mesh.frustumCulled=false;mesh.renderOrder=ring?5:3;scene.add(mesh);
    return {mesh,reference};
  });
  function lay(index,p,r,tone,alpha,ground,water){
    if(index>=max)return;
    const {mesh,reference}=pool[index], attribute=mesh.geometry.attributes.position, coords=attribute.array;
    mesh.visible=true;
    for(let k=0;k<coords.length;k+=3){
      const x=p[0]+reference[k]*r,z=p[2]-reference[k+2]*r;
      coords[k]=x;coords[k+1]=(water?0:Math.max(0,ground(x,z)))+(ring?1.47:1.11);coords[k+2]=-z;
    }
    attribute.needsUpdate=true;
    mesh.material.uniforms.color.value.copy(ink(tone));mesh.material.uniforms.alpha.value=alpha;
  }
  return {clear:()=>pool.forEach(p=>p.mesh.visible=false),lay};
}

function transformationHalo(scene){
  const uniforms={size:{value:1},age:{value:0},power:{value:0}};
  const material=new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`varying vec2 coord; uniform float size;
      void main(){coord=position.xy*2.;vec4 p=modelViewMatrix*vec4(0,0,0,1);
        p.xy+=position.xy*size;gl_Position=projectionMatrix*p;}`,
    fragmentShader:`varying vec2 coord;uniform float age,power;
      void main(){
        float r=length(coord),a=atan(coord.y,coord.x)+age*.12;
        float bands=.5+.5*sin(a*13.+2.1*sin(a*5.-age*.4)+r*.5);
        float threads=pow(.5+.5*cos(a*39.+2.*sin(a*7.+age*.5)),9.);
        float glow=exp(-4.2*r*r)*(.12+.55*pow(bands,3.)+.24*threads);
        float front=(age-1.04)*1.30;
        float wave=exp(-95.*abs(r-front))*(1.-smoothstep(.36,.89,front));
        vec3 tone=mix(vec3(.37,.53,1.),vec3(1.,.63,.28),.5+.5*cos(a*3.+.6));
        vec3 c=tone*(glow+.33*wave)+vec3(1.,.93,.82)*exp(-r*r*68.)*.44;
        gl_FragColor=vec4(c,power*(1.-smoothstep(.66,1.,r)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
  const halo=new THREE.Mesh(new THREE.PlaneGeometry(1,1),material);
  halo.frustumCulled=false;halo.visible=false;halo.renderOrder=8;scene.add(halo);
  return {hide(){halo.visible=false;},show(p,size,age,power){
    halo.visible=true;halo.position.set(p[0],p[1],-p[2]);
    uniforms.size.value=size;uniforms.age.value=age;uniforms.power.value=power;
  }};
}

function titanExplosion(scene){
  const plane=new THREE.PlaneGeometry(2,2);
  const geometry=new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position",plane.getAttribute("position"));
  geometry.setIndex(plane.index);
  const centers=new THREE.InstancedBufferAttribute(new Float32Array(6*4),4);
  const motion=new THREE.InstancedBufferAttribute(new Float32Array(6*2),2);
  geometry.setAttribute("blastCenter",centers);
  geometry.setAttribute("blastMotion",motion);
  const clock={value:0};
  const opacity={value:1};
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{clock,opacity},
    vertexShader:`
      attribute vec4 blastCenter;
      attribute vec2 blastMotion;
      varying vec2 vShape;
      varying float vAge,vSeed;
      uniform float clock;
      void main(){
        vShape=position.xy;
        vAge=clock-blastMotion.x;
        float age=max(0.,vAge);
        float size=blastCenter.w*(.29+.72*smoothstep(0.,.23,age)+.50*smoothstep(.38,3.4,age));
        vec3 center=blastCenter.xyz+vec3(age*5.,age*blastMotion.y,-age*3.);
        vSeed=blastCenter.w*.137;
        vec4 p=modelViewMatrix*vec4(center,1.);
        p.z+=size*.23;
        p.xy+=vShape*size*vec2(1.,1.02+.22*smoothstep(.1,1.9,age));
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec2 vShape;
      varying float vAge,vSeed;
      uniform float opacity;
      float hash(vec2 p){
        p=fract(p*vec2(.1031,.1030));
        p+=dot(p,p.yx+33.33);
        return fract((p.x+p.y)*p.x);
      }
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
          mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
      }
      void main(){
        if(vAge<0.)discard;
        vec2 p=vShape*3.25+vec2(vSeed,vSeed*.78-vAge*.92);
        float billow=noise(p)*.56+noise(p*2.35+4.)*.30+noise(p*5.4-2.)*.14;
        float radius=length(vShape);
        float density=(1.-radius)*1.48+(billow-.52)*.89;
        float mask=smoothstep(.035,.32,density)*(1.-smoothstep(2.00,3.8,vAge));
        if(mask<.008)discard;
        float heat=(1.-smoothstep(.26,1.13,vAge))*smoothstep(.09,.78,density+billow*.36);
        float core=exp(-radius*radius*4.7)*(1.-smoothstep(.055,.29,vAge));
        vec3 smoke=mix(vec3(.033,.021,.029),vec3(.32,.148,.085),billow*billow);
        vec3 fire=mix(vec3(1.55,.095,.014),vec3(3.55,1.32,.24),smoothstep(.38,.73,billow+heat*.21));
        vec3 color=mix(smoke,fire,heat)+vec3(5.0,2.75,.96)*core;
        gl_FragColor=vec4(color,mask*mix(.74,.99,heat)*opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name="泰坦终结爆炸";
  mesh.visible=false;mesh.frustumCulled=false;mesh.renderOrder=8;scene.add(mesh);
  let previous=null;
  return function update(blast,age,visibility){
    const elapsed=age-TITAN_DEFEAT.blast;
    mesh.visible=Boolean(blast&&elapsed>=0&&elapsed<TITAN_DEFEAT.smoke&&visibility>.008);
    if(!mesh.visible)return;
    if(blast!==previous){
      previous=blast;
      geometry.instanceCount=blast.lobes.length;
      blast.lobes.forEach(({p,size,delay,rise},i)=>{
        centers.setXYZW(i,p[0],p[1],-p[2],size);
        motion.setXY(i,delay,rise);
      });
      centers.needsUpdate=motion.needsUpdate=true;
    }
    clock.value=elapsed;
    opacity.value=visibility;
  };
}

export function createEffects(scene){
  const halo=transformationHalo(scene);
  const detonation=titanExplosion(scene);
  const light=pointCloud(scene,1620,true),smoke=pointCloud(scene,1120,false),ribbon=ribbons(scene,1120);
  const cold=beamMesh(scene,false),hot=beamMesh(scene,true);
  const dorsalLasers=beamMesh(scene,true,dorsalFan.length);
  const soot=surfaceMarks(scene,8,false),rings=surfaceMarks(scene,18,true);
  const shieldMaterial=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
    uniforms:{power:{value:0},clock:{value:0}},
    vertexShader:`varying vec2 v; void main(){v=2.*uv-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v; uniform float power,clock;
      float hex(vec2 p){p=abs(p);return max(p.x,.5*p.x+.8660254*p.y);}
      void main(){
        float d=hex(v);if(d>.87)discard;
        vec2 cell=v*6.;vec2 span=vec2(1.,1.73205);
        vec2 a=mod(cell,span)-span*.5,b=mod(cell-span*.5,span)-span*.5;
        float grid=smoothstep(.426,.498,hex(dot(a,a)<dot(b,b)?a:b));
        float rim=smoothstep(.80,.865,d),scan=.5+.5*sin(22.*v.y-clock*22.);
        gl_FragColor=vec4(.21+rim*.75,.84+rim*.81,1.65+rim*.93,power*(.13+.39*grid+.42*rim+.10*scan));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const shield=new THREE.Mesh(new THREE.PlaneGeometry(118,131),shieldMaterial);
  shield.visible=false;shield.renderOrder=8;scene.add(shield);
  function pulseRing(p,r,plane,segments,emit){
    const point=index=>{
      const a=index*Math.PI*2/segments;
      return add(p,plane(Math.cos(a)*r,Math.sin(a)*r));
    };
    let previous=point(0);
    for(let i=0;i<segments;i++){
      const next=point(i+1);
      emit(previous,next,i);previous=next;
    }
  }
  function groundWaves(sim,eye,t){
    for(const wave of sim.shockwaves){
      const age=t-wave.t,opacity=1-smooth(.15,wave.life,age),origin=wave.p;
      const radius=8+wave.speed*age;
      pulseRing(origin,radius,(x,z)=>[x,0,z],62,(p,q,i)=>{
        const h=a=>[a[0],Math.max(.7,sim.ground(a[0],a[2])+1.3)+2.6+Math.sin(i*4.1+t*41)*1.6,a[2]];
        const tint="#fff3be";
        const a=h(p);ribbon.segment(a,h(q),2.5,2.1,tint,opacity*(.52+i%3*.13),eye,2.6);
        if(i%3===0){
          const dust=blend(a,origin,.04+.016*(i%5));dust[1]=a[1]+Math.max(1,6+7*Math.sin(i));
          smoke.emit(dust,8+age*21,"#bd9576",opacity*.57,1);
          light.emit(a,1.4+i%4*.53,tint,opacity*.65,2.9);
        }
      });
    }
  }
  function combatBeams(sim,eye,t,muzzle){
    const hero=sim.giant.beam;
    const blue=hero&&muzzle?{...hero,from:muzzle}:hero;
    cold(blue,eye,t);hot(sim.breathBeam,eye,t);
    const held=sim.heldEnergyOrb;
    if(held){
      light.emit(held.p,4+held.power*6,"#48bfff",held.power*.76,3.3);
      light.emit(held.p,2+held.power*3,"#effaff",held.power,6.5);
    }
    for(const orb of sim.energyOrbs){
      ribbon.segment(orb.to,orb.p,.42,2.6,"#66c0ff",.56,eye,3.5);
      light.emit(orb.p,12,"#4a9fff",.88,3.8);
      light.emit(orb.p,6.4,"#a5e5ff",.98,5.4);
      light.emit(orb.p,3.6,"#f6fdff",1,6.7);
    }
    for(const beam of [blue,sim.breathBeam]){
      if(!beam)continue;
      const hue=beam.frost?"#48e2ff":beam.piercing?"#bb82ff":beam.hot?"#ff8774":"#69ecff";
      if(beam.spiral){
        const axis=unit(sub(beam.end,beam.from)),side=unit(cross(axis,[0,1,.01])),up=cross(side,axis);
        const helix=(i,offset)=>{
          const k=i/56,a=k*37-t*37+offset,r=beam.r*(.62+.53*k);
          return add(blend(beam.from,beam.end,k),add(mul(side,Math.cos(a)*r),mul(up,Math.sin(a)*r)));
        };
        for(const offset of [0,Math.PI])for(let i=0;i<56;i++){
          const opacity=(beam.opacity??1)*(.49+.12*Math.sin(t*21-i*.31+offset));
          ribbon.segment(helix(i,offset),helix(i+1,offset),2.1,1.35,offset?"#a38cff":"#88e6ff",opacity,eye,3.9);
        }
      }
      const muzzleScale=beam.zeperion ? .52 : beam.hot ? .66 : 1;
      light.emit(beam.from,beam.r*1.18*muzzleScale,hue,.94,4.0);
      light.emit(beam.from,beam.r*2.66*muzzleScale,hue,.39,2.25);
      if(!beam.hot&&Math.hypot(...sub(beam.end,beam.from))<1748)light.emit(beam.end,5.1,"#effcff",.89,3.1);
      if(beam.hot){
        const impacts=beam.impacts??(beam.contact?[beam.contact]:[]);
        for(const [i,p] of impacts.entries()){
          const flare=.74+.26*Math.sin(t*67+i*2.73);
          light.emit(p,beam.piercing?12*flare:6.6,beam.frost?"#47dfff":"#ffac69",.73,beam.piercing?3.4:2.35);
          light.emit(p,beam.piercing?5.5:2.5,beam.frost?"#ecffff":"#fff7d9",.92,4.4);
        }
      }
      for(let i=0;i<(beam.hot?21:18);i++){
        const k=(t*(1.13+i%5*.357)+i*.311)%1,p=blend(beam.from,beam.end,k);
        const w=beam.r*(.46+i%5*(beam.hot?.24:.47));
        light.emit(add(p,[Math.sin(i*5+t*50)*w,Math.cos(i*7.8+t*42)*w,Math.sin(i*6.6)*w]),(beam.hot?1.13:.7)*(1.+i%5*.4),hue,beam.hot?.36:.50,2.55);
      }
    }
  }
  function dorsalEffects(sim,eye,t){
    const attack=sim.titan.attack;
    const dorsal=attack?.spec.kind==="dorsal";
    const rays=dorsal&&!attack.spec.ice?sim.dorsalRays:[];
    dorsalLasers(rays,eye,t);
    if(!dorsal)return;
    for(const ray of rays){
      const {from,end,index,contact}=ray;
      if(contact){
        light.emit(contact,14,"#ff3159",.91,4.1);
        light.emit(contact,6.5,"#ffc3bd",1,5.6);
      }
      for(let i=0;i<3;i++){
        const k=(t*(1.3+.14*i)+i*.161+index*.231)%1;
        const point=blend(from,end,k),wave=t*23+i*7.41+index;
        light.emit(add(point,[Math.sin(wave)*ray.r,Math.cos(wave)*ray.r*.72,0]),1.35+i*.17,"#ff3159",.54*ray.opacity,2.6);
      }
    }
  }
  function zeperionEffects(sim,view,time,rig){
    const g=sim.giant,pose=zeperionPose(g,time),beam=g.beam,finale=g.beamFinale;
    if(!pose&&!beam&&(!finale||time-finale.t>=.95))return;
    const eye=view.eye,b=axes(g.yaw,0),age=time-g.beamStart;
    const place=p=>add(g.p,local(add(p,[-3,106,10]),b));
    const hands=rig?.hands??pose?.hands.map(place);
    const petals=["#a985ff","#79dfff","#f3fbff"];
    if(pose?.charge>0&&hands){
      const power=pose.charge,spread=pose.spread,seal=pose.brace;
      const [left,right]=hands,center=blend(blend(left,right,.52),rig?.origin??right,seal*.72);
      const direction=unit(sub(right,left));
      const crossAxis=unit(cross(direction,b.forward));
      const width=4+spread*2;
      const arc=k=>add(blend(left,right,k),mul(crossAxis,Math.sin(k*Math.PI)*width));
      for(let i=0;i<24;i++){
        const k=i/24,tip=arc((i+1)/24);
        const thickness=.45+spread*.38;
        ribbon.segment(arc(k),tip,thickness,thickness,"#c5a3ff",power*.63,eye,2.9,power*.20,.51,.51);
      }
      for(const p of [left,right]){
        light.emit(p,4.2+spread*2.6,"#caafff",power*.66,2.8);
        light.emit(p,2.3,"#f7fbff",power*.75,4.6);
      }
      for(let i=0;i<26;i++){
        const u=(i*.149+age*(.92+i%3*.23))%1,a=i*2.39996+age*5.7;
        const distance=(1-u)*(28+61*spread);
        const tangent=add(mul(b.right,Math.cos(a)),mul(b.up,Math.sin(a)));
        const p=add(center,add(mul(tangent,distance),mul(b.forward,(1-u)*((i%5)-2)*6)));
        const streak=add(p,mul(tangent,-(3+i%4)*u));
        ribbon.segment(p,streak,.50,1.3,petals[i%3],power*u*.72,eye,3.1,.08);
      }
      const drawRing=(p,r,opacity,rotate)=>pulseRing(p,r,(x,y)=>local([x,y*Math.cos(rotate),y*Math.sin(rotate)],b),36,
        (from,to,i)=>ribbon.segment(from,to,1.02,.94,petals[i%3],opacity,eye,3.35));
      if(seal>.02)drawRing(center,13-seal*9,power*seal*.38,.11);
      light.emit(center,4+seal*6,"#c8bcff",power*(.52+seal*.44),3.4);
      if(rig?.chest)light.emit(rig.chest,13+spread*8,"#88aaff",power*.44,3.3);
    }
    if(beam&&age>=ZEPERION_WIND){
      const from=rig?.origin??beam.from,dir=unit(sub(beam.end,from));
      const across=unit(cross(dir,[0,1,.01])),up=cross(across,dir);
      const ignition=1-smooth(.01,.22,age-ZEPERION_WIND);
      const life=beam.opacity??1,reach=Math.hypot(...sub(beam.end,from));
      for(let i=0;i<3;i++){
        const k=((age-ZEPERION_WIND)*2.4+i*.33)%1,p=add(from,mul(dir,8+k*Math.min(reach*.70,197)));
        pulseRing(p,beam.r*(.76+k*1.38),(x,y)=>add(mul(across,x),mul(up,y)),23,
          (u,v)=>ribbon.segment(u,v,1.50,1.1,petals[i],(1-k)*life*.58,eye,4.2));
      }
      light.emit(from,6+ignition*12,"#a5c9ff",life*.81,4.2);
      light.emit(from,3+ignition*6,"#fffaff",life*.87,6.1);
      if(ignition>.02)for(const axis of [across,up]){
        ribbon.segment(add(from,mul(axis,-41*ignition)),add(from,mul(axis,41*ignition)),2.8,1.1,
          "#dbe8ff",ignition*.94,eye,5.6,ignition*.14);
      }
    }
    if(!finale)return;
    const k=time-finale.t-.055;
    if(k<0||k>.89)return;
    const p=finale.p,alpha=1-smooth(.08,.89,k),r=18+k*(finale.clash?236:172);
    for(const [tilt,color] of [[.15,"#e2f7ff"],[1.2,"#b688ff"]]){
      pulseRing(p,r,(x,y)=>local([x,y*Math.sin(tilt),y*Math.cos(tilt)],b),46,
        (from,to)=>ribbon.segment(from,to,2.7*(1-k),2.2*(1-k),color,alpha*.74,eye,4.2));
    }
    light.emit(p,27+k*65,"#77b6ff",alpha*.87,5.9);
    light.emit(p,13+k*24,"#fffafd",alpha*alpha,7.8);
  }
  function flightEffects(sim,view,t,jetVisible,pixels){
    const eye=view.eye;
    const f=sim.flight,b=sim.jetAxes();
    sim.trails.forEach((points,i)=>ribbon.wingTrail(points,sim.wingTips[i],view,t,pixels));
    const afterburner=sim.afterburnerActive;
    if(jetVisible&&sim.flying&&sim.flightEmergency?.kind!=="crash")for(const side of [-1,1]){
      const base=add(f.p,local([side*1.56,-.08,-7.32],b));
      const flicker=(.35+1.2*f.boost)*Math.sin(t*77+side);
      const length=2.5+4.8*f.boost+flicker+(afterburner?5:0);
      const tip=add(base,mul(b.forward,-length));
      ribbon.segment(base,tip,.57+f.boost*.20,.02,afterburner?"#287bff":"#ff632e",.84,eye,5.1,0);
      ribbon.segment(base,blend(base,tip,.76),.38,.016,afterburner?"#a4e8ff":"#ffe6a4",.99,eye,4.7,0);
      light.emit(base,1.43,afterburner?"#51b5ff":"#ff8a38",.81,3.52);
      if(afterburner)for(const fraction of [.28,.48,.67]){
        light.emit(blend(base,tip,fraction),.67*(1-fraction),"#86ddff",.87-fraction*.65,4.1);
      }
    }
    for(const mark of sim.wake){
      const k=clamp((t-mark.t)/2.1,0,1);
      if(k>.70)continue;
      for(const side of [-1,1]){
        const p=add(add(mark.p,mul(mark.right,side*(4+k*39))),[0,3.5*Math.sin(k*6),0]);
        smoke.emit(p,1.4+k*5,"#dff2ed",mark.z*(1-k)*.55);
      }
    }
  }
  function gunEffects(sim,eye,t,jetVisible){
    function tracer(p,top,alpha){
      const tail=[p[0],Math.min(top,p[1]+26),p[2]];
      if(tail[1]-p[1]<.1)return;
      ribbon.segment(p,tail,.29,.15,"#ff9a4a",alpha*.6,eye,3,0);
      ribbon.segment(p,tail,.13,.065,"#ffe7b5",alpha,eye,4.3,.16*alpha);
    }
    for(const {p,top} of sim.gunShots)tracer(p,top,1);
    const flash=1-(t-sim.lastGunAt)/.047;
    if(jetVisible&&flash>0&&sim.giant.phase==="flight"){
      const p=sim.gunMuzzle();
      light.emit(p,1.4+flash*.9,"#ff994c",flash,4.6);
      light.emit(p,.72+flash*.5,"#fff3ce",flash,5.4);
    }
    for(const {p,kind,t:hitAt,top,seed} of sim.gunHits){
      const age=t-hitAt,water=kind==="water",body=kind==="titan";
      if(age<.04)tracer(p,top,1-age/.04);
      if(kind==="vehicle")continue;
      const speed=water?14:body?21:12;
      const start=add(p,[0,.24,0]);
      const alpha=1-smooth(.03,water?.36:.24,age);
      if(alpha>0){
        light.emit(start,1.15+alpha*.65,water?"#e5faff":"#ffbc70",alpha,water?1.9:3.1);
        for(let i=0;i<5;i++){
          const a=seed+i*2.39996,d=speed*(.4+.17*i)*age;
          const lift=(8+i*2.4)*age-23*age*age;
          if(lift<0)continue;
          const q=add(start,[Math.cos(a)*d,lift,Math.sin(a)*d]);
          const tail=blend(q,start,.20);tail[1]=Math.max(start[1],q[1]-.38);
          ribbon.segment(q,tail,.13,.055,water?"#ddf8ff":"#ffc573",alpha,eye,water?1.85:3.2,0);
        }
      }
      if(water){
        const ripple=(1-smooth(.09,.59,age))*.48;
        const waterline=[p[0],.09,p[2]];
        pulseRing(waterline,.44+age*8,(x,z)=>[x,0,z],10,(a,b)=>
          ribbon.segment(a,b,.10,.10,"#a9d7e4",ripple,eye,1.4));
      }else if(!body){
        const dust=add(start,[Math.cos(seed)*age*3,.55+age*3,Math.sin(seed)*age*3]);
        smoke.emit(dust,1.35+age*4.7,kind==="structure"?"#9c9495":"#aa9580",
          smooth(0,.075,age)*(1-smooth(.13,.61,age))*.51,1);
      }
    }
  }
  function vehicleEffects(sim,eye,t){
    let active=0;
    for(const {car,pose,t:hitAt} of sim.traffic.wrecks.values()){
      const age=t-hitAt,p=pose.p;
      if(age>18||Math.hypot(p[0]-eye[0],p[2]-eye[2])>1150)continue;
      const size=car.truck?1.26:1,seed=car.id*.719,blast=1-smooth(.06,.63,age);
      if(blast>0){
        light.emit(add(p,[0,1.1+age*5,0]),(2.4+age*7)*size,"#fff1c9",blast,5.8);
        for(let i=0;i<6;i++){
          const a=seed+i*2.39996,r=(.65+age*8)*size;
          light.emit(add(p,[Math.cos(a)*r,1.15+age*(6+i*.5),Math.sin(a)*r]),
            (1.9+age*5)*size,i%3?"#ff8f3d":"#ff502a",blast*.83,3.9);
        }
        pulseRing(add(p,[0,.15,0]),(.9+age*19)*size,(x,z)=>[x,pose.slope*(car.crosswise?x:z),z],14,
          (a,b)=>ribbon.segment(a,b,.19,.11,"#ffc286",blast*.62,eye,2.35));
      }
      if(active++>=10)continue;
      const fire=1-smooth(3.8,8.5,age);
      for(let i=0;i<3&&fire>.01;i++){
        const phase=(age*(1.8+i*.22)+seed+i*.35)%1;
        light.emit(add(p,[(i-1)*.63+phase*.32,.55+phase*(2+i*.37),Math.sin(i+seed)*.75]),
          (1.15+phase*.75)*size,i===1?"#ff9b3d":"#ff4f22",fire*(1-phase)*.88,3.5);
      }
      for(let i=0;i<7;i++){
        const phase=(age*.92+i/7+seed)%1;
        const opacity=smooth(.02,.26,age)*(1-smooth(7,18,age))*(1-phase)*.58;
        const drift=phase*phase;
        smoke.emit(add(p,[Math.sin(i+seed)*1.25+drift*8,1.2+phase*12,Math.cos(i+seed)*1.15+drift*4]),
          (1.85+phase*4.2)*size,i%2?"#4b424c":"#53474b",opacity);
      }
    }
  }
  function boulevardFire(sweep,eye,time){
    if(!sweep)return;
    for(const {p,t} of sweep.trace){
      const age=time-t,flash=1-smooth(.025,.24,age);
      if(age>8||Math.hypot(p[0]-eye[0],p[2]-eye[2])>1780)continue;
      if(flash>0)light.emit(p,8.2+18*age,"#fff0c9",flash,4.2);
      const fire=1-smooth(.34,4.3,age);
      if(fire>.01)for(let i=0;i<3;i++){
        const lift=(time*2.13+i*.36+t*.61)%1;
        const at=[p[0]+Math.sin(t*27+i*2.37)*9+lift*4,p[1]+lift*(12+i*3),p[2]+Math.cos(i+t*43)*7];
        light.emit(at,6+lift*5,i%2?"#ff944c":"#ff5a37",fire*(1-lift)*.75,3.8);
      }
      const smokeLife=smooth(.05,.73,age)*(1-smooth(3,8,age));
      smoke.emit([p[0]+age*6,p[1]+7+age*8,p[2]-age*3],13+age*5,"#5f505e",smokeLife*.61,1.12);
    }
    for(const {p,t,side} of sweep.dust){
      const age=time-t;
      if(age>6)continue;
      const strength=smooth(0,.14,age)*(1-smooth(1.6,6,age)),reach=30+age*59;
      for(let i=0;i<16;i++){
        const sweepAngle=(i/15-.5)*2.38,turbulence=Math.sin(i*13.1+t*3);
        const x=p[0]+Math.cos(sweepAngle)*side*(reach+turbulence*13);
        const z=p[2]+Math.sin(sweepAngle)*(reach*.89)+turbulence*8;
        const height=p[1]+6+age*(3+i%4)*2.5;
        smoke.emit([x,height,z],19+age*9+turbulence*3,i%3?"#7f696a":"#a48a81",strength*.52,1.2);
      }
    }
  }
  function impacts(sim,eye,t){
    soot.clear();rings.clear();
    let count=0;
    for(const {p,t:at,size,seed} of sim.atomicBursts){
      const age=t-at,hot=1-smooth(.07,.61,age);
      if(Math.hypot(...sub(eye,p))>4900)continue;
      const core=add(p,[0,size*age*.45,0]);
      if(hot>0){
        light.emit(core,size*(.54+age*2.1),"#fff4c8",hot,7.8);
        for(let i=0;i<7;i++){
          const angle=seed+i*2.39996,radius=size*(.13+age*.83);
          const lobe=add(core,[Math.cos(angle)*radius,(i%4-.65)*size*.18+age*23,Math.sin(angle)*radius]);
          light.emit(lobe,size*(.35+age*1.16),i%3?"#ff933f":"#ff4922",hot*.86,5.25);
        }
      }
      if(age<.40){
        const normal=unit(sub(eye,core)),across=unit(cross([0,1,.01],normal)),up=cross(normal,across);
        pulseRing(core,size*(.44+age*3.4),(a,b)=>add(mul(across,a),mul(up,b)),17,(a,b)=>{
          ribbon.segment(a,b,.83,.71,"#ffba73",(1-smooth(.09,.40,age))*.58,eye,2.6);
        });
      }
      for(let i=0;i<5;i++){
        const angle=seed+i*2.4,r=size*(.16+age*.53);
        smoke.emit(add(core,[Math.cos(angle)*r,age*(18+7*i),Math.sin(angle)*r]),
          size*(.47+age*.64),i%2?"#65505a":"#7e554b",smooth(.078,.31,age)*(1-smooth(.52,1.55,age))*.49);
      }
    }
    for(const [id,at] of sim.raidSites){
      const site=TOKYO_RAID_SITES[id],age=t-at,z=TOKYO.z+site.z;
      if(age>=110||Math.hypot(eye[0]-site.x,eye[2]-z)>3910)continue;
      const x=site.x,y=TOKYO.grade+site.ruin*.62;
      const fire=1-smooth(45,78,age),column=1-smooth(75,110,age);
      for(let j=0;j<26;j++){
        const period=12.4,step=(age+j*period/26)%period;
        const k=step/period,a=j*2.39996+k*3;
        const rise=20*step+10*k*k,drift=8+25*k;
        const p=[x+Math.cos(a)*drift+k*k*69,y+rise,z+Math.sin(a)*drift+k*30];
        smoke.emit(p,11+k*67,k<.21&&j%3===0?"#74504b":j%3===0?"#534e59":"#3c3946",
          (.56-.31*k)*(1-smooth(.66,1,k))*column);
      }
      for(let j=0;j<12;j++){
        const f=(age*(1.39+j%4*.26)+j*.313)%1,a=j*2.39996;
        const warmth=.65+.35*Math.sin(j*1.72+t*22),radius=14+j%3*4;
        const p=[x+Math.cos(a)*radius+f*7,y+f*(14+j%5*5),z+Math.sin(a)*radius];
        light.emit(p,(4.5+(j%3)*1.7)*(1-f*.52),j%3===0?"#ffc483":"#ff6428",
          fire*warmth*(1-f)*.81,4.8);
      }
      for(let j=0;j<9;j++){
        const f=(age*.83+j*.111)%1,a=j*2.39996;
        light.emit([x+Math.cos(a)*(11+f*23),y+f*74,z+Math.sin(a)*(11+f*23)],
          1.05,"#ffa460",fire*Math.sin(f*3.14159)*.85,3.4);
      }
    }
    sim.scars.forEach((s,i)=>{
      if(sim.ground(s.p[0],s.p[2])<.15)return;
      soot.lay(i,s.p,s.r,"#21151a",(1-smooth(46,65,t-s.t))*.83,sim.ground,false);
      if(t-s.t<22)for(let j=0;j<13;j++){
        const a=j*2.336+t*.1,r=s.r*(.19+j%4*.14),x=s.p[0]+Math.cos(a)*r,z=s.p[2]+Math.sin(a)*r;
        light.emit([x,Math.max(0,sim.ground(x,z))+.9,z],.92,"#ff793c",Math.max(0,Math.sin(t*7+j*4.5))*.7,2.28);
      }
    });
    for(const s of sim.blasts){
      const age=t-s.t;
      const flash=1-smooth(.025,.22,age);
      light.emit(s.p,7+age*30,s.water?"#d9fbff":"#fff6d7",flash,5.4);
      if(s.building&&age<.45){
        const side=unit(cross(s.dir,Math.abs(s.dir[1])<.95?[0,1,0]:[1,0,0]));
        const up=cross(s.dir,side),center=sub(s.p,mul(s.dir,3+age*36));
        pulseRing(center,5+age*88,(x,y)=>add(mul(side,x),mul(up,y)),20,(p,q)=>{
          ribbon.segment(p,q,1,.75,"#ffb571",(1-smooth(.025,.45,age))*.78,eye,2.05);
        });
      }else if(!s.building&&age<2.8){
        rings.lay(count++,s.p,12+age*(s.water?56:79),s.water?"#dcf9e6":"#ffad6f",(1-age/2.8)*.85,sim.ground,s.water);
      }
      if(age<.86){
        if(s.water){
          const rise=Math.sin(age*Math.PI*.89)*71;
          for(let j=0;j<11;j++){
            const p=add(s.p,[Math.cos(j*8)*7,2+j*rise/10,Math.sin(j*9)*7]);
            smoke.emit(p,5.7+j*.32+age*5,"#eafffa",1-age*.94);
            light.emit(p,2.4+j*.23,"#c9f7ff",.43*(1-age),1.48);
          }
        }else for(let j=0;j<(s.building?9:13);j++){
          const a=j*2.39996,r=(7+age*43)*(j%4/4+.29);
          const outward=s.building?sub(s.p,mul(s.dir,j%4*(4+age*8))):s.p;
          light.emit(add(outward,[Math.cos(a)*r,(4+j%5*3)*(1+age*.62),Math.sin(a)*r]),
            7+age*14,j%3===1?"#ff582c":"#ffb35a",1-smooth(.12,.86,age),s.building?3.5:4.5);
        }
      }
      if(!s.water)for(let j=0;j<13;j++){
        const d=age-j*.052;
        if(d<0||d>11)continue;
        const k=Math.sqrt(d);
        const p=add(s.p,[Math.sin(j*8)*(9+k*12)+d*5,10+j*3.2+k*36,Math.cos(j*9)*(7+k*8)-d*.97]);
        smoke.emit(p,9+k*17,["#694953","#78545a","#544350","#9f756c"][j%4],smooth(.02,.78,d)*(1-d/11)*.69);
      }
      for(const b of s.bits){
        if(age>b.life)continue;
        const drift=s.building?sub(s.p,mul(s.dir,age*25)):s.p;
        const p=add(drift,[b.vx*age,4+b.vy*age-age*age*37,b.vz*age]);
        if(p[1]<s.p[1])continue;
        const tint=s.water?"#eefaf0":age<.49?"#ffdb97":"#eb7846",fade=1-age/b.life;
        light.emit(p,b.size*1.5,tint,fade,2.4);
        if(age<.52&&!s.water)ribbon.segment(p,sub(p,[b.vx*.039,(b.vy-74*age)*.039,b.vz*.039]),
          .38,.07,tint,fade*.85,eye,3.1,0);
      }
    }
    for(const h of sim.heatRings){
      const age=t-h.t,fade=1-smooth(.04,h.big?1.4:.42,age);
      if(fade>.014){
        light.emit(h.p,h.r*(.40+age*.70),h.hot?"#ff8542":"#84eeff",fade,h.big?6:3.1);
        light.emit(h.p,h.r*(.19+age*.38),h.hot?"#fff1ad":"#f1ffff",fade,5.4);
        if(h.beamDirection){
          const side=unit(cross(h.beamDirection,[0,1,.01])),up=cross(side,h.beamDirection);
          const center=sub(h.p,mul(h.beamDirection,3));
          pulseRing(center,7+age*57,(x,y)=>add(mul(side,x),mul(up,y)),24,(p,q)=>{
            ribbon.segment(p,q,1.15,.85,"#ffbb70",fade*.66,eye,2.48);
          });
        }
      }
      if(h.big&&age<3.9){
        smoke.emit(add(h.p,[age*8,age*24,-age*4]),15+age*19,"#73515c",smooth(.11,.95,age)*(1-age/4)*.62);
        if(age<1.9)rings.lay(count++,h.p,16+age*81,"#ff9d68",(1-age/1.9)*.37,sim.ground,sim.ground(h.p[0],h.p[2])<0);
      }
    }
    for(const b of sim.battleBits){
      const age=t-b.t,p=add(add(b.p,mul(b.v,age)),[0,-age*age*38,0]);
      const fade=1-smooth(b.life*.45,b.life,age),wet=["#f7f1da","#d5e6d9","#fff2d8"].includes(b.color);
      light.emit(p,wet?1.57:1.37,b.color,fade*.78,wet?1.52:2.75);
      ribbon.segment(p,sub(p,mul(b.v,.033)),wet?.32:.25,.05,b.color,fade*.68,eye,wet?1.5:3.3,0);
    }
    for(const p of sim.footDust){
      const age=t-p.t;
      smoke.emit(add(p.p,mul(p.v,age)),6.5+age*23,p.seed%2?"#c09b83":"#9f7770",(1-age/p.life)*.66);
    }
    for(const p of sim.smokeBits){
      const age=t-p.t;
      const tint=p.wreck?"#635463":p.seed<.42?"#b4b3be":"#d5d4da";
      smoke.emit(add(p.p,[age*(p.seed-.41)*2.1,age*2.7,age*.93]),p.wreck?3.9+age*7.3:2.85+age*3.8,
        tint,(1-age/4)*(p.wreck?.74:.41));
    }
    for(const shot of sim.missiles.slice(-28)){
      const lit=t-shot.ignition;
      if(lit<0){
        const age=t-shot.born,releasePuff=1-smooth(.025,.10,age);
        if(releasePuff>0)smoke.emit(shot.p,.65+age*10,"#c3c7cf",releasePuff*.5);
        continue;
      }
      const forward=shot.axis.forward,nozzle=add(shot.p,mul(forward,missileNozzle));
      const flare=1-smooth(.015,.12,lit);
      const length=7.8+flare*4+Math.sin(t*113+shot.born*73)*1.1;
      const wake=sub(nozzle,mul(forward,length));
      ribbon.segment(nozzle,wake,.34+flare*.17,.065,"#fb803b",.93,eye,3.75,0);
      ribbon.segment(nozzle,sub(nozzle,mul(forward,length*.46)),.16,.025,"#fff0d3",.91,eye,4.3,.10);
      if(flare>0)light.emit(nozzle,.78+flare*.40,"#ffc696",flare*.58,3.05);
      if(lit<.20)smoke.emit(shot.release,1.15+lit*9,"#d4c7bf",(1-lit/.20)*.44);
    }
  }
  function giantEffects(sim,eye,t,timer,eyes,crystal){
    const g=sim.giant;
    shield.visible=false;
    halo.hide();
    if(g.phase==="flight")return;
    const p=g.p,b=axes(g.yaw,0);
    if(sim.awakeningRevealed){
      const age=sim.awakeningAge,{aura}=transformationCue(age),view=sim.view;
      const center=add(p,local([0,77,-9],b)),back=add(center,mul(view.forward,32));
      halo.show(back,215+age*115,age,aura*.82);
      for(let i=0;i<18;i++){
        const angle=i*2.39996,r=(13+i%6*4)*(1+age*.69);
        light.emit(add(center,[Math.cos(angle)*r,age*53+i%7*11-42,Math.sin(angle)*r]),
          1.4+i%3*.48,i%3?"#f4fcff":"#ade4ff",aura*.72,3.1);
      }
    }
    if(g.phase==="giant"){
      const ageBeam=t-g.beamStart;
      const charging=smooth(0,.33,ageBeam)*(1-smooth(BEAM_WIND-.06,BEAM_WIND+.12,ageBeam));
      if(sim.tokyoActive){
        for(const glow of eyes){
          light.emit(glow,2.65,"#fff8d8",.93,4.1);
          light.emit(glow,5.2,"#ffe4a7",.38,2.45);
        }
        if(crystal){
          light.emit(crystal,2.4,"#bcfaff",.88,4.45);
          light.emit(crystal,4.1,"#6293ff",.37,2.7);
        }
      }
      if(timer&&(sim.tokyoActive||charging>.01||g.hp<sim.GIANT_HP*.30||sim.giantTimeCritical)){
        const red=g.hp<sim.GIANT_HP*.30||sim.giantTimeCritical;
        const blink=red||charging>.01?.20+.80*Math.pow(.5+.5*Math.cos(t*(red?22:38)),2):.61;
        light.emit(timer,3.2+blink*4,red?"#ff3727":"#7eeeff",blink,4.7);
        light.emit(timer,2.5,red?"#ffbb91":"#ffffff",blink,6.2);
      }
      if(t<g.guardUntil){
        const center=add(p,local([0,67,42],b)),energy=smooth(0,.095,t-g.guardAt)*(1-smooth(-.12,0,t-g.guardUntil));
        shield.visible=true;shield.position.set(center[0],center[1],-center[2]);shield.rotation.y=-g.yaw;
        shield.scale.setScalar(.77+.23*energy);
        shieldMaterial.uniforms.clock.value=t;
        shieldMaterial.uniforms.power.value=energy*(.78+.41*(1-smooth(0,.24,t-g.guardHit)));
      }
      if(g.clash){
        light.emit(g.clash,33+Math.sin(t*54)*5+g.pressure*14,"#d3aaff",.93,5.6);
        light.emit(g.clash,13,"#ffffff",1,7.4);
        for(let i=0;i<12;i++){
          const a=i*2.39+t*12,w=17+i*2.3;
          const q=add(g.clash,[Math.cos(a)*w,Math.sin(a)*w,Math.sin(a*.77)*w*.43]);
          ribbon.segment(g.clash,q,1.10,.07,i%2?"#8df6ff":"#ffad93",.72,eye,3.3,.05);
        }
      }
    }
  }
  function warning(sim,eye,t){
    const a=sim.titan.attack;if(!a)return;
    if(a.spec.kind==="dorsal"||a.spec.kind==="rush")return;
    const phase=sim.phaseOf(a),cue=titanCue(a.spec.kind,phase,a.ground);
    if(a.spec.kind==="breath"&&phase<0){
      const at=sim.titan.rig.mouth,charge=smooth(0,a.spec.wind,t-a.start);
      if(a.spec.frost){
        light.emit(at,8+charge*21,"#138fff",charge*.72,3.5);
        light.emit(at,3+charge*9,"#c4ffff",charge,5.2);
      }else light.emit(at,5+charge*6,"#ff697e",.43+charge*.51,2.8);
    }else if(a.spec.kind==="tail"&&(!a.ground||phase<0)){
      const k=clamp(phase/a.spec.strike,0,1);
      const committed=cue==="sweep";
      for(let i=0;i<32;i++){
        const s=i/32;
        if(phase<0&&!committed&&i%3===2||phase>=0&&(s>k+.04||s<k-.38))continue;
        const p=sim.sweepPoint(a,s),q=sim.sweepPoint(a,(i+.79)/32);
        const onGround=a=>[a[0],Math.max(.7,sim.ground(a[0],a[2])+1.3),a[2]];
        ribbon.segment(onGround(p),onGround(q),committed?2:phase<0?1.35:2.7,1.32,committed?"#fff0bf":"#ff9d75",.70,eye,2.2);
        ribbon.segment(p,q,phase<0?.71:3.55,phase<0?.63:2.3,"#ffd2a3",phase<0?.48:.75,eye,2.16);
      }
    }
  }
  function update(sim,view,jetVisible,pixels,muzzle,timer,eyes=[],crystal=null,specialRig=null){
    const eye=view.eye,t=sim.time;
    const presentation=sim.giantPresentation;
    const blastVisibility=presentation?.kind==="victory"?1-smooth(.12,.96,presentation.weight):1;
    detonation(sim.titan.detonation,t-sim.titan.dead,blastVisibility);
    combatBeams(sim,eye,t,muzzle);dorsalEffects(sim,eye,t);flightEffects(sim,view,t,jetVisible,pixels);gunEffects(sim,eye,t,jetVisible);vehicleEffects(sim,eye,t);boulevardFire(sim.streetSweep,eye,t);impacts(sim,eye,t);warning(sim,eye,t);
    groundWaves(sim,eye,t);giantEffects(sim,eye,t,timer,eyes,crystal);
    zeperionEffects(sim,view,t,specialRig);
    const {woundPoint,flash}=sim.titan;
    if(woundPoint&&sim.titanVisible&&t<flash){
      const strength=clamp((flash-t)*9,0,1);
      light.emit(woundPoint,6+strength*5,"#ffd1a0",strength*.72,2.35);
    }
    light.commit(pixels);smoke.commit(pixels);ribbon.commit();
  }
  return {update};
}
