import {MAP,TEX,mix} from './math.js';
export function loadHeightfield(progress){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./terrain-worker.js',import.meta.url),{type:'module'});
    worker.onerror=event=>{worker.terminate();reject(new Error(event.message));};
    worker.onmessage=({data})=>{
      if(!data.heights){progress(data.progress*.86);return;}
      worker.terminate();
      const {heights}=data;
      function ground(x,z){
  if(!heights)return 0;
  const u=(x/MAP+.5)*TEX-.5, v=(z/MAP+.5)*TEX-.5;
  const i=Math.floor(u),j=Math.floor(v),mask=TEX-1;
  const a=(j&mask)*TEX,b=((j+1)&mask)*TEX;
  return mix(mix(heights[a+(i&mask)],heights[a+((i+1)&mask)],u-i),
    mix(heights[b+(i&mask)],heights[b+((i+1)&mask)],u-i),v-j);
}

      resolve({ground,textureData:data.data,cloudData:data.cloudMap,materials:data.materials});
    };
  });
}
