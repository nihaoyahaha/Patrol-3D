import * as THREE from "three";

// The source rig is posed, with the shoulders turned and the muzzle pitched
// down. Build in anatomical frames, then bake back into the existing skin.
const up=[0,1,0],side=[1,0,0];
const vec=xyz=>new THREE.Vector3(...xyz);
const world=bone=>bone.getWorldPosition(new THREE.Vector3());
const scale=0,ice=1,core=2,ivory=3;

// Distance along the blade, half-width, sweep and thickness. The offset
// between the two lips of a cut gives the long blades a broken leading edge.
const spine=[[0,.54,0,.58],[.23,.98,-.08,1],[.46,.88,-.14,.79],
  [.61,.48,-.12,.59],[.79,.34,.08,.31]];
const scute=[[0,.42,0,.46],[.31,.94,0,1],[.59,1,.04,.88],[.81,.54,.08,.55]];
const hook=[[0,.68,0,.76],[.23,1,-.12,1],[.54,.82,-.22,.74],[.8,.44,.04,.41]];

export function buildPlates(mesh,{size,head,eyes,neck,chest,belly,hips,limbs,tail,upperLipVertex}){
  const positions=[],roots=[],facets=[],indices=[],weights=[];
  const {bones,boneInverses}=mesh.skeleton;
  const frames=new Map();
  function frame(bone,right,forward){
    const y=forward.cross(right).normalize();
    frames.set(bone,new THREE.Matrix4().makeBasis(right,y,right.clone().cross(y)));
  }
  const shoulders=world(limbs[0].arm).sub(world(limbs[1].arm)).setY(0).normalize();
  frame(chest,shoulders,shoulders.clone().cross(vec(up)));

  // Use the lip direction for the skull's long axis so a brow ridge follows
  // the eye even when the roar raises the snout almost vertically.
  const lip=mesh.getVertexPosition(upperLipVertex,new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
  frame(head,world(eyes[0]).sub(world(eyes[1])).normalize(),lip.sub(world(head)).normalize());

  const transforms=new Map();
  function joint(bone){
    if(!transforms.has(bone)){
      const index=bones.indexOf(bone);
      const matrix=mesh.bindMatrix.clone().invert()
        .multiply(boneInverses[index].clone().invert())
        .multiply(bone.matrixWorld.clone().invert())
        .multiply(new THREE.Matrix4().setPosition(world(bone)))
        .scale(new THREE.Vector3().setScalar(1/size));
      if(frames.has(bone))matrix.multiply(frames.get(bone));
      transforms.set(bone,{index,matrix});
    }
    return transforms.get(bone);
  }

  function blade(bone,offset,direction,width,depth,delay,kind=ice,edge=up){
    const {index,matrix}=joint(bone);
    const root=vec(offset),origin=root.clone().applyMatrix4(matrix);
    const axis=vec(direction),normal=axis.clone().cross(vec(edge)).normalize();
    const across=normal.clone().cross(axis).normalize();
    function point(t,x,z,u){
      const p=root.clone().addScaledVector(axis,t)
        .addScaledVector(across,x*width).addScaledVector(normal,z*depth).applyMatrix4(matrix);
      return {p,t,u};
    }
    function tri(a,b,c,shade){
      for(const {p,t,u} of [a,b,c]){
        positions.push(p.x,p.y,p.z);
        roots.push(origin.x,origin.y,origin.z,delay);
        facets.push(t,u,shade,kind);
        indices.push(index,0,0,0);
        weights.push(1,0,0,0);
      }
    }
    const crystal=kind===ice;
    const profile=crystal?spine:kind===ivory?hook:scute;
    const rings=profile.map(([t,r,bend,h],i)=>{
      const cut=i===2&&crystal?.13:.045;
      return [
        point(t+cut,bend+r,0,1),point(t,bend+.68*r,.52*h,.73),
        point(t-.03,bend-.11*r,h,0),point(t+cut*.6,bend-r,0,-1),
        point(t,bend-.6*r,-.64*h,-.65),point(t-.02,bend+.13*r,-h,0)
      ];
    });
    const tip=point(1,crystal?.56:kind===ivory?.87:.17,.04,.15);
    const base=rings[0];
    for(let i=0;i<6;i++){
      const j=(i+1)%6,shade=[1,.46,.84,.26,.69,.37][i];
      for(let k=1;k<rings.length;k++){
        const a=rings[k-1],b=rings[k];
        tri(a[i],a[j],b[j],shade);
        tri(a[i],b[j],b[i],shade*(k%2?.72:1.21));
      }
      const end=rings.at(-1);
      tri(end[i],end[j],tip,shade+.21);
    }
    for(let i=1;i<5;i++)tri(base[0],base[i+1],base[i],.1);
  }

  // Each large spine grows out of a dark boot and splits into smaller,
  // staggered points. Keep the line of dorsal launch sockets open.
  function crest(bone,offset,direction,width,delay){
    const [x,y,z]=direction;
    blade(bone,offset,[x*.55,y*.63,z*.68],width*1.22,width*.69,delay,scale);
    blade(bone,offset,direction,width,width*.46,delay+.035);
    blade(bone,offset,[x*.77,y*.49,z*.84],width*.57,width*.33,delay+.09);
    blade(bone,offset,[x*.45,y*.83,z*.43],width*.44,width*.26,delay+.13);
  }
  for(let i=1;i<tail.length;i++){
    const length=[0,37,32,28,24,21,18][i];
    const root=[0,8-i,0],delay=.04*(6-i);
    blade(tail[i],root,[i>4?5:0,length,-length*.83],length*.24,length*.12,delay);
    blade(tail[i],root,[i>4?4:0,length*.56,-length],length*.18,length*.085,delay+.05,scale);
  }
  for(const s of [-1,1]){
    crest(hips,[s*10,0,-15],[s*21,29,-43],10,.15);
    crest(belly,[s*10,4,-10],[s*37,52,-55],14,.20);
    crest(chest,[s*10,5,-8],[s*36,67,-45],14,.24);
    crest(neck,[s*5,2,-5],[s*21,40,-32],9,.30);
    const {arm,fore,thigh,shin,hand,claw,fingers}=limbs[s>0?0:1];
    // A broad, low shoulder silhouette stays distinct from the taller spines.
    crest(arm,[s*4,3,-6],[s*37,27,-30],12,.30);
    blade(arm,[s*6,-2,-7],[s*33,7,-30],10,6,.36);
    blade(arm,[s*6,-5,-7],[s*28,-8,-22],9,6,.39,scale);
    blade(arm,[s*5,1,0],[s*17,8,-13],9,7,.38,scale);
    blade(arm,[s*3,0,3],[s*18,15,-9],5,3.6,.41);
    blade(arm,[s*5,-3,-2],[s*16,4,-7],5,4,.43,scale);
    const wrist=world(hand).sub(world(fore)).multiplyScalar(size);
    const cuff=t=>wrist.clone().multiplyScalar(t).add(vec([s*2,0,0])).toArray();
    blade(fore,cuff(.51),[s*19,4,-26],7,4,.37);
    blade(fore,cuff(.73),[s*12,-2,-16],6,4,.39,scale);
    blade(fore,cuff(.63),[s*12,11,-13],4,2.5,.45);
    // The last joint is the tip marker. Bind the crystal to the distal
    // phalanx so the three hooks follow the curl of the original fingers.
    const reach=world(claw).sub(world(hand)).normalize();
    for(const finger of fingers){
      const dir=world(finger).sub(world(finger.parent)).normalize().multiplyScalar(7).addScaledVector(reach,4);
      blade(finger.parent,[0,0,0],dir.toArray(),1.67,1.35,.50,ivory,[-s,-.7,0]);
    }
    blade(thigh,[s*13,-6,1],[s*20,12,-24],11,6,.23,scale);
    blade(thigh,[s*15,-13,3],[s*16,10,-18],7,4,.31);
    blade(shin,[s*6,-6,0],[s*10,14,-13],7,5,.34,scale);
    blade(tail.at(-1),[0,0,0],[s*12+6,4,-23],5,3,.06);

    // Overlapping ribs follow the curve of the sternum, leaving a deep
    // cleft of exposed crystal between the left and right banks.
    blade(chest,[s,-17,33],[s*25,19,-7],8,5,.35,scale);
    blade(chest,[s*2,-19,32],[s*20,10,-3],3.6,3,.41);
    blade(chest,[s*3,-13,33],[s*13,16,-4],4,3.5,.43,scale);
    blade(chest,[s*1,-25,32],[s*22,12,-6],6.6,5.3,.38,scale);
    blade(chest,[s*1,-31,29],[s*18,11,-5],5,4.5,.41,scale);
    blade(chest,[s*1,-37,24],[s*14,11,-2],4.6,4.6,.43,scale);

    // Swept crown, heavy brows and two backward-facing cheek spurs.
    blade(head,[s*4,3,6],[s*12,19,-20],5.8,4.1,.44);
    blade(head,[s*4,2,6],[s*7,12,-15],5.8,4.5,.41,scale);
    blade(head,[s*3,2.9,13],[s*8,5,-11],2.6,2.4,.44,scale);
    blade(head,[s*2.5,2.2,14],[s*6.8,4,-7.8],1.25,1.42,.53);
    blade(head,[s*5,1,7],[s*14,7,-13],4,2.8,.49);
    blade(head,[s*6,-2,7],[s*11,0,-12],3.3,2.3,.51,scale);
    blade(head,[s*6,-4,6],[s*8,-4,-9],2.6,1.8,.52);
    blade(head,[s*4.1,-.9,14],[s*6,-2,-6],2,1.5,.48,scale);
    blade(head,[s*2.65,-2.4,18],[s*.5,-4.8,-.1],.85,.61,.57,ivory,[0,0,-1]);
    blade(head,[s*3.45,-2.7,15.7],[s*.48,-3.4,-.4],.78,.53,.54,ivory,[0,0,-1]);
  }
  blade(chest,[0,-8,31],[0,-23,-1],6.5,5.5,.39,scale,side);
  blade(chest,[0,-9,34],[0,-17,.4],4.4,3.6,.49,core,side);
  blade(head,[0,2.1,14],[0,8,-11],3.5,2.4,.50,scale,side);
  blade(head,[0,4.5,10],[0,13,-14],2.3,2.6,.56,ice,side);

  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute("plateRoot",new THREE.Float32BufferAttribute(roots,4));
  geometry.setAttribute("facet",new THREE.Float32BufferAttribute(facets,4));
  geometry.setAttribute("skinIndex",new THREE.Uint16BufferAttribute(indices,4));
  geometry.setAttribute("skinWeight",new THREE.Float32BufferAttribute(weights,4));
  geometry.computeVertexNormals();
  return geometry;
}
