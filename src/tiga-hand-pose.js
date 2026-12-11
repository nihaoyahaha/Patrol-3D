import * as THREE from "three";

const digitNames=["Index","Middle","Ring","Pinky"];
const {smoothstep}=THREE.MathUtils;
// Fit each side separately to the skinned glove surfaces. The two palms
// and their finger segments have slightly different shapes and lengths.
const grips={
  Left:{
    curl:[[90,46],[82,59],[61,61],[84,50]],
    lateral:[0,-.042,-.22887,0],
    opposition:[.1297,1.1459,.3532],
    thumbArc:[.52,1.08],
    indexClearance:[.074,.0989,.1825],
    indexArc:[.28,.49,.02],
    thumb:[[.2807,.9409,.5578],[-.4231,1.0091,.3132],[-1.0793,.3745,-.2815]]
  },
  Right:{
    curl:[[86,44],[86,27],[77,40],[77,40]],
    lateral:[0,0,0,0],
    opposition:[.0666,1.3162,.4733],
    thumbArc:[0,.24],
    thumb:[[.5507,.6668,1.0493],[-.9529,1.306,-.2858],[-.7399,.4369,-.042]]
  }
};
// DJ models exported with the four corrected finger chains no longer need
// the old displaced-pivot compensation.
const reboundGrips={
  Left:{
    curl:[[55,15],[76,15],[82,15],[72,15]],
    lateral:[0,.025,-.075,-.045],
    opposition:[.168,1.16,.444],
    thumbArc:[.49,1.02],
    thumb:[[1.161,.605,.889],[-.45,.902,.831],[-1.016,.644,.039]]
  },
  Right:{
    curl:[[68,14],[79,15],[84,15],[73,16]],
    lateral:[.05,.025,-.075,-.045],
    opposition:[.086,.441,.827],
    thumbArc:[.49,1.02],
    thumb:[[1.37,.64,.70],[-.316,.605,.52],[-1.008,.148,-.11]]
  }
};

export function createTigaHandPose(wrist,side,find,rebound=false){
  const digits=digitNames.map(name=>[1,2,3,4].map(i=>find(side+"Hand"+name+i)));
  const thumb=[1,2,3,4].map(i=>find(side+"HandThumb"+i));
  const fingers=[...thumb.slice(0,3),...digits.flatMap(chain=>chain.slice(0,3))].filter(Boolean);
  const open=fingers.map(joint=>joint.quaternion.clone());
  const roots=[];
  let fist=null;

  if([...thumb,...digits.flat()].every(Boolean)){
    const grip=rebound?reboundGrips[side]:grips[side];
    const position=bone=>wrist.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
    const index=position(digits[0][0]),pinky=position(digits[3][0]);
    const towardIndex=index.clone().sub(pinky).normalize();
    const along=index.clone().lerp(pinky,.5).normalize();
    towardIndex.addScaledVector(along,-towardIndex.dot(along)).normalize();
    const palm=new THREE.Vector3().crossVectors(along,towardIndex);
    if(palm.dot(position(thumb[0]))<0)palm.negate();

    // Compute each hinge in its own rest frame. The hands have mirrored
    // knuckle layouts and the imported phalanges have different bone rolls.
    const wristRotation=wrist.getWorldQuaternion(new THREE.Quaternion());
    const local=new THREE.Quaternion();
    const localFromHand=joint=>joint.getWorldQuaternion(local).invert().multiply(wristRotation);
    const bends=digits.map((chain,lane)=>{
      // Follow a slightly offset curl plane where neighboring pads would
      // otherwise cross. This offsets flexion without adding axial twist.
      const direction=palm.clone().addScaledVector(towardIndex,grip.lateral[lane]).normalize();
      return chain.slice(0,3).map((joint,i)=>{
        const forward=position(chain[i+1]).sub(position(joint)).normalize();
        if(i===0){
          // Set the angle between the metacarpal and proximal phalanx in
          // hand space. Euler deltas in the FBX joint frames can differ from it.
          const metacarpal=position(joint);
          if(lane===0&&grip.indexClearance){
            const [across,forwardOffset,depth]=grip.indexClearance;
            metacarpal.addScaledVector(towardIndex,across).addScaledVector(along,forwardOffset).addScaledVector(palm,depth);
          }
          metacarpal.normalize();
          const acrossPalm=direction.clone().addScaledVector(metacarpal,-direction.dot(metacarpal)).normalize();
          const toLocal=localFromHand(joint);
          return new THREE.Quaternion().setFromUnitVectors(
            forward.applyQuaternion(toLocal),acrossPalm.applyQuaternion(toLocal));
        }
        const hinge=forward.cross(direction).normalize().applyQuaternion(localFromHand(joint));
        const angle=grip.curl[lane][i-1];
        return new THREE.Quaternion().setFromAxisAngle(hinge,THREE.MathUtils.degToRad(angle));
      });
    });

    // The thumb root rolls forward over the thenar pad in opposition.
    // This shifts only the thumb base in the closed pose, so its segments
    // can fold across the knuckles without stretching.
    function setRootTarget(joint,offset,thumb){
      const [across,forward,depth]=offset;
      const rest=joint.position.clone();
      const closed=rest.clone().addScaledVector(towardIndex,across)
        .addScaledVector(along,forward).addScaledVector(palm,depth);
      const [arcAcross,arcDepth,arcAlong=0]=thumb?grip.thumbArc:(grip.indexArc??[0,0]);
      const arc=palm.clone().multiplyScalar(arcDepth).addScaledVector(towardIndex,arcAcross).addScaledVector(along,arcAlong);
      roots.push({joint,rest,closed,animated:rest.clone(),arc,thumb});
      joint.position.copy(closed);
    }
    setRootTarget(thumb[0],grip.opposition,true);
    if(grip.indexClearance)setRootTarget(digits[0][0],grip.indexClearance,false);
    grip.thumb.forEach(([across,forward,depth],i)=>{
      const joint=thumb[i],next=thumb[i+1];
      const inverse=localFromHand(joint);
      const from=position(next).sub(position(joint)).normalize().applyQuaternion(inverse);
      const to=along.clone().multiplyScalar(forward).addScaledVector(towardIndex,across)
        .addScaledVector(palm,depth).normalize().applyQuaternion(inverse);
      joint.quaternion.multiply(new THREE.Quaternion().setFromUnitVectors(from,to));
    });
    digits.forEach((chain,lane)=>bends[lane].forEach((rotation,i)=>chain[i].quaternion.multiply(rotation)));
    fist=fingers.map(joint=>joint.quaternion.clone());
    fingers.forEach((joint,i)=>joint.quaternion.copy(open[i]));
    for(const root of roots)root.joint.position.copy(root.rest);
  }

  return {
    restoreAnimation(){for(const root of roots)root.joint.position.copy(root.animated);},
    captureAnimation(){for(const root of roots)root.animated.copy(root.joint.position);},
    open(weight){
      fingers.forEach((joint,i)=>joint.quaternion.slerp(open[i],weight));
      for(const root of roots)root.joint.position.lerp(root.rest,weight);
    },
    close(weight){
      if(!fist)return;
      // The middle knuckles lead the curl, the finger pads settle into the
      // palm, then the thumb comes across the top of the index and middle.
      const base=smoothstep(weight,.17,.77);
      const fold=smoothstep(weight,.03,.64);
      const tip=smoothstep(weight,.12,.75);
      const thumbBase=smoothstep(weight,.58,.93);
      const thumbFold=smoothstep(weight,.62,.97);
      const thumbTip=smoothstep(weight,.68,1);
      const fingerBlend=[base,fold,tip],thumbBlend=[thumbBase,thumbFold,thumbTip];
      for(const root of roots){
        root.joint.position.lerp(root.closed,root.thumb?thumbBase:base);
        root.joint.position.addScaledVector(root.arc,4*thumbBase*(1-thumbBase));
      }
      fingers.forEach((joint,i)=>{
        joint.quaternion.slerp(fist[i],i<3?thumbBlend[i]:fingerBlend[(i-3)%3]);
      });
    }
  };
}
