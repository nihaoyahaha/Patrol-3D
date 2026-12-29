import * as THREE from "three";
import {clamp,smooth,TAU} from "./math.js";

const peaks=22,spray=56,chipsPerPeak=3;
const capacity=peaks*(1+chipsPerPeak)+spray;

// Broad, skewed prisms with a broken shoulder below the cutting tip. Duplicate
// the edges so adjacent facets can reflect different shades of the night sky.
function iceGeometry(){
  const positions=[],facets=[];
  const outline=[[1,0,.81],[.48,.82,.3],[-.31,.93,.69],[-.94,.23,.22],
    [-.79,-.49,.54],[.04,-.87,.93],[.72,-.63,.41]];
  function ring(height,radius,slope){
    return outline.map(([x,z],i)=>[
      radius*x+height*.21,height+slope*(.58*x-.4*z+(i%2?.12:-.11)),radius*z-height*.13
    ]);
  }
  const rows=[ring(-.045,.88,0),ring(.21,1,.075),ring(.5,.84,.16),ring(.73,.52,.22)];
  function vertex(p,u,light){
    positions.push(...p);
    facets.push(u,p[1],light);
  }
  for(let i=0;i<outline.length;i++){
    const j=(i+1)%outline.length,shade=outline[i][2];
    for(let k=1;k<rows.length;k++){
      const a=rows[k-1],b=rows[k];
      vertex(a[i],0,shade);vertex(b[i],0,shade);vertex(b[j],1,shade);
      const cut=shade*(k===2?.87:1.19);
      vertex(a[i],0,cut);vertex(b[j],1,cut);vertex(a[j],1,cut);
    }
    const end=rows.at(-1);
    vertex(end[i],0,shade+.28);vertex([.55,1,.28],.5,shade+.28);vertex(end[j],1,shade+.28);
  }
  for(let i=1;i<outline.length-1;i++){
    vertex(rows[0][0],.5,.2);vertex(rows[0][i],.5,.2);vertex(rows[0][i+1],.5,.2);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute("facet",new THREE.Float32BufferAttribute(facets,3));
  geometry.setAttribute("iceState",new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3)
    .setUsage(THREE.DynamicDrawUsage));
  return geometry;
}

function iceMaterial(){
  return new THREE.ShaderMaterial({
    side:THREE.DoubleSide,
    vertexShader:`
      attribute vec3 facet,iceState;
      varying vec3 vFacet,vState,vStone;
      varying float vHeight;
      void main(){
        vFacet=facet;
        vState=iceState;
        vStone=position;
        vec4 local=instanceMatrix*vec4(position,1.);
        vHeight=local.y;
        gl_Position=projectionMatrix*modelViewMatrix*local;
      }`,
    fragmentShader:`
      varying vec3 vFacet,vState,vStone;
      varying float vHeight;
      void main(){
        // At subpixel slivers MSAA can interpolate outside a face.
        float u=clamp(vFacet.x,0.,1.), h=clamp(vFacet.y,0.,1.), light=vFacet.z;
        float flash=vState.x, collapse=vState.y, seed=vState.z;
        // Follow the crystal as it rises. A jagged fracture travels down
        // from each tip at the end of the damage window.
        vec3 p=vStone*vec3(1.8,4.3,1.8)+seed;
        vec3 cell=abs(fract(p+.41*abs(fract(p.zxy*1.7)-.5)+.1*abs(fract(p.yzx*6.)-.5))-.5);
        float seam=abs(cell.y-min(cell.x,cell.z));
        float width=max(.025,.58*fwidth(seam));
        float cracks=(1.-smoothstep(.0,width,seam))*(.025/width);
        float cut=1.12-h-1.25*collapse+.21*(cell.y-cell.x);
        if(vHeight<0. || cut<0.)discard;
        float rim=pow(abs(2.*u-1.),9.);
        float facets=abs(fract(2.5*h+.46*u+.27*cell.z)-.5);
        float inner=pow(1.-abs(2.*u-1.),3.)*(.55+.45*sin(21.*u+h*6.+seed));
        float tip=smoothstep(.59,1.,h);
        float base=exp(-max(vHeight,0.)*.098);
        vec3 dark=vec3(.007,.006,.083);
        vec3 blue=vec3(.006,.26,1.19);
        vec3 cyan=vec3(.018,1.25,2.86);
        vec3 white=vec3(.83,2.5,3.35);
        vec3 color=mix(dark,blue,clamp(light*.85+.65*facets-.32,0.,1.))*(.4+.76*h);
        color+=cyan*(.083*inner+.51*rim+cracks*(.39+collapse*1.4)+.48*tip*light);
        color+=white*(tip*tip*(.55+rim)+flash*(.028+.41*base+.15*rim));
        color+=cyan*(.13+.45*flash)*base;
        color+=white*(1.-smoothstep(.0,.073,cut))*step(.01,collapse);
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}

// The first gust rolls along the street; a second puff follows the breakup.
// Animate the spray from the attack clock, without retaining particle history.
function createPowder(){
  const material=new THREE.ShaderMaterial({
    uniforms:{age:{value:0},hazard:{value:0}},
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`
      uniform float age,hazard;
      varying vec2 q;
      varying float life,seed;
      void main(){
        float i=float(gl_InstanceID);
        seed=fract(i*.618034);
        float late=step(18.,i);
        life=clamp((age-late*hazard-.085*seed)/(.51+.16*seed-.17*late),0.,1.);
        float a=i*2.4;
        vec2 dir=vec2(sin(a),cos(a));
        vec2 radial=dir*(.5+(.87+.44*seed)*(1.-pow(1.-life,3.)));
        vec3 center=vec3(radial.x,.05+.36*life*(seed+.42),radial.y);
        vec4 p=modelViewMatrix*vec4(center,1.);
        q=position.xy;
        p.xy+=q*vec2(.54,.27)*(.36+.74*life+seed*.33)*length(modelMatrix[0].xyz);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec2 q;
      varying float life,seed;
      float hash(vec2 p){
        vec3 q3=fract(p.xyx*vec3(.1031,.103,.0973));
        q3+=dot(q3,q3.yzx+33.33);
        return fract((q3.x+q3.y)*q3.z);
      }
      float noise2d(vec2 p){
        vec2 cell=floor(p),f=smoothstep(vec2(0.),vec2(1.),fract(p));
        return mix(mix(hash(cell),hash(cell+vec2(1,0)),f.x),
                   mix(hash(cell+vec2(0,1)),hash(cell+1.),f.x),f.y);
      }
      void main(){
        vec2 p=q*vec2(4.,2.2)+seed*73.-vec2(0.,life*2.);
        float cloud=noise2d(p)*.62+noise2d(p*2.9)*.38;
        float alpha=smoothstep(0.,.21,life)*(1.-smoothstep(.28,1.,life));
        alpha*=max(0.,cloud-.13)*(1.-smoothstep(.03,.95,dot(q,q)));
        vec3 color=mix(vec3(.24,.93,1.65),vec3(.056,.32,.77),life);
        gl_FragColor=vec4(color,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mist=new THREE.InstancedMesh(new THREE.PlaneGeometry(2,2),material,30);
  mist.name="Ice impact mist";
  mist.visible=mist.frustumCulled=false;
  mist.renderOrder=9;
  return mist;
}

export function createEruption(scene){
  const mesh=new THREE.InstancedMesh(iceGeometry(),iceMaterial(),capacity);
  mesh.name="Abyss ice eruption";
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled=mesh.visible=false;
  scene.add(mesh);
  const state=mesh.geometry.attributes.iceState;
  const mist=createPowder();
  mesh.add(mist);
  const pose=new THREE.Object3D();
  function crystal(x,y,z,angle,tilt,spin,width,length,flash,collapse,seed){
    pose.position.set(x,y,z);
    pose.rotation.set(tilt,angle,spin,"YXZ");
    pose.scale.set(width,length,width*.77);
    pose.updateMatrix();
    state.setXYZ(mesh.count,flash,collapse,seed);
    mesh.setMatrixAt(mesh.count++,pose.matrix);
  }
  return function update(attack,phase,view){
    mist.visible=mesh.visible=false;
    mesh.count=0;
    if(!attack||phase<0||phase>=attack.spec.strike)return;
    const {target,radius,height,ground,spec}=attack;
    mesh.position.set(target[0],target[1],-target[2]);
    mist.scale.setScalar(radius);
    mist.material.uniforms.age.value=phase;
    mist.material.uniforms.hazard.value=spec.hazard;
    // Keep the main spire behind the defender, inside the original footprint.
    // The projection naturally goes to zero in a straight overhead shot.
    const rear=ground?radius*.53:0;
    // A single keystone, a staggered inner fan and an outward-breaking rim.
    // All times are relative to impact, including after a low frame-rate skip.
    for(let i=0;i<peaks;i++){
      const center=i===0,outer=i>7;
      const angle=outer?(i-8)*TAU/14+.21:i*TAU/7;
      const dx=Math.sin(angle),dz=Math.cos(angle);
      const seed=i*.618034%1;
      const age=phase-(center?0:outer?.065+.054*seed:.021+.043*seed);
      if(age<=0)continue;
      const front=ground&&!center?smooth(-.26,.62,dz*view.forward[2]-dx*view.forward[0]):0;
      const reach=center?0:outer?.63:.30;
      const spread=center?.035:outer?.34:.19+.24*seed;
      const x=center?view.forward[0]*rear:dx*radius*reach;
      const z=center?-view.forward[2]*rear:dz*radius*reach;
      const width=radius*(center?.42:outer?.14+seed*.075:.23+seed*.083);
      const high=height*(center?1:outer?.19+.27*seed:.49+.36*seed)*(1-.75*front);
      const tilt=Math.atan2(radius*spread,high);
      const lift=1-(1-clamp(age/.145,0,1))**2;
      const fall=phase-spec.hazard-.15*seed;
      const collapse=smooth(0,.32,fall);
      if(collapse<1){
        crystal(x,high*(lift-1)-1,z,angle,tilt,0,width,high/Math.cos(tilt),
          1-smooth(.01,.16,age),collapse,i*.743);
      }
      // As the fracture passes, chunks break off the actual leaning shaft.
      for(let j=0;j<chipsPerPeak;j++){
        const dt=fall-.054-j*.074;
        if(dt<=0||dt>=.32)continue;
        const h=.88-j*.28,a=angle+j*2.4;
        const size=width*(.22+.16*seed)*(1-smooth(.1,.32,dt));
        const r=radius*spread*h,travel=dt*radius*(1.16+seed);
        crystal(x+dx*r+Math.sin(a)*travel,high*h+dt*(36-630*dt),z+dz*r+Math.cos(a)*travel,
          a,tilt+dt*8,j+dt*5,size,size*(2.8+j),1-dt/.32,0,i+j);
      }
    }
    // Spinning fragments follow ballistic arcs from the floor.
    for(let i=0;i<spray;i++){
      const seed=i*.618034%1,a=i*2.4;
      const k=(phase-.11*seed)/(.49+.055*(i%7));
      if(k<=0||k>=1)continue;
      const size=radius*(.023+.046*seed)*(1-smooth(.54,1,k));
      const r=radius*(.18+seed*.54+k*(.96+.18*(i%6)));
      const y=4*k*(1-k)*Math.min(height,246)*(.18+.14*(i%7)+.17*seed);
      crystal(Math.sin(a)*r,y,Math.cos(a)*r,a,k*(4+6*seed),i+k*5,size,size*(2+i%4),1-k,0,i);
    }
    mesh.visible=mesh.count>0;
    mist.visible=mesh.visible&&phase<spec.hazard+.59;
    if(mesh.visible)mesh.instanceMatrix.needsUpdate=state.needsUpdate=true;
  };
}
