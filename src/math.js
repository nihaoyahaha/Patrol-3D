export const clamp = (v,a,b) => Math.min(b,Math.max(a,v));
export const mix = (a,b,t) => a+(b-a)*t;
export const smooth = (a,b,v) => {const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);};
export const TAU = Math.PI*2, PI = Math.PI, MAP = 8192, TEX = 1024, CLOUD_TEX = 512;
export const SUN = [-.71,.47,-.52];
export const add = (a,b) => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];
export const sub = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
export const mul = (a,n) => [a[0]*n,a[1]*n,a[2]*n];
export const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const unit = a => mul(a,1/(Math.hypot(...a)||1));
export const blend = (a,b,t) => a.map((n,i)=>mix(n,b[i],t));
export function distanceToSegment(p,a,b){
  const ab=sub(b,a),ap=sub(p,a);
  const k=clamp(dot(ap,ab)/Math.max(.001,dot(ab,ab)),0,1);
  return Math.hypot(...sub(ap,mul(ab,k)));
}
export const mod = (a,b) => ((a%b)+b)%b;
export const angle = a => mod(a+PI,TAU)-PI;
export function axes(yaw,pitch,bank=0){
  const a=Math.cos(yaw),b=Math.sin(yaw),c=Math.cos(pitch),s=Math.sin(pitch);
  const right=[a,0,-b],forward=[b*c,s,a*c],up=cross(forward,right);
  const rollCos=Math.cos(bank),rollSin=Math.sin(bank);
  return {right:add(mul(right,rollCos),mul(up,rollSin)),up:add(mul(up,rollCos),mul(right,-rollSin)),forward};
}
export function local(p,b){
  return add(add(mul(b.right,p[0]),mul(b.up,p[1])),mul(b.forward,p[2]));
}
export function bone(a,b,guide=[0,1,0]){
  const forward=unit(sub(b,a));
  const upGuide=Math.abs(dot(forward,guide))>.97?[0,0,1]:guide;
  const right=unit(cross(upGuide,forward));
  return {right,up:cross(forward,right),forward};
}
