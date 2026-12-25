import * as THREE from "three";
import {add,blend,clamp,mul,smooth,TAU} from "./math.js";

// One batch for the short-lived arcs, sparks and afterimages. The shader
// expands each line in view space, keeping it visible at oblique angles.
export function createCombatStreaks(scene){
  const capacity=256;
  const geometry=new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute([0,-1,0,1,-1,0,1,1,0,0,1,0],3));
  geometry.setIndex([0,1,2,0,2,3]);
  function attribute(name){
    const data=new THREE.InstancedBufferAttribute(new Float32Array(capacity*4),4);
    geometry.setAttribute(name,data.setUsage(THREE.DynamicDrawUsage));
    return data;
  }
  const starts=attribute("startWidth"),ends=attribute("endWidth"),colors=attribute("colorAlpha");
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
    vertexShader:`
      attribute vec4 startWidth,endWidth,colorAlpha;
      varying vec4 tint;
      varying float across;
      void main(){
        vec4 a=modelViewMatrix*vec4(startWidth.xyz,1.);
        vec4 b=modelViewMatrix*vec4(endWidth.xyz,1.);
        vec4 p=mix(a,b,position.x);
        vec2 v=b.xy-a.xy;
        vec2 side=vec2(-v.y,v.x)/max(length(v),.001);
        p.xy+=side*mix(startWidth.w,endWidth.w,position.x)*position.y;
        gl_Position=projectionMatrix*p;
        tint=colorAlpha;
        across=position.y;
      }`,
    fragmentShader:`
      varying vec4 tint;
      varying float across;
      void main(){
        float r=abs(across);
        float edge=1.-smoothstep(.015,.18,r);
        vec3 light=tint.rgb*(.38+1.4*edge)+vec3(.9)*edge;
        gl_FragColor=vec4(light,tint.a*(1.-smoothstep(.02,1.,r)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh=new THREE.Mesh(geometry,material);
  mesh.renderOrder=11;
  mesh.visible=mesh.frustumCulled=false;
  scene.add(mesh);
  const ice=[.02,.75,2.2],plasma=[1.82,.045,.48],gold=[2,.63,.12];
  let count=0,lastAttack=null;
  const history=[];
  function line(a,b,w,h,color,alpha){
    if(count>=capacity||alpha<.005)return;
    starts.setXYZW(count,a[0],a[1],-a[2],w);
    ends.setXYZW(count,b[0],b[1],-b[2],h);
    colors.setXYZW(count,...color,alpha);
    count++;
  }
  function bolt(a,b,seed,clock,amount,width=2.2,steps=11,jitter=5){
    let from=a;
    for(let j=1;j<=steps;j++){
      const t=j/steps,n=seed*17+j*31+Math.floor(clock*18)*7;
      const shake=jitter*Math.sin(Math.PI*t);
      const p=add(blend(a,b,t),[Math.sin(n*2.7)*shake,Math.cos(n)*shake,Math.sin(n*5.4)*shake]);
      line(from,p,width,width*.89,ice,amount);
      from=p;
    }
  }
  function burst(origin,age,radius,color){
    if(age<0||age>.36)return;
    const k=age/.36;
    for(let i=0;i<29;i++){
      const a=i*2.4;
      const direction=[Math.sin(a),Math.sin(a*3.31)*.95,Math.cos(a)];
      const length=radius*(.45+i%7*.10)*(1-(1-k)**3);
      const tail=add(origin,mul(direction,length*(.1+.88*k)));
      const head=add(origin,mul(direction,length));
      line(tail,head,1.9*(1-k),.14,i%4?color:gold,1-k*k);
    }
  }
  function crown(titan,age){
    const {base,rig}=titan;
    const pulse=smooth(.35,.92,age)*(1-smooth(1.31,2.22,age));
    if(pulse>0){
      for(let i=0;i<4;i++){
        const a=age*1.47+i*TAU/4;
        const ground=add(base,[Math.sin(a)*90,2,Math.cos(a)*90]);
        bolt(ground,rig.claws[i%2],i,age,pulse*.93);
      }
    }
    // Two tapered spirals unwind from the feet when the torso springs up.
    for(let sign of [-1,1]){
      const k=clamp((age-1.03-(sign+1)*.07)/.94,0,1);
      if(k===0||k===1)continue;
      let prev;
      for(let i=0;i<=38;i++){
        const u=i/38,a=sign*(k*5+u*4.3),r=56+84*k;
        const p=add(base,[Math.sin(a)*r,5+k*(56+112*u),Math.cos(a)*r]);
        if(prev)line(prev,p,u*3.4,u*3.5,ice,u*Math.sin(Math.PI*k));
        prev=p;
      }
    }
    burst(rig.focus,age-1.16,135,ice);
  }
  function slam(titan,attack,phase){
    const hands=titan.rig.claws;
    const power=smooth(-1.35,-.49,phase)*(1-smooth(-.08,.06,phase));
    if(power>0){
      bolt(hands[0],hands[1],6,phase,power);
      for(const p of hands){
        for(let j=0;j<14;j++){
          const angle=j*2.4+phase*2,k=(j*.618+phase*1.6+4)%1;
          const ray=[Math.sin(angle),Math.cos(j*5.2),Math.cos(angle)];
          line(add(p,mul(ray,39*(1-k))),add(p,mul(ray,27*(1-k))),.11,1.65,ice,power*Math.sin(Math.PI*k));
        }
      }
    }
    if(phase>=0&&phase<.37){
      const p=attack.target;
      burst(add(p,[0,9,0]),phase,attack.radius*1.8,ice);
      if(attack.ground){
        for(let i=0;i<2;i++){
          const origin=hands[i].slice();
          origin[1]=titan.base[1]+4;
          bolt(origin,add(p,[0,5,0]),13+i,phase,1-phase/.37,3.8);
        }
      }
    }
  }
  function volley(titan,attack,phase,rays){
    const tips=titan.rig.finTips;
    if(!tips?.length)return;
    const age=phase<.38?phase:phase-attack.spec.interval;
    const charge=smooth(-1.42,-.04,age)*(1-smooth(.04,.34,age));
    if(charge>0){
      for(let i=1;i<tips.length;i++){
        bolt(tips[i-1],tips[i],i,phase,charge,3.3,6,6);
        const p=tips[i];
        line(add(p,[-10,0,0]),add(p,[10,0,0]),6,6,ice,charge*.65);
      }
    }
    for(const {from,end,index,age} of rays){
      const intensity=smooth(0,.055,age)*(1-smooth(1.37,1.72,age));
      const neck=blend(from,end,.79);
      line(from,neck,.35,6.2,ice,intensity*.68);
      bolt(from,neck,index,phase,intensity,3.1,7,11);
    }
  }
  function wake(titan,attack,phase,color){
    const tail=attack.spec.kind==="tail";
    if(phase<0||(!tail&&attack.rushStopped))return;
    const rig=titan.rig,points=tail?rig.tail.slice(-3):rig.claws;
    if(!history.length||phase>history.at(-1).at+.008)history.push({at:phase,points});
    while(history.length>24||history.length&&phase-history[0].at>.22)history.shift();
    const intensity=smooth(.025,.23,phase)*(1-smooth(attack.spec.strike-.33,attack.spec.strike,phase));
    for(let i=1;i<history.length;i++){
      const strength=(1-(phase-history[i].at)/.22)*intensity;
      for(let j=0;j<points.length;j++){
        const a=history[i-1].points[j],b=history[i].points[j];
        line(a,b,strength*3,strength*4,color,strength*.85);
        line(add(a,[0,6,0]),add(b,[0,6,0]),strength,strength*1.5,color,strength*.56);
      }
    }
  }
  return function update(sim){
    const {titan,time}=sim,attack=titan.attack;
    mesh.visible=false;
    count=0;
    if(attack!==lastAttack){lastAttack=attack;history.length=0;}
    if(!sim.titanVisible||titan.dead>=0||!titan.rig?.claws)return;
    if(titan.abyss.start!==null&&!titan.abyss.active)crown(titan,time-titan.abyss.start);
    if(attack){
      const phase=sim.phaseOf(attack);
      if(attack.spec.ice)volley(titan,attack,phase,sim.dorsalRays);
      if(attack.spec.kind==="eruption")slam(titan,attack,phase);
      if(attack.impact)burst(attack.impact.p,time-attack.impact.at,80,ice);
      if(attack.ground&&(attack.spec.kind==="tail"||attack.spec.kind==="rush")){
        wake(titan,attack,phase,titan.abyss.active?ice:plasma);
      }
    }
    if(!count)return;
    geometry.instanceCount=count;
    starts.needsUpdate=ends.needsUpdate=colors.needsUpdate=true;
    mesh.visible=true;
  };
}
