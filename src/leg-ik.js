import * as THREE from "three";

// Solve in world space so a planted ankle stays still while the pelvis turns.
export function makeLegSolver(){
  const v=()=>new THREE.Vector3(),q=()=>new THREE.Quaternion();
  const hip=v(),goal=v(),axis=v(),pole=v(),knee=v(),origin=v(),direction=v(),rest=v();
  const parent=q(),delta=q(),level=q(),vertical=new THREE.Vector3(0,1,0);
  function aim(joint,child,target,weight){
    joint.getWorldPosition(origin);
    joint.parent.getWorldQuaternion(parent).invert();
    direction.subVectors(target,origin).normalize().applyQuaternion(parent);
    rest.copy(child.position).normalize();
    delta.setFromUnitVectors(rest,direction);
    joint.quaternion.slerp(delta,weight);
  }
  return function solve(limb,plant,yaw,weight){
    if(!plant||weight<=0)return;
    const {thigh,calf,foot}=limb;
    thigh.getWorldPosition(hip);goal.set(plant.p[0],plant.p[1],-plant.p[2]);
    axis.subVectors(goal,hip);
    const upper=calf.position.length(),lower=foot.position.length();
    const span=THREE.MathUtils.clamp(axis.length(),Math.abs(upper-lower)+.01,upper+lower-.01);
    axis.normalize();
    // Bias the knee in the facing direction, with slight outward tracking.
    pole.set(Math.sin(yaw)+limb.side*.08*Math.cos(yaw),0,-Math.cos(yaw)+limb.side*.08*Math.sin(yaw));
    pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    const along=(upper*upper+span*span-lower*lower)/(2*span);
    knee.copy(hip).addScaledVector(axis,along).addScaledVector(pole,Math.sqrt(Math.max(0,upper*upper-along*along)));
    aim(thigh,calf,knee,weight);aim(calf,foot,goal,weight);
    calf.getWorldQuaternion(parent).invert();
    level.setFromAxisAngle(vertical,-plant.yaw).premultiply(parent);
    foot.quaternion.slerp(level,weight);
  };
}
