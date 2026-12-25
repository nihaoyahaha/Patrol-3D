import * as THREE from "three";
import {smooth} from "./math.js";

// Author the blades in game units relative to the posed joints. Convert them
// back to bind space once so the entire crown, mantle and tail share one draw.
function buildPlates(mesh,{size,head,neck,chest,belly,hips,limbs,tail}){
  const positions=[],roots=[],facets=[],indices=[],weights=[];
  const skeleton=mesh.skeleton;
  function blade(bone,offset,direction,width,depth,delay){
    const index=skeleton.bones.indexOf(bone);
    const bind=mesh.bindMatrix.clone().invert()
      .multiply(skeleton.boneInverses[index].clone().invert())
      .multiply(bone.matrixWorld.clone().invert());
    const root=bone.getWorldPosition(new THREE.Vector3())
      .addScaledVector(new THREE.Vector3(...offset),1/size);
    const origin=root.clone().applyMatrix4(bind);
    const axis=new THREE.Vector3(...direction);
    const face=new THREE.Vector3().crossVectors(axis,new THREE.Vector3(0,1,0)).normalize();
    const across=new THREE.Vector3().crossVectors(face,axis).normalize();
    function corner(length,x,z){
      const p=root.clone().addScaledVector(axis,length/size)
        .addScaledVector(across,x*width/size).addScaledVector(face,z*depth/size);
      return {p:p.applyMatrix4(bind),length};
    }
    // Uneven bevels break up both silhouette and reflection near the tip.
    const ring=(t,r,slant)=>[
      corner(t+slant,r,0),corner(t,.14*r,r),corner(t-slant,-r,0),corner(t+.05,-.11*r,-r)
    ];
    const base=ring(0,.48,.02),waist=ring(.32,1,.06),cut=ring(.72,.66,.13);
    const tip=corner(1,-.24,.10);
    function triangle(a,b,c,shade){
      for(const [point,u] of [a,b,c]){
        positions.push(...point.p.toArray());
        roots.push(origin.x,origin.y,origin.z,delay);
        facets.push(point.length,u,shade);
        indices.push(index,0,0,0);
        weights.push(1,0,0,0);
      }
    }
    for(let i=0;i<4;i++){
      const j=(i+1)%4,shade=[.92,.38,.64,.25][i];
      for(const [a,b] of [[base,waist],[waist,cut]]){
        triangle([a[i],0],[a[j],1],[b[j],1],shade);
        triangle([a[i],0],[b[j],1],[b[i],0],shade*.77);
      }
      triangle([cut[i],0],[cut[j],1],[tip,.5],shade+.28);
    }
    triangle([base[0],0],[base[2],0],[base[1],0],.1);
    triangle([base[0],0],[base[3],0],[base[2],0],.1);
  }
  // Spine and tail grow first. Keep the existing beam sockets clear by
  // splitting the upper mantle into two banks outside the median plates.
  for(let i=1;i<tail.length;i++){
    const length=[0,32,30,26,23,20,19][i];
    const offset=[0,7,7,6,5,3,1][i];
    const back=[0,-18,-17,-13,-12,-11,-9][i];
    blade(tail[i],[0,offset,0],[i>4?5:0,length,back],length*.22,length*.105,.05*(6-i));
  }
  for(const sign of [-1,1]){
    blade(hips,[sign*10,1,-15],[sign*17,25,-34],9,4.5,.16);
    blade(belly,[sign*8,6,-9],[sign*24,42,-41],12,6,.22);
    blade(chest,[sign*7,5,-6],[sign*26,49,-37],13,6,.29);
    blade(neck,[sign*4,4,-3],[sign*18,35,-28],8,4,.36);
    const {arm,fore}=limbs[sign===1?0:1];
    blade(arm,[sign*4,3,-4],[sign*25,26,-24],11,6,.34);
    blade(arm,[sign*6,-2,-7],[sign*22,10,-28],10,5,.39);
    blade(arm,[sign*6,-6,-8],[sign*17,-2,-24],7,4,.45);
    blade(fore,[sign*3,1,2],[sign*10,7,-22],6,3,.39);
    blade(fore,[sign*2,-2,7],[sign*10,8,-12],4,2.5,.49);
    blade(head,[sign*3,3,1],[sign*11,25,-19],5.4,3.5,.50);
    blade(head,[sign*6,0,2],[sign*11,10,-17],4.6,3,.55);
    blade(head,[sign*6,-4,0],[sign*9,2,-12],3.4,2,.59);
    blade(tail[tail.length-1],[0,0,0],[sign*9+6,4,-17],4,2,.08);
  }
  blade(head,[0,6,1],[0,17,-6],4,2.5,.62);

  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute("plateRoot",new THREE.Float32BufferAttribute(roots,4));
  geometry.setAttribute("facet",new THREE.Float32BufferAttribute(facets,3));
  geometry.setAttribute("skinIndex",new THREE.Uint16BufferAttribute(indices,4));
  geometry.setAttribute("skinWeight",new THREE.Float32BufferAttribute(weights,4));
  geometry.computeVertexNormals();
  return geometry;
}

export function createAbyssArmor(mesh,joints){
  const level={value:0},power={value:0};
  const material=new THREE.MeshStandardMaterial({
    color:0x174369,metalness:.52,roughness:.26,side:THREE.DoubleSide
  });
  material.onBeforeCompile=shader=>{
    shader.uniforms.abyssLevel=level;
    shader.uniforms.abyssPower=power;
    shader.vertexShader=`
      uniform float abyssLevel;
      attribute vec4 plateRoot;
      attribute vec3 facet;
      varying vec3 vFacet;
    `+shader.vertexShader.replace("#include <begin_vertex>",`
      #include <begin_vertex>
      float growth=smoothstep(plateRoot.w,plateRoot.w+.36,abyssLevel);
      transformed=mix(plateRoot.xyz,transformed,growth);
      vFacet=facet;
    `);
    shader.fragmentShader="uniform float abyssPower; varying vec3 vFacet;\n"+
      shader.fragmentShader.replace("#include <emissivemap_fragment>",`
        #include <emissivemap_fragment>
        float depthTint=smoothstep(.1,.95,vFacet.x);
        float ridge=abs(vFacet.y-.5);
        float glint=smoothstep(.41,.5,ridge)*smoothstep(.05,.62,vFacet.x);
        float iceTip=smoothstep(.83,.99,vFacet.x);
        float cut=vFacet.x*2.6+vFacet.y*.36;
        float fracture=abs(fract(cut+.46*abs(fract(vFacet.y*1.5)-.5))-.5);
        float seam=(1.-smoothstep(.008,.029,fracture))*smoothstep(.2,.7,vFacet.x);
        vec3 gem=mix(vec3(.006,.011,.06),vec3(.01,.42,.73),depthTint)*vFacet.z;
        vec3 plasma=vec3(.08,1.5,2.4)*glint+vec3(.46,1.7,2.15)*iceTip;
        totalEmissiveRadiance+=abyssPower*(gem*(.77+.12*sin(45.*cut))+.72*plasma+vec3(.016,.25,.36)*seam);
      `);
  };
  material.customProgramCacheKey=()=>"patrol-abyss-plates";
  const plates=new THREE.SkinnedMesh(buildPlates(mesh,joints),material);
  plates.name="Abyss crystal mantle";
  plates.bind(mesh.skeleton,mesh.bindMatrix);
  plates.frustumCulled=false;
  plates.visible=false;
  mesh.add(plates);

  // Bind coordinates keep the angular veins attached to the skin through
  // a turn or a tail sweep. Preserve the intensity of the original fin map.
  function patchSkin(shader){
    shader.uniforms.abyssLevel=level;
    shader.uniforms.abyssPower=power;
    shader.vertexShader="varying vec3 vAbyssBind;\n"+shader.vertexShader.replace(
      "#include <begin_vertex>","#include <begin_vertex>\nvAbyssBind=position;");
    shader.fragmentShader="uniform float abyssLevel,abyssPower; varying vec3 vAbyssBind;\n"+
      shader.fragmentShader.replace("#include <lights_physical_fragment>",`
        if(abyssLevel>0.){
          vec3 p=vAbyssBind*vec3(4.7,5.2,4.2);
          vec3 seam=abs(fract(p+.32*abs(fract(p.zxy*2.7)-.5))-.5);
          float edgeDistance=abs(min(seam.x,seam.z)-seam.y);
          float width=max(.014,fwidth(edgeDistance)*.65);
          float veins=(1.-smoothstep(0.,width,edgeDistance))*(.014/width);
          float radiance=max(max(totalEmissiveRadiance.r,totalEmissiveRadiance.g),totalEmissiveRadiance.b);
          vec3 crystal=vec3(.018,.72,1.16)*(radiance+.65*veins)*abyssPower;
          totalEmissiveRadiance=mix(totalEmissiveRadiance,crystal,abyssLevel);
          diffuseColor.rgb*=mix(vec3(1.),vec3(.38,.83,1.25),abyssLevel);
          roughnessFactor=mix(roughnessFactor,.52,abyssLevel);
        }
        #include <lights_physical_fragment>
      `);
  }
  function update(titan,time,charge,defeat){
    level.value=titan.abyss?.level??0;
    plates.visible=level.value>0;
    if(!plates.visible)return;
    const attack=titan.attack;
    const special=attack?.spec.kind==="eruption"||attack?.spec.kind==="rend";
    const phase=special?time-attack.start-attack.spec.wind:0;
    const wind=special?smooth(-attack.spec.wind,-.08,phase)*(1-smooth(0,attack.spec.strike,phase)):0;
    const strike=special?Math.exp(-Math.abs(phase)*13):0;
    const surge=titan.abyss.active?0:Math.sin(level.value*Math.PI);
    power.value=(.86+.10*Math.sin(time*3.7)+.86*Math.max(charge,wind,surge)+strike*1.45)*(1-defeat);
  }
  return {patchSkin,update};
}

