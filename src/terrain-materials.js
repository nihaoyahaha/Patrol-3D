import {clamp,TAU} from './math.js';
import {periodicNoise,hash} from './terrain-noise.js';

export const MATERIAL_SIZE=256, MATERIAL_LAYERS=7;
export const FOLIAGE_SIZE=256;

// Linear RGB, roughness, and a tileable material relief. The water layer uses only the relief.
const ridge=(x)=>1-Math.abs(2*x-1);
const recipes=[
  [[.33,.224,.126],.61,(u,v,n,d,g)=>n*.23+d*.17+g*.10],
  [[.161,.194,.062],.86,(u,v,n,d,g)=>{
    const turf=periodicNoise(u+v*2,v-u,75);
    return n*.22+d*.17+Math.pow(turf,2.4)*.39+g*.07;
  }],
  [[.208,.128,.063],.89,(u,v,n,d,g)=>n*.22+d*.29+g*.09+ridge(periodicNoise(u,v,53))*.075],
  [[.186,.165,.151],.74,(u,v,n,d,g)=>{
    const warp=(n-.5)*.038;
    const fracture=Math.pow(ridge(periodicNoise(u+warp,v-warp,18)),10);
    return n*.33+d*.22+g*.057-fracture*.32+periodicNoise(u*2+v,v-u,29)*.14;
  }],
  [[.67,.73,.78],.67,(u,v,n,d,g)=>n*.44+d*.21+g*.045],
  [[0,0,0],1,(u,v,n,d)=>n*.72+d*.16+periodicNoise(u+v,v-u,15)*.33+periodicNoise(u,v,49)*.08],
  [[.205,.112,.063],.82,(u,v,n,d,g)=>n*.32+d*.22+g*.11+Math.pow(periodicNoise(u,v,67),4)*.20]
];

export function bakeMaterials(includeFoliage=true){
  const s=MATERIAL_SIZE, pixels=s*s;
  const relief=new Float32Array(pixels), albedo=new Uint8Array(pixels*MATERIAL_LAYERS*4);
  const normals=new Uint8Array(albedo.length);
  for(let layer=0;layer<MATERIAL_LAYERS;layer++){
    const [base,rough,shape]=recipes[layer],offset=layer*pixels*4;
    for(let y=0;y<s;y++)for(let x=0;x<s;x++){
      const u=(x+.5)/s,v=(y+.5)/s, index=y*s+x, target=offset+index*4;
      const n=periodicNoise(u+.19*layer,v,8),d=periodicNoise(u,v+.29*layer,32);
      const grain=hash(x+layer*s,y);
      const height=shape(u,v,n,d,grain);
      relief[index]=height;
      const tint=.37+height*1.35+d*.44;
      for(let c=0;c<3;c++)albedo[target+c]=Math.round(clamp(base[c]*tint*(1+(d-.5)*.13*(1-c)),0,1)*255);
      albedo[target+3]=Math.round(clamp(rough+(n-.5)*.25+(grain-.5)*.09,.08,1)*255);
    }
    const at=(x,y)=>relief[(y&(s-1))*s+(x&(s-1))];
    for(let y=0;y<s;y++)for(let x=0;x<s;x++){
      const strength=layer===3?4.7:layer===5?3.7:layer===4?1.2:3.1;
      const dx=(at(x-1,y)-at(x+1,y))*strength,dy=(at(x,y-1)-at(x,y+1))*strength;
      const length=Math.hypot(dx,dy,1),i=offset+(y*s+x)*4;
      normals[i]=Math.round((dx/length*.5+.5)*255);
      normals[i+1]=Math.round((dy/length*.5+.5)*255);
      normals[i+2]=Math.round((1/length*.5+.5)*255);
      normals[i+3]=255;
    }
  }
  if(!includeFoliage)return {albedo,normals};
  const foliage=bakeFoliage(), foliageNormals=new Uint8Array(foliage.length), sF=FOLIAGE_SIZE;
  for(let y=0;y<sF;y++)for(let x=0;x<sF;x++){
    const i=(y*sF+x)*4, half=sF/2;
    const left=x%half===0?i:i-4, right=x%half===half-1?i:i+4;
    const bottom=y%half===0?i:i-4*sF, top=y%half===half-1?i:i+4*sF;
    const dx=(foliage[left]-foliage[right])*.018, dy=(foliage[bottom]-foliage[top])*.018;
    const len=Math.hypot(dx,dy,1);
    foliageNormals[i]=Math.round(127.5*(1+dx/len));
    foliageNormals[i+1]=Math.round(127.5*(1+dy/len));
    foliageNormals[i+2]=Math.round(127.5*(1+1/len));
    foliageNormals[i+3]=255;
  }
  return {albedo,normals,foliage,foliageNormals,grass:bakeGrass()};
}

function bakeFoliage(){
  const atlasSize=FOLIAGE_SIZE,size=atlasSize/2;
  const atlas=new Uint8Array(atlasSize*atlasSize*4);
  function paint(tile,x,y,tone,opacity=1){
    const offset=((y+Math.floor(tile/2)*size)*atlasSize+x+(tile%2)*size)*4;
    const alpha=Math.round(clamp(opacity,0,1)*255);
    if(alpha<atlas[offset+3])return;
    atlas[offset]=atlas[offset+1]=atlas[offset+2]=Math.round(clamp(tone,0,1)*255);
    atlas[offset+3]=alpha;
  }
  // Bark and interior canopy are opaque. The upper half supplies cutout silhouettes.
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/size,v=y/size,grain=hash(x-141,y+52);
    const bend=periodicNoise(u*.35,v*.72,7);
    const ridges=1-Math.abs(Math.sin(TAU*(u*15+bend*.62+v*.48)));
    const fissure=Math.pow(ridges,5)*(.23+.23*periodicNoise(u,v*.48,24));
    paint(0,x,y,.77+.2*bend+.09*grain-fissure);
    const patch=periodicNoise(u,v,13),fleck=periodicNoise(u,v,44);
    paint(1,x,y,.53+patch*.24+fleck*.14+grain*.06,.13+patch*.22);
    // Color under clear pixels prevents dark fringes when mipmaps sample across a leaf edge.
    paint(2,x,y,.69,0);
    paint(3,x,y,.69,0);
  }
  function stamp(tile,u,v,length,width,angle,tone,lobed=false){
    const range=Math.ceil(Math.max(length,width)*1.22+1);
    const dx=Math.cos(angle),dy=Math.sin(angle);
    for(let y=Math.max(4,Math.floor(v-range));y<=Math.min(size-5,v+range);y++){
      for(let x=Math.max(4,Math.floor(u-range));x<=Math.min(size-5,u+range);x++){
        const along=((x-u)*dx+(y-v)*dy)/length,side=((y-v)*dx-(x-u)*dy)/width;
        const lobes=lobed?.9+.15*Math.cos(along*11)-.12*along:1;
        const contour=Math.hypot(along,side/lobes);
        const coverage=(1-contour)*Math.min(width,3)+.38;
        if(coverage<=0)continue;
        const vein=lobed?Math.pow(Math.max(0,1-Math.abs(side)*4),2)*.08:0;
        const color=tone+vein+.044*(hash(x,y)-.5)-side*.04;
        if(tile===1){
          const old=atlas[(y*atlasSize+x+size)*4]/255;
          paint(tile,x,y,old+(color-old)*clamp(coverage,0,1),coverage*.94);
        }else paint(tile,x,y,color,coverage);
      }
    }
  }
  for(let j=0;j<16;j++)for(let i=0;i<16;i++){
    const n=hash(i+131,j+27),m=hash(j-62,i*13);
    const x=(i+.15+n*.72)*size/16,y=(j+.15+m*.69)*size/16;
    stamp(1,x,y,3.6+n*3.2,1.65+n*1.55,m*TAU,.47+n*.43,true);
  }
  const mid=size/2;
  for(let j=0;j<8;j++){
    const y=21+j*11.4,reach=Math.sin((j+1)/9*Math.PI)*45+6;
    const center=mid+Math.sin(j*.58)*5;
    for(const sign of [-1,1]){
      const tilt=sign===1?.30:Math.PI-.30;
      stamp(2,center+sign*reach*.47,y+reach*.14,reach*.51,1.8,tilt,.46);
      for(let k=0;k<6;k++){
        const ratio=(k+.65)/6,seed=hash(j+sign*83,k+47);
        const x=center+sign*reach*ratio,yLeaf=y+reach*.30*ratio;
        const direction=tilt+(k%2===0?.96:-.83)+seed*.53;
        const length=4.3+4.2*seed-1.9*ratio;
        stamp(2,x+Math.cos(direction)*length*.45,yLeaf+Math.sin(direction)*length*.45,
          length,2.2+2*seed,direction,.49+seed*.45,true);
      }
    }
  }
  stamp(2,mid+1,56,47,1.65,Math.PI*.484,.48);
  for(let j=0;j<12;j++){
    const y=15+j*8.15,reach=Math.sin((j+1)/13*Math.PI)*41+2;
    const center=mid+Math.sin(j*.38)*3;
    for(const sign of [-1,1]){
      const direction=sign===1?.64:Math.PI-.64;
      stamp(3,center+sign*reach*.44,y+reach*.33,reach*.55,1.3,direction,.59);
      for(let k=0;k<11;k++){
        const ratio=(k+.5)/11,seed=hash(j*17+sign,k);
        const length=3.5+(1-ratio)*3.8+seed*3;
        const angle=direction+sign*(k%2===0?.96:-.83);
        stamp(3,center+sign*reach*ratio+Math.cos(angle)*length*.55,
          y+reach*.72*ratio+Math.sin(angle)*length*.55,length,1.15+seed*.65,angle,.49+.43*seed);
      }
    }
  }
  stamp(3,mid+1,57,51,1.35,Math.PI*.494,.59);
  return atlas;
}

function bakeGrass(){
  const size=96,map=new Uint8Array(size*size*4);
  for(let blade=0;blade<31;blade++){
    const r=hash(blade,16), length=21+hash(blade,27)*64;
    const start=25+hash(blade,4)*46, lean=(hash(blade,9)-.5)*53, radius=.8+r*2.05;
    for(let y=3;y<length;y++){
      const f=y/length,c=start+lean*f*f;
      for(let x=Math.max(1,Math.floor(c-radius-1));x<=Math.min(size-2,c+radius+1);x++){
        const alpha=clamp(radius*(1-f*.87)-Math.abs(x+.5-c)+.32,0,1);
        const i=(y*size+x)*4;
        if(alpha*255<=map[i+3])continue;
        const light=.42+f*.35+r*.19;
        map[i]=Math.round(light*255);
        map[i+1]=Math.round(light*245);
        map[i+2]=Math.round(light*216);
        map[i+3]=Math.round(alpha*255);
      }
    }
  }
  return map;
}
