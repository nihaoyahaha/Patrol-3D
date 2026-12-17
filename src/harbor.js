import * as THREE from "three";
import {assetUrl} from "./asset-url.js";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";

// A footprint can reach across several bins. Keep the 20 m margin in the index
// so a query for a whole airframe or a giant does not need a second lookup.
function buildingEnvelope(bounds){
  const bins=new Map(),size=120;
  for(let i=0;i<bounds.length;i+=5){
    const rect=bounds.slice(i,i+5);
    for(let x=Math.floor((rect[0]-20)/size);x<=Math.floor((rect[2]+20)/size);x++){
      for(let z=Math.floor((rect[1]-20)/size);z<=Math.floor((rect[3]+20)/size);z++){
        const key=x+","+z;
        if(!bins.has(key))bins.set(key,[]);
        bins.get(key).push(rect);
      }
    }
  }
  return function roof(x,z,radius=0){
    let height=-Infinity;
    const group=bins.get(Math.floor(x/size)+","+Math.floor(z/size));
    if(group)for(const [west,south,east,north,top] of group){
      if(x>=west-radius&&x<=east+radius&&z>=south-radius&&z<=north+radius)height=Math.max(top,height);
    }
    return height;
  };
}

function steamPlumes(scene,outlets){
  const geometry=new THREE.BufferGeometry(),points=[],seeds=[];
  for(let k=0;k<outlets.length;k+=3)for(let i=0;i<24;i++){
    points.push(outlets[k],outlets[k+1],-outlets[k+2]);
    seeds.push((i+.3*k)/24,i*2.39996);
  }
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(points,3));
  geometry.setAttribute("seed",new THREE.Float32BufferAttribute(seeds,2));
  const uniforms={clock:{value:0},height:{value:1}};
  const material=new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,
    vertexShader:`attribute vec2 seed;uniform float clock,height;varying float age,theta;
    void main(){
      age=fract(clock*.083+seed.x);theta=seed.y;
      vec3 wind=vec3(58.*age*age+cos(theta)*age*9.,63.*age,sin(theta)*age*11.-29.*age*age);
      vec4 mv=modelViewMatrix*vec4(position+wind,1.);
      gl_Position=projectionMatrix*mv;
      gl_PointSize=clamp(height*projectionMatrix[1][1]*(4.+age*15.)/max(1.,-mv.z),1.,128.);
    }`,
    fragmentShader:`varying float age,theta;
    void main(){
      vec2 p=gl_PointCoord*2.-1.;
      float rough=sin(p.x*8.+theta)*cos(p.y*6.-theta)*.08;
      float alpha=(1.-smoothstep(.11,1.,length(p)+rough))*sin(age*3.14159)*.18;
      gl_FragColor=vec4(mix(vec3(.32,.35,.36),vec3(.77,.81,.80),age),alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
  const steam=new THREE.Points(geometry,material);
  steam.frustumCulled=false;steam.renderOrder=4;scene.add(steam);
  return (time,height)=>{uniforms.clock.value=time;uniforms.height.value=height;};
}

export async function loadHarbor(scene,renderer){
  const {scene:root}=await new GLTFLoader().loadAsync(assetUrl("harbor.glb"));
  const aniso=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  let envelopes,outlets=[];
  root.traverse(node=>{
    if(node.userData.buildingBounds)envelopes=node.userData.buildingBounds;
    if(node.userData.stackOutlets)outlets=node.userData.stackOutlets;
    if(!node.isMesh)return;
    node.castShadow=node.receiveShadow=true;
    node.layers.enable(3);
    if(node.material.map)node.material.map.anisotropy=aniso;
  });
  if(!envelopes?.length)throw new Error("港区资产缺少建筑碰撞数据");
  const district=new THREE.Group();
  district.add(root);scene.add(district);
  return {root:district,roof:buildingEnvelope(envelopes),update:steamPlumes(district,outlets)};
}

// Render only the harbor's static scenery into a small reflected image.
// Reuse its original projection between updates, even as the aircraft moves.
export function harborReflection(renderer,scene,uniforms){
  const target=new THREE.WebGLRenderTarget(512,288,{depthBuffer:true});
  const mirror=new THREE.PerspectiveCamera(),look=new THREE.Vector3(),clear=new THREE.Color();
  const normal=new THREE.Vector3(0,1,0);
  mirror.layers.set(3);
  uniforms.portReflection.value=target.texture;
  let frames=1;
  return function reflect(camera,quality){
    const p=camera.position;
    if(p.y<.5||p.y>1250||Math.abs(p.x+420)>3100||Math.abs(p.z)>3000){
      uniforms.portWeight.value=0;return;
    }
    if(frames++%(quality>=2?5:3)&&uniforms.portWeight.value)return;
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.position.copy(p);mirror.position.y=.14-p.y;
    camera.getWorldDirection(look).reflect(normal).add(mirror.position);
    mirror.up.copy(camera.up).reflect(normal);
    mirror.lookAt(look);mirror.updateMatrixWorld();
    uniforms.portMatrix.value.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
    const background=scene.background,alpha=renderer.getClearAlpha(),old=renderer.getRenderTarget();
    renderer.getClearColor(clear);
    const update=renderer.shadowMap.autoUpdate,force=renderer.shadowMap.needsUpdate;
    renderer.shadowMap.autoUpdate=renderer.shadowMap.needsUpdate=false;
    scene.background=null;renderer.setClearColor(0,0);renderer.setRenderTarget(target);
    renderer.render(scene,mirror);
    renderer.setRenderTarget(old);renderer.setClearColor(clear,alpha);scene.background=background;
    renderer.shadowMap.autoUpdate=update;renderer.shadowMap.needsUpdate=force;
    uniforms.portWeight.value=1;
  };
}
