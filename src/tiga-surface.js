// DJ and the fallback GLB have different rest poses and texture palettes.
// tigaLamps carries night mode, remaining light, timer pulse and alarm state.
const djSurface=/* glsl */`
// One texture set covers the entire DJ suit. Work in linear colour and use
// the original metalness and pigment to keep the panel edges on their UVs.
vec3 base=diffuseColor.rgb;
vec3 p=lampRestPosition;
float plate=smoothstep(.22,.82,metalnessFactor);
float gilding=plate*smoothstep(.07,.21,base.r-base.b)*smoothstep(.008,.055,base.g-base.b);
float fabric=(1.-plate)*smoothstep(.4,.58,roughnessFactor);
float ruby=fabric*smoothstep(.12,.34,base.r-max(base.b,base.g));
float indigo=fabric*smoothstep(.045,.13,base.b-max(base.r,base.g));
float suit=ruby+indigo;

diffuseColor.rgb*=1.+ruby*vec3(.47,.31,.15)+indigo*vec3(.35,1.10,.4);
diffuseColor.rgb*=1.+plate*vec3(.13,.235,.29)+gilding*vec3(1.06,.49,-.66);
roughnessFactor=clamp(roughnessFactor-.235*suit-.05*plate,.315,.82);

// Subtle diagonal weave in the coloured panels only. Fade the fibres out
// as soon as a thread spans too few pixels, especially during rapid moves.
#ifdef USE_MAP
  vec2 thread=vMapUv*316.;
  vec2 span=fwidth(thread);
  float detail=1.-smoothstep(.16,.405,max(span.x,span.y));
  if(detail*suit>0.){
    vec2 yarn=cos(thread*PI2);
    float weave=detail*suit*yarn.x*yarn.y;
    diffuseColor.rgb*=1.+.16*weave;
    roughnessFactor-=.034*weave;
  }
#endif
metalnessFactor=mix(metalnessFactor,.12,suit);
metalnessFactor=mix(metalnessFactor,.72-.06*gilding,plate);

// Broad sky and street reflections over the existing room environment.
// Reflected directions are in world space, even as the camera turns.
vec3 viewDir=normalize(vViewPosition);
vec3 refl=inverseTransformDirection(reflect(-viewDir,normal),viewMatrix);
vec3 worldNormal=inverseTransformDirection(normal,viewMatrix);
float sky=smoothstep(.08,.82,refl.y);
float strip=1.-smoothstep(.01,.37,abs(refl.x+.22*refl.y+.56));
float street=1.-smoothstep(.02,.27,abs(refl.y+.55));
vec3 city=vec3(.034,.075,.16)*sky+vec3(.45,.68,1.)*strip*(.16+.84*sky)
         +vec3(.10,.083,.10)*street;
float edgeLight=1.-saturate(dot(normal,viewDir));
// A soft key catches the curved panels, leaving the undersides in shadow.
float key=saturate(dot(worldNormal,vec3(.59,.59,-.55)));
diffuseColor.rgb*=1.+tigaLamps.x*suit*(.66*key*key-.14);
totalEmissiveRadiance+=tigaLamps.x*(1.-iceCoat)*(
  plate*diffuseColor.rgb*(city+vec3(.025,.033,.048))*(1.+.35*gilding)+
  suit*(.036+.32*edgeLight*edgeLight)*city+
  diffuseColor.rgb*(.10*smoothstep(-.62,.70,worldNormal.y))*suit);

if(p.y>.84&&p.z>.026&&abs(p.x)<.052){
  if(p.y>.99){
    // Follow the full swept eye, including the upper outer corner.
    float lens=smoothstep(.48,.76,base.r)*smoothstep(.28,.47,base.g)*smoothstep(.038,.135,base.g-base.b);
    float eye=smoothstep(.005,.009,abs(p.x))*lens;
    float height=(p.y-1.011-abs(p.x)*.41)/.0125;
    float centre=1.-smoothstep(.15,1.,abs(height));
    vec3 eyeGlow=mix(vec3(.61,.34,.065),vec3(1.92,1.63,1.06),centre);
    vec2 gem=abs((p.xy-vec2(0.,1.048))/vec2(.008,.013));
    float facet=1.-smoothstep(.74,1.13,gem.x+.72*gem.y);
    float crystal=facet*(1.-plate)*smoothstep(.059,.066,p.z);
    totalEmissiveRadiance+=tigaLamps.x*tigaLamps.y*(eye*eyeGlow+
      crystal*mix(vec3(.38,1.28,3.4),vec3(.015,.23,1.29),saturate(gem.x+gem.y*.55)));
  }else if(p.y<.88){
    // Use the original cyan pixels to keep the pulsing core inside its bezel.
    vec2 offset=(p.xy-vec2(0.,.861))/vec2(.015,.016);
    float r=length(offset);
    float clock=(1.-smoothstep(.83,1.09,r))*smoothstep(.038,.18,base.b-base.r)*smoothstep(.056,.068,p.z);
    vec3 colour=mix(vec3(.004,.265,1.94),vec3(1.77,.006,.003),tigaLamps.w);
    vec3 core=mix(vec3(.51,2.24,3.25),vec3(3.5,.145,.064),tigaLamps.w);
    diffuseColor.rgb=mix(diffuseColor.rgb,colour*.12,clock);
    totalEmissiveRadiance+=tigaLamps.z*clock*mix(core,colour,smoothstep(.09,.72,r));
  }
}
`;

const helmetSurface=/* glsl */`
// Match the suit's silver plates while retaining the mask's sculpted shadows.
vec3 base=diffuseColor.rgb;
float value=dot(base,vec3(.2126,.7152,.0722));
float neutral=1.-smoothstep(.055,.18,base.r-base.b);
float faceWeight=1.-.40*smoothstep(1.034,1.086,lampRestPosition.y);
float plating=neutral*faceWeight*smoothstep(.055,.145,value)*(1.-smoothstep(.62,.82,value));
float silver=.10+.80*pow(value,.56);
vec3 paleSilver=silver*mix(vec3(1.),base/max(value,.001),.46);
diffuseColor.rgb=mix(base,paleSilver,plating);
totalEmissiveRadiance+=diffuseColor.rgb*plating*(.12+.14*tigaLamps.x)*(1.-iceCoat);
#ifdef USE_EMISSIVEMAP
  vec3 lenses=texture2D(emissiveMap,vEmissiveMapUv).rgb;
  totalEmissiveRadiance+=lenses*tigaLamps.y*(.20+1.30*tigaLamps.x);
#endif
`;

const legacyLamps=/* glsl */`
if(lampRestPosition.y>.80&&lampRestPosition.z>.035){
  vec3 p=lampRestPosition;
  float face=step(.972,p.y)*step(p.y,1.023)*step(abs(p.x),.056);
  float gold=min(diffuseColor.r,diffuseColor.g);
  float eyes=face*smoothstep(.62,.93,gold)*smoothstep(.10,.27,gold-diffuseColor.b);
  vec3 crystalRegion=(p-vec3(.004,1.042,.065))/vec3(.008,.014,.012);
  float crystal=1.-smoothstep(.39,1.,length(crystalRegion));
  vec3 timerRegion=(p-vec3(.008,.857,.072))/vec3(.027,.018,.022);
  float cyan=smoothstep(.12,.37,diffuseColor.g-diffuseColor.r)*smoothstep(.18,.43,diffuseColor.b-diffuseColor.r);
  float clock=cyan*(1.-smoothstep(.62,1.02,length(timerRegion)));
  vec3 timeColor=mix(vec3(.19,1.04,2.35),vec3(2.85,.19,.09),tigaLamps.w);
  totalEmissiveRadiance+=tigaLamps.x*(eyes*vec3(1.90,1.47,.74)+crystal*vec3(.30,1.09,2.44))*tigaLamps.y;
  totalEmissiveRadiance+=clock*timeColor*tigaLamps.z;
}
`;

export function applyTigaSurface(materials,dj,lamps,frost){
  if(dj){
    const detailMaps=new Set([...materials].flatMap(material=>[material.normalMap,material.roughnessMap,material.metalnessMap]));
    for(const map of detailMaps){
      const source=map?.image;
      if(!source||Math.max(source.width,source.height)<=2048)continue;
      const ratio=2048/Math.max(source.width,source.height),image=document.createElement("canvas");
      image.width=Math.round(source.width*ratio);image.height=Math.round(source.height*ratio);
      const context=image.getContext("2d");
      if(!context)continue;
      context.imageSmoothingQuality="high";
      context.drawImage(source,0,0,image.width,image.height);
      map.image=image;map.needsUpdate=true;
    }
  }
  for(const material of materials){
    const helmet=material.userData.patrolHelmet===true;
    material.emissive.setRGB(.58,.83,1);
    material.emissiveIntensity=0;
    // Soften normal-map seams on the reflective metal panels.
    if(dj)material.normalScale.multiplyScalar(.62);
    material.customProgramCacheKey=()=>helmet?"patrol-reference-helmet-silver":dj?"patrol-dj-surface-v2":"patrol-tiga-surface-lamps";
    material.onBeforeCompile=shader=>{
      shader.uniforms.tigaLamps=lamps;
      shader.uniforms.iceCoat=frost;
      shader.vertexShader="varying vec3 lampRestPosition;\n"+shader.vertexShader.replace(
        "#include <begin_vertex>","#include <begin_vertex>\nlampRestPosition=position;");
      // Rest-space masks follow the original surfaces through the Mixamo skinning.
      shader.fragmentShader="uniform vec4 tigaLamps; uniform float iceCoat; varying vec3 lampRestPosition;\n"+shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",`#include <emissivemap_fragment>
          {
            ${helmet?helmetSurface:dj?djSurface:legacyLamps}
          }
          if(iceCoat>0.){
            vec3 q=lampRestPosition*9.;
            vec3 cell=abs(fract(q+sin(q.yzx*3.1)*.13)-.5);
            float seam=min(abs(cell.x-cell.y),abs(cell.y-cell.z));
            float crack=1.-smoothstep(.008,.036,seam);
            float rim=pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),2.);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.045,.28,.58),iceCoat*.69);
            totalEmissiveRadiance+=iceCoat*(vec3(.005,.082,.18)+vec3(.19,.68,1.)*(rim+.44*crack));
          }`);
    };
  }
}
