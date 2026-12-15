import * as THREE from "three";
import {smooth} from "./math.js";
import {TOKYO} from "./tokyo-layout.js";

// A post, its arm, the lights and their reflections live in different city batches.
// Keep the original instance matrices so the whole assembly pivots at the pavement.
export function createStreetImpact(lists){
  const fixtures=[],falling=[],powered=[],buckets=new Map(),dirty=new Set();
  const names=Object.keys(lists),tile=96;
  const bucket=(x,z)=>x+z*1024;
  const point=new THREE.Vector3(),offset=new THREE.Vector3(),color=new THREE.Color();
  const rotation=new THREE.Matrix4(),matrix=new THREE.Matrix4();
  let generation=-1,seen=0,nextPower=0;

  function register(kind,x,y,z){
    const group={kind,x,z:TOKYO.z+z,pivot:new THREE.Vector3(x,y,-z),body:[],glow:[],
      cut:null,level:1,grid:1,at:Infinity};
    const key=bucket(Math.floor(x/tile),Math.floor(group.z/tile));
    if(!buckets.has(key))buckets.set(key,[]);
    buckets.get(key).push(group);
    fixtures.push(group);
    if(kind!=="tree")powered.push(group);
    return group;
  }
  function start(kind,x,z,cut=null){
    const group=register(kind,x,TOKYO.grade,z);
    group.cut=cut;
    const ranges=names.map(name=>({name,begin:lists[name].length}));
    return ()=>{
      for(const r of ranges)r.end=lists[r.name].length;
      group.ranges=ranges;
    };
  }
  function part(mesh,i){
    const rest=new THREE.Matrix4();
    mesh.getMatrixAt(i,rest);
    return {mesh,i,rest};
  }
  function trees(mesh,items){
    items.forEach(({x,y,z,shadowIndex},i)=>{
      const g=register("tree",x,y,z);
      g.body.push(part(mesh,i));
      g.shadowIndex=shadowIndex;
    });
  }
  function bind(meshes){
    for(const g of fixtures){
      if(g.kind==="tree"){
        g.shadow=part(meshes.contacts,g.shadowIndex);
        continue;
      }
      for(const {name,begin,end} of g.ranges)for(let i=begin;i<end;i++){
        const mesh=meshes[name];
        if(name!=="haze"&&g.kind!=="pool")g.body.push(part(mesh,i));
        if(name==="lights"||name==="haze")g.glow.push({mesh,i,tint:new THREE.Color(lists[name][i].color)});
      }
      g.ranges=null;
    }
  }
  function changed(attr,i){
    // Avoid uploading the full city when only a few instances have moved.
    const n=attr.itemSize;
    if(!attr.updateRanges.length)attr.addUpdateRange(i*n,n);
    else{
      const r=attr.updateRanges[0],end=Math.max(r.start+r.count,(i+1)*n);
      r.start=Math.min(r.start,i*n);
      r.count=end-r.start;
    }
    dirty.add(attr);
  }
  function place(part,m){
    part.mesh.setMatrixAt(part.i,m);
    changed(part.mesh.instanceMatrix,part.i);
  }
  function power(g,level){
    if(g.level===level)return;
    g.level=level;
    for(const {mesh,i,tint} of g.glow){
      mesh.setColorAt(i,color.copy(tint).multiplyScalar(level));
      changed(mesh.instanceColor,i);
    }
  }
  // Limit rotation at first contact with the ground. Skip the embedded base of
  // the pole/trunk. Allow foliage to compress slightly as the crown lands.
  function contactAngle(g){
    let slope=Infinity;
    for(const {mesh,rest} of g.body){
      const vertices=mesh.geometry.attributes.position;
      for(let i=0;i<vertices.count;i++){
        point.fromBufferAttribute(vertices,i).applyMatrix4(rest).sub(g.pivot);
        const reach=point.dot(g.direction);
        if(point.y>1&&reach>0)slope=Math.min(slope,point.y/reach);
      }
    }
    return Math.min(1.565,Math.atan(slope)+(g.kind==="tree"?.125:0));
  }
  function shock({x,z,t,radius,kind}){
    const range=radius+16;
    for(let u=Math.floor((x-range)/tile);u<=Math.floor((x+range)/tile);u++){
      for(let v=Math.floor((z-range)/tile);v<=Math.floor((z+range)/tile);v++){
        const groups=buckets.get(bucket(u,v));
        if(!groups)continue;
        for(const g of groups){
          if(g.at!==Infinity)continue;
          const dx=g.x-x,dz=g.z-z,distance=Math.hypot(dx,dz);
          const tree=g.kind==="tree",signal=g.kind==="signal";
          const arm=signal?Math.sign(g.x)*Math.min(15,Math.max(0,dx*Math.sign(g.x))):0;
          if(Math.hypot(dx-arm,dz)>radius+(tree?3:1))continue;
          const variation=Math.sin(g.x*23.6+g.z*7.7);
          g.at=t+Math.min(.19,distance*.002)+.04*(1+variation);
          if(!g.body.length)continue;
          // Long horizontal crossarms topple along the road axis to keep
          // both ends touching down together.
          const a=Math.atan2(signal?0:dx,dz)+variation*(signal?.035:.18);
          g.direction=new THREE.Vector3(Math.sin(a),0,-Math.cos(a));
          g.axis=new THREE.Vector3(g.direction.z,0,-g.direction.x);
          g.angle=contactAngle(g);
          g.duration=(tree?.68:.51)*(kind==="tail"||kind==="rush"?.72:1)+variation*.095;
          falling.push(g);
        }
      }
    }
  }
  function update({time,cityDamage,disaster,streetSweep}){
    if(generation!==cityDamage.generation){
      for(const g of fixtures){
        if(g.at!==Infinity){
          for(const p of g.body)place(p,p.rest);
          if(g.shadow)place(g.shadow,g.shadow.rest);
        }
        power(g,1);g.at=Infinity;g.grid=1;
      }
      generation=cityDamage.generation;
      seen=falling.length=0;nextPower=-1;
    }
    const {impacts,impactOffset}=disaster;
    for(let i=Math.max(0,seen-impactOffset);i<impacts.length;i++)shock(impacts[i]);
    seen=impactOffset+impacts.length;
    for(let i=falling.length-1;i>=0;i--){
      const g=falling[i],age=(time-g.at)/g.duration;
      if(age<0)continue;
      const bounce=age>1?.065*Math.abs(Math.sin((age-1)*22))*Math.max(0,1-(age-1)*3):0;
      const u=Math.min(1,age),angle=g.angle*(u*(.22+.78*u)-bounce);
      rotation.makeRotationAxis(g.axis,angle);
      offset.copy(g.pivot).applyMatrix4(rotation);
      rotation.setPosition(offset.negate().add(g.pivot));
      for(const p of g.body)place(p,matrix.multiplyMatrices(rotation,p.rest));
      if(g.shadow){
        const rest=g.shadow.rest;
        point.setFromMatrixPosition(rest).addScaledVector(g.direction,rest.elements[0]*.54*Math.sin(angle));
        place(g.shadow,matrix.copy(rest).setPosition(point));
      }
      if(age>1.34)falling.splice(i,1);
    }
    const refresh=time>=nextPower,progress=streetSweep?.progress??-1;
    if(refresh)nextPower=time+.1;
    for(const g of powered){
      if(time>=g.at){power(g,0);continue;}
      if(!refresh&&g.cut===null)continue;
      if(refresh)g.grid=disaster.powerAt(g.x,g.z,time);
      let level=g.grid;
      if(g.cut!==null){
        const passed=progress-g.cut;
        const flicker=(Math.sin(time*108+g.cut*21)*.5+.5)*(1-smooth(.014,.119,passed));
        level*=1-smooth(-.012,.064,passed)*(.955-.34*flicker);
      }
      power(g,Math.round(level*80)/80);
    }
    for(const attr of dirty)attr.needsUpdate=true;
    dirty.clear();
  }
  return {start,trees,bind,update};
}
