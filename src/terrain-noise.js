export function hash(x,y){
  let n=Math.imul(x,374761393)+Math.imul(y,668265263);
  n=Math.imul(n^(n>>>13),1274126177);
  return ((n^(n>>>16))>>>0)/4294967295;
}

export function periodicNoise(u,v,frequency){
  const s=u*frequency,t=v*frequency,x=Math.floor(s),y=Math.floor(t);
  const fx=s-x,fy=t-y;
  const a=fx*fx*(3-2*fx),b=fy*fy*(3-2*fy);
  const x0=((x%frequency)+frequency)%frequency,y0=((y%frequency)+frequency)%frequency;
  const x1=(x0+1)%frequency,y1=(y0+1)%frequency;
  const lo=hash(x0,y0)*(1-a)+hash(x1,y0)*a;
  const hi=hash(x0,y1)*(1-a)+hash(x1,y1)*a;
  return lo+(hi-lo)*b;
}
