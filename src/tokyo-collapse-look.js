import {TOKYO,TOKYO_COLLAPSE_TIME} from "./tokyo-layout.js";

// Called after the instance transform, in Tokyo-local Three.js coordinates.
// The moving crush plane consumes the lower storeys first. Above it the upper
// floors stay full-sized and pitch towards the failed side as one broken stack.
export const collapseVertex=`
  vec3 cityOffset=vec3(0.);
  cityBreachA=vec4(0.);cityBreachB=vec4(0.);
  cityPhase=-1.;cityFront=-1.;
  if(cityState.x>0.){
    cityBreachA=texelFetch(cityDamage,cityAddress+ivec2(0,cityRows),0);
    cityBreachB=texelFetch(cityDamage,cityAddress+ivec2(0,2*cityRows),0);
  }
  if(cityCollapsed>.5){
    float age=clamp(cityFallAge/${TOKYO_COLLAPSE_TIME},0.,1.);
    float progress=smoothstep(0.,1.,age);
    float h=max(0.,cityLocal.y-${TOKYO.grade.toFixed(1)});
    vec4 pivot=texelFetch(cityDamage,cityAddress+ivec2(0,3*cityRows),0);
    if(pivot.z>0.){
      cityPhase=age;
      vec2 dir=texelFetch(cityDamage,cityAddress+ivec2(0,4*cityRows),0).xy;
      float H=pivot.z;
      float drive=smoothstep(.065,.57,age)*(1.-smoothstep(.73,1.,age));
      float settled=smoothstep(.73,1.,age);
      float stack=clamp(h/H,0.,1.);
      float slope=dot(cityLocal.xz-pivot.xy,dir);
      float lean=drive*smoothstep(.0,.95,stack);
      float wave=progress*H;
      cityFront=wave+${TOKYO.grade.toFixed(1)};
      float remaining=max(0.,h-wave);
      float standing=smoothstep(-.005,.18,(h-wave)/H);
      float shift=min(H*.31,50.)*lean;
      float buckle=sin(stack*17.+cityBuilding*4.)*drive;
      float jolt=sin(51.*age+cityBuilding)*(.23+.64*drive)*(1.-settled);
      float overhang=sin(6.27*stack+cityBuilding)*1.5*settled;
      cityOffset.xz=dir*(shift+stack*jolt+overhang*stack)+vec2(-dir.y,dir.x)*buckle*1.4;
      #if defined(USE_INSTANCING) && defined(CITY_FLOORS)
        float tier=instanceMatrix[3].y;
        float slip=drive*smoothstep(-12.,18.,tier-wave);
        cityOffset.xz+=vec2(dir.y,-dir.x)*slip*(3.4*sin(tier*.74+cityBuilding));
      #endif
      float foot=mix(.96,.47,settled)*cityState.z*min(h,wave);
      float tilt=-slope*(.43*lean+.055*buckle)*standing;
      cityOffset.y=max(0.,foot+remaining+tilt+stack*jolt)-h;
      // Fold projecting rooftop masts and cornices into the debris at contact.
      cityOffset.y-=settled*max(0.,h-H)*(1.-cityState.z*.35);
      cityOffset.xz-=settled*(cityLocal.xz-pivot.xy)*(.085+.10*stack);
    }else{
      float side=step(1.5,cityState.w)*(cityState.w<2.5?1.:-1.);
      cityOffset.x=side*smoothstep(0.,.42,cityFallAge)*(1.-smoothstep(.54,${TOKYO_COLLAPSE_TIME},cityFallAge))
        *h*(.05+.085*smoothstep(43.,89.,h));
      cityOffset.y=(cityLocal.y-${TOKYO.grade.toFixed(1)})*(cityState.z-1.)*progress;
    }
  }`;

export const breachVaryings=`
  flat varying vec4 cityBreachA,cityBreachB;
  flat varying float cityPhase,cityFront;
`;

// Carry the breach through the finish, glass and lighting batches. The wall
// keeps a recessed, charred interior behind it rather than showing sky through it.
export const breachFunctions=`
  float breachDistance(vec4 hole){
    if(hole.w<=0.)return 1000.;
    vec3 d=(cityBrick-hole.xyz)*vec3(.91,1.09,.91);
    return dot(d,d)/max(.01,hole.w*hole.w);
  }
  float tearEdge(vec2 uv){
    float block=cityNoise(vec3(floor(uv/vec2(3.4,4.35)),cityWound.y));
    float chip=cityNoise(vec3(floor(uv*.91),cityWound.y));
    return block*.27+chip*.14-.21;
  }
`;

export const fractureWall=`
  if(cityBreachA.w>0.){
    float r2=min(breachDistance(cityBreachA),breachDistance(cityBreachB));
    vec3 wallN=inverseTransformDirection(normal,viewMatrix);
    vec2 along=vec2(wallN.z,-wallN.x);
    vec2 bay=vec2(dot(cityBrick.xz,along),cityBrick.y);
    float edgeNoise=tearEdge(bay);
    float rim=sqrt(r2)+edgeNoise+.16*(soot-.5);
    float breach=1.-smoothstep(.84,.92,rim);
    float blackening=1.-smoothstep(.79,1.60,rim);
    float spark=.57+.32*sin(cityDamageClock*13.+bay.y*.65)+.11*cos(cityDamageClock*26.+bay.x*.8);
    float live=1.-smoothstep(.24,.87,cityPhase);
    if(blackening>0.){
      vec3 look=inverseTransformDirection(normalize(vViewPosition),viewMatrix);
      vec2 inset=bay-vec2(dot(look.xz,along),look.y)*3.6;
      float level=abs(fract((bay.y-2.)/4.35)-.5)*4.35;
      float gap=abs(fract(inset.x/6.8)-.5)*6.8;
      float ragged=cityNoise(vec3(floor(bay.x*.6),floor(bay.y/4.35),cityWound.y));
      float floorEdge=1.-smoothstep(.22,.54,level+ragged*.17);
      float column=1.-smoothstep(.23,.49,gap);
      float bent=abs(fract(inset.x*.38+.09*sin(inset.y*.66))-.5);
      float bar=1.-smoothstep(.025,.081,bent);
      float exposed=max(floorEdge*(.48+.52*ragged),column*.90);
      float flicker=cityGrime(inset*vec2(.48,.37)-vec2(.15,2.3)*cityDamageClock);
      float heat=smoothstep(.49,.91,flicker+.25*(fractures-.5))*(.42+.58*spark)*live;
      vec3 interior=vec3(.015,.012,.014)*(.6+fractures)+vec3(1.87,.27,.018)*heat;
      interior=mix(interior,vec3(.012,.009,.013),bar*.86);
      interior=mix(interior,vec3(.072,.061,.053)*(.36+fractures)+vec3(.14,.034,.012)*heat,exposed);
      vec3 lip=vec3(1.07,.175,.022)*spark*live*fractures*(1.-smoothstep(.0,.07,abs(rim-.90)));
      outgoingLight=mix(outgoingLight,vec3(.013,.009,.012)*(.36+fractures),blackening*.92);
      outgoingLight=mix(outgoingLight,interior,breach)+lip;
    }
    if(cityPhase>=0.){
      // A staggered row of blown-out floors precedes the rising crush front.
      float level=cityBrick.y-${TOKYO.grade.toFixed(1)};
      float seam=abs(fract(level/4.35)-.5);
      float lead=cityBrick.y-cityFront;
      float burstBand=(1.-smoothstep(1.,18.,abs(lead+edgeNoise*22.-7.)))*live;
      float broken=1.-smoothstep(.015,.18,seam+edgeNoise*.4);
      outgoingLight*=1.-.82*burstBand;
      float faults=smoothstep(.46,.91,.7*fractures+.3*soot+edgeNoise);
      outgoingLight+=vec3(1.69,.29,.023)*burstBand*(.65*broken+.44)*(.32+spark)*faults;
    }
  }`;
