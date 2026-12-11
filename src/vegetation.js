import * as THREE from "three";
import {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";
import {clamp} from "./math.js";
import {hash} from "./terrain-noise.js";
import {FOLIAGE_SIZE,MATERIAL_SIZE} from "./terrain-materials.js";
import {baseFootprint} from "./airbase-layout.js";

const BARK=0,CANOPY=1,LEAF_SPRAY=2,NEEDLE_SPRAY=3;
const up=new THREE.Vector3(0,1,0);
const point=(x,y,z)=>new THREE.Vector3(x,y,z);

function colored(parts){
  const geometries=parts.map(([original,tone,tile],i)=>{
    const geometry=original.index?original.toNonIndexed():original;
    if(geometry!==original)original.dispose();
    const pos=geometry.getAttribute("position"),uv=geometry.getAttribute("uv");
    const colors=new Float32Array(pos.count*3),wood=new Float32Array(pos.count);
    const half=FOLIAGE_SIZE/2, span=half-10;
    for(let k=0;k<pos.count;k++){
      const y=pos.getY(k);
      const variation=Math.sin(k*7.87+i);
      const value=tile===undefined?clamp(.78+y*.096+variation*.043,.48,1.04):clamp(.82+y*.082+variation*.023,.65,1.13);
      for(let c=0;c<3;c++)colors[k*3+c]=tone[c]*value;
      if(tile===undefined)continue;
      const u=5+tile%2*half+uv.getX(k)*span;
      const v=5+Math.floor(tile/2)*half+uv.getY(k)*span;
      uv.setXY(k,u/FOLIAGE_SIZE,v/FOLIAGE_SIZE);
      wood[k]=tile===BARK?1:tile>=LEAF_SPRAY?-1:0;
    }
    geometry.setAttribute("color",new THREE.BufferAttribute(colors,3));
    if(tile!==undefined)geometry.setAttribute("wood",new THREE.BufferAttribute(wood,1));
    return geometry;
  });
  const merged=mergeGeometries(geometries);
  geometries.forEach(geometry=>geometry.dispose());
  return merged;
}

function crown(size,detail,seed){
  const g=new THREE.IcosahedronGeometry(size,detail);
  const coords=g.attributes.position;
  for(let i=0;i<coords.count;i++){
    const x=coords.getX(i),y=coords.getY(i),z=coords.getZ(i);
    const a=x/size,b=y/size,c=z/size;
    const ripple=Math.sin(a*12.8+b*9.1-c*11.9+seed)*.14
      +Math.sin(a*25.4-c*21.1+b*6.4-seed)*.11
      +Math.sin(a*5.2+c*4.7+seed)*.14;
    coords.setXYZ(i,x*(1+ripple),y*(1+ripple),z*(1+ripple));
  }
  g.computeVertexNormals();
  return g;
}

function limb(from,to,base,tip,sides){
  const axis=to.clone().sub(from);
  const g=new THREE.CylinderGeometry(tip,base,axis.length(),sides,1,true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up,axis.normalize()));
  return g.translate((from.x+to.x)/2,(from.y+to.y)/2,(from.z+to.z)/2);
}

function spray(from,to,width,tilt,fold){
  const direction=to.clone().sub(from).normalize();
  const across=point(direction.z,0,-direction.x).normalize().applyAxisAngle(direction,tilt);
  const vertices=[],uv=[],normals=[],indices=[];
  for(let row=0;row<3;row++){
    const center=from.clone().lerp(to,row*.5),radius=width*(row===1?1:.72);
    for(let col=0;col<3;col++){
      const side=col-1;
      const v=center.clone().addScaledVector(across,radius*side);
      v.y+=row===1?fold*(col===1?1:.36):0;
      vertices.push(...v.toArray());
      uv.push(col*.5,row*.5);
      normals.push(direction.x*.25,1,direction.z*.25);
      if(row<2&&col<2){
        const a=row*3+col,b=a+3;
        indices.push(a,a+1,b,a+1,b+1,b);
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  g.setAttribute("normal",new THREE.Float32BufferAttribute(normals,3));
  return g;
}

const broadBark=[.16,.105,.067],pineBark=[.151,.089,.051];

function broadleaf(near,street=false){
  const start=point(0,-.09,0),fork=point(.09,1.10,-.07),top=point(-.07,2.52,.1);
  const pieces=near?[
    [limb(start,point(-.025,.28,.02),.22,.12,7),broadBark,BARK],
    [limb(point(-.025,.27,.02),fork,.123,.083,7),broadBark,BARK],
    [limb(fork,top,.085,.018,7),broadBark,BARK]
  ]:[[limb(start,top,.15,.03,4),broadBark,BARK]];
  // Slanted fans spread across unequal branches and leave gaps around the trunk.
  const masses=[
    [-.73,1.94,.30,.66,1.10], [.66,2.06,-.24,.69,.88],
    [-.13,2.65,.10,.66,1.10], [-.13,2.26,-.70,.59,.91],
    [.48,2.44,.59,.54,1.04], [-.52,2.43,-.38,.51,1.01]
  ];
  if(!near)pieces.push([limb(fork,point(-.69,2.05,.22),.081,.027,4),broadBark,BARK],
    [limb(fork,point(.63,2.14,-.23),.075,.022,4),broadBark,BARK]);
  masses.forEach(([x,y,z,r,t],i)=>{
    if(!near&&!street&&i===5)return;
    const count=near?7:street?3:1;
    for(let j=0;j<count;j++){
      const a=j*2.49+i*1.29,n=hash(i+117,j-93);
      const spread=near||street?r*(.30+n*.56):0;
      const size=near?r*(.36+n*.29):street?r*(.61+n*.31):r;
      const g=crown(size,0,i*17+j*11);
      g.scale(1.15+n*.49,.51+n*.52,.94+n*.46).rotateZ((n-.45)*.62).rotateY(a);
      g.translate(x+Math.cos(a)*spread,y+(n-.48)*r*.55,z+Math.sin(a)*spread);
      const value=t*(.84+n*.34);
      pieces.push([g,[value,value*.96,value*.83],CANOPY]);
    }
    if(!near)return;
    const limbRoot=fork.clone().lerp(top,i<2?.0:.37);
    const elbow=point(x*.60,y-.38,z*.65),tip=point(x*1.26,y+.06,z*1.18);
    pieces.push([limb(limbRoot,elbow,.075,.046,5),broadBark,BARK],
      [limb(elbow,tip,.048,.015,5),broadBark,BARK]);
    const branchlet=point(x+.28*Math.cos(i*2),y+.24,z+.30*Math.sin(i*2));
    pieces.push([limb(elbow,branchlet,.035,.010,4),broadBark,BARK]);
    for(let j=0;j<6;j++){
      const a=i*2.4+j*2.38,seed=hash(i+75,j-19);
      const center=point(x,y-r*.10,z);
      const spread=r*(1.16+seed*.39),rise=r*(-.27+seed*1.33);
      const end=center.clone().add(point(Math.cos(a)*spread,rise,Math.sin(a)*spread));
      const origin=center.lerp(elbow,.44).add(point(Math.sin(a)*.14,0,Math.cos(a)*.14));
      const shade=t*(.70+.37*seed);
      pieces.push([spray(origin,end,r*(.69+seed*.27),(seed-.49)*3.65,.11),[shade,shade*.98,shade*.90],LEAF_SPRAY]);
    }
  });
  return colored(pieces);
}

export function streetTreeGeometry(detail=false){
  const geometry=broadleaf(false,detail);
  const pos=geometry.getAttribute("position"),color=geometry.getAttribute("color"),wood=geometry.getAttribute("wood");
  const upper=new THREE.Color(0x69834d),lower=new THREE.Color(0x283e32),bark=new THREE.Color(0x65503f);
  const tint=new THREE.Color();
  for(let i=0;i<pos.count;i++){
    if(wood.getX(i)>0)tint.copy(bark).multiplyScalar(.78+.32*clamp(pos.getY(i)/1.7,0,1));
    else{
      const light=clamp((pos.getY(i)-1.05)*.56+Math.sin(pos.getX(i)*12+pos.getZ(i)*9)*.14,0,1);
      tint.copy(lower).lerp(upper,light).multiplyScalar(.82+.16*color.getX(i));
    }
    color.setXYZ(i,tint.r,tint.g,tint.b);
  }
  geometry.deleteAttribute("wood");
  return geometry;
}

function pineTier(radius,height,seed){
  const g=new THREE.CylinderGeometry(.035,radius,height,8,2,true);
  const p=g.getAttribute("position");
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),a=Math.atan2(z,x);
    const skirt=clamp(.5-y/height,0,1),wave=Math.cos(a*4+seed*.38)*.19+Math.sin(a*3+seed)*.13;
    const taper=1+skirt*wave;
    p.setXYZ(i,x*taper,y+radius*skirt*(.11-wave*.75),z*taper);
  }
  g.computeVertexNormals();
  return g;
}

function conifer(near){
  const pieces=[[limb(point(0,-.08,0),point(.07,2.93,-.04),.132,.011,near?7:4),pineBark,BARK]];
  const levels=near?6:3;
  for(let i=0;i<levels;i++){
    const h=i/(levels-1),radius=1.10-.94*h,y=.84+h*2.02;
    const tone=.72+h*.35;
    if(!near){
      const mass=pineTier(1.10-.83*h,1.17-h*.20,i);
      pieces.push([mass.rotateY(i*.71).translate(0,1.08+h*1.63,0),[tone,tone*1.05,tone*.89],CANOPY]);
      continue;
    }
    const center=point(.08*Math.sin(i*.91),y,.055*Math.sin(i*2.14));
    const mass=crown(1,0,i*14).scale(radius*.23,.29-h*.09,radius*.25);
    pieces.push([mass.rotateY(i*.87).translate(center.x,y+.24,center.z),[tone*.83,tone*.91,tone*.76],CANOPY]);
    const count=i===levels-1?5:7;
    for(let j=0;j<count;j++){
      const seed=hash(i-81,j+28),angle=i*2.399+j/count*6.283+(seed-.5)*.56;
      const length=radius*(.72+seed*.52),dx=Math.cos(angle),dz=Math.sin(angle);
      const origin=center.clone().add(point(dx*.027,(seed-.5)*.22,dz*.027));
      const elbow=origin.clone().add(point(dx*length*.63,-.15*(1-h),dz*length*.63));
      const tip=origin.clone().add(point(dx*length,.14*h-.16*(1-seed),dz*length));
      const green=tone*(.85+seed*.32);
      if(i<3)pieces.push([limb(origin,elbow,.029,.010,4),pineBark,BARK]);
      pieces.push([spray(origin,tip,radius*(.30+seed*.14),(seed-.5)*1.8,-radius*.12),[green,green*1.06,green*.88],NEEDLE_SPRAY]);
      if(i<4){
        const side=(j%2?1:-1)*.48;
        const offshoot=tip.clone().add(point(-dx*.20+dz*side,.14+seed*.15,-dz*.20-dx*side).multiplyScalar(radius));
        pieces.push([spray(origin.clone().lerp(elbow,.45),offshoot,radius*.315,-.96+seed*1.92,.12),[green,green*1.10,green*.88],NEEDLE_SPRAY]);
      }
    }
  }
  return colored(pieces);
}

function boulder(near){
  const g=crown(1,near?1:0,8);
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    p.setXYZ(i,x+z*.21,Math.max(-.42,y*.81)+(x+z)*.13,z);
  }
  g.computeVertexNormals();
  return colored([[g,[.89,.86,.83]]]);
}

const autumn=[0x844334,0xa35130,0xb46032,0xb2783c,0xa78a49,0xc5a058,0x8f6542,0x7b794b];
const pine=[0x557b56,0x628652,0x51795d,0x6d8551];
const rocks=[0x6b6372,0x8a7d76,0x6c6979,0xa08c77];

export function createVegetation(scene,ground,materials,sunDir){
  const leafMap=new THREE.DataTexture(materials.foliage,FOLIAGE_SIZE,FOLIAGE_SIZE,THREE.RGBAFormat);
  leafMap.minFilter=THREE.LinearMipmapLinearFilter;
  leafMap.magFilter=THREE.LinearFilter;
  leafMap.generateMipmaps=true;
  leafMap.needsUpdate=true;
  const leafNormal=new THREE.DataTexture(materials.foliageNormals,FOLIAGE_SIZE,FOLIAGE_SIZE,THREE.RGBAFormat);
  leafNormal.minFilter=leafMap.minFilter;
  leafNormal.magFilter=leafMap.magFilter;
  leafNormal.generateMipmaps=true;
  leafNormal.needsUpdate=true;
  const trees=new THREE.MeshLambertMaterial({vertexColors:true});
  const midTrees=new THREE.MeshLambertMaterial({vertexColors:true,map:leafMap,color:new THREE.Color(1.20,1.20,1.20)});
  const closeTrees=new THREE.MeshLambertMaterial({vertexColors:true,map:leafMap,normalMap:leafNormal,
    normalScale:new THREE.Vector2(.68,.68),alphaTest:.33,side:THREE.DoubleSide,shadowSide:THREE.DoubleSide,
    color:new THREE.Color(1.11,1.11,1.11)});
  closeTrees.alphaToCoverage=true;
  function shadeTrees(shader){
    shader.uniforms.canopySun={value:sunDir};
    shader.vertexShader=shader.vertexShader
      .replace("#include <color_pars_vertex>","#include <color_pars_vertex>\nattribute float wood;\nvarying float vLeaf;")
      .replace("#include <color_vertex>",`#include <color_vertex>
        vColor.xyz = mix(vColor.xyz, color, max(wood, 0.0));
        vLeaf = 1.0 - max(wood, 0.0);`);
    shader.fragmentShader=shader.fragmentShader
      .replace("#include <normal_pars_fragment>","#include <normal_pars_fragment>\nvarying float vLeaf;\nuniform vec3 canopySun;")
      .replace("#include <opaque_fragment>",`
        vec3 lightDir = normalize(mat3(viewMatrix) * canopySun);
        float forwardScatter = pow(max(dot(normalize(vViewPosition),-lightDir),0.0),3.0);
        float transmission = .045 + .59 * forwardScatter * (.47 + .53 * abs(dot(normal,lightDir)));
        outgoingLight += diffuseColor.rgb * vec3(1.32,.83,.36) * transmission * vLeaf;
        #include <opaque_fragment>`);
  }
  trees.onBeforeCompile=midTrees.onBeforeCompile=closeTrees.onBeforeCompile=shadeTrees;
  const rockOffset=3*MATERIAL_SIZE*MATERIAL_SIZE*4;
  const rockPixels=new Uint8Array(MATERIAL_SIZE*MATERIAL_SIZE*4);
  for(let i=0;i<rockPixels.length;i+=4){
    for(let c=0;c<3;c++)rockPixels[i+c]=Math.min(255,126+materials.albedo[rockOffset+i+c]*2.65);
    rockPixels[i+3]=255;
  }
  const rockMap=new THREE.DataTexture(rockPixels,MATERIAL_SIZE,MATERIAL_SIZE,THREE.RGBAFormat);
  rockMap.minFilter=THREE.LinearMipmapLinearFilter;
  rockMap.magFilter=THREE.LinearFilter;
  rockMap.wrapS=rockMap.wrapT=THREE.RepeatWrapping;
  rockMap.repeat.set(2.6,2.1);
  rockMap.generateMipmaps=true;rockMap.needsUpdate=true;
  const rockMaterial=new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true,map:rockMap});
  const prototypes=[
    [broadleaf(true),broadleaf(false),closeTrees,trees],
    [conifer(true),conifer(false),closeTrees,trees],
    [boulder(true),boulder(false),rockMaterial,rockMaterial]
  ];
  const detail=createUnderstory(scene,ground,materials.grass,rockMaterial);
  const contact=forestContactMap(sunDir,ground);
  const dummy=new THREE.Object3D(),tint=new THREE.Color(),patches=new Map(),shown=new Set();
  const stride=19.5,cells=30,tileSize=cells*stride;
  const root=new THREE.Group();root.name="Instanced vegetation and rocks";scene.add(root);
  let lastX=Infinity,lastZ=Infinity, detailCell="";
  function cellObjects(cx,cz){
    const points=[[],[],[]];
    for(let j=0;j<cells;j++)for(let i=0;i<cells;i++){
      const gx=cx*cells+i,gz=cz*cells+j,seed=hash(gx,gz);
      if(seed<.135)continue;
      const second=hash(gx+371,gz-492);
      const x=(gx+.12+hash(gx*3+8,gz)*.76)*stride;
      const z=(gz+.12+hash(gx,gz*4+13)*.76)*stride;
      if(baseFootprint(x,z,13))continue;
      const h=ground(x,z);
      if(h<-4||h>684)continue;
      const grade=Math.hypot(ground(x+8,z)-ground(x-8,z),ground(x,z+8)-ground(x,z-8))/16;
      const grove=hash(Math.floor((gx+1)/8),Math.floor((gz+2)/8));
      const micro=hash(Math.floor(gx/3)+91,Math.floor(gz/3)-117);
      const littoral=h<19,rockiness=grade>.55||h>452;
      if((littoral&&seed>.83-micro*.17||rockiness&&seed>.94-micro*.075)&&second>.26){
        const r=hash(gx-87,gz+941);
        const size=(littoral?1.35:2.2)+r*r*(littoral?6.9:9.5)+(r>.93?3.8:0);
        points[2].push({x,y:h-.08*size,z,seed,rx:size*(.64+second*.61),ry:size*(.41+grove*.37),
          rz:size*(.71+micro*.51),palette:rocks,hue:second,keep:r>.38});
        continue;
      }
      if(h<9||h>538||grade>.72||seed<.97-.72*grove-.25*micro)continue;
      const fir=h>314?second>.15:grove>.81?second>.39:second>.905;
      const size=3.1+Math.pow(hash(gx*11+6,gz*13),1.55)*(fir?6.8:6.3);
      points[fir?1:0].push({x,y:h-.076*size,z,seed,rx:size*(.85+micro*.42),ry:size*(.83+seed*.42),
        rz:size*(.91+second*.25),palette:fir?pine:autumn,hue:grove*.65+second*.35,keep:second>.31});
    }
    return points;
  }
  function applyInstance(mesh,index,p){
    const {x,y,z,seed,rx,ry,rz,palette,hue}=p;
    dummy.position.set(x,y,-z);
    dummy.rotation.set((seed-.5)*.17,seed*6.283,(hue-.5)*.14);
    dummy.scale.set(rx,ry,rz);
    dummy.updateMatrix();
    mesh.setMatrixAt(index,dummy.matrix);
    mesh.setColorAt(index,tint.setHex(palette[Math.min(palette.length-1,Math.floor(hue*palette.length))])
      .multiplyScalar(.66+hash(Math.floor(x),Math.floor(z))*.48));
  }
  function makeLevel(tile,level){
    const group=new THREE.Group(),batches=[];
    group.name=level===0?"Near vegetation tile":"Far vegetation tile";
    for(let kind=0;kind<prototypes.length;kind++){
      const points=level===0?tile.points[kind]:tile.points[kind].filter(p=>p.keep);
      const [close,far,nearMaterial,farMaterial]=prototypes[kind];
      if(!points.length)continue;
      const detail=level===0&&kind<2;
      const mesh=new THREE.InstancedMesh(level===0&&!detail?close:far,detail?midTrees:farMaterial,points.length);
      mesh.castShadow=mesh.receiveShadow=level===0;
      for(let i=0;i<points.length;i++)applyInstance(mesh,i,points[i]);
      mesh.computeBoundingSphere();group.add(mesh);
      if(!detail)continue;
      const leafMesh=new THREE.InstancedMesh(close,nearMaterial,points.length);
      leafMesh.name="Detailed canopy";
      leafMesh.castShadow=leafMesh.receiveShadow=true;
      // Set a bound for the whole tile once. The instance subset changes as the camera flies past.
      leafMesh.boundingSphere=mesh.boundingSphere.clone();
      leafMesh.boundingSphere.radius+=12;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      leafMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      leafMesh.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(points.length*3),3).setUsage(THREE.DynamicDrawUsage);
      leafMesh.visible=false;group.add(leafMesh);
      batches.push({points,mesh,leafMesh,near:[]});
    }
    root.add(group);
    return {group,batches};
  }
  function updateDetail(x,y,z){
    const step=45, ix=Math.floor(x/step),iy=Math.floor(y/step),iz=Math.floor(z/step);
    const key=ix+"/"+iy+"/"+iz;
    if(key===detailCell)return;
    detailCell=key;
    const eyeX=(ix+.5)*step,eyeY=(iy+.5)*step,eyeZ=(iz+.5)*step;
    for(const {batches} of shown)for(const {points,mesh,leafMesh,near} of batches){
      let closeCount=0, midCount=0;
      for(let i=0;i<points.length;i++){
        const p=points[i];
        const distanceSquared=(p.x-eyeX)**2+(p.y+p.ry*1.75-eyeY)**2+(p.z-eyeZ)**2;
        const limit=near[i]?255:213;
        near[i]=distanceSquared<limit*limit;
        if(near[i])applyInstance(leafMesh,closeCount++,p);
        else applyInstance(mesh,midCount++,p);
      }
      for(const [object,count] of [[mesh,midCount],[leafMesh,closeCount]]){
        object.count=count;
        object.visible=count>0;
        if(count){
          object.instanceMatrix.needsUpdate=true;
          object.instanceColor.needsUpdate=true;
        }
      }
    }
  }
  function update(x,y,z){
    detail.update(x,y,z);
    const cx=Math.floor(x/tileSize),cz=Math.floor(z/tileSize);
    if(cx===lastX&&cz===lastZ){updateDetail(x,y,z);return;}
    lastX=cx;lastZ=cz;detailCell="";
    for(const {group} of shown)group.visible=false;
    shown.clear();
    const active=new Set(), rooted=[];
    for(let dz=-4;dz<=4;dz++)for(let dx=-4;dx<=4;dx++){
      const distance=Math.hypot(dx,dz);
      if(distance>4.6)continue;
      const gx=cx+dx,gz=cz+dz,key=gx+"/"+gz;
      const tile=patches.get(key)||{points:cellObjects(gx,gz),levels:[]};
      const level=distance<1.8?0:1;
      const batch=tile.levels[level]||=makeLevel(tile,level);
      patches.delete(key);patches.set(key,tile);active.add(key);
      batch.group.visible=true;shown.add(batch);
      if(distance<2.9)rooted.push(...tile.points[0],...tile.points[1],...tile.points[2]);
    }
    contact.update(cx*tileSize+tileSize*.5,cz*tileSize+tileSize*.5,rooted);
    updateDetail(x,y,z);
    for(const [key,tile] of patches){
      if(patches.size<=92)break;
      if(active.has(key))continue;
      for(const batch of tile.levels){
        if(!batch)continue;
        batch.group.traverse(object=>{if(object.isInstancedMesh)object.dispose();});
        batch.group.removeFromParent();
      }
      patches.delete(key);
    }
  }
  return {update,contact};
}

function forestContactMap(sunDir,ground){
  const size=1024, extent=2850, data=new Uint8Array(size*size*2);
  const map=new THREE.DataTexture(data,size,size,THREE.RGFormat);
  map.minFilter=map.magFilter=THREE.LinearFilter;
  const origin=new THREE.Vector2();
  const texels=size/extent;
  function stamp(px,pz,radius,strength,channel){
    const x=(px-origin.x)*texels-.5,z=(pz-origin.y)*texels-.5,r=radius*texels;
    for(let j=Math.max(0,Math.ceil(z-r));j<=Math.min(size-1,Math.floor(z+r));j++){
      for(let i=Math.max(0,Math.ceil(x-r));i<=Math.min(size-1,Math.floor(x+r));i++){
        const fall=1-((x-i)**2+(z-j)**2)/(r*r);
        if(fall<=0)continue;
        const k=(j*size+i)*2+channel;
        data[k]=Math.max(data[k],Math.round(255*strength*fall*fall));
      }
    }
  }
  function update(cx,cz,points){
    origin.set(cx-extent*.5,-cz-extent*.5);
    data.fill(0);
    for(const p of points){
      const isRock=p.palette===rocks;
      const radius=isRock?Math.max(3.8,p.rx*1.22):4.7+p.rx*.39;
      stamp(p.x,-p.z,radius,isRock?.65:.88,0);
      if(isRock)continue;
      const h=p.ry*2.53;
      let distance=h/sunDir.y;
      // Find the projected crown on the hillside before adding the distant soft shadow.
      for(let t=distance*.20;t<distance;t+=distance*.125){
        const x=p.x-sunDir.x*t,z=p.z+sunDir.z*t;
        if(ground(x,z)>p.y+h-sunDir.y*t){distance=t;break;}
      }
      stamp(p.x-sunDir.x*distance,-p.z-sunDir.z*distance,5.8+p.rx*1.27,.71,1);
    }
    map.needsUpdate=true;
  }
  return {map,origin,extent,update};
}

function createUnderstory(scene,ground,textureData,rockMat){
  const root=new THREE.Group();
  root.name="Grass tufts, scrub and scree";
  scene.add(root);
  const grassMap=new THREE.DataTexture(textureData,96,96,THREE.RGBAFormat);
  grassMap.minFilter=THREE.LinearMipmapLinearFilter;
  grassMap.magFilter=THREE.LinearFilter;
  grassMap.generateMipmaps=true;grassMap.needsUpdate=true;
  const grassParts=[];
  for(let i=0;i<3;i++){
    const g=new THREE.PlaneGeometry(2.25,1.05).translate(0,.49,0).rotateY(i*Math.PI/3);
    grassParts.push(g);
    const n=g.attributes.normal;
    for(let j=0;j<n.count;j++)n.setXYZ(j,0,1,0);
  }
  const grass=mergeGeometries(grassParts);
  grassParts.forEach(g=>g.dispose());
  const bush=colored(Array.from({length:5},(_,i)=>{
    const a=i*2.4,r=hash(i-5,8),g=crown(.47+r*.17,0,i+9);
    g.scale(1.15,.53+r*.30,1).rotateY(a).translate(Math.cos(a)*.50,.39+r*.25,Math.sin(a)*.50);
    return [g,[.89+r*.20,.87+r*.17,.75+r*.13]];
  }));
  const stone=boulder(false);
  const grassMat=new THREE.MeshLambertMaterial({map:grassMap,side:THREE.DoubleSide,alphaTest:.27,alphaToCoverage:true});
  grassMat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace("#include <normal_fragment_begin>",
      "#include <normal_fragment_begin>\nnormal *= faceDirection;");
  };
  const bushMat=new THREE.MeshLambertMaterial({vertexColors:true});

  const models=[[grass,grassMat],[bush,bushMat],[stone,rockMat]];
  const palettes=[[0xa39b58,0x8c8e52,0xa39952,0x81844a],[0x795836,0x846a39,0x9a692f,0x6b713f],rocks];
  const grid=112, spacing=4, cells=grid/spacing, cache=new Map();
  const transform=new THREE.Object3D(),color=new THREE.Color();
  let last="";
  function generate(cx,cz){
    const points=[[],[],[]];
    for(let i=0;i<cells;i++)for(let j=0;j<cells;j++){
      const gx=cx*cells+i,gz=cz*cells+j,r=hash(gx-511,gz+97);
      const growth=hash(Math.floor(gx/5),Math.floor(gz/5));
      const x=(gx+.13+hash(gx,gz)*.73)*spacing,z=(gz+.1+hash(gx+8,gz*5)*.78)*spacing;
      if(baseFootprint(x,z,2.5))continue;
      const h=ground(x,z);
      if(h<-1.2||h>581)continue;
      const grade=Math.hypot(ground(x+4,z)-ground(x-4,z),ground(x,z+4)-ground(x,z-4))/8;
      const rockiness=h<11||grade>.44||h>372;
      let kind=0;
      if(rockiness&&r>.84-growth*.11)kind=2;
      else if(h>10&&grade<.55&&r>.934&&growth>.44)kind=1;
      else if(h<4||grade>.55||h>448||r>.32+growth*.36)continue;
      points[kind].push({x,y:h,z,grade,seed:hash(gx+89,gz-3)});
    }
    const group=new THREE.Group();
    group.position.set(cx*grid,0,-cz*grid);
    for(let kind=0;kind<3;kind++){
      const [geometry,material]=models[kind], sample=points[kind];
      if(!sample.length)continue;
      const mesh=new THREE.InstancedMesh(geometry,material,sample.length);
      mesh.name=["Crossed meadow blades","Low scrub","Shore scree"][kind];
      mesh.receiveShadow=true;
      mesh.castShadow=kind!==0;
      sample.forEach(({x,y,z,grade,seed},i)=>{
        const scale=kind===0?.49+seed*.89:kind===1?1.10+seed*2.30:.38+seed**2*2.85;
        transform.position.set(x-cx*grid,y-(kind===0?.18:kind===1?.23:.09*scale),-z+cz*grid);
        transform.rotation.set((seed-.5)*grade,seed*6.283,(.5-seed)*grade);
        transform.scale.set(scale,scale*(.76+.31*seed),scale*(.76+.24*seed));
        transform.updateMatrix();
        mesh.setMatrixAt(i,transform.matrix);
        mesh.setColorAt(i,color.setHex(palettes[kind][Math.floor(seed*3.999)]).multiplyScalar(.73+seed*.42));
      });
      mesh.computeBoundingSphere();group.add(mesh);
    }
    root.add(group);
    return group;
  }
  function update(x,y,z){
    const cx=Math.floor(x/grid),cz=Math.floor(z/grid);
    const high=y-ground(x,z)>238;
    const key=cx+"/"+cz+"/"+high;
    if(key===last)return;
    last=key;root.visible=!high;
    if(high)return;
    const active=new Set();
    for(let dz=-2;dz<=2;dz++)for(let dx=-2;dx<=2;dx++){
      if(Math.abs(dx)+Math.abs(dz)>3)continue;
      const xx=cx+dx,zz=cz+dz,id=xx+"/"+zz;
      const tile=cache.get(id)||generate(xx,zz);
      cache.delete(id);cache.set(id,tile);active.add(id);
    }
    for(const [id,tile] of cache){
      tile.visible=active.has(id);
      if(cache.size<=37||tile.visible)continue;
      tile.children.forEach(mesh=>mesh.dispose());
      tile.removeFromParent();cache.delete(id);
    }
  }
  return {update};
}
