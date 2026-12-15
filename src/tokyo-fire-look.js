import * as THREE from "three";
import {TOKYO,cityRandom} from "./tokyo-layout.js";
import {smooth} from "./math.js";

// RG keep the original noise sequence for ground glow and scorch marks.
// BA pack its periodic gradient, so a curl or a lighting slope comes free
// with each sample instead of fetching four neighbours per fragment.
function makeNoise(){
  const size=128,random=cityRandom(239419),data=new Uint8Array(size*size*4);
  for(let i=0;i<data.length;i+=4){
    data[i]=random()*256;data[i+1]=random()*256;
  }
  const at=(x,y)=>data[4*((x+size)%size+size*((y+size)%size))];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=4*(x+size*y);
    data[i+2]=(256+at(x+1,y)-at(x-1,y))>>1;
    data[i+3]=(256+at(x,y+1)-at(x,y-1))>>1;
  }
  const map=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.magFilter=THREE.LinearFilter;map.generateMipmaps=true;map.needsUpdate=true;
  return map;
}
export const fireNoise=makeNoise();
export const fireFieldGLSL=`
  uniform sampler2D fireNoiseMap;
  vec4 fireField(vec2 p){
    vec2 f=fract(p);
    return texture2D(fireNoiseMap,(floor(p)+f*f*(3.-2.*f)+.5)/128.);
  }
  vec2 windField(vec2 p){return fireField(p).rg;}
  float heatNoise(vec2 p){return windField(p).x;}
`;

// A broad, rotating envelope and a faster inner reaction front. On a tall
// wall increase the vertical frequency so the billows keep their shape.
export const flameGLSL=`
  float h=v.y*.5+.5;
  if(fireVisibility*style.x<.004)discard;
  float speed=mix(1.36,2.09,fract(age*23.));
  float t=fireClock*speed+age*79.;
  vec2 p=vec2(v.x*2.87+age*31.-h*h*.61,h*(2.27+2.11*clamp(style.z,.55,1.8))-t);
  vec4 eddy=fireField(p*.69+vec2(.0,t*.23));
  vec2 curl=vec2(eddy.a-.5,.5-eddy.b);
  p+=curl*(.82+1.94*h)+(eddy.rg-.5)*vec2(.46,.38);
  vec4 roll=fireField(p);
  vec2 strands=windField(p*vec2(2.37,1.83)+roll.rg*1.19-vec2(.17,t*.43));
  vec2 lace=windField(p*vec2(5.73,3.87)+strands*1.48-vec2(.42,t*.64));
  float rim=abs(v.x-h*(.17*curl.x+.09*h));
  float flank=max(abs(v.x),rim+.29*h*h+.14*(.5-lace.r));
  float roots=.11*rim*rim+.093*strands.x+.046*lace.x;
  float edge=(1.-smoothstep(.51,1.,flank))*smoothstep(roots*.36,roots+.092,h);
  float outer=.58-h-.22*rim*rim+.95*(roll.r-.5)+.46*(strands.g-.5)+.22*(lace.r-.5);
  float inner=.35-h-.32*rim*rim+.74*(roll.g-.5)+.53*(strands.r-.5)+.16*curl.y;
  float body=smoothstep(-.145,.135,outer);
  float core=smoothstep(-.13,.23,inner);
  float lip=(1.-smoothstep(.018,.165,abs(inner)))*smoothstep(.21,.87,lace.g);
  float heat=clamp(.5*smoothstep(-.15,.54,outer)+.43*core+.18*lip+.24*(lace.g-.5),0.,1.);
  vec3 fire=mix(vec3(.43,.012,.004),vec3(3.34,.44,.025),smoothstep(.01,.61,heat));
  fire=mix(fire,vec3(6.15,2.06,.29),smoothstep(.54,.97,heat));
  fire+=vec3(1.22,1.09,.52)*smoothstep(.84,1.,heat)*smoothstep(.40,.85,strands.y);
  float film=edge*(1.-smoothstep(.87,1.,h))*max(body,core*.88);
  gl_FragColor=vec4(fire,film*(.64+.31*heat)*style.x*fireVisibility);
`;

// Rising smoke has a cool, moonlit cap. Facets turning toward the heat
// below catch its glow, while the core stays dense and absorbs light.
export const smokeGLSL=`
  vec2 q=v+vec2(-v.y*.14,.04);
  if(dot(q,q)>1.37||style.x<.004)discard;
  float tm=fireClock*.32;
  vec2 p=q*vec2(2.12,2.68)+vec2(41.*seed-tm,22.*seed-tm*1.7);
  vec4 folds=fireField(p);
  vec2 curl=vec2(folds.a-.5,.5-folds.b);
  vec4 detail=fireField(p*2.29+curl*2.25+folds.rg*.77-vec2(tm,.5*tm));
  vec2 fray=windField(p*5.72+detail.rg*1.31+curl);
  float mass=folds.r*.51+detail.r*.32+fray.r*.17;
  float rim=dot(q,q)+.97*(.48-mass);
  float opacity=(1.-smoothstep(.15,.91,rim))*(1.-smoothstep(.75,.995,max(abs(v.x),abs(v.y))));
  float slope=(folds.a-.5)*1.47+(detail.a-.5)*1.08+(fray.g-.5)*.29;
  float core=smoothstep(.3,.79,mass)*(1.-smoothstep(.08,.68,rim));
  float cap=smoothstep(-.05,.72,.33*v.y-slope);
  vec3 ash=mix(vec3(.009,.008,.012),vec3(.041,.042,.057),cap)*(1.-core*.48);
  float underlight=(1.-smoothstep(-.74,.72,v.y))*(1.-smoothstep(.06,.87,age));
  float lit=smoothstep(-.36,.58,slope+.23*rim);
  ash+=vec3(.51,.108,.022)*underlight*(.16+.69*lit+.47*rim)*(1.-core*.58);
  gl_FragColor=vec4(ash,opacity*style.x*(.64+.34*mass));
`;

export function createFireWeather(root){
  // The same ash volume follows the view, but each fleck follows its own
  // world-space path. No streaking when the camera switches between actors.
  const count=1680,geometry=new THREE.BufferGeometry();
  const samples=new Float32Array(count*3),random=cityRandom(31270);
  for(let i=0;i<samples.length;i++)samples[i]=random();
  geometry.setAttribute("position",new THREE.BufferAttribute(samples,3));
  const uniforms={clock:{value:0},weight:{value:0}};
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms,
    vertexShader:`
      uniform float clock,weight;
      varying vec4 dust;
      void main(){
        vec3 seed=position;
        float t=clock*(.76+seed.z*.74);
        vec2 swirl=vec2(cos(t*.91+seed.y*91.),sin(t*1.36+seed.x*13.));
        vec2 p=seed.xy*540.+vec2(10.,5.)*t+swirl*2.3;
        p=mod(p-cameraPosition.xz+270.,540.)-270.;
        float h=fract(seed.z-t*(.031+.019*seed.x));
        float y=h*334.+2.+swirl.x*1.8;
        vec4 mv=viewMatrix*vec4(cameraPosition.x+p.x,y,cameraPosition.z+p.y,1.);
        gl_Position=projectionMatrix*mv;
        float glow=step(.82,seed.y);
        float distanceFade=smoothstep(11.,42.,-mv.z)*(1.-smoothstep(154.,263.,length(p)));
        float alpha=weight*distanceFade*smoothstep(.0,.13,h)*(1.-smoothstep(.84,1.,h));
        vec3 color=mix(vec3(.41,.37,.37),vec3(4.2,.68,.073)*(.67+.3*swirl.x),glow);
        gl_PointSize=clamp((65.+145.*seed.z)/max(1.,-mv.z),1.,4.2);
        dust=vec4(color,alpha*(.34+.43*glow));
      }`,
    fragmentShader:`varying vec4 dust;
      void main(){
        vec2 p=gl_PointCoord-.5;
        gl_FragColor=vec4(dust.rgb,dust.a*(1.-smoothstep(.05,.27,dot(p,p))));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const ash=new THREE.Points(geometry,material);ash.name="Tokyo windblown ash";
  ash.frustumCulled=false;ash.visible=false;ash.renderOrder=13.5;root.add(ash);
  return function weather(camera,clock,detail,proximity){
    const altitude=camera.position.y;
    uniforms.clock.value=clock;
    uniforms.weight.value=proximity*(1-smooth(210,410,altitude));
    ash.visible=uniforms.weight.value>.012;
    if(ash.visible)geometry.setDrawRange(0,detail?count:585);
  };
}

// Hot gouges are independent of the world-space heat used for building light.
// Retain a bounded set on the street after their luminous cores have cooled.
export function createBurnMarks(root){
  const capacity=320,geom=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
  const born=new THREE.InstancedBufferAttribute(new Float32Array(capacity),1);
  geom.setAttribute("born",born);
  const mat=new THREE.ShaderMaterial({
    depthWrite:false,transparent:true,polygonOffset:true,polygonOffsetFactor:-2,
    uniforms:{clock:{value:0},fireNoiseMap:{value:fireNoise}},
    vertexShader:`attribute float born;varying vec2 coord;varying float age;
      uniform float clock;
      void main(){
        vec4 p=instanceMatrix*vec4(position,1.);
        age=clock-born;coord=uv*2.-1.;
        gl_Position=projectionMatrix*modelViewMatrix*p;
      }`,
    fragmentShader:`varying vec2 coord;varying float age;
      ${fireFieldGLSL}
      void main(){
        vec2 p=coord;
        vec2 n=windField(p*5.+vec2(27.,6.));
        float grit=heatNoise(p*21.+n);
        float r=length(p)+.3*(n.x-.5)+.10*(grit-.5);
        float core=1.-smoothstep(.09,.28,abs(r-.39)+.14*(.5-grit));
        float heat=exp(-age*.092)*(.63+.37*sin(n.y*18.+age*4.));
        vec3 color=vec3(.014,.009,.012)*(.41+grit)+vec3(3.8,.44,.018)*heat*(core*core+.38*step(.72,grit));
        gl_FragColor=vec4(color,.91*(1.-smoothstep(.46,.95,r)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh=new THREE.InstancedMesh(geom,mat,capacity),dummy=new THREE.Object3D();
  mesh.renderOrder=7.6;mesh.name="Tokyo molten tracks";mesh.count=0;mesh.frustumCulled=false;root.add(mesh);
  let next=0,first=0,generation=-1;
  return function updateMarks(damage,time){
    if(generation!==damage.generation){
      generation=damage.generation;next=first=mesh.count=0;
    }
    const impacts=damage.disaster?.impacts;
    if(!impacts)return;
    mat.uniforms.clock.value=time;
    let changed=false;
    const offset=damage.disaster.impactOffset;
    for(let i=Math.max(0,first-offset);i<impacts.length;i++){
      const e=impacts[i];
      if(e.kind!=="beam")continue;
      dummy.position.set(e.x,TOKYO.grade+.21,TOKYO.z-e.z);
      dummy.rotation.y=e.x*.23+e.z*.12;
      dummy.scale.set(e.radius*1.82,1,e.radius*1.6);
      dummy.updateMatrix();
      mesh.setMatrixAt(next,dummy.matrix);born.setX(next,e.t);
      mesh.count=Math.min(capacity,mesh.count+1);
      next=(next+1)%capacity;changed=true;
    }
    first=offset+impacts.length;
    if(changed)mesh.instanceMatrix.needsUpdate=born.needsUpdate=true;
  };
}
