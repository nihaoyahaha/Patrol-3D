const skyLighting=`
uniform vec3 sunDir;
uniform sampler2D cloudMap;
uniform sampler2D bayClouds;
uniform float clock;
vec3 horizon(vec3 d){
  float facing=dot(normalize(d.xz+vec2(.00001)),normalize(sunDir.xz));
  float warmth=pow(max(0.,facing*.5+.5),4.1);
  return mix(vec3(.45,.58,.64),vec3(.85,.79,.66),warmth);
}
vec3 skyLight(vec3 ray){
  float high=pow(clamp(ray.y*1.34+.019,0.,1.),.51);
  float facing=max(0.,dot(ray,sunDir));
  vec3 base=mix(horizon(ray),vec3(.074,.204,.35),high);
  base+=vec3(.33,.29,.20)*pow(facing,33.)*(1.-high*.62);
  return base;
}
float clouds(vec2 point,float scale){
  vec2 wind=vec2(.00047,-.00024)*clock;
  return texture2D(cloudMap,point*scale+wind).r;
}
float surfaceNoise(vec2 p,float scale){return texture2D(cloudMap,p*scale).r;}
vec4 cloudLight(vec3 ray){
  // The two channels integrate density and sun transmittance through the
  // Blender-baked cloud volume. Reflecting a direction samples the same sky.
  vec2 uv=vec2(atan(ray.z,ray.x)*.159154943+.5+clock*.000037,
               asin(clamp(ray.y,0.,1.))*.63661977);
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  dx.x-=round(dx.x);dy.x-=round(dy.x);
  vec2 layer=textureGrad(bayClouds,uv,dx,dy).rg;
  float light=layer.g/max(.003,layer.r);
  float rim=pow(max(0.,dot(ray,sunDir)),9.);
  vec3 shade=mix(vec3(.26,.33,.41),vec3(.40,.44,.45),rim);
  vec3 lit=mix(vec3(1.12,1.16,1.15),vec3(1.64,1.52,1.28),rim);
  return vec4(mix(shade,lit,sqrt(clamp(light,0.,1.))),layer.r);
}
vec3 atmosphere(vec3 color,vec3 point,float range){
  vec3 d=(point-cameraPosition)/max(range,.001);
  float lower=max(0.,min(point.y,cameraPosition.y));
  float fall=abs(point.y-cameraPosition.y)*.00225;
  float density=exp(-lower*.00225)*(1.-exp(-max(fall,.001)))/max(fall,.001);
  float remote=smoothstep(5400.,10300.,range);
  float air=1.-exp(-range*(.000065+.000185*density+.00026*remote));
  float glow=pow(max(0.,dot(d,sunDir)),13.);
  vec3 mist=mix(horizon(d)*vec3(.93,.97,.99),vec3(.81,.76,.65),glow*.29);
  mist+=vec3(.10,.09,.06)*glow;
  mist=mix(mist,skyLight(d),remote*.76);
  return mix(color,mist,air);
}
`;

const terrainData=`
uniform sampler2D terrainMap;
uniform highp sampler2DArray surfaces;
uniform highp sampler2DArray surfaceNormals;
vec4 terrain(vec2 p){return texture2D(terrainMap,vec2(p.x,-p.y)/8192.+.5);}
float heightAt(vec4 sampleValue){return dot(sampleValue.rg,vec2(65280.,255.))/48.-160.;}
`;

const shadows=`
#include <common>
#include <packing>
uniform sampler2D sunShadowMap;
uniform float shadowTexel;
varying vec3 vSunShadow;
float shadowTap(vec2 uv,float depth){
  return step(depth,unpackRGBAToDepth(texture2D(sunShadowMap,uv)));
}
float sunVisibility(float softness){
  vec3 q=vSunShadow;
  float edge=min(min(q.x,1.-q.x),min(q.y,1.-q.y));

  // Compare each tap against the receiver plane at that tap, including on steep slopes.
  vec3 dx=dFdx(q),dy=dFdy(q);
  float det=dx.x*dy.y-dx.y*dy.x;
  vec2 gradient=vec2(0.);
  if(abs(det)>1.e-10){
    gradient=vec2(dy.y*dx.z-dx.y*dy.z,dx.x*dy.z-dy.x*dx.z)/det;
  }
  if(edge<.002||q.z<0.||q.z>1.||shadowTexel<=0.)return 1.;
  float d=q.z-.000092;
  vec2 p=vec2(shadowTexel*softness,0.);
  vec2 adjust=clamp(gradient*p.x,vec2(-.003),vec2(.003));
  float vis=shadowTap(q.xy,d)*.28;
  vis+=.18*(shadowTap(q.xy+p,d+adjust.x)+shadowTap(q.xy-p,d-adjust.x)
      +shadowTap(q.xy+p.yx,d+adjust.y)+shadowTap(q.xy-p.yx,d-adjust.y));
  return mix(1.,vis,smoothstep(.002,.045,edge));
}
`;

export const landscapeVertex=`
varying vec3 vPoint,vNormalWorld,vSunShadow;
uniform mat4 sunShadowMatrix;
void main(){
  vec4 p=modelMatrix*vec4(position,1.);
  vPoint=p.xyz;
  vNormalWorld=normalize(mat3(modelMatrix)*normal);
  vSunShadow=(sunShadowMatrix*vec4(p.xyz+vNormalWorld*.12,1.)).xyz;
  gl_Position=projectionMatrix*viewMatrix*p;
}`;

export const skyFragment=`
varying vec3 vPoint;
${skyLighting}
void main(){
  vec3 ray=normalize(vPoint-cameraPosition);
  float facing=max(0.,dot(ray,sunDir));
  vec3 color=skyLight(ray);
  float disk=smoothstep(.99953,.99960,facing);
  color+=vec3(7.5,6.6,5.4)*disk+vec3(.89,.77,.60)*pow(facing,445.)
     +vec3(.20,.18,.13)*pow(facing,61.);
  float cirrus=clouds(ray.xz/(max(.015,ray.y+.027))*vec2(590.,770.)+vec2(7891.,1141.),.000040);
  color+=mix(vec3(.095,.065,.115),vec3(.31,.143,.071),pow(facing,5.))
     *smoothstep(.57,.76,cirrus)*smoothstep(.008,.17,ray.y)*.31;
  vec4 bank=cloudLight(ray);
  color=mix(color,bank.rgb,bank.a);
  gl_FragColor=vec4(color,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export const groundFragment=`
varying vec3 vPoint,vNormalWorld;
${skyLighting}
${terrainData}
${shadows}
const vec3 materialLuma=vec3(.27,.57,.16);
vec4 materialAt(vec2 uv,float layer){return texture(surfaces,vec3(uv,layer));}
vec2 bumpAt(vec2 uv,float layer){return texture(surfaceNormals,vec3(uv,layer)).xy*2.-1.;}
struct Surface {vec3 rgb; float rough; vec3 bump;};
Surface sampleUp(vec2 uv,float layer,vec3 U,vec3 W){
  vec4 a=materialAt(uv,layer);
  vec2 n=bumpAt(uv,layer);
  return Surface(a.rgb,a.a,U*n.x+W*n.y);
}
Surface blendSurface(Surface a,Surface b,float k){
  return Surface(mix(a.rgb,b.rgb,k),mix(a.rough,b.rough,k),mix(a.bump,b.bump,k));
}
Surface stoneSurface(vec3 p,vec3 N){
  vec3 w=pow(abs(N),vec3(3.4));
  w/=max(.001,w.x+w.y+w.z);
  Surface y=sampleUp(p.xz*vec2(.13,.19),3.,vec3(1,0,0),vec3(0,0,1));
  Surface x=sampleUp(p.zy*vec2(.14,.20),3.,vec3(0,0,1),vec3(0,1,0));
  Surface z=sampleUp(p.xy*vec2(.15,.21),3.,vec3(1,0,0),vec3(0,1,0));
  return Surface(x.rgb*w.x+y.rgb*w.y+z.rgb*w.z,x.rough*w.x+y.rough*w.y+z.rough*w.z,
    x.bump*w.x+y.bump*w.y+z.bump*w.z);
}
void main(){
  vec2 p=vPoint.xz;
  vec4 terrainSample=terrain(p);
  vec3 N=normalize(vNormalWorld);
  float height=vPoint.y,slope=1.-N.y;
  vec3 eye=cameraPosition-vPoint;
  float range=length(eye);
  vec3 V=eye/max(range,.001);
  float broad=surfaceNoise(p+vec2(4800.,-1370.),.00016);
  float variation=surfaceNoise(p+vec2(-3812.,825.),.00059);
  float mosaic=surfaceNoise(p+vec2(2810.,-1884.),.00192);
  float groves=smoothstep(.43,.66,broad*.38+variation*.40+mosaic*.22);
  float shore=1.-smoothstep(2.8,13.+mosaic*17.,height);
  float cliff=smoothstep(.078,.34,slope+(variation-.55)*.22+(mosaic-.5)*.072);
  float rock=max(cliff,smoothstep(356.,572.,height)*(.60+.40*variation));
  float snow=smoothstep(477.+variation*106.,578.+variation*90.,height)*(1.-cliff*.83);
  float trails=1.-smoothstep(.009,.046,abs(variation+(mosaic-.5)*.092-.49));
  float dirt=trails*smoothstep(.37,.67,broad)*(.55+.45*mosaic)*(1.-cliff);
  vec3 litter=mix(vec3(.046,.071,.05),vec3(.13,.153,.10),smoothstep(.25,.77,mosaic));
  vec3 meadow=mix(vec3(.072,.097,.071),vec3(.190,.211,.150),smoothstep(.21,.76,broad*.49+mosaic*.51));
  vec3 stone=mix(vec3(.088,.101,.103),vec3(.254,.248,.221),smoothstep(.25,.77,variation));
  vec3 sand=mix(vec3(.165,.147,.116),vec3(.332,.306,.239),smoothstep(-.75,16.,height));
  vec3 plants=mix(mix(meadow,litter,groves),vec3(.207,.119,.066),dirt*.81);
  vec3 albedo=mix(mix(mix(plants,stone,rock),sand,shore),vec3(.59,.655,.726),snow);
  float rough=mix(mix(mix(.87,.75,rock),mix(.42,.72,smoothstep(0.,10.,height)),shore),.69,snow);
  float detail=1.-smoothstep(500.,1550.,range);
  if(detail>.005){
    vec3 U=vec3(.87,0.,-.493),W=vec3(.493,0.,.87);
    vec2 uv=vec2(dot(vPoint,U),dot(vPoint,W))*.155;
    Surface fine=sampleUp(uv,1.,U,W);
    if(groves>.018)fine=blendSurface(fine,sampleUp(uv*.95,2.,U,W),groves);
    if(dirt>.018)fine=blendSurface(fine,sampleUp(uv*.81,6.,U,W),dirt*.86);
    if(rock>.025)fine=blendSurface(fine,stoneSurface(vPoint,N),rock);
    if(shore>.015)fine=blendSurface(fine,sampleUp(uv*1.08,0.,U,W),shore);
    if(snow>.015)fine=blendSurface(fine,sampleUp(uv*.66,4.,U,W),snow);
    float grains=materialAt(uv*.231+vec2(.26,-.47),rock>.45?3.:1.).g;
    float brightness=clamp(.20+dot(fine.rgb,materialLuma)*3.75+grains*.91,.37,1.53);
    albedo*=mix(vec3(1.),vec3(brightness)*mix(vec3(.89,.974,1.03),vec3(1.13,1.03,.88),clamp(grains*3.2,0.,1.)),detail*.96);
    rough=mix(rough,fine.rough,detail*.78);
    vec3 micro=fine.bump-N*dot(N,fine.bump);
    N=normalize(N+micro*detail*mix(1.06,1.42,rock));
  }
  float bedrock=surfaceNoise(vec2(p.x*.72-p.y*.62,height*5.5+p.y*.29+p.x*.11),.00092);
  float bands=smoothstep(.33,.68,bedrock);
  albedo*=mix(1.,mix(.70,1.18,bands),rock*(1.-snow)*.76);
  float diffuse=max(0.,dot(N,sunDir));
  float cloudShade=mix(1.,.68,smoothstep(.47,.65,clouds(p+sunDir.xz*3190.,.000028)));
  float incidence=max(0.,dot(normalize(vNormalWorld),sunDir));
  float realShadow=mix(1.,sunVisibility(1.48),smoothstep(.012,.088,incidence));
  float sun=terrainSample.b*mix(.095,1.,realShadow)*cloudShade;
  vec3 ambient=mix(vec3(.26,.32,.36),vec3(.48,.54,.57),N.y)*terrainSample.a;
  vec3 light=ambient+(diffuse*.98+.091)*sun*vec3(1.84,1.69,1.44);
  vec3 halfVector=normalize(sunDir+V);
  float nv=max(.06,dot(N,V)),nh=max(0.,dot(N,halfVector)),vh=max(0.,dot(V,halfVector));
  float a=rough*rough,a2=a*a,den=nh*nh*(a2-1.)+1.;
  float d=a2/(3.14159*den*den);
  float k=(rough+1.)*(rough+1.)*.125;
  float visibility=1./max(.15,4.*(nv*(1.-k)+k)*(diffuse*(1.-k)+k));
  float fresnel=.035+.965*pow(1.-vh,5.);
  vec3 color=albedo*light+vec3(1.,.685,.39)*min(.64,d*visibility*fresnel*diffuse)*sun;
  gl_FragColor=vec4(atmosphere(color,vPoint,range),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export const waterFragment=`
varying vec3 vPoint;
${skyLighting}
${terrainData}
${shadows}
uniform int wakeCount;
uniform vec4 foam[30];
uniform vec4 wakeBounds;
uniform sampler2D portReflection;
uniform mat4 portMatrix;
uniform float portWeight;
float wakes(vec2 p,float grain){
  if(any(lessThan(p,wakeBounds.xy))||any(greaterThan(p,wakeBounds.zw)))return 0.;
  float white=0.;
  for(int i=0;i<30;i++){
    if(i>=wakeCount)break;
    vec4 mark=foam[i];
    vec2 d=p-mark.xy;
    if(max(abs(d.x),abs(d.y))>118.)continue;
    float kind=floor(mark.w),age=fract(mark.w);
    float trace;
    if(kind>.5&&kind<1.5){
      float radial=length(d)+grain*5.;
      float radius=4.+age*88.;
      trace=.75*(1.-smoothstep(.42,3.9,abs(radial-radius)))+
        .36*(1.-smoothstep(.3,2.0,abs(radial-radius*.71)));
    }else{
      vec2 f=vec2(sin(mark.z),-cos(mark.z));
      float side=abs(dot(d,vec2(f.y,-f.x))),along=dot(d,f);
      float width=(kind>1.5?3.:16.)+age*27.-along*.47;
      trace=(1.-smoothstep(.45,5.+age*3.,abs(width-side+(grain-.5)*7.)))
        *(1.-smoothstep(7.,35.+age*13.,abs(along+age*26.)));
    }
    white=max(white,trace*(1.-age)*smoothstep(.18,.53,grain));
  }
  return white;
}
vec3 lakeReflection(vec3 point,vec3 R,float grain){
  vec3 sky=skyLight(R);
  vec4 bankColor=cloudLight(R);
  sky=mix(sky,bankColor.rgb,bankColor.a);
  float horizonBlend=smoothstep(-.055,.20,R.y);
  sky=mix(sky,vec3(.19,.25,.27),.19*(1.-horizonBlend));
  if(R.y<.44){
    // The reflected ray intersects coarse terrain samples rather than painting a fixed horizon stripe.
    float last=0.;
    float distance=95.;
    for(int i=0;i<7;i++){
      vec2 p=point.xz+R.xz*distance;
      vec4 surface=terrain(p);
      float h=heightAt(surface);
      float rayHeight=max(.44,distance*R.y);
      if(h>rayHeight){
        float split=mix(last,distance,.61);
        vec4 closer=terrain(point.xz+R.xz*split);
        bool crossed=heightAt(closer)>max(.44,split*R.y);
        if(crossed){surface=closer;distance=split;h=heightAt(closer);}
        float bank=smoothstep(10.,360.,h);
        vec3 ground=mix(vec3(.135,.127,.092),vec3(.227,.189,.225),bank);
        ground*=mix(.59,1.0,surface.b)*(.82+grain*.25);
        vec3 haze=mix(horizon(R),sky, .37);
        return mix(ground,haze,1.-exp(-distance*.000445));
      }
      last=distance;distance=distance*1.77+28.;
    }
  }
  return sky;
}
void main(){
  vec2 p=vPoint.xz;
  vec4 bed=terrain(p);
  float h=heightAt(bed);
  if(h>1.75)discard;
  vec3 eye=cameraPosition-vPoint;
  float range=length(eye);
  vec3 V=eye/max(range,.001);
  float depth=max(0.,-h+.08);

  vec2 eddy=vec2(clouds(p+vec2(472.,-3866.),.00049),clouds(p+vec2(-7172.,1492.),.00073))-.5;
  mat2 crosswind=mat2(.638,.770,-.770,.638);
  vec2 uvA=p*.0108+eddy*.47+clock*vec2(.011,-.008);
  vec2 uvB=crosswind*p*.062+eddy*.26+clock*vec2(-.028,.019);
  vec2 a=texture(surfaceNormals,vec3(uvA,5.)).xy*2.-1.;
  vec2 b=transpose(crosswind)*(texture(surfaceNormals,vec3(uvB,5.)).xy*2.-1.);
  float fine=1.-smoothstep(150.,1600.,range);
  float grain=clouds(p+eddy*21.,.0039);
  float chop=mix(.66,1.45,smoothstep(.23,.68,grain));
  vec2 wave=(a*.19+b*mix(.05,.20,fine))*chop;
  vec3 N=normalize(vec3(wave.x,1.,wave.y));
  vec3 R=reflect(-V,N);
  vec3 broadR=reflect(-V,normalize(vec3(a.x*.093,1.,a.y*.093)));
  float facing=max(0.,dot(N,V));
  float fresnel=.024+.976*pow(1.-facing,5.);

  vec3 absorb=exp(-depth*vec3(.154,.058,.042));
  vec3 floorColor=vec3(.025,.084,.102)+absorb*vec3(.102,.167,.106);
  floorColor=mix(floorColor,vec3(.279,.226,.133),.68*exp(-depth*.32));
  float caustic=pow(clamp(1.-length(a*.74+b*.47),0.,1.),6.);
  floorColor+=vec3(.091,.123,.075)*caustic*exp(-depth*.145)*fine;
  vec3 reflected=lakeReflection(vPoint,normalize(mix(broadR,R,.39)),grain);
  if(portWeight>.0){
    vec4 clip=portMatrix*vec4(vPoint,1.);
    vec2 uv=clip.xy/max(clip.w,.001)*.5+.5+vec2(wave.x,wave.y)*.023;
    if(clip.w>0.&&all(greaterThan(uv,vec2(.002)))&&all(lessThan(uv,vec2(.998)))){
      vec4 harbor=texture2D(portReflection,uv);
      reflected=mix(reflected,harbor.rgb/max(.01,harbor.a),harbor.a*.90);
    }
  }
  float visible=sunVisibility(2.05);
  float glint=max(0.,dot(R,sunDir)),lobe=max(0.,dot(broadR,sunDir));
  float sheen=pow(lobe,110.)*.20+pow(glint,340.)*.68+pow(glint,1570.)*4.45;
  float reflectance=fresnel*.77+.072;
  vec3 color=mix(floorColor*(.62+.38*bed.b),reflected,reflectance);
  color*=mix(.70,1.,visible);
  color+=vec3(1.12,.99,.78)*sheen*visible*(.40+.60*bed.b)*mix(.57,1.42,grain);
  float lace=clouds(p+vec2(710.,-321.),.014);
  float edgeDepth=depth+(grain-.50)*1.45+(lace-.48)*.61+a.x*.65;
  float edge=(1.-smoothstep(.10,1.32,abs(edgeDepth-.52)))*smoothstep(.29,.66,lace*.68+grain*.32);
  float feather=(1.-smoothstep(.17,.72,abs(edgeDepth-1.64+b.y*.96)))*smoothstep(.47,.72,grain);
  float white=max(edge*.82+feather*.21,wakes(p,grain));
  color=mix(color,vec3(.72,.83,.78)*(.57+.43*visible),clamp(white,0.,.91));
  gl_FragColor=vec4(atmosphere(color,vPoint,range),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
