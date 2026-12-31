import {importedKaijuController} from "./kaiju-model.js";
import {riggedKaijuController} from "./kaiju-rigged.js";
import * as THREE from "three";
import {RoomEnvironment} from "three/addons/environments/RoomEnvironment.js";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {buildLibrary,configureAsset,fighterParts,kaijuParts,missileParts,normalizePart,transformPart,vector} from "./models.js";
import {createLandscape,sunlight} from "./landscape.js";
import {loadHarbor,harborReflection} from "./harbor.js";
import {createUprootEffects} from "./uproot-effects.js";
import {createAbyssEffects} from "./abyss-effects.js";
import {createEffects} from "./effects.js";
import {createAirbase,createLandingGear} from "./airbase.js";
import {createLightGiant} from "./light-giant-model.js";
import {buildImportedGiant} from "./imported-giant.js";
import {createTigaAnimation} from "./tiga-animation.js";
import {createTokyoCity} from "./tokyo-city.js";
import {addActorRim} from "./tokyo-night-look.js";
import {TCP_AIRBASE,TOKYO} from "./tokyo-layout.js";
import {add,local,clamp,smooth} from "./math.js";
import {assetUrl} from "./asset-url.js";

const quadVertex=`varying vec2 vUv;
void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`;
const renderProfiles=[
  {scale:1,samples:4,shadow:2048,shadowStep:3,bloom:.29,streetDetail:true},
  {scale:1,samples:2,shadow:1536,shadowStep:4,bloom:.25,streetDetail:true},
  {scale:.94,samples:0,shadow:1024,shadowStep:5,bloom:.21,streetDetail:false},
  {scale:.88,samples:0,shadow:1024,shadowStep:6,bloom:.18,streetDetail:false},
  {scale:.80,samples:0,shadow:1024,shadowStep:6,bloom:.16,streetDetail:false,nativePixels:520_000,fastAA:true}
];
function postProcessing(renderer){
  const hdr=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:true,samples:0});
  const bright=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:false});
  const blur=bright.clone(), geometry=new THREE.PlaneGeometry(2,2);
  const postScene=new THREE.Scene(), postCam=new THREE.Camera();
  const radiance=`
    vec3 cleanRadiance(vec3 rgb){
      return vec3(rgb.r>=0.?min(rgb.r,96.):0.,rgb.g>=0.?min(rgb.g,96.):0.,rgb.b>=0.?min(rgb.b,96.):0.);
    }
    vec3 sceneColor(vec2 uv){return cleanRadiance(texture2D(image,uv).rgb);}
  `;
  const threshold=new THREE.ShaderMaterial({vertexShader:quadVertex,toneMapped:false,
    uniforms:{image:{value:hdr.texture},px:{value:new THREE.Vector2()}},depthTest:false,depthWrite:false,fragmentShader:`
      uniform sampler2D image;uniform vec2 px;varying vec2 vUv;
      ${radiance}
      void main(){
        vec3 c=(sceneColor(vUv+px)+sceneColor(vUv-px)+
          sceneColor(vUv+vec2(px.x,-px.y))+sceneColor(vUv+vec2(-px.x,px.y)))*.25;
        float a=max(max(c.r,c.g),c.b);
        gl_FragColor=vec4(c*smoothstep(1.28,2.32,a),1.);
      }`});
  const blurMat=new THREE.ShaderMaterial({vertexShader:quadVertex,toneMapped:false,depthTest:false,depthWrite:false,
    uniforms:{image:{value:bright.texture},direction:{value:new THREE.Vector2()}},fragmentShader:`
      uniform sampler2D image;uniform vec2 direction;varying vec2 vUv;
      void main(){vec3 color=texture2D(image,vUv).rgb*.228;
      color+=(texture2D(image,vUv+direction*1.38).rgb+texture2D(image,vUv-direction*1.38).rgb)*.316;
      color+=(texture2D(image,vUv+direction*3.23).rgb+texture2D(image,vUv-direction*3.23).rgb)*.070;
      gl_FragColor=vec4(color,1.);}`});
  const output=new THREE.ShaderMaterial({vertexShader:quadVertex,depthTest:false,depthWrite:false,
    uniforms:{image:{value:hdr.texture},lights:{value:bright.texture},pixel:{value:new THREE.Vector2()},subpixel:{value:.76},
      heatZones:{value:Array.from({length:4},()=>new THREE.Vector4())},heatClock:{value:0},heatOn:{value:false},
      roarWave:{value:new THREE.Vector3(0,0,-1)},fastAA:{value:false}},fragmentShader:`
      uniform sampler2D image;uniform sampler2D lights;
      uniform vec2 pixel;uniform float subpixel;varying vec2 vUv;
      uniform vec4 heatZones[4];uniform float heatClock;uniform bool heatOn;
      uniform vec3 roarWave;
      uniform bool fastAA;
      ${radiance}
      float luma(vec3 rgb){
        // Compress HDR for edge detection. The floor for saturated colors keeps blue and pink neon in the filter.
        float y=max(dot(rgb,vec3(.245,.625,.13)),max(max(rgb.r,rgb.g),rgb.b)*.28);
        return sqrt(max(0.,y)/(0.47+max(0.,y)));
      }
      float at(vec2 uv){return luma(sceneColor(uv));}
      vec3 filtered(vec2 uv){
        vec3 center=sceneColor(uv);
        float m=luma(center);
        vec2 x=vec2(pixel.x,0.),y=vec2(0.,pixel.y);
        float w=at(uv-x),e=at(uv+x),n=at(uv+y),s=at(uv-y);
        float hi=max(m,max(max(n,s),max(w,e))),lo=min(m,min(min(n,s),min(w,e)));
        float range=hi-lo;
        if(range<max(.030,.114*hi))return center;
        // Under sustained GPU load, use the local gradient instead of
        // searching both directions for the endpoints of every edge.
        if(fastAA){
          vec2 gradient=vec2(e-w,n-s);
          float contrast=abs((n+s+w+e)*.25-m)/range;
          float weight=smoothstep(.09,.72,contrast);
          vec2 offset=gradient*pixel/max(.001,max(abs(gradient.x),abs(gradient.y)));
          return sceneColor(uv+offset*sign(n+s+w+e-4.*m)*(.42*weight));
        }
        float nw=at(uv-x+y),ne=at(uv+x+y),sw=at(uv-x-y),se=at(uv+x-y);
        float horizontal=abs(nw+sw-2.*w)+2.*abs(n+s-2.*m)+abs(ne+se-2.*e);
        float vertical=abs(nw+ne-2.*n)+2.*abs(w+e-2.*m)+abs(sw+se-2.*s);
        bool alongX=horizontal>=vertical;
        float plus=alongX?n:e,minus=alongX?s:w;
        bool positive=abs(plus-m)>=abs(minus-m);
        float side=positive?plus:minus,mid=(side+m)*.5;
        vec2 tangent=alongX?x:y,normal=(alongX?y:x)*(positive?1.:-1.);
        float limit=max(.007,abs(side-m)*.25);
        vec2 start=uv+normal*.5;
        float before=1.,after=1.,dark=0.,light=0.;
        bool foundBefore=false,foundAfter=false;
        for(int i=0;i<5;i++){
          float stepSize=i==0?1.:i==1?1.5:i==2?2.:i==3?3.:4.;
          if(!foundBefore){
            dark=at(start-before*tangent)-mid;
            foundBefore=abs(dark)>=limit;
            if(!foundBefore)before+=stepSize;
          }
          if(!foundAfter){
            light=at(start+after*tangent)-mid;
            foundAfter=abs(light)>=limit;
            if(!foundAfter)after+=stepSize;
          }
          if(foundBefore&&foundAfter)break;
        }
        bool left=before<after;
        float endpoint=left?dark:light;
        float edge=0.;
        if((left?foundBefore:foundAfter)&&((endpoint<0.)!=(m<mid)))edge=.5-min(before,after)/(before+after);
        float average=((n+s+w+e)*2.+nw+ne+sw+se)/12.;
        float tiny=smoothstep(0.,1.,abs(average-m)/max(range,.001));
        float offset=min(.56,max(edge,tiny*tiny*subpixel));
        return offset>.009?sceneColor(uv+normal*offset):center;
      }
      // A compressed leading edge and a softer wake refract the scene in opposite directions.
      vec2 pressure(float radius,float age){
        float power=smoothstep(0.,.10,age)*(1.-smoothstep(.31,.87,age));
        float d=radius-(.075+1.42*age);
        float crest=exp(-abs(d)*28.);
        float wake=exp(-abs(d+.065)*21.);
        return power*vec2(wake-crest,.82*exp(-abs(d)*128.)+.32*crest+.19*wake);
      }
      void main(){
        vec3 glare=cleanRadiance(texture2D(lights,vUv).rgb);
        vec2 sampleUV=vUv;
        if(heatOn){
          float heat=0.;
          for(int i=0;i<4;i++){
            vec4 zone=heatZones[i];
            vec2 d=(vUv-zone.xy)*vec2(pixel.y/pixel.x,1.)/max(.001,zone.z);
            heat=max(heat,zone.w*(1.-smoothstep(.13,1.,dot(d,d))));
          }
          heat*=.18+.82*smoothstep(.04,.72,glare.r-max(glare.g,glare.b));
          if(heat>.008){
            float wave=sin(137.*vUv.y-heatClock*5.+sin(vUv.x*98.+heatClock*2.1));
            sampleUV+=pixel*heat*vec2(wave+sin(317.*vUv.y-heatClock*6.4)*.58,.68*cos(vUv.x*123.+wave));
          }
        }
        float mist=0.;
        if(roarWave.z>=0.){
          vec2 offset=vUv-roarWave.xy;
          vec2 radial=offset*vec2(pixel.y/pixel.x,1.);
          float r=max(.001,length(radial));
          float a=atan(radial.y,radial.x);
          float grain=sin(13.*a+roarWave.z*6.)*.6+sin(29.*a-roarWave.z*9.)*.4;
          float radius=r*(1.+.013*grain);
          vec2 shock=pressure(radius,roarWave.z)+.55*pressure(radius,roarWave.z-.46);
          shock*=smoothstep(.095,.21,r);
          sampleUV+=offset/r*shock.x*.023;
          mist=shock.y*(.85+.3*grain);
        }
        vec3 color=filtered(sampleUV)+glare*.22+mist*vec3(.18,.48,.68);
        float falloff=smoothstep(.27,.81,length((vUv-.5)*vec2(1.,.79)));
        color*=vec3(1.014,1.,.979)*(1.-falloff*.095);
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
  const quad=new THREE.Mesh(geometry,output);quad.frustumCulled=false;postScene.add(quad);
  function pass(material,target){quad.material=material;renderer.setRenderTarget(target);renderer.render(postScene,postCam);}
  const gl=renderer.getContext();
  const sampleCounts=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES)??[];
  function size(width,height,profile){
    const samples=sampleCounts.find(count=>count<=profile.samples)??0;
    if(hdr.samples!==samples&&hdr.width===width&&hdr.height===height)hdr.dispose();
    hdr.samples=samples;
    hdr.setSize(width,height);
    const tx=Math.max(1,Math.round(width*profile.bloom)),ty=Math.max(1,Math.round(height*profile.bloom));
    bright.setSize(tx,ty);blur.setSize(tx,ty);
    threshold.uniforms.px.value.set(.74/width,.74/height);
    output.uniforms.pixel.value.set(1/width,1/height);
    output.uniforms.subpixel.value=samples>0?.43:.76;
    output.uniforms.fastAA.value=Boolean(profile.fastAA);
  }
  function draw(scene,camera,heatSources,time,roarAge,mouth){
    const uniforms=output.uniforms;
    const wave=uniforms.roarWave.value;
    wave.z=-1;
    if(roarAge!=null&&mouth){
      vector(mouth,wave).project(camera);
      if(Math.abs(wave.z)<=1)wave.set(wave.x*.5+.5,wave.y*.5+.5,roarAge);
      else wave.z=-1;
    }
    uniforms.heatOn.value=!!heatSources?.some(zone=>zone.w>0);
    if(uniforms.heatOn.value){
      uniforms.heatZones.value=heatSources;
      uniforms.heatClock.value=time;
    }
    renderer.setRenderTarget(hdr);renderer.render(scene,camera);
    pass(threshold,bright);
    blurMat.uniforms.image.value=bright.texture;blurMat.uniforms.direction.value.set(1.10/bright.width,0);
    pass(blurMat,blur);
    blurMat.uniforms.image.value=blur.texture;blurMat.uniforms.direction.value.set(0,1.10/bright.height);
    pass(blurMat,bright);
    pass(output,null);
  }
  async function prepare(objects,camera,scene){
    // A real draw also initializes shadow programs, vertex buffers and
    // textures that compileAsync alone leaves until the first visible frame.
    const previous=renderer.getRenderTarget();
    const preview=new THREE.WebGLRenderTarget(8,8,{type:THREE.HalfFloatType});
    renderer.setRenderTarget(preview);
    try{
      await renderer.compileAsync(objects,camera,scene);
      renderer.render(scene,camera);
    }finally{
      renderer.setRenderTarget(previous);
      preview.dispose();
    }
  }
  return {size,draw,prepare,get samples(){return hdr.samples;}};
}
async function asset(path,procedural,test){
  const forceFallback=new URLSearchParams(location.search).get("models")==="procedural";
  if(!forceFallback){
    try{
      const scene=(await new GLTFLoader().loadAsync(assetUrl(path))).scene;
      if(test(scene))return {root:configureAsset(scene),source:"glb"};
    }catch{
      // The procedural version uses the same pivots and dimensions.
    }
  }
  return {root:procedural(),source:"procedural"};
}
async function loadKaiju(scene){
  const mode=new URLSearchParams(location.search).get("models");
  if(mode!=="procedural"&&mode!=="default"&&mode!=="legacy"){
    try{
      const gltf=await new GLTFLoader().loadAsync(assetUrl("godzilla_rigged_animated.glb"));
      return {controller:riggedKaijuController(scene,gltf),source:"rigged-glb"};
    }catch(error){
      console.warn("巨兽骨骼模型未能加载，正在使用旧版模型",error);
    }
  }
  if(mode!=="procedural"&&mode!=="default"){
    try{
      const gltf=await new GLTFLoader().loadAsync(assetUrl("kaiju-custom.glb"));
      return {controller:importedKaijuController(scene,gltf.scene),source:"custom-glb"};
    }catch{
      // Both original asset paths remain available if the replacement cannot load.
    }
  }
  const result=await asset("kaiju.glb",()=>buildLibrary("KaijuLibrary",kaijuParts()),
    root=>["body","fin","head","tail4","claws"].every(k=>root.getObjectByName(k)));
  return {controller:bodyControllers(scene,result.root),source:result.source};
}
async function loadGiant(){
  if(new URLSearchParams(location.search).get("models")==="procedural")return null;
  const loader=new GLTFLoader();
  for(const model of ["giant-dj","tiga"]){
    try{
      const [gltf,steps]=await Promise.all([
        loader.loadAsync(assetUrl(`${model}.glb`)),
        fetch(assetUrl(`${model}-steps.json`)).then(response=>{
          if(!response.ok)throw new Error("巨人步法数据加载失败");
          return response.json();
        })
      ]);
      return createTigaAnimation(gltf,steps,model==="giant-dj");
    }catch(error){
      console.warn(`巨人模型 ${model} 加载失败，正在切换备用角色`,error);
    }
  }
  try{
    const {scene}=await loader.loadAsync(assetUrl("giant-custom.glb"));
    return buildImportedGiant(scene);
  }catch(error){
    console.warn("自定义光之巨人加载失败，已启用程序化模型",error);
    return null;
  }
}
function bodyControllers(scene,source){
  const pool=[],white=new THREE.Color(0xfff6ec);
  const titan=new THREE.Group();
  titan.name="泰坦巨兽";
  scene.add(titan);
  function update(sim){
    titan.visible=sim.titanVisible;
    if(!titan.visible)return;
    const rig=sim.titan.rig, flash=clamp((sim.titan.flash-sim.time)*10,0,1);
    rig.list.forEach((pose,i)=>{
      if(!pool[i]){
        const group=normalizePart(source.getObjectByName(pose.part).clone(true));
        const surfaces=[];
        group.traverse(node=>{
          if(!node.isMesh)return;
          const original=Array.isArray(node.material)?node.material:[node.material];
          const copies=original.map(mat=>{
            const copy=mat.clone();
            if(copy.emissive)surfaces.push({mat:copy,emission:copy.emissive.clone(),power:copy.emissiveIntensity,energy:copy.userData.energy});
            return copy;
          });
          node.material=Array.isArray(node.material)?copies:copies[0];
          node.castShadow=true;node.receiveShadow=true;
        });
        const rim=addActorRim(surfaces.map(({mat})=>mat),.47);
        titan.add(group);pool[i]={group,surfaces,rim};
      }
      const {group,surfaces,rim}=pool[i];
      rim(sim.tokyoActive);
      transformPart(group,pose.p,pose.b,pose.size);
      group.position.y-=sim.titan.introDepth||0;
      for(const {mat,emission,power,energy} of surfaces){
        mat.emissive.copy(emission).lerp(white,flash*.12);
        const dorsal=pose.part==="fin"?(sim.tokyoActive?.55:0)+.7*pose.energy+smooth(.32,.95,pose.energy)*4.7:pose.energy*1.05;
        mat.emissiveIntensity=flash*.10+(energy?power+dorsal:power);
      }
    });
  }
  return {update};
}

export async function createRenderer(canvas,field,progress){
  // Geometry gets MSAA in the HDR pass. The canvas only receives the
  // already filtered full-screen quad.
  const renderer=new THREE.WebGLRenderer({canvas,antialias:false,alpha:false,powerPreference:"high-performance"});
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.025;
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  const camera=new THREE.PerspectiveCamera(58,1,.65,16800);
  const scene=new THREE.Scene();
  scene.fog=new THREE.FogExp2(0xaebfc0,.00033);
  scene.background=new THREE.Color(0xaebfc0);
  const env=new RoomEnvironment(),pmrem=new THREE.PMREMGenerator(renderer);
  scene.environment=pmrem.fromScene(env,.085).texture;scene.environmentIntensity=.42;
  env.dispose();pmrem.dispose();
  const skyLight=new THREE.HemisphereLight(0xd2e8ef,0x8b8980,1.04);
  const sun=new THREE.DirectionalLight(0xffebce,2.48);
  sun.position.copy(sunlight).multiplyScalar(5000);
  sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera,{left:-890,right:890,top:790,bottom:-790,near:2680,far:5870});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias=.9;
  sun.shadow.bias=-.00028;
  sun.shadow.radius=1.35;
  sun.shadow.intensity=.93;
  sun.shadow.autoUpdate=false;
  const fill=new THREE.DirectionalLight(0xc2d7e1,.34);
  fill.position.set(-420,640,530);
  scene.add(skyLight,sun,sun.target,fill);
  for(const light of [skyLight,sun,fill])light.layers.enable(3);
  const pipeline=postProcessing(renderer);
  // A null heightfield selects the Tokyo-only web release. Only the
  // development build prepares the unused coastal scene.
  const base=field?createAirbase(scene):null,tcp=createAirbase(scene,TCP_AIRBASE,true);
  const coast=field?Promise.all([
    loadHarbor(scene,renderer),
    new THREE.TextureLoader().loadAsync(assetUrl("bay-clouds.png"))
  ]):null;
  progress(91);
  const [jetAsset,titanAsset,giantAsset,coastAssets]=await Promise.all([
    asset("fighter.glb",()=>buildLibrary("Fighter",fighterParts()),p=>Boolean(p.getObjectByName("Airframe")&&p.getObjectByName("Canopy"))),
    loadKaiju(scene),loadGiant(),coast
  ]);
  const [harbor,bayClouds]=coastAssets??[];
  if(bayClouds)bayClouds.wrapS=THREE.RepeatWrapping;
  const world=field?createLandscape(scene,field,sun,bayClouds):null;
  const tokyo=createTokyoCity(scene,tcp.floodlight),moonlight=new THREE.Vector3(.34,.79,.46).normalize();
  const reflect=world?harborReflection(renderer,scene,world.waterUniforms):null;
  progress(97);
  const fighter=jetAsset.root;
  const fighterMaterials=new Map();
  fighter.traverse(node=>{
    if(!node.isMesh)return;
    node.castShadow=true;node.receiveShadow=true;
    for(const material of [].concat(node.material))fighterMaterials.set(material,[material.colorWrite,material.depthWrite]);
  });
  scene.add(fighter);
  const gear=createLandingGear(fighter);
  const pivots=Object.fromEntries(["Aileron_L","Aileron_R","Elevator_L","Elevator_R","Rudder_L","Rudder_R"].map(key=>[key,fighter.getObjectByName(key)]));
  const titan=titanAsset.controller;
  const hero=createLightGiant(scene,giantAsset);
  const anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const filteredTextures=new Set();
  scene.traverse(node=>{
    if(!node.isMesh)return;
    for(const material of [].concat(node.material)){
      for(const map of [material.map,material.normalMap,material.emissiveMap]){
        if(map?.isTexture&&!map.isDataTexture&&map.generateMipmaps&&map.minFilter===THREE.LinearMipmapLinearFilter&&
            !filteredTextures.has(map)){
          filteredTextures.add(map);
          const level=map===material.normalMap?Math.min(4,anisotropy):anisotropy;
          if(map.anisotropy<level){map.anisotropy=level;map.needsUpdate=true;}
        }
      }
    }
  });
  const missilePool=[], cap=20;
  const missile=buildLibrary("Weapon",missileParts());
  const effects=createEffects(scene);
  const abyssEffects=createAbyssEffects(scene);
  const updateUproot=createUprootEffects(scene,tokyo.towerSigns);
  const forward=new THREE.Vector3(),displaySize=new THREE.Vector2(),worldSize=new THREE.Vector2();
  let quality=0,qualityTime=0,renderScale=1,frameAverage=1/48,frame=0,fighterVisible=true;
  let night=null;
  function setDistrict(city){
    if(night===city)return;
    night=city;
    if(world)world.root.visible=harbor.root.visible=base.root.visible=!city;
    tokyo.root.visible=city;
    tcp.root.visible=city;
    scene.background.setHex(city?0x111522:0xaebfc0);
    scene.fog.color.setHex(city?0x292740:0xaebfc0);
    scene.fog.density=city?.00024:.00033;
    scene.environmentIntensity=city?.265:.42;
    skyLight.color.setHex(city?0xaeb9de:0xd2e8ef);skyLight.groundColor.setHex(city?0x5c4d6e:0x8b8980);
    skyLight.intensity=city?.87:1.04;
    sun.color.setHex(city?0xbccce3:0xffebce);sun.intensity=city?.98:2.48;
    fill.color.setHex(city?0xc992fd:0xc2d7e1);fill.intensity=city?.47:.34;
    if(city)fill.position.set(-460,370,-6500);
    else fill.position.set(-420,640,530);
    frame=0;
  }
  function sizePipeline(){
    const profile=renderProfiles[quality],area=Math.max(1,displaySize.x*displaySize.y);
    const budget=profile.nativePixels??1_350_000;
    renderScale=Math.max(profile.scale,Math.min(1,Math.sqrt(budget/area)));
    worldSize.set(Math.max(1,Math.round(displaySize.x*renderScale)),Math.max(1,Math.round(displaySize.y*renderScale)));
    pipeline.size(worldSize.x,worldSize.y,profile);
  }
  function updateQuality(elapsed){
    if(elapsed<.006||!Number.isFinite(elapsed))return;
    const sample=Math.min(.09,elapsed);
    frameAverage+=(sample-frameAverage)*.064;
    const next=renderProfiles[quality+1];
    const down=next&&frameAverage>(next.nativePixels?1/32:1/39);
    const up=frameAverage<.0175&&quality>0;
    qualityTime=down||up?qualityTime+sample:0;
    const downDelay=frameAverage>1/24 ? .65 : 1.65;
    if((down&&qualityTime>downDelay)||(up&&qualityTime>7)){
      quality+=down?1:-1;
      qualityTime=0;
      sizePipeline();
    }
  }
  function resize(w,h,dpr){
    renderer.setPixelRatio(dpr);
    renderer.setSize(w,h,false);
    renderer.getDrawingBufferSize(displaySize);
    sizePipeline();
    camera.aspect=w/h;camera.updateProjectionMatrix();
  }
  function positionShadow(sim){
    const profile=renderProfiles[quality];
    if(frame++%profile.shadowStep!==0)return;
    const shadowSize=profile.shadow;
    if(sun.shadow.mapSize.x!==shadowSize){
      sun.shadow.map?.dispose();
      sun.shadow.map=null;
      sun.shadow.mapSize.set(shadowSize,shadowSize);
    }
    const [x,y,z]=sim.giant.phase==="flight"?sim.flight.p:sim.giantDefeatFocus??sim.giant.p, target=sim.titan.base;
    const distance=Math.hypot(x-target[0],z-target[2]);
    const blend=(1-smooth(560,1600,distance))*.43;
    const px=x+(target[0]-x)*blend,pz=z+(target[2]-z)*blend;
    const py=Math.max(55,sim.ground(px,pz)+42,Math.min(570,y*.43));
    sun.target.position.set(Math.round(px/12)*12,Math.round(py/8)*8,-Math.round(pz/12)*12);
    sun.position.copy(sun.target.position).addScaledVector(night?moonlight:sunlight,4200);
    sun.shadow.needsUpdate=true;
  }
  function updateCamera(view){
    vector(view.eye,camera.position);vector(view.up,camera.up);
    vector(add(view.eye,view.forward),forward);camera.lookAt(forward);
    camera.fov=Math.atan(view.lens)*360/Math.PI;camera.updateProjectionMatrix();camera.updateMatrixWorld();
  }
  function render(sim,view,lookTime=sim.time){
    const shot=view?null:sim.dorsalCamera;
    const giantVisible=sim.giant.phase==="giant"||sim.giant.phase==="down"||sim.awakeningRevealed;
    const portrait=sim.giantPresentation?.weight>.45;
    const tracking=!view&&(portrait?"portrait":sim.titan.detonation?"victory":shot?.weight>.22?"dorsal":giantVisible);
    view??=shot?.view??sim.view;
    setDistrict(sim.tokyoActive);
    updateCamera(view);
    if(night){tcp.update(sim.time,view.eye,sim.cityDamage);}
    else if(world){
      world.update(sim,view.eye);
      harbor.update(sim.time,size.y);
      base.update(sim.time,view.eye);
    }
    const flight=sim.flight,axes=sim.jetAxes();
    const crash=sim.flightEmergency?.kind==="crash"?sim.flightEmergency:null;
    const air=!giantVisible;
    fighter.visible=air&&(!crash||crash.impactAt===null);
    const cockpit=sim.flying&&sim.mode===2&&sim.titan.dead<0&&(!sim.transition||sim.transition.t>.74)&&!(shot?.weight>.16);
    const exterior=fighter.visible&&(crash!==null||!cockpit);
    if(exterior!==fighterVisible){
      fighterVisible=exterior;
      for(const [material,[color,depth]] of fighterMaterials){
        material.colorWrite=exterior&&color;material.depthWrite=exterior&&depth;
      }
    }
    transformPart(fighter,flight.p,axes);
    gear.update(flight,exterior);
    for(const side of ["L","R"]){
      const sign=side==="L"?1:-1;
      if(pivots["Aileron_"+side])pivots["Aileron_"+side].rotation.x=sign*flight.turn*.25;
      if(pivots["Rudder_"+side])pivots["Rudder_"+side].rotation.y=flight.turn*.23;
      if(pivots["Elevator_"+side])pivots["Elevator_"+side].rotation.x=flight.pitch*.26;
    }
    titan.update(sim);
    abyssEffects.update(sim,exterior);
    updateUproot(sim);
    hero.update(sim);
    if(night)tokyo.update(sim,camera,renderProfiles[quality].streetDetail,hero.feet,tracking,lookTime);
    const mounted=air&&exterior&&!crash?sim.mounts.flatMap((p,i)=>sim.time>=sim.rackVisibleAt[i]?[{p:add(flight.p,local(p,axes)),axis:axes}]:[]):[];
    const weapons=mounted.concat(sim.missiles.slice(mounted.length-cap));
    for(let i=0;i<weapons.length;i++){
      if(!missilePool[i]){missilePool[i]=missile.clone(true);scene.add(missilePool[i]);}
      const p=weapons[i];missilePool[i].visible=true;
      transformPart(missilePool[i],p.p,p.axis);
    }
    for(let i=weapons.length;i<missilePool.length;i++)missilePool[i].visible=false;
    effects.update(sim,view,exterior,worldSize.y,hero.beamOrigin,hero.timerOrigin,hero.eyes,hero.crystal,hero.specialRig);
    positionShadow(sim);
    if(!night)reflect?.(camera,quality);
    pipeline.draw(scene,camera,night?tokyo.heatSources:null,lookTime,view.roarAge,sim.titan.rig?.mouth);
  }
  async function prepare(sim){
    if(!sim.tokyoActive)return;
    setDistrict(true);
    // Include hidden damage, smoke, occlusion and character meshes. The
    // target scene supplies the lights, so skip the second light traversal.
    const objects=new THREE.Group();
    objects.visible=false;
    objects.children=scene.children.filter(node=>node!==world?.root&&node!==harbor?.root&&node!==base?.root);
    const hidden=[];
    tokyo.root.traverse(node=>{
      if(!node.visible){
        hidden.push(node);
        node.visible=true;
      }
    });
    camera.position.set(0,120,-TOKYO.z+470);
    camera.lookAt(0,70,-TOKYO.z);
    sun.target.position.set(0,55,-TOKYO.z);
    sun.position.copy(sun.target.position).addScaledVector(moonlight,4200);
    sun.shadow.needsUpdate=true;
    try{
      await pipeline.prepare(objects,camera,scene);
    }finally{
      for(const node of hidden)node.visible=false;
    }
  }
  return {render,prepare,resize,updateQuality,renderer,camera,scene,harbor,tokyo,get samples(){return pipeline.samples;},
    get quality(){return renderScale;},get renderSize(){return worldSize.toArray();},
    assetSources:[jetAsset.source,titanAsset.source],titanRig:titanAsset.source==="rigged-glb"?titan:null,
    giantSource:giantAsset?.mixamo?"mixamo-glb":giantAsset?"custom-glb":"procedural",
    giantSteps:giantAsset?.steps??null,get giantAnimation(){return hero.animationName;}};
}
