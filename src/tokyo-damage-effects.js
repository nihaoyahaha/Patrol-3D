import * as THREE from "three";
import {TOKYO,TOKYO_STRUCTURE_COUNT,TOKYO_COLLAPSE_TIME,cityRandom,tokyoRuinScale,tokyoBuildingHits} from "./tokyo-layout.js";
import {smooth} from "./math.js";
import {fuelSeed,buildingHeat,burnRate} from "./tokyo-fire-cycle.js";
import {createStreetFireField,streetFireStep,streetHeatSize} from "./tokyo-street-fire.js";
import {facadeImpact,isCityBuilding} from "./tokyo-fracture.js";
import {collapseVertex,breachVaryings,breachFunctions,fractureWall} from "./tokyo-collapse-look.js";
import {createTokyoWreckage} from "./tokyo-wreckage.js";
import {createTokyoFractureFx} from "./tokyo-fracture-fx.js";
import {fireNoise,fireFieldGLSL,flameGLSL,smokeGLSL,createBurnMarks,createFireWeather} from "./tokyo-fire-look.js";

const grade=TOKYO.grade,buildings=TOKYO_STRUCTURE_COUNT;
const structureRise=b=>(b.kind==="link"?b.y-grade:0)+b.h;
const textureWidth=1024,textureHeight=Math.ceil(buildings/textureWidth);
const maxFires=16,maxRuins=48,flameCapacity=240,smokeCapacity=360,sparkCapacity=144,concreteCapacity=128;
const streetFireLimit=136,streetFlameLimit=192,streetSmokeLimit=62;
const streetHazeLimit=52;
const rubbleColors=[0x37313a,0x534850,0x65595b,0x343943,0x423c43];

export function createTokyoDamageLook(streetHeat){
  // Reuse one texture across facades, rooftop props, signage and their shadow
  // casters. Only damaged instances need the secondary rows.
  const stride=textureWidth*textureHeight*4;
  const data=new Float32Array(stride*6);
  const texture=new THREE.DataTexture(data,textureWidth,textureHeight*6,THREE.RGBAFormat,THREE.FloatType);
  texture.needsUpdate=true;
  const coverage=new Uint8Array(textureWidth*textureHeight);
  const occlusion=new THREE.DataTexture(coverage,textureWidth,textureHeight,THREE.RedFormat,THREE.UnsignedByteType);
  occlusion.needsUpdate=true;
  const uniforms={cityDamage:{value:texture},cityDamageClock:{value:0},cityHasDamage:{value:false},
    cityOcclusion:{value:occlusion},cityHasOcclusion:{value:false},streetHeat:{value:streetHeat}};
  const fades=new Map(),blocked=new Map();
  const overlays=[],matrix=new THREE.Matrix4(),color=new THREE.Color();
  let lastCameraTime=-1,traceAt=-1,viewGeneration=-1,visibleKey="";
  function updateView(sim,camera,tracking,feet){
    if(viewGeneration!==sim.cityDamage.generation){
      viewGeneration=sim.cityDamage.generation;traceAt=-1;blocked.clear();fades.clear();
      coverage.fill(0);occlusion.needsUpdate=true;
    }
    const time=sim.time,dt=lastCameraTime<0?1/60:Math.min(.1,Math.max(0,time-lastCameraTime));
    lastCameraTime=time;
    if(tracking&&time>=traceAt){
      traceAt=time+.048;
      blocked.clear();
      const from=[camera.position.x,camera.position.y,-camera.position.z];
      const hero=sim.giant,titan=sim.titan;
      const fallen=sim.giantDefeatFocus;
      const dorsal=tracking==="dorsal";
      const victory=tracking==="victory";
      const portrait=tracking==="portrait";
      const subjects=victory?titan.detonation.lobes.map(({p})=>p):
        dorsal?[...(titan.rig.finTips??[]),titan.rig.mouth]:fallen?[fallen]:[[hero.p[0],hero.p[1]+61*hero.scale,hero.p[2]],
        [hero.p[0],hero.p[1]+111*hero.scale,hero.p[2]]];
      if(dorsal&&sim.dorsalCamera?.combat){
        subjects.unshift(hero.phase==="flight"?sim.flight.p:[hero.p[0],hero.p[1]+67,hero.p[2]]);
      }
      const duel=!dorsal&&!victory&&!portrait&&hero.phase==="giant"&&titan.dead<0;
      if(duel||portrait)subjects.push([hero.p[0],hero.p[1]+15,hero.p[2]]);
      if(duel&&feet?.length&&!hero.air)subjects.push(...feet);
      if(duel&&sim.uproot){
        const u=sim.uproot;
        if(u.stage!=="burst")subjects.push(u.p);
        else if(time-u.burstAt<.85)subjects.push(u.impact);
      }
      const head=duel&&sim.giantLaunchFocus;
      if(head){
        subjects.push(head);
        const dir=hero.reaction.launch.direction;
        subjects.push([head[0]+dir[0]*12,head[1],head[2]+dir[2]*12]);
      }
      if(!dorsal&&!victory&&!portrait&&sim.titanVisible&&!fallen){
        subjects.push([titan.base[0],titan.base[1]+58,titan.base[2]],titan.rig.focus,titan.rig.mouth);
        if(duel)subjects.push([titan.base[0],titan.base[1]+15,titan.base[2]]);
      }
      for(const p of subjects){
        if(!p||Math.hypot(p[0]-from[0],p[1]-from[1],p[2]-from[2])>1060)continue;
        const hits=tokyoBuildingHits(from,p,1.5,sim.cityDamage.buildings,time);
        for(const hit of hits.slice(0,4)){
          const id=hit.building.id;
          if(titan.attack?.building===hit.building&&titan.attack.spec.kind==="uproot")continue;
          if(blocked.size<14||blocked.has(id)){
            const coverage=duel||dorsal||victory||portrait?(hit.t<.10?.995:.977):(hit.t<.03?.82:.72);
            blocked.set(id,Math.max(blocked.get(id)??0,coverage));
          }
        }
      }
      for(const id of blocked.keys())if(!fades.has(id)&&fades.size<14)fades.set(id,0);
    }else if(!tracking){
      traceAt=-1;blocked.clear();
    }
    let changed=false;
    for(const [id,alpha] of fades){
      const target=blocked.get(id)??0;
      const next=tracking||dt>0?target+(alpha-target)*Math.exp(-dt*(target>alpha?16:7)):0;
      const byte=next<.008&&target===0?0:Math.round(next*255);
      if(byte===0&&target===0)fades.delete(id);else fades.set(id,next);
      if(coverage[id]!==byte){coverage[id]=byte;changed=true;}
    }
    uniforms.cityHasOcclusion.value=fades.size>0;
    if(changed)occlusion.needsUpdate=true;
    const visible=[...fades.keys()].filter(id=>coverage[id]>0),key=visible.join(",");
    if(visibleKey!==key){
      visibleKey=key;
      for(const overlay of overlays)overlay.select(visible);
    }
    for(const {source,ghost} of overlays)if(ghost.visible&&source.material.color)ghost.material.color.copy(source.material.color);
  }
  let revision=-1,generation=-1,glassCount=0;
  function update(damage,time){
    uniforms.cityDamageClock.value=time;
    const {disaster}=damage,glass=disaster?.glass??[];
    if(revision===damage.revision&&glassCount===glass.length&&generation===damage.generation)return;
    revision=damage.revision;
    if(generation!==damage.generation){data.fill(0);generation=damage.generation;glassCount=0;}
    // Row six shares the same address for windows, roof lights and billboards.
    if(disaster)for(const line of disaster.districts.values()){
      for(const id of line.owners){
        const k=stride*5+id*4;
        data[k]=line.from;data[k+1]=line.to;data[k+2]=line.at;
      }
    }
    for(;glassCount<glass.length;glassCount++){
      const {building,t}=glass[glassCount];
      data[stride*5+building.id*4+3]=1+t;
    }
    for(const state of damage.buildings.values()){
      const b=state.building,offset=b.id*4;
      data[offset]=state.integrity===0?1:.94*Math.sqrt(1-state.integrity/100);
      data[offset+1]=state.collapsedAt;
      data[offset+2]=state.scale;
      data[offset+3]=state.status==="collapsed"?(state.fallSide>0?2:state.fallSide<0?3:1):0;
      if(!isCityBuilding(b))continue;
      for(let i=0;i<2;i++){
        const j=offset+stride*(1+i),hit=state.breaches?.[i];
        if(!hit){data[j+3]=0;continue;}
        data[j]=hit.x;data[j+1]=hit.y;data[j+2]=-hit.z;data[j+3]=hit.radius;
      }
      const k=offset+3*stride;
      data[k]=b.x;data[k+1]=-b.z;data[k+2]=b.h;
      data[k+stride]=state.fallX??0;data[k+stride+1]=-(state.fallZ??0);
      data[k+stride+2]=state.fireAt??0;
      data[k+stride+3]=Number(state.fireAt!=null);
    }
    uniforms.cityHasDamage.value=damage.buildings.size>0||glassCount>0;
    texture.needsUpdate=true;
  }
  function materialDamage(material,kind,ghost=false){
    const compile=material.onBeforeCompile,previousKey=material.customProgramCacheKey();
    material.customProgramCacheKey=()=>previousKey+":tokyo-damage:"+kind+(ghost?":ghost":"");
    material.onBeforeCompile=(shader,renderer)=>{
      compile.call(material,shader,renderer);
      Object.assign(shader.uniforms,uniforms);
      shader.vertexShader=`
        ${kind==="wall"||kind==="wallDepth"?"#define CITY_FLOORS":""}
        ${breachVaryings}
        const int cityRows=${textureHeight};
        attribute float cityBuilding;
        uniform sampler2D cityDamage,cityOcclusion;
        uniform bool cityHasDamage,cityHasOcclusion;
        uniform float cityDamageClock;
        varying vec3 cityWound;
        varying vec3 cityBrick;
        varying float cityCoverage,cityFixture;
        varying vec4 cityCircuit;
        `+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace("#include <begin_vertex>",`#include <begin_vertex>
        vec4 cityState=vec4(0.);
        ivec2 cityAddress=ivec2(0);
        cityCoverage=0.;
        cityCircuit=vec4(0.,0.,-1.,-1.);
        if((cityHasDamage||cityHasOcclusion)&&cityBuilding>=0.){
          cityAddress=ivec2(int(cityBuilding)%${textureWidth},int(cityBuilding)/${textureWidth});
          if(cityHasDamage){
            cityState=texelFetch(cityDamage,cityAddress,0);
            ${kind==="wall"||kind==="glow"?`
              vec4 gridState=texelFetch(cityDamage,cityAddress+ivec2(0,5*cityRows),0);
              float faultAge=cityDamageClock-gridState.z;
              cityCircuit.x=mix(gridState.x,gridState.y,smoothstep(0.,1.6,faultAge));
              cityCircuit.y=(gridState.y-gridState.x)*smoothstep(0.,.13,faultAge)*(1.-smoothstep(.64,1.55,faultAge));
              cityCircuit.z=gridState.w>0.?cityDamageClock-gridState.w+1.:-1.;
              if(cityState.x>0.&&cityState.w<.5){
                vec2 fire=texelFetch(cityDamage,cityAddress+ivec2(0,4*cityRows),0).zw;
                if(fire.y>.5)cityCircuit.w=cityDamageClock-fire.x;
              }
            `:""}
          }
          if(cityHasOcclusion)cityCoverage=texelFetch(cityOcclusion,cityAddress,0).r;
        }
        float cityCollapsed=step(.5,cityState.w);
        float cityFallAge=cityDamageClock-cityState.y;
        cityWound=vec3(cityState.x,cityBuilding,cityCollapsed);
        vec4 cityLocal=vec4(position,1.);
        cityFixture=0.;
        #ifdef USE_INSTANCING
          cityLocal=instanceMatrix*cityLocal;
          cityFixture=dot(instanceMatrix[3].xyz,vec3(.097,.189,.103));
        #endif
        cityBrick=cityLocal.xyz;
        ${collapseVertex}`);
      for(const [chunk,position,basis] of [["project_vertex","mvPosition","modelViewMatrix"],["worldpos_vertex","worldPosition","modelMatrix"]]){
        const adjusted=THREE.ShaderChunk[chunk].replace(
          `${position} = ${basis} * ${position};`,
          `${position}.xyz+=cityOffset;
           ${position} = ${basis} * ${position};`);
        shader.vertexShader=shader.vertexShader.replace(`#include <${chunk}>`,adjusted);
      }
      if(kind==="depth"||kind==="wallDepth")return;
      shader.fragmentShader=`${breachVaryings}
        varying vec3 cityWound; varying vec3 cityBrick; varying float cityCoverage,cityFixture; uniform float cityDamageClock;
        varying vec4 cityCircuit;
        float cityNoise(vec3 p){
          p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);
        }
        float cityGrime(vec2 p){
          vec2 cell=floor(p),f=fract(p);
          f=f*f*(3.-2.*f);
          vec3 key=vec3(cell,cityWound.y);
          float low=mix(cityNoise(key),cityNoise(key+vec3(1.,0.,0.)),f.x);
          float high=mix(cityNoise(key+vec3(0.,1.,0.)),cityNoise(key+vec3(1.,1.,0.)),f.x);
          return mix(low,high,f.y);
        }
        ${breachFunctions}
        `+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace("#include <clipping_planes_fragment>",`#include <clipping_planes_fragment>
        ${kind==="glow"||kind==="structure"?`if(cityBreachA.w>0.){
          float gap=min(breachDistance(cityBreachA),breachDistance(cityBreachB));
          if(gap<1.65&&sqrt(gap)+tearEdge(vec2(cityBrick.x+cityBrick.z,cityBrick.y))<.99)discard;
        }`:""}
        ${ghost?"if(cityCoverage<.003)discard;diffuseColor.a*=1.-cityCoverage;":"if(cityCoverage>.003)discard;"}`);
      const grime=`vec2 grimeUV=vec2(cityBrick.x*.82+cityBrick.z*.58,cityBrick.y);
        vec2 fineUV=grimeUV*vec2(.52,.34);`;
      const fade=`float cityRoom=${kind==="wall"?"room":"cityNoise(vec3(cityFixture,cityWound.y,17.))"};
        float cityFlicker=step(.45,cityNoise(vec3(floor(cityDamageClock*(7.+cityRoom*10.)),cityRoom*84.,cityWound.y)));
        float cityDamagePower=mix(.06,.69,step(.69,cityRoom)*cityFlicker+
          step(.51,cityRoom)*(1.-step(.69,cityRoom)));
        float cityFailure=cityPhase>=0.?smoothstep(.05,.46,cityPhase):cityWound.z;
        float cityPower=(1.-cityFailure)*mix(1.,cityDamagePower,smoothstep(.08,.65,cityWound.x));`;
      if(kind==="wall"){
        shader.fragmentShader="uniform sampler2D streetHeat;\n"+shader.fragmentShader;
        shader.fragmentShader=shader.fragmentShader.replace("#include <opaque_fragment>",`
          ${grime}
          if(cityCircuit.x+cityCircuit.y>0.||cityCircuit.z>=0.){
            float flash=step(.58,cityNoise(vec3(cityWound.y,floor(cityDamageClock*9.),floor(cityBrick.y/16.))));
            float dim=clamp(cityCircuit.x+cityCircuit.y*flash*.88,0.,1.);
            float zone=cityNoise(vec3(floor(cityBrick.y/9.),cityWound.y,3.));
            float off=smoothstep(max(0.,zone*.83-.07),zone*.83+.16,dim);
            float broken=step(0.,cityCircuit.z)*step(.44,room)*(1.-smoothstep(24.,56.,abs(cityBrick.y-52.)));
            float emergency=step(.945,room)*step(.44,dim)*(1.-cityWound.z);
            vec3 litSurface=totalEmissiveRadiance;
            totalEmissiveRadiance*=mix(1.,.015,max(off,broken));
            totalEmissiveRadiance+=litSurface*emergency*vec3(.78,.15,.035)*(1.-broken);
            outgoingLight+=totalEmissiveRadiance-litSurface;
          }
          float footprint=max(fwidth(fineUV.x),fwidth(fineUV.y));
          if(cityWound.x>0.){
            ${fade}
            float soot=cityGrime(grimeUV*vec2(.16,.094));
            float fractures=mix(cityGrime(fineUV),.5,smoothstep(.46,1.24,footprint));
            vec3 charred=vec3(.023,.019,.023)*fractures;
            vec3 unlit=max(vec3(0.),outgoingLight-totalEmissiveRadiance);
            outgoingLight=mix(unlit,charred,cityWound.x*mix(.49,.85,soot))+
              totalEmissiveRadiance*cityPower;
            ${fractureWall}
            // Carry the wound upward through individual panes, including rooms
            // whose normal lighting is already offline.
            if(cityCircuit.w>=0.&&cityBreachA.w>0.){
              float age=cityCircuit.w;
              float height=cityBrick.y-cityBreachA.y;
              float lateral=length(cityBrick.xz-cityBreachA.xz);
              float spread=cityBreachA.w+min(19.,age*2.1);
              float reach=age*7.2-height+room*10.;
              float edge=1.-smoothstep(.5,1.,lateral/(spread*1.83));
              float band=smoothstep(-19.,-6.,height)*smoothstep(-6.,4.,reach);
              float fire=cityGrime(grimeUV*vec2(.35,.24)-vec2(.2,2.6)*cityDamageClock);
              float flicker=smoothstep(.13,.84,fire+.21*room-.24*f.y);
              float rooms=smoothstep(.14,.69,room*.66+.34*fire);
              float burn=edge*band*smoothstep(0.,1.1,age)*(1.-.67*smoothstep(14.,46.,age));
              outgoingLight+=glazing*burn*mix(.09,1.,rooms)*mix(vec3(.52,.022,.001),vec3(3.86,.94,.058),flicker);
            }
          }
          vec2 fireUV=(vec2(cityBrick.x,-cityBrick.z)/${streetFireStep.toFixed(1)}+${(streetHeatSize*.5+.5).toFixed(1)})/${streetHeatSize.toFixed(1)};
          float heat=texture2D(streetHeat,fireUV).r;
          if(heat>.008){
            float level=max(0.,cityBrick.y-${grade.toFixed(1)});
            float upLight=exp(-level*.0087);
            float flash=.78+.22*sin(cityDamageClock*4.4+grimeUV.x*.064+level*.023);
            float facing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
            float trail=cityGrime(grimeUV*vec2(.21,.022)+vec2(cityDamageClock*.32,-cityDamageClock*.20));
            float glassStreak=smoothstep(.34,.80,trail)*smoothstep(.06,.76,facing)*(.75-.48*roughnessFactor);
            outgoingLight+=heat*upLight*flash*(vec3(.76,.148,.022)*(.39+.41*trail)+
              vec3(1.68,.56,.095)*glassStreak);
          }
          #include <opaque_fragment>`);
      }else if(kind==="frame"){
        shader.fragmentShader=shader.fragmentShader.replace("#include <opaque_fragment>",`
          float ash=cityGrime(cityBrick.xy*.73+cityBrick.zy*.41);
          outgoingLight=outgoingLight*(.44+.52*ash)+vec3(.14,.027,.009)*ash;
          #include <opaque_fragment>`);
      }else{
        shader.fragmentShader=shader.fragmentShader.replace("#include <opaque_fragment>",`
          ${kind==="glow"?`
          float glitch=cityNoise(vec3(cityWound.y,floor(cityBrick.y*1.4),floor(cityDamageClock*14.)));
          float outage=clamp(cityCircuit.x+cityCircuit.y*(step(.42,glitch)-.18)*1.5,0.,1.);
          outgoingLight*=mix(1.,.012,smoothstep(.05,.90,outage));
          outgoingLight+=vec3(.18,.52,.78)*step(.91,glitch)*cityCircuit.y;
          `:""}
          if(cityWound.x>0.){
            ${kind==="glow"?`${fade}
              outgoingLight*=cityPower*mix(1.,.52,cityWound.x);`:
              "outgoingLight*=mix(1.,.24+.21*cityGrime(vec2(cityBrick.x+cityBrick.z*.81,cityBrick.y)*.23),cityWound.x);"}
          }
          #include <opaque_fragment>`);
      }
    };
  }
  const depth=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking});
  const wallDepth=depth.clone();
  materialDamage(depth,"depth");
  materialDamage(wallDepth,"wallDepth");
  function register(source,kind,root,baseMaterial){
    const material=baseMaterial.clone();
    material.onBeforeCompile=baseMaterial.onBeforeCompile;
    const cacheKey=baseMaterial.customProgramCacheKey();
    material.customProgramCacheKey=()=>cacheKey;
    material.transparent=true;material.depthWrite=false;material.forceSinglePass=true;
    materialDamage(material,kind,true);
    let ghost,select;
    const ids=source.geometry.attributes.cityBuilding;
    if(source.isInstancedMesh){
      const geometry=source.geometry.clone(),indices=new Map();
      for(let i=0;i<ids.count;i++){
        const id=ids.getX(i);
        if(id<0)continue;
        if(!indices.has(id))indices.set(id,[]);
        indices.get(id).push(i);
      }
      const capacity=[...indices.values()].map(group=>group.length).sort((a,b)=>b-a).slice(0,14).reduce((a,b)=>a+b,0);
      for(const name of ["cityBuilding","buildingStyle"]){
        if(geometry.attributes[name])geometry.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(capacity),1)
          .setUsage(THREE.DynamicDrawUsage));
      }
      ghost=new THREE.InstancedMesh(geometry,material,capacity);
      ghost.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if(source.instanceColor)ghost.setColorAt(capacity-1,color.set(0xffffff));
      select=active=>{
        let n=0;
        for(const id of active){
          const group=indices.get(id);
          if(!group)continue;
          for(const i of group){
            source.getMatrixAt(i,matrix);ghost.setMatrixAt(n,matrix);
            if(source.instanceColor){source.getColorAt(i,color);ghost.setColorAt(n,color);}
            geometry.attributes.cityBuilding.setX(n,id);
            if(geometry.attributes.buildingStyle)geometry.attributes.buildingStyle.setX(n,source.geometry.attributes.buildingStyle.getX(i));
            n++;
          }
        }
        ghost.visible=n>0;ghost.count=n;
        if(n){
          ghost.instanceMatrix.needsUpdate=true;
          if(ghost.instanceColor)ghost.instanceColor.needsUpdate=true;
          geometry.attributes.cityBuilding.needsUpdate=true;
          if(geometry.attributes.buildingStyle)geometry.attributes.buildingStyle.needsUpdate=true;
        }
      };
    }else{
      const owners=new Set(ids.array);
      ghost=new THREE.Mesh(source.geometry,material);
      select=active=>{ghost.visible=active.some(id=>owners.has(id));};
    }
    ghost.name=source.name+" · camera fade";
    ghost.visible=false;ghost.frustumCulled=false;ghost.receiveShadow=source.receiveShadow;ghost.renderOrder=8.1;
    root.add(ghost);
    overlays.push({source,ghost,select});
  }
  return {update,updateView,materialDamage,register,depth,wallDepth};
}

function spriteBatch(root,capacity,kind){
  const shape=new THREE.PlaneGeometry(1,1);
  const offsets=new THREE.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(THREE.DynamicDrawUsage);
  const styles=new THREE.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(THREE.DynamicDrawUsage);
  shape.setAttribute("puffCenter",offsets);shape.setAttribute("puffStyle",styles);
  const streetFlame=kind==="street flames",streetGlow=kind==="street glow",haze=kind==="street haze";
  const smoke=kind==="smoke"||kind==="building smoke"||kind==="street smoke"||haze;
  const litSmoke=kind==="building smoke"||kind==="street smoke";
  const facade=kind==="facade fires";
  const curtain=kind==="building flames"||streetFlame||facade,bed=kind==="burning surface"||streetGlow;
  const fire=kind==="flame"||curtain;
  const material=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:bed||streetFlame||facade?THREE.DoubleSide:THREE.FrontSide,
    forceSinglePass:true,blending:smoke||fire?THREE.NormalBlending:THREE.AdditiveBlending,
    uniforms:{fireClock:{value:0},fireNoiseMap:{value:fireNoise}},
    vertexShader:`attribute vec4 puffCenter,puffStyle; varying vec2 v; varying vec4 style;
      ${curtain?"varying float fireVisibility;":""}
      void main(){
        v=uv*2.-1.;style=puffStyle;
        if(style.x<.004){gl_Position=vec4(2.,2.,2.,1.);return;}
        float a=puffStyle.y;
        vec2 p=vec2(position.x,position.y*puffStyle.z)*puffCenter.w;
        ${curtain?`
          vec3 toCamera=(modelMatrix*vec4(puffCenter.xyz,1.)).xyz-cameraPosition;
          float margin=max(length(toCamera.xz),abs(toCamera.y)*.36);
          fireVisibility=smoothstep(23.,77.,margin);`:""}
        ${streetGlow?`
          vec2 surfaceOffset=mat2(cos(a),sin(a),-sin(a),cos(a))*p;
          vec4 center=modelViewMatrix*vec4(puffCenter.xyz+vec3(surfaceOffset.x,0.,surfaceOffset.y),1.);`:
          bed?`vec4 center=modelViewMatrix*vec4(puffCenter.xyz+vec3(p.x,0.,p.y),1.);`:
          curtain?`
          vec3 right=${streetFlame||facade?"vec3(cos(a),0.,sin(a))":"normalize(vec3(viewMatrix[0].x,0.,viewMatrix[2].x))"};
          vec4 center=modelViewMatrix*vec4(puffCenter.xyz+right*p.x+vec3(0.,p.y,0.),1.);`:`
          vec4 center=modelViewMatrix*vec4(puffCenter.xyz,1.);
          center.xy+=mat2(cos(a),sin(a),-sin(a),cos(a))*p;`}
        gl_Position=projectionMatrix*center;
      }`,
    fragmentShader:`varying vec2 v; varying vec4 style; uniform float fireClock;
      ${curtain?"varying float fireVisibility;":""}
      ${curtain||bed||haze||litSmoke?fireFieldGLSL:""}
      void main(){
        float age=style.w,seed=style.y;
        ${curtain?`
          ${flameGLSL}
          ${streetFlame?"gl_FragColor.rgb*=vec3(.82,.76,.70);":""}
        `:bed?`
          float embers=heatNoise(v*9.+style.w*63.);
          float spread=1.-smoothstep(.38,.98,length(v)${streetGlow?"+.13*(.5-embers)":""});
          float ripple=.56+.44*sin(fireClock*4.6+embers*12.);
          gl_FragColor=vec4(vec3(2.5,.37,.042)*(1.+embers),spread*(.21+.28*embers+.11*ripple)*style.x);
        `:haze?`
          float t=fireClock*.32+seed*7.;
          vec2 q=v+vec2(v.y*.18,-.15);
          float bulk=heatNoise(q*vec2(3.1,2.7)+vec2(-t,t*.64));
          float fold=heatNoise(q*vec2(5.6,4.1)+vec2(-t*.59,-t));
          float shape=1.-smoothstep(.30,.98,length(q)+.30*(.5-bulk));
          float fromBelow=1.-smoothstep(-.62,.83,v.y);
          float lit=shape*(.49+.48*bulk)*(.58+.42*fold);
          float feather=1.-smoothstep(.74,1.,max(abs(v.x),abs(v.y)));
          vec3 hot=mix(vec3(.31,.064,.012),vec3(3.1,1.24,.22),
            (.44+.56*fromBelow)*(.45+.55*smoothstep(.23,.88,bulk)));
          gl_FragColor=vec4(hot,style.x*lit*feather);
        `:smoke?`
          ${litSmoke?smokeGLSL:`
          float d=dot(v,v);
          vec3 ash=mix(vec3(.014,.012,.017),vec3(.114,.055,.036),(1.-age)*(.67-.29*v.y));
          gl_FragColor=vec4(ash,style.x*(1.-smoothstep(.07,.91,d)));`}
        `:fire?`
          float height=v.y*.5+.5,wiggle=.20*sin(height*13.+seed*11.+age*4.);
          float width=max(.08,1.-height*.77);
          float d=length(vec2((v.x+wiggle)/width,v.y*.85));
          float tongue=(1.-smoothstep(.13,.92,d))*(1.-smoothstep(.68,1.,height));
          float core=1.-smoothstep(.05,.37,length(vec2((v.x+wiggle)*1.42,v.y+.32)));
          vec3 edge=mix(vec3(.73,.055,.013),vec3(1.57,.34,.039),tongue);
          vec3 heat=mix(edge,vec3(4.15,1.69,.39),core*(1.-age*.58));
          gl_FragColor=vec4(heat,tongue*style.x*(.66+.31*core));
        `:`
          float spark=1.-smoothstep(.04,.98,length(v));
          vec3 hue=mix(vec3(1.43,.37,.071),vec3(1.95,2.4,3.1),step(.54,fract(seed*5.1)));
          gl_FragColor=vec4(hue*2.,spark*style.x);
        `}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh=new THREE.InstancedMesh(shape,material,capacity);
  mesh.name="Tokyo "+kind+" pool";mesh.frustumCulled=false;mesh.count=0;mesh.visible=false;
  mesh.renderOrder=bed?11:haze?12.8:smoke?12:curtain?12.5:13;root.add(mesh);
  return {mesh,offsets,styles};
}

function pool(capacity){
  const items=Array.from({length:capacity},()=>({}));
  let count=0;
  return {items,get count(){return count;},
    next(){return count<capacity?items[count++]:null;},
    remove(i){const item=items[i];items[i]=items[--count];items[count]=item;},
    clear(){count=0;}
  };
}

function submitSprites({mesh,offsets,styles},count,time){
  mesh.count=count;mesh.visible=count>0;
  if(!count)return;
  offsets.clearUpdateRanges();styles.clearUpdateRanges();
  offsets.addUpdateRange(0,count*4);styles.addUpdateRange(0,count*4);
  offsets.needsUpdate=styles.needsUpdate=true;
  mesh.material.uniforms.fireClock.value=time;
}

export function createTokyoFire(root){
  const random=cityRandom(92832);
  const wreckage=createTokyoWreckage(root,maxRuins);
  const fractureFx=createTokyoFractureFx(root);
  const flame=pool(flameCapacity),smoke=pool(smokeCapacity),sparks=pool(sparkCapacity),chips=pool(concreteCapacity);
  const plume=[{pool:smoke,...spriteBatch(root,smokeCapacity,"smoke")},
    {pool:flame,...spriteBatch(root,flameCapacity,"flame")},{pool:sparks,...spriteBatch(root,sparkCapacity,"sparks")}];
  const fireLimit=144;
  const fireSheets=spriteBatch(root,fireLimit*2,"building flames");
  const fireBeds=spriteBatch(root,fireLimit,"burning surface");
  const fireSmoke=spriteBatch(root,fireLimit*3,"building smoke");
  const fronts=spriteBatch(root,72,"facade fires");
  const ashfall=createFireWeather(root),burnMarks=createBurnMarks(root);
  const heatSources=Array.from({length:4},()=>new THREE.Vector4());
  const hotPoint=new THREE.Vector3(),visibleFires=[];
  let detail=true;
  const streetFire=createStreetFireField();
  const heatData=new Uint8Array(streetHeatSize*streetHeatSize);
  const heatTexture=new THREE.DataTexture(heatData,streetHeatSize,streetHeatSize,THREE.RedFormat,THREE.UnsignedByteType);
  heatTexture.minFilter=heatTexture.magFilter=THREE.LinearFilter;
  heatTexture.needsUpdate=true;
  const streetFlame=spriteBatch(root,streetFlameLimit,"street flames");
  const streetGlow=spriteBatch(root,streetFireLimit,"street glow");
  const streetSmoke=spriteBatch(root,streetSmokeLimit,"street smoke");
  const streetHaze=spriteBatch(root,streetHazeLimit,"street haze");
  const rock=new THREE.DodecahedronGeometry(.5);
  const concrete=new THREE.MeshStandardMaterial({roughness:.98,flatShading:true});
  const fragments=new THREE.InstancedMesh(rock,concrete,concreteCapacity);
  const ruins=new THREE.InstancedMesh(rock,concrete,maxRuins*13);
  for(const [mesh,name] of [[fragments,"Tokyo concrete shard pool"],[ruins,"Tokyo rubble piles"]]){
    mesh.name=name;mesh.visible=false;mesh.count=0;mesh.frustumCulled=false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(mesh.instanceMatrix.count-1,new THREE.Color());
    root.add(mesh);
  }
  ruins.receiveShadow=true;
  const object=new THREE.Object3D(),color=new THREE.Color();
  let generation=-1,nextSelect=-1,nextFire=-1,emitters=[],rubble=[],streetCells=[],skyline=[],seenEvent=null;
  let lastX=Infinity,lastZ=Infinity;
  function particle(target,x,y,z,vx,vy,vz,t,life,size){
    const p=target.next();
    if(!p)return;
    p.x=x;p.y=y;p.z=z;p.vx=vx;p.vy=vy;p.vz=vz;p.t=t;p.life=life;p.size=size;p.seed=random()*6.283;p.variant=random();
    p.ember=false;
    return p;
  }
  function burst(state,time){
    const {building:b,point,status}=state,crash=status==="collapsed";
    const {x,y,z}=isCityBuilding(b)?facadeImpact(state):{x:point[0],y:point[1],z:point[2]-TOKYO.z};
    if(crash)for(let i=flame.count-1;i>=0;i--){
      if(flame.items[i].owner===b.id)flame.remove(i);
    }
    for(let i=0;i<(crash?24:14);i++){
      const a=random()*6.283,v=16+random()*65;
      particle(sparks,x,y,z,Math.cos(a)*v,16+random()*74,Math.sin(a)*v,time,.28+random()*.62,1.2+random()*1.8);
    }
    for(let i=0;i<(state.fallSide?31:crash?22:6);i++){
      const a=random()*6.283,spread=crash?random()*.31:0,v=20+random()*43,slab=state.fallSide&&i<7;
      particle(chips,x+Math.cos(a)*b.w*spread,y+random()*(crash?b.h*.28:3),z+Math.sin(a)*b.d*spread,
        slab?state.fallSide*(18+random()*26):Math.cos(a)*v,slab?2+random()*15:14+random()*34,
        Math.sin(a)*v,time,1.35+random()*2.2,slab?7+random()*9:crash?1.5+random()*5.5:.7+random()*2.2);
    }
    if(crash)for(let i=0;i<28;i++){
      const a=random()*6.283,v=4+random()*21,k=(i/28)**2;
      particle(smoke,b.x+Math.cos(a)*b.w*.46,grade+6+k*b.h*.60,b.z+Math.sin(a)*b.d*.46,
        Math.cos(a)*v,7+random()*12,Math.sin(a)*v,time,2.6+random()*2.9,22+random()*31);
    }
  }
  function emit(state,t,severity){
    const b=state.building,collapsed=state.status==="collapsed";
    if(random()>.18+.82*buildingHeat(state,t,severity))return;
    const hole=state.breaches?.[0];
    const atRoof=random()<(hole?.16:.50),dx=(random()-.5)*b.w*(collapsed?.76:.28),dz=(random()-.5)*b.d*(collapsed?.76:.28);
    const x=(atRoof||collapsed?b.x:hole?hole.x+hole.nx*3:state.point[0])+dx;
    const z=(atRoof||collapsed?b.z:hole?hole.z+hole.nz*3:state.point[2]-TOKYO.z)+dz;
    const rise=structureRise(b);
    const y=collapsed?grade+Math.max(3,rise*tokyoRuinScale(state,t)*(.57+random()*.48)):
      atRoof?grade+rise*.98:Math.max(grade+3,(hole?.y??state.point[1])+random()*4);
    const fire=flame.count;
    particle(flame,x,y,z,random()*2.6-1.3,8+random()*7,random()*2.8-1.4,t,.60+random()*.52,7+random()*9);
    if(flame.count>fire){
      const p=flame.items[fire];
      p.owner=b.id;p.collapse=collapsed?state:null;p.scale=tokyoRuinScale(p.collapse,t);
    }
    if(random()<.72)particle(smoke,x,y+9,z,7+random()*6,14+random()*16,random()*6-2,t,3.25+random()*2,19+random()*14);
  }
  function stone(mesh,i,x,y,z,w,h,d,rx,ry,rz,tone){
    object.position.set(x,y,-z);object.scale.set(w,h,d);object.rotation.set(rx,ry,rz);object.updateMatrix();
    mesh.setMatrixAt(i,object.matrix);mesh.setColorAt(i,color.set(tone));
  }
  function debris(time){
    let count=0;
    for(let i=0;i<chips.count;){
      const p=chips.items[i],age=time-p.t,start=Math.max(0,p.y-grade-p.size*.3),gravity=94;
      const landing=(p.vy+Math.sqrt(p.vy*p.vy+2*gravity*start))/gravity;
      const rebound=(gravity*landing-p.vy)*.28,after=Math.max(0,age-landing);
      if(age>=p.life||after>rebound*2/gravity+.22){chips.remove(i);continue;}
      const rise=age<=landing?start+p.vy*age-gravity*.5*age*age:Math.max(0,rebound*after-gravity*.5*after*after);
      const drift=Math.min(age,landing)+after*.32,size=p.size*Math.min(1,(p.life-age)*3);
      stone(fragments,count++,p.x+p.vx*drift,grade+size*.3+rise,p.z+p.vz*drift,size,size*.74,size*.83,
        p.seed+age*4,age*3+p.variant,age*3.4,rubbleColors[Math.floor(p.variant*5)]);
      i++;
    }
    finish(fragments,count);
  }
  function finish(mesh,count){
    mesh.count=count;mesh.visible=count>0;
    if(count){mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;}
  }
  function rubblePiles(time){
    let count=0;
    for(const state of rubble){
      const b=state.building,age=time-state.collapsedAt;
      if(age<.62)continue;
      const progress=Math.min(1,(age-.62)*2.2),top=structureRise(b)*state.scale;
      const building=isCityBuilding(b);
      for(let j=0;j<13;j++){
        const a=j*2.39996+b.id,v=.34+.22*Math.sin(j*7.06+b.id),remnant=j<5;
        const size=(remnant?top*.79:3.8+7.3*v)*progress;
        const radius=building?(remnant?.47:.44+.25*v):v;
        const x=b.x+Math.cos(a)*b.w*(!building&&remnant?.38:radius),z=b.z+Math.sin(a)*b.d*(!building&&remnant?.36:radius);
        stone(ruins,count++,x,grade+(remnant?top*(building?.48:.71):size*.31),z,size*(remnant?1.6:1.14),size*(remnant?1.47:.70),size,
          Math.sin(a)*.42,a,Math.cos(a)*.50,rubbleColors[j%5]);
      }
    }
    finish(ruins,count);
  }
  function drawSprites(batch,time){
    const {pool:active,offsets,styles}=batch;
    const isSmoke=active===smoke,isSpark=active===sparks;
    let count=0;
    for(let i=0;i<active.count;){
      const p=active.items[i],age=time-p.t,t=age/p.life;
      if(t>=1){active.remove(i);continue;}
      const anchor=active===flame&&p.collapse?grade+(p.y-grade)*tokyoRuinScale(p.collapse,time)/p.scale:p.y;
      const gravity=p.ember?8:55;
      const y=anchor+p.vy*age-(isSpark?gravity*age*age:0);
      if(isSpark&&y<grade){active.remove(i);continue;}
      const spread=isSmoke?.57+t*1.68:.59+Math.sin(t*Math.PI)*.56;
      offsets.setXYZW(count,p.x+p.vx*age,y,-p.z-p.vz*age,p.size*(isSpark?1:spread));
      const alpha=Math.min(t*7+.15,1)*(1-t)**.75;
      styles.setXYZW(count++,alpha*(isSmoke?.53:1),isSpark?Math.atan2(-p.vx,p.vy-2*gravity*age):p.seed*.13+(isSmoke?age*.16:0),
        isSmoke?1.18:isSpark?2.8:1.95,t);
      i++;
    }
    submitSprites(batch,count,time);
  }
  // Describe only the closest hot air volumes to the existing post pass.
  function projectHeat(x,y,z,r,camera,count){
    if(count>=heatSources.length||!detail)return count;
    hotPoint.set(x,y,-TOKYO.z-z).applyMatrix4(camera.matrixWorldInverse);
    const depth=-hotPoint.z;
    if(depth<50||depth>980)return count;
    hotPoint.applyMatrix4(camera.projectionMatrix);
    const size=Math.min(.30,r*camera.projectionMatrix.elements[5]*.5/depth);
    if(Math.max(Math.abs(hotPoint.x),Math.abs(hotPoint.y))>1+size*2)return count;
    heatSources[count].set(hotPoint.x*.5+.5,hotPoint.y*.5+.5,size,1-smooth(420,980,depth));
    return count+1;
  }
  function drawBuildingFires(damage,time,camera,lookTime){
    const eyeX=camera.position.x,eyeZ=-camera.position.z-TOKYO.z;
    let sheets=0,beds=0,columns=0,facades=0,projected=0,proximity=0;
    for(const zone of heatSources)zone.w=0;
    for(const fire of visibleFires){
      const b=fire.building;
      const distance=Math.hypot(b.x-eyeX,b.z-eyeZ);
      if(distance>5100||(!fire.atomicFire&&distance>2050))continue;
      const wreck=fire.status==="collapsed",near=distance<1850;
      const heat=buildingHeat(fire,time,damage.disaster.severity);
      const seed=fuelSeed(b.id),span=Math.hypot(b.w,b.d);
      const sink=tokyoRuinScale(fire,time),roof=grade+structureRise(b)*sink;
      const width=Math.max(32,span*(wreck?1.14:1.03))*(.39+.61*heat);
      const height=Math.min(192,37+span*(.73+.18*seed))*(.22+.84*heat);
      const rootHeight=roof-Math.min(8,Math.max(0,roof-grade-1))*(1-sink);
      const hole=fire.breaches?.[0],local=hole&&!wreck&&!fire.atomicFire;
      const age=wreck?(time-fire.collapsedAt)/TOKYO_COLLAPSE_TIME:0;
      const drift=wreck?smooth(.065,.57,age)*(1-smooth(.73,1,age))*Math.min(b.h*.31,50):0;
      const cx=b.x+drift*(fire.fallX??0),cz=b.z+drift*(fire.fallZ??0);
      const elapsed=time-Math.max(fire.fireAt,fire.collapsedAt);
      const baseY=local?Math.max(grade+1,hole.y-hole.radius*.53):rootHeight;
      const climb=local?Math.max(0,Math.min(roof-baseY,hole.y-baseY+elapsed*(6.8+seed*3.4))):0;
      const crown=local?smooth(-11,9,baseY+climb+elapsed*1.9-roof):1;
      const spread=local?.18+.46*crown:
        wreck&&hole?.37+.63*smooth(.25,1.05,age):1;
      if(crown>.01){
        fireSheets.offsets.setXYZW(sheets,cx,rootHeight+height*.39*spread,-cz,width*spread);
        fireSheets.styles.setXYZW(sheets++,heat*crown*(local?.77:1),0,height/width,seed);
      }
      proximity=Math.max(proximity,(1-smooth(90,655,distance))*heat*smooth(0,5,elapsed));
      const plumeY=local?Math.min(roof,baseY+climb):rootHeight;
      const sx=local?hole.x+hole.nx*7:cx,sz=local?hole.z+hole.nz*7:cz;
      projected=projectHeat(sx,plumeY+height*spread*.58,sz,width*spread*.61,camera,projected);
      // Side pockets sit at different depths in the rubble so the front moves
      // with parallax during a low pass instead of turning with the camera.
      if(wreck&&detail&&distance<760&&heat>.26&&facades<70){
        for(const side of [-1,1]){
          const angle=seed*17+side*.96;
          const w=width*(.38+side*.07)*spread,h=height*(.64-side*.15)*spread;
          const lip=.57*(1-smooth(470,760,distance))*smooth(.12,.68,age);
          fronts.offsets.setXYZW(facades,cx+side*b.w*.24,rootHeight+h*.32,-cz+side*b.d*.20,w);
          fronts.styles.setXYZW(facades++,lip*heat,angle,h/w,(seed+side*.32+1)%1);
        }
      }
      if(local&&distance<970){
        const count=detail?4:2;
        for(let j=0;j<count&&facades<72;j++){
          const u=j/(count-1),y=baseY+u*climb;
          const offset=(Math.sin(seed*33+u*4.7)*.37+u*.22)*hole.radius;
          const w=(1.88-.94*u)*hole.radius;
          const h=Math.max(17,hole.radius*1.45+climb/(count-1)*1.52);
          const intensity=heat*(.94-.40*u)*smooth(-.05,.61,elapsed-u*.34);
          fronts.offsets.setXYZW(facades,hole.x+hole.nx*3.2+hole.nz*offset,y+h*.22,
            -hole.z-hole.nz*3.2+hole.nx*offset,w);
          fronts.styles.setXYZW(facades++,intensity,Math.atan2(hole.nx,hole.nz),h/w,(seed+j*.38)%1);
        }
      }
      if(near){
        const [px,py,pz]=fire.point;
        const facing=Math.min(b.w,b.d)*.19/Math.max(distance,1);
        const dz=pz-TOKYO.z-b.z;
        const x=wreck?cx+(px-b.x)*.35+(eyeX-b.x)*facing:hole?hole.x+hole.nx*4:px+(px-b.x)*.043;
        const z=wreck?cz+dz*.35+(eyeZ-b.z)*facing:hole?hole.z+hole.nz*4:pz-TOKYO.z+dz*.043;
        const y=wreck?rootHeight:Math.min(hole?.y??py,roof-2);
        const flameWidth=local?hole.radius*1.43:width*.72*spread;
        const flameHeight=local?hole.radius*1.79:height*.64*spread;
        fireSheets.offsets.setXYZW(sheets,x,y+flameHeight*(local?.028:.36),-z,flameWidth);
        fireSheets.styles.setXYZW(sheets++,heat*(local?.58:.86),0,flameHeight/flameWidth,(seed+.39)%1);
        if(crown>.01){
          fireBeds.offsets.setXYZW(beds,cx,roof+.52,-cz,b.w*heat*1.24*spread);
          fireBeds.styles.setXYZW(beds++,heat*crown,0,b.d/b.w,seed);
        }
      }
      const layers=detail&&distance<1360?3:distance<(detail?2400:850)?2:1;
      for(let i=0;i<layers;i++){
        const age=(lookTime*(.084+.018*seed)+i/layers+seed)%1;
        const rise=height*spread*.29+age*(local?169:335),wind=age*age;
        const driftX=wind*132+Math.sin(seed*23+age*6.)*age*17;
        const size=width*(local?.56:.74)+age*(local?112:187);
        const front=age*(local?2.9:4.1);
        const alpha=smooth(23,112,distance)*smooth(front,front+.55,elapsed)*(.47+.53*heat);
        fireSmoke.offsets.setXYZW(columns,sx+driftX,plumeY+rise,-sz+wind*69,size);
        fireSmoke.styles.setXYZW(columns++,alpha*.87*Math.sin(age*Math.PI)**.61,seed*.52+i*.11,1.39,age);
      }
    }
    ashfall(camera,lookTime,detail,Math.min(1,proximity*.91+damage.disaster.severity*.26*(1-smooth(850,1970,Math.hypot(eyeX,eyeZ)))));
    submitSprites(fronts,facades,lookTime);
    submitSprites(fireSheets,sheets,lookTime);
    submitSprites(fireBeds,beds,lookTime);
    submitSprites(fireSmoke,columns,lookTime);
  }
  function drawStreetFires(time,camera,lookTime,severity){
    let layers=0,glows=0,columns=0,haze=0,extra=streetFlameLimit-streetCells.length;
    for(const {cell:{x,z,alongZ,seed,at,strength},distance} of streetCells){
      const age=time-at;
      if(age<=0)continue;
      const growth=smooth(0,5.4,age),reach=.25+.75*growth;
      const rate=burnRate(seed,age,severity);
      const heat=strength*rate*smooth(0,1.18,age)*(1-smooth(1520,1880,distance));
      const bearing=(alongZ?Math.PI/2:0)+.30*Math.sin(seed*27);
      const length=(58+seed*23)*reach,width=(34+18*seed)*reach;
      const height=(26+53*seed**1.62)*(.55+.45*strength)*reach*(.24+.76*rate);
      const y=grade+.13;
      streetGlow.offsets.setXYZW(glows,x,y,-z,length*1.36);
      streetGlow.styles.setXYZW(glows++,heat*.69,bearing,width/length,seed);
      streetFlame.offsets.setXYZW(layers,x,y+height*.41,-z,length);
      streetFlame.styles.setXYZW(layers++,heat*.94,bearing,height/length,seed);
      // Cross one extra sheet at close range to give the street fire depth.
      if(distance<(detail?700:380)&&heat>.22&&extra>0){
        extra--;
        const offset=(seed-.5)*length*.45;
        streetFlame.offsets.setXYZW(layers,x+Math.cos(bearing)*offset+Math.sin(bearing)*8,y+height*.32,
          -z+Math.sin(bearing)*offset-Math.cos(bearing)*8,width);
        streetFlame.styles.setXYZW(layers++,heat*.73,bearing+.60*Math.cos(seed*19),height*.87/width,(seed+.63)%1);
      }
      if(distance<1320&&heat>.28&&seed>.35&&columns<streetSmokeLimit){
        const lift=(lookTime*.183+seed)%1;
        streetSmoke.offsets.setXYZW(columns,x+68*lift*lift,y+height*.67+lift*172,-z+43*lift*lift,36+lift*77);
        streetSmoke.styles.setXYZW(columns++,heat*.83*Math.sin(lift*Math.PI),Math.sin(seed*18)*.27,1.53,lift);
      }
      if(distance<(detail?1100:620)&&heat>.30&&haze<streetHazeLimit){
        const roll=.5+.5*Math.sin(lookTime*.71+seed*16);
        const thickness=(28+seed*47)*reach;
        const alpha=heat*(.71-.20*smooth(4,14,age))*smooth(16,90,distance)*(1-.52*smooth(65,265,camera.position.y));
        streetHaze.offsets.setXYZW(haze,x+roll*22,grade+thickness*.23+roll*8,-z+roll*13,length*1.95);
        streetHaze.styles.setXYZW(haze++,alpha,Math.sin(seed*14)*.19,thickness/(length*1.95),seed);
      }
    }
    submitSprites(streetGlow,glows,lookTime);
    submitSprites(streetFlame,layers,lookTime);
    submitSprites(streetSmoke,columns,lookTime);
    submitSprites(streetHaze,haze,lookTime);
  }
  // A low-pressure wake follows the moving torso. Displace in world space,
  // before camera occlusion, so a camera cut cannot reverse the flow.
  const smokeLayers=[streetSmoke,streetHaze,fireSmoke,plume[0]];
  function partSmoke(origin,velocity,radius,height){
    const vx=velocity?.[0]??0,vz=velocity?.[2]??0;
    const speed=Math.hypot(vx,vz),force=smooth(2,74,speed);
    if(force<.005)return;
    const ux=vx/speed,uz=vz/speed;
    for(const {mesh,offsets,styles} of smokeLayers){
      for(let i=0;i<mesh.count;i++){
        const y=offsets.getY(i)-origin[1];
        if(y>height+46||y<0)continue;
        const dx=offsets.getX(i)-origin[0],dz=TOKYO.z-offsets.getZ(i)-origin[2];
        const along=dx*ux+dz*uz,across=dz*ux-dx*uz;
        const reach=radius+Math.min(36,offsets.getW(i)*.38);
        const radial=Math.hypot(across,along<0?along*.53:along);
        if(radial>=reach)continue;
        const push=force*(1-smooth(0,reach,radial))*(1-smooth(height*.74,height+46,y));
        const side=radius*.82*push*Math.tanh(across*.16),draft=radius*.26*push;
        offsets.setXYZ(i,offsets.getX(i)+draft*ux-side*uz,offsets.getY(i)+12*push,
          offsets.getZ(i)-draft*uz-side*ux);
        styles.setX(i,styles.getX(i)*(1-.64*push));
      }
    }
  }
  function update(sim,camera,lookTime,highDetail){
    const {cityDamage:damage,time}=sim;
    if(detail!==highDetail){detail=highDetail;nextSelect=-1;}
    burnMarks(damage,time);
    if(generation!==damage.generation){
      generation=damage.generation;nextSelect=nextFire=-1;emitters=[];rubble=[];seenEvent=null;
      for(const p of [flame,smoke,sparks,chips])p.clear();
      finish(ruins,0);
    }
    const events=damage.events;
    if(events.at(-1)!==seenEvent){
      const start=events.indexOf(seenEvent)+1;
      for(let i=start;i<events.length;i++){
        const e=events[i],b=e.building;
        if(time-e.hitAt<1.2&&Math.hypot(camera.position.x-b.x,camera.position.z+TOKYO.z+b.z)<1850)burst(e,time);
      }
      seenEvent=events.at(-1);nextSelect=-1;
    }
    const x=camera.position.x,z=-camera.position.z-TOKYO.z;
    if(time>=nextSelect||Math.hypot(x-lastX,z-lastZ)>105){
      nextSelect=time+.33;
      lastX=x;lastZ=z;
      const sorted=[...damage.buildings.values()].map(state=>({state,d:Math.hypot(x-state.building.x,z-state.building.z)}))
        .sort((a,b)=>a.d-b.d);
      streetFire.update(damage);
      streetFire.writeHeat(heatData,time,damage.disaster.severity);
      heatTexture.needsUpdate=true;
      streetCells=streetFire.visible(x,z,time,detail?streetFireLimit:67);
      visibleFires.length=0;
      for(const {state,d} of sorted){
        if(state.fireAt==null||d>(state.atomicFire?5280:2200))continue;
        visibleFires.push(state);
        if(visibleFires.length>=(detail?fireLimit:76))break;
      }
      skyline=streetFire.skyline(x,z,time,damage.disaster.severity);
      emitters=sorted.filter(e=>e.d<1520&&e.state.fireAt!=null).slice(0,detail?maxFires:8).map(e=>e.state);
      rubble=sorted.filter(e=>e.d<2090&&e.state.status==="collapsed").slice(0,maxRuins).map(e=>e.state);
      rubblePiles(time);
    }
    wreckage.update(rubble,time,x,z);
    fractureFx.update(damage,time,camera);
    if((emitters.length||streetCells.length)&&time>=nextFire){
      nextFire=time+.11;
      for(const state of emitters)emit(state,time,damage.disaster.severity);
      let embers=0;
      for(const {cell,distance} of streetCells){
        if(embers>=7||distance>450)break;
        if(time<cell.at+1.2||random()<.51)continue;
        const spread=(random()-.5)*34;
        const ember=particle(sparks,cell.x+(cell.alongZ?0:spread),grade+4+random()*12,cell.z+(cell.alongZ?spread:0),
          9+random()*18,15+random()*21,7+random()*14,time,.78+random()*1.12,.36+random()*.77);
        if(ember)ember.ember=true;
        embers++;
      }
    }
    for(const batch of plume)drawSprites(batch,time);
    drawBuildingFires(damage,time,camera,lookTime);
    drawStreetFires(time,camera,lookTime,damage.disaster.severity);
    if(sim.titanVisible)partSmoke(sim.titan.base,sim.titan.velocity,73,151);
    if(sim.giant.phase==="giant")partSmoke(sim.giant.p,sim.giant.travel,48,118);
    debris(time);
  }
  // Fade only smoke and fire between the camera and the fighters. Each
  // projected capsule is in view-space slopes, independent of the FOV.
  const sightLayers=[fireSheets,fronts,fireSmoke,streetFlame,streetHaze,streetSmoke,plume[0],plume[1]];
  const viewPoint=new THREE.Vector3(),subjects=Array.from({length:3},()=>({}));
  function clearSight(camera,sim,tracking){
    const view=camera.matrixWorldInverse;
    let count=0;
    function track(p,height,rx,ry,fade){
      if(!p)return;
      viewPoint.set(p[0],p[1]+height,-p[2]).applyMatrix4(view);
      const depth=-viewPoint.z;
      if(depth<1)return;
      const target=subjects[count++];
      target.x=viewPoint.x/depth;target.y=viewPoint.y/depth;target.depth=depth;
      target.rx=rx/depth;target.ry=ry/depth;target.fade=fade;
    }
    if(tracking==="dorsal"){
      const tips=sim.titan.rig.finTips,shot=sim.dorsalCamera;
      if(tips?.length)track(tips[Math.floor(tips.length/2)],0,46,51,.985*smooth(.22,.82,shot.weight));
      if(shot.combat){
        if(sim.giant.phase==="flight")track(sim.flight.p,0,21,17,.85);
        else track(sim.giant.p,61*sim.giant.scale,32,60,.94);
      }
    }else if(tracking==="victory"){
      track(sim.titan.base,74,72,70,.85);
    }else{
      const fallen=sim.giantDefeatFocus??sim.giantLaunchFocus;
      if(fallen)track(fallen,0,53,31,.94);
      else track(sim.giant.p,61*sim.giant.scale,32,60,.94);
      if(!sim.giantDefeatFocus&&tracking!=="portrait"&&sim.titanVisible){
        track(sim.titan.base,75,47,76,.91);
        track(sim.titan.rig.mouth,0,32,29,.95);
      }
    }
    for(const {mesh,offsets,styles} of sightLayers){
      for(let i=0;i<mesh.count;i++){
        viewPoint.fromBufferAttribute(offsets,i).add(root.position).applyMatrix4(view);
        const z=-viewPoint.z;
        if(z<=0)continue;
        const radius=offsets.getW(i)*.48;
        let fade=0;
        for(let j=0;j<count;j++){
          const target=subjects[j],front=smooth(-9,28,target.depth-z);
          if(!front)continue;
          const dx=Math.max(0,Math.abs(viewPoint.x-z*target.x)-radius-z*target.rx);
          const dy=Math.max(0,Math.abs(viewPoint.y-z*target.y)-radius*styles.getZ(i)-z*target.ry);
          const overlap=1-smooth(.01,.18,Math.sqrt(dx*dx+dy*dy)/z);
          fade=Math.max(fade,target.fade*front*overlap);
        }
        if(fade>0)styles.setX(i,styles.getX(i)*(1-fade));
      }
    }
  }
  return {update,clearSight,heatTexture,heatSources,visibleFires,get skyline(){return skyline;}};
}
