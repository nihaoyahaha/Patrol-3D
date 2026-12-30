import {add,sub,mul,dot,axes,angle,mod,clamp,mix,smooth,PI} from "./math.js";
import {TITAN_DEFEAT} from "./defeat.js";
import {flightConfig} from "./flight-config.js";

const neon="#b9f4e8", faded="#b0b6c3", amber="#ffc990", lockTint="#76ffba";
const type='"Microsoft YaHei UI","PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif';
const digits='Consolas,"Courier New",'+type;
const round=(n,width=3)=>String(Math.round(n)).padStart(width,"0");
const bearing=f=>mod(Math.round(f.yaw*180/PI),360);
const knots=f=>Math.round(f.speed*1.944);
const feet=m=>Math.round(m*3.28084);
const compass=["北","东北","东","东南","南","西南","西","西北"];
const point=([x,y])=>({x,y});

export function createCockpit(canvas){
  const ctx=canvas.getContext("2d");
  const radarTexture=document.createElement("canvas");
  radarTexture.width=62;radarTexture.height=40;
  const radar=radarTexture.getContext("2d");
  let width=1,height=1,ratio=1,lastRadar=-10;
  let lockRound,lastLockAt=-Infinity,lockStartedAt=-Infinity;
  const reducedMotion=matchMedia("(prefers-reduced-motion: reduce)");
  const radarPalette=[[32,23,38],[65,37,38],[104,56,37],[159,86,54],[193,113,61],[228,160,82]];
  function size(w,h,dpr){
    width=w;height=h;ratio=dpr;
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  }
  function rectangle(x,y,w,h,col){
    ctx.fillStyle=col;ctx.fillRect(x,y,w,h);
  }
  function line(from,to,color=neon,w=1.15){
    ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.lineTo(to.x,to.y);ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke();
  }
  function polygon(points,fill,stroke,w=1){
    ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();
    ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.lineWidth=w;ctx.strokeStyle=stroke;ctx.stroke();}
  }
  function text(value,x,y,color=faded,n=13,align="left",mono=false,weight=500){
    ctx.textAlign=align;ctx.textBaseline="alphabetic";
    ctx.font=weight+" "+n+"px "+(mono?digits:type);ctx.fillStyle=color;ctx.fillText(value,x,y);
  }
  function project(p,view){
    const v=sub(p,view.eye),z=dot(v,view.forward);
    if(z<.56)return null;
    const scale=height/(2*view.lens*z);
    return {x:width*.5+dot(v,view.right)*scale,y:height*.5-dot(v,view.up)*scale,z,scale};
  }
  function disk(x,y,r,fill,stroke,w=1){
    ctx.beginPath();ctx.arc(x,y,r,0,PI*2);ctx.fillStyle=fill;ctx.fill();
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=w;ctx.stroke();}
  }
  function gauge(x,y,r,value,variant=amber){
    const dial=ctx.createRadialGradient(x,y,1,x,y,r);
    dial.addColorStop(0,"#1a2633");dial.addColorStop(1,"#0b121d");
    disk(x,y,r+2,"#273344","#4b5666");disk(x,y,r,dial,"#101721");
    for(let i=0;i<=12;i++){
      const a=(.75+i/12*1.5)*PI,dx=Math.cos(a),dy=Math.sin(a),tick=i%3===0?6:3;
      line({x:x+dx*(r-tick),y:y+dy*(r-tick)},{x:x+dx*(r-1),y:y+dy*(r-1)},i>10?"#cc766a":"#83929c",i%3===0?1.4:1);
    }
    const angle=(.75+clamp(value,0,1)*1.5)*PI;
    line({x,y},{x:x+Math.cos(angle)*(r-5),y:y+Math.sin(angle)*(r-5)},variant,1.9);
    disk(x,y,2.6,"#ffe1b7","#956c63");
  }
  function attitude(x,y,r,sim){
    const a=sim.jetAxes(),roll=Math.atan2(a.right[1],a.up[1]);
    disk(x,y,r+2.5,"#2e3b4c","#516275");
    ctx.save();ctx.beginPath();ctx.arc(x,y,r,0,PI*2);ctx.clip();
    ctx.translate(x,y);ctx.rotate(roll);
    const offset=clamp(sim.flight.pitch*52,-r*1.5,r*1.5);
    rectangle(-r*2,-r*2,r*4,r*2+offset,"#477b92");
    rectangle(-r*2,offset,r*4,r*2,"#855454");
    rectangle(-r*2,offset,r*4,1.7,"#f0cfab");
    for(let i=-3;i<=3;i++)if(i!==0)rectangle(-(i%2?7:13),offset+i*8,i%2?14:26,1,"#d0d3c5");
    ctx.restore();
    line({x:x-20,y},{x:x-7,y},amber,1.7);line({x:x+7,y},{x:x+20,y},amber,1.7);
    rectangle(x-1.5,y-1.5,3,3,amber);
  }
  function panel(x,y,w,h,title){
    ctx.fillStyle="#151f2c";ctx.fillRect(x,y,w,h);
    ctx.strokeStyle="#4b5263";ctx.lineWidth=1.2;ctx.strokeRect(x+.6,y+.6,w-1.2,h-1.2);
    ctx.strokeStyle="#2a3747";ctx.strokeRect(x+3,y+3,w-6,h-6);
    for(const dx of [6,w-8]){disk(x+dx,y+6,1.35,"#899297");disk(x+dx,y+h-6,1.35,"#78808a");}
    text(title,x+w*.5,y+17,"#bec4cc",12,"center",false,650);
  }
  function radarImage(sim){
    if(sim.time-lastRadar<.13)return;
    lastRadar=sim.time;
    const p=sim.flight.p,{right,forward}=axes(sim.flight.yaw,0);
    const data=radar.createImageData(62,40);
    for(let y=0;y<40;y++)for(let x=0;x<62;x++){
      const across=(x-31)*32,ahead=(37-y)*38;
      const xWorld=p[0]+right[0]*across+forward[0]*ahead,zWorld=p[2]+right[2]*across+forward[2]*ahead;
      const h=sim.tokyoActive?sim.radarSurface(xWorld,zWorld):sim.ground(xWorld,zWorld);
      const c=radarPalette[h<0?h> -8?1:0:Math.min(5,2+Math.floor(h/97))],j=(y*62+x)*4;
      data.data.set([...c,255],j);
    }
    radar.putImageData(data,0,0);
  }
  function dashboard(sim,opacity){
    const factor=Math.min(width/895,height/540),cx=width/2;
    const y=height-factor*161;
    ctx.save();ctx.globalAlpha=opacity;
    const rail="#242b38",trim="#776774";
    polygon([[0,0],[12*factor+5,0],[85*factor,y+11*factor],[56*factor,y+19*factor],[0,47*factor]],rail,trim);
    polygon([[width,0],[width-12*factor-5,0],[width-85*factor,y+11*factor],[width-56*factor,y+19*factor],[width,47*factor]],rail,trim);
    const dash=ctx.createLinearGradient(0,y,0,height);
    dash.addColorStop(0,"#292c3c");dash.addColorStop(.36,"#161e2b");dash.addColorStop(1,"#101723");
    polygon([[0,y+21*factor],[cx-315*factor,y+9*factor],[cx-196*factor,y-5*factor],[cx+196*factor,y-5*factor],
      [cx+315*factor,y+9*factor],[width,y+21*factor],[width,height],[0,height]],dash,"#1b1725",2);
    line({x:0,y:y+23*factor},{x:cx-314*factor,y:y+11*factor},"#626073",1.6);
    line({x:width,y:y+23*factor},{x:cx+314*factor,y:y+11*factor},"#626073",1.6);
    line({x:cx-194*factor,y:y-4*factor},{x:cx+194*factor,y:y-4*factor},"#82737b",1.6);
    ctx.translate(cx-436*factor,y);ctx.scale(factor,factor);
    const f=sim.flight,alt=feet(f.p[1]),hd=bearing(f);
    panel(0,34,98,119,"空速");gauge(57,88,28,knots(f)/640);text(knots(f)+" 节",57,139,amber,14,"center",true,600);
    const throttle=126-51*f.boost;
    rectangle(11,65,11,71,"#0e1521");rectangle(15,66,3,68,"#3a4a5d");
    rectangle(11,throttle-3,11,16,"#846969");rectangle(8,throttle-5,18,8,"#ab827d");
    panel(104,24,96,129,"姿态与滑移");attitude(152,84,29,sim);
    rectangle(126,130,52,7,"#0b1421");rectangle(150,130,2,7,"#77838f");
    disk(152+clamp(f.turn*24,-23,23),133.5,3.6,amber);
    panel(206,18,103,135,"高度与升降");
    gauge(256,68,24,mod(alt,1000)/1000);
    rectangle(223,105,67,19,"#312a31");text(round(alt,4)+" 英尺",256,120,amber,14,"center",true,650);
    text((f.vertical>=0?"+":"")+Math.round(f.vertical)+" 米/秒",256,142,faded,12,"center",true);
    panel(316,9,182,144,"地形雷达");
    radarImage(sim);
    ctx.imageSmoothingEnabled=false;ctx.drawImage(radarTexture,328,35,158,102);ctx.imageSmoothingEnabled=true;
    const scan=36+mod(sim.time*54,99);
    rectangle(328,scan-3,158,7,"#ffbe762a");line({x:328,y:scan},{x:486,y:scan},"#ffd08ca6");
    line({x:407,y:36},{x:407,y:135},"#f8bc726e");line({x:328,y:78},{x:486,y:78},"#f8bc7240");
    polygon([[407,120],[412,129],[402,129]],amber,"#54403c");
    text("1.4 公里",335,50,amber,11,"left",true);
    if(sim.enRoute||sim.armed){
      const delta=sub(sim.enRoute?sim.waypoint:sim.titan.base,f.p),axesH=axes(f.yaw,0);
      const across=dot(delta,axesH.right)*158/1984,ahead=dot(delta,axesH.forward)*102/1520;
      if(sim.enRoute){
        const scale=Math.max(1,Math.abs(across)/71,ahead/88,-ahead/3);
        const x=407+across/scale,y=130-ahead/scale;
        polygon([[x,y-4],[x+4,y],[x,y+4],[x-4,y]],"#292b31",neon);
      }else{
        const x=407+across,y=130-ahead;
        if(x>333&&x<481&&y>39&&y<133)disk(x,y,3,"#fa8069","#fff1bb");
      }
    }
    panel(505,18,91,135,"航向");gauge(551,72,26,hd/360);
    rectangle(523,105,56,18,"#312a31");text(round(hd)+"°",551,120,amber,14,"center",true,650);
    text(compass[Math.round(hd/45)%8],551,142,faded,12,"center");
    panel(603,24,153,129,"双发推力");
    for(let i=0;i<2;i++){
      const x=644+i*68,power=clamp(.31+.36*Math.min(f.speed/164,1)+f.boost*.32+Math.sin(sim.time*3+i)*.007,0,1);
      gauge(x,77,21,power);
      text(Math.round(power*100)+"%",x,112,amber,14,"center",true);
      rectangle(x-20,119,40,3,"#354157");rectangle(x-20,119,40*power,3,f.boost>.27?"#ee9a70":"#c69b88");
      text(i?"右":"左",x,141,faded,11,"center");
    }
    panel(763,34,110,119,"系统");
    const now=new Date();text(round(now.getHours(),2)+":"+round(now.getMinutes(),2),818,79,amber,20,"center",true,650);
    text("加力",793,102,faded,11,"center");text(f.gear>.02?"起落架":"低空",845,102,faded,11,"center");
    rectangle(781,110,24,6,f.boost>.22?"#eb9a6b":"#53414a");
    rectangle(833,110,24,6,f.gear>.02?"#e4b26f":f.warn?"#f37667":"#4f3a47");
    text("当地时间",818,139,faded,11,"center");
    ctx.restore();
    return y;
  }
  function flightHud(sim,view,opacity,panelTop,topSafe){
    const f=sim.flight,cx=width*.5,cy=height*.5, span=Math.min(width*.34,256),tight=width<520;
    ctx.save();ctx.globalAlpha=opacity;
    ctx.shadowColor="#162730";ctx.shadowBlur=4;
    const headingY=Math.max(topSafe+21,height*.13),hd=bearing(f);
    line({x:cx-span*.63,y:headingY},{x:cx+span*.63,y:headingY});
    for(let i=-35;i<=35;i+=5){
      const d=mod(Math.round(hd/5)*5+i,360),diff=angle((d-hd)*PI/180)*180/PI;
      const x=cx+diff*span/48;
      if(Math.abs(x-cx)>span*.61)continue;
      line({x,y:headingY},{x,y:headingY+(d%10?5:9)});
      if(d%10===0&&Math.abs(x-cx)>24)text(d%90?round(d/10,2):compass[d/45],x,headingY+23,neon,12,"center",true);
    }
    polygon([[cx-24,headingY-15],[cx+24,headingY-15],[cx+24,headingY+11],[cx+6,headingY+11],[cx,headingY+17],
      [cx-6,headingY+11],[cx-24,headingY+11]],"#142733",neon);
    text(round(hd)+"°",cx,headingY+3,neon,14,"center",true,700);
    ctx.save();ctx.beginPath();
    ctx.rect(cx-span*.75,headingY+27,span*1.5,Math.max(10,panelTop-headingY-46));ctx.clip();
    const yaw=Math.atan2(view.forward[0],view.forward[2]);
    const pitch=Math.asin(clamp(view.forward[1],-1,1));
    const at=(az,el)=>project(add(view.eye,mul(axes(az,el).forward,1000)),view);
    for(let j=-80;j<=80;j+=5){
      const elevation=j*PI/180;
      if(Math.abs(elevation-pitch)>.8)continue;
      const outer=j===0?.248:j%10===0?.138:.098,inner=j===0?.033:.042;
      for(const s of [-1,1]){
        const a=at(yaw+s*inner,elevation),b=at(yaw+s*outer,elevation);
        if(!a||!b)continue;
        if(j<0)ctx.setLineDash([5,5]);line(a,b,j===0?"#d7fff4":neon,j===0?1.8:1.18);ctx.setLineDash([]);
        if(j!==0&&j%10===0){
          const q=at(yaw+s*outer,elevation-.014);if(q)line(b,q);
          text(Math.abs(j),b.x+s*7,b.y+4,neon,11,s===1?"left":"right",true);
        }
      }
    }
    ctx.restore();
    const left=cx-span*(tight?.85:1.05),right=width-left;
    for(const [x,value,unit] of [[left,knots(f),"节"],[right,feet(f.p[1]),"英尺"]]){
      const w=tight?37:53;
      rectangle(x-w*.5,cy-12,w,24,"#122633d9");
      line({x:x-w*.5,y:cy-12},{x:x+w*.5,y:cy-12});line({x:x-w*.5,y:cy+12},{x:x+w*.5,y:cy+12});
      text(unit,x,cy-22,neon,12,"center");
      text(value,x,cy+5,neon,15,"center",true,700);
    }
    text("过载 "+f.g.toFixed(1),left,cy+35,neon,11,"center",true);
    text("离地 "+feet(f.clearance),right,cy+35,neon,11,"center",true);
    if(sim.canLaunchMissile){
      const cooldown=sim.missileCooldownLeft;
      const label=cooldown>0?"导弹冷却 "+Math.max(.1,cooldown).toFixed(1)+" 秒":"导弹就绪";
      text(label,cx,Math.min(panelTop-51,cy+77),cooldown>0?amber:neon,11,"center");
    }
    if(f.warn&&Math.floor(sim.time*5)%3!==2)text(f.warn,cx,cy-49,"#ffb087",15,"center",false,700);
    ctx.restore();
  }
  function aimReticle(sim,view,panelTop,topSafe,opacity,aim,locked,sightView=view){
    const q=project(sim.missileSight(sightView),view);
    if(!q||q.x<13||q.x>width-13||q.y<topSafe+8||q.y>panelTop-9||opacity<=0)return;
    const {x,y}=q;
    const report=1-smooth(0,.20,sim.time-sim.airShotAt);
    const tint=report>.38?"#ffe6b5":locked?lockTint:aim.status==="blocked"?amber:"#d5e7ef";
    const r=clamp(Math.min(width,height)*.034,13,24)*(sim.mode===2?.81:1)-report*1.6;
    ctx.save();
    ctx.globalAlpha=opacity;
    ctx.beginPath();
    for(const center of [-PI*.5,PI*.5]){
      const a=center-.98,b=center+.98;
      ctx.moveTo(x+r*Math.cos(a),y+r*Math.sin(a));ctx.arc(x,y,r,a,b);
    }
    for(const sign of [-1,1]){
      ctx.moveTo(x+sign*(r+4),y);ctx.lineTo(x+sign*(r-5),y);
      ctx.moveTo(x+sign*4,y);ctx.lineTo(x+sign*7,y);
    }
    ctx.moveTo(x,y-r-3);ctx.lineTo(x,y-r+3);
    ctx.strokeStyle="#08111cf0";ctx.lineWidth=3.3;ctx.stroke();
    ctx.strokeStyle=tint;ctx.lineWidth=locked?1.8:1.35;ctx.stroke();
    const shimmer=.62+.25*Math.sin(sim.time*6.5);
    ctx.globalAlpha=opacity*(locked||report>.04?1:shimmer);
    const accent=locked?lockTint:"#f6cb93";
    line({x:x-2.5,y:y+r+3},{x:x+2.5,y:y+r+3},accent,1.65);
    disk(x,y,1.65,tint,"#141e28",1.2);
    const age=sim.time-sim.airHitAt;
    if(age<.25){
      ctx.globalAlpha=opacity*(1-smooth(.10,.25,age));
      for(const h of [-1,1])for(const v of [-1,1]){
        line({x:x+h*10,y:y+v*10},{x:x+h*17,y:y+v*17},"#131925",4.5);
        line({x:x+h*10,y:y+v*10},{x:x+h*17,y:y+v*17},"#fff4ca",2.0);
      }
    }
    ctx.restore();
    return {x,y,r};
  }
  function targetCorners(x,y,r,length){
    ctx.beginPath();
    for(const a of [-1,1])for(const b of [-1,1]){
      ctx.moveTo(x+a*(r-length),y+b*r);
      ctx.lineTo(x+a*r,y+b*r);
      ctx.lineTo(x+a*r,y+b*(r-length));
    }
  }
  function targetLabel(label,x,y,locked){
    rectangle(x-72,y-13,144,18,locked?"#092c22ef":"#111925d9");
    if(locked){
      ctx.strokeStyle=lockTint;ctx.lineWidth=1;ctx.strokeRect(x-72,y-13,144,18);
      rectangle(x-71,y-12,3,16,lockTint);
    }
    text(label,x,y,locked?"#deffea":"#ffc693",11,"center",false,700);
  }
  function targetHud(sim,view,panelTop,topSafe,touch,reticle,aim,lockAge){
    const p=sim.titan.rig.focus,locked=Number.isFinite(lockAge),c=locked?lockTint:"#ffc693";
    const distance=Math.round(aim.distance);
    const range=distance.toLocaleString("zh-CN")+" 米";
    const target=project(p,view);
    const visible=target&&target.y>=topSafe+20&&target.y<=panelTop-36&&target.x>37&&target.x<width-37;
    const lockStatus=aim.assisted?"自动锁定":"已锁定";
    ctx.save();
    ctx.shadowColor="#070e18";ctx.shadowBlur=4;
    if(visible){
      const {x,y}=target,r=clamp(target.scale*25,locked?21:15,41);
      const status=locked?lockStatus:aim.status==="blocked"?"射线受阻":
        aim.status==="range"?"超出射程":"对准巨兽";
      const pulse=reducedMotion.matches?0:1-smooth(0,.48,lockAge);
      ctx.save();
      ctx.beginPath();ctx.rect(0,topSafe,width,panelTop-topSafe);ctx.clip();
      if(pulse>0){
        ctx.save();ctx.globalAlpha*=pulse*.65;
        const spread=8+24*smooth(0,.48,lockAge);
        targetCorners(x,y,r+spread,12);
        ctx.strokeStyle=c;ctx.lineWidth=1.5;ctx.stroke();
        ctx.restore();
      }
      targetCorners(x,y,r+12*pulse,locked?Math.max(14,r*.55):10);
      ctx.strokeStyle="#07121c";ctx.lineWidth=locked?6:3.4;ctx.stroke();
      if(locked){ctx.shadowColor=c;ctx.shadowBlur=8+7*pulse;}
      ctx.strokeStyle=pulse>.64?"#e5fff0":c;
      ctx.lineWidth=locked?2.6+1.1*pulse:1.6;ctx.stroke();
      ctx.restore();
      const labelX=clamp(x,75,width-75);
      let labelY=y+r+19<panelTop-49?y+r+17:y-r-8;
      if(reticle&&Math.abs(labelX-reticle.x)<75+reticle.r&&
        labelY-13<reticle.y+reticle.r+6&&labelY+5>reticle.y-reticle.r-6){
        const below=reticle.y+reticle.r+23;
        labelY=below<panelTop-49?below:reticle.y-reticle.r-13;
      }
      targetLabel(status+"  ·  "+range,labelX,clamp(labelY,topSafe+15,panelTop-7),locked);
    }else{
      const d=sub(p,view.eye),flyingBehind=!target&&sim.mode!==0;
      const fromPlane=sub(p,sim.flight.p);
      const side=angle(Math.atan2(fromPlane[0],fromPlane[2])-sim.flight.yaw);
      const left=Math.abs(Math.abs(side)-PI)<.014?sim.flight.turn<0:side<0;
      const x=flyingBehind?(left?-1:1):dot(d,view.right);
      const y=flyingBehind?.33:-dot(d,view.up);
      const heading=Math.hypot(x,y)>.001?Math.atan2(y,x):PI*.5;
      const nx=Math.cos(heading),ny=Math.sin(heading);
      const bottom=panelTop-(touch?103:63),top=Math.min(topSafe+30,bottom-34);
      const border=Math.min(Math.max(8,width*.5-45)/Math.max(.001,Math.abs(nx)),
        (bottom-top)*.5/Math.max(.001,Math.abs(ny)));
      const px=width*.5+nx*border,py=(top+bottom)*.5+ny*border;
      polygon([[px+nx*10,py+ny*10],[px-nx*6-ny*6,py-ny*6+nx*6],[px-nx*6+ny*6,py-ny*6-nx*6]],c,"#101827",1.5);
      const labelX=clamp(px-nx*74,75,width-75),labelY=py-ny*20+4;
      const label=locked?lockStatus:flyingBehind?"巨兽在后方":"巨兽";
      targetLabel(label+" · "+range,labelX,labelY,locked);
    }
    ctx.restore();
  }
  function navigationHud(sim,view,panelTop,topSafe){
    const {waypoint,flight}=sim;
    const p=sim.tokyoActive&&sim.missionPhase==="arrival"?sim.titan.rig.focus:
      [waypoint[0],Math.max(waypoint[1],0)+99,waypoint[2]];
    const q=project(p,view);
    const tint=sim.missionPhase==="arrival"?"#ffc1a1":neon;
    const safeTop=Math.min(panelTop-43,topSafe+27);
    const inFrame=q&&q.x>48&&q.x<width-48&&q.y>safeTop&&q.y<panelTop-38;
    if(inFrame){
      const {x,y}=q,r=8;
      polygon([[x,y-r],[x+r,y],[x,y+r],[x-r,y]],"#283e419c",tint,1.45);
      text(sim.missionPhase==="arrival"?"巨型目标":sim.tokyoActive?"东京市中心":"交战区",x,y+27,tint,11,"center",false,700);
      return;
    }
    const d=sub(p,flight.p),dir=dot(d,view.right),up=-dot(d,view.up);
    const behind=dot(d,view.forward)<0;
    const a=sim.mode===0?Math.atan2(up,dir):behind?
      (dir<0?Math.PI:0):Math.atan2(up,dir);
    const ux=Math.cos(a),uy=Math.sin(a),mid=(safeTop+panelTop-34)*.5;
    const rows=Math.max(17,(panelTop-safeTop-40)*.5);
    const k=Math.min((width*.5-40)/Math.max(.001,Math.abs(ux)),rows/Math.max(.001,Math.abs(uy)));
    const x=width*.5+ux*k,y=mid+uy*k;
    polygon([[x+ux*8,y+uy*8],[x-ux*5-uy*5,y-uy*5+ux*5],[x-ux*5+uy*5,y-uy*5-ux*5]],tint);
    text("航标",x-ux*22,y-uy*22+4,tint,11,"center");
  }
  function dorsalPlayerHud(sim,shot,topSafe,touch){
    if(!shot?.combat||shot.weight<=.15)return;
    const air=sim.giant.phase==="flight";
    if((!air&&!sim.groundCombat)||sim.flightEmergency)return;
    const player=air?sim.flight.p:add(sim.giant.p,[0,87,0]);
    const {view}=shot,q=project(player,view);
    const top=Math.min(topSafe+20,height*.52),bottom=Math.max(top+20,height-(touch?102:34));
    const margin=Math.min(58,width*.21),center=(top+bottom)*.5;
    const visible=q&&q.x>=margin&&q.x<=width-margin&&q.y>=top&&q.y<=bottom;
    const tint="#b7f5ed";
    ctx.save();
    ctx.globalAlpha=smooth(.15,.40,shot.weight);
    let x,y;
    if(visible){
      x=q.x;y=q.y;
      const r=clamp(q.scale*(air?12:18),10,24);
      targetCorners(x,y,r,6);
      ctx.strokeStyle="#111c28";ctx.lineWidth=3.5;ctx.stroke();
      ctx.strokeStyle=tint;ctx.lineWidth=1.35;ctx.stroke();
      y+=r+16;
    }else{
      const offset=sub(player,view.eye);
      const horizontal=q?q.x-width*.5:dot(offset,view.right);
      const vertical=q?q.y-center:-dot(offset,view.up);
      const direction=Math.hypot(horizontal,vertical)>.001?Math.atan2(vertical,horizontal):Math.PI*.5;
      const ux=Math.cos(direction),uy=Math.sin(direction);
      const reach=Math.min((width*.5-margin)/Math.max(.001,Math.abs(ux)),
        (bottom-top)*.5/Math.max(.001,Math.abs(uy)));
      x=width*.5+ux*reach;y=center+uy*reach;
      polygon([[x+ux*8,y+uy*8],[x-ux*5-uy*5,y-uy*5+ux*5],[x-ux*5+uy*5,y-uy*5-ux*5]],tint,"#101827",1.5);
      x-=ux*43;y-=uy*19;
    }
    const label=air?"战机 · 离地 "+Math.round(sim.flight.clearance)+" 米":"光之巨人";
    const w=air?110:70;
    x=clamp(x,w*.5+7,width-w*.5-7);y=clamp(y,top+12,bottom+14);
    rectangle(x-w*.5,y-13,w,18,"#0d1822df");
    text(label,x,y,tint,11,"center",false,700);
    ctx.restore();
  }
  function iceEdges(sim){
    const {ground,at,until}=sim.freeze;
    const power=smooth(0,.15,sim.time-at)*smooth(0,.2,until-sim.time);
    const depth=Math.min(width,height)*(ground?.065:.105)*power;
    ctx.save();
    ctx.globalAlpha=power;
    for(let side=0;side<4;side++){
      const span=side%2?height:width;
      const gradient=ctx.createLinearGradient(0,0,0,Math.max(1,depth*1.8));
      gradient.addColorStop(0,"#78e6ff69");gradient.addColorStop(1,"#338bff00");
      rectangle(0,0,span,depth*1.8,gradient);
      for(let i=0;i<20;i++){
        const x=i*span/20,reach=depth*(.16+.72*Math.abs(Math.cos(i*7.39+side)))*(.44+.56*Math.abs(i/10-1));
        const tip=[x+reach*.65,reach];
        polygon([[x,0],tip,[x+reach*.78,0]],"#a7eeff3b","#d1fbff66",.7);
        polygon([[x,0],tip,[x+reach*.28,0]],"#56aaff52");
      }
      ctx.translate(span,0);ctx.rotate(PI/2);
    }
    ctx.restore();
  }
  function draw(sim,{touch=false,warningBottom=74}={},missileAim=null){
    ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height);
    if(lockRound!==sim.titan.started){
      lockRound=sim.titan.started;
      lastLockAt=lockStartedAt=-Infinity;
    }
    if(!sim.flying)return 0;
    if(sim.titan.detonation){
      const age=sim.time-sim.titan.dead;
      const flash=smooth(TITAN_DEFEAT.blast,TITAN_DEFEAT.vanish,age)*(1-smooth(TITAN_DEFEAT.vanish,.85,age));
      if(flash>0)rectangle(0,0,width,height,"rgba(255,224,178,"+flash*.72+")");
    }
    const shot=sim.dorsalCamera,view=shot?.view??sim.view;
    const gameplayHud=1-smooth(0,.32,Math.max(shot?.weight??0,view.closeUp??0));
    if(sim.giant.phase!=="flight"){
      if(sim.freeze)iceEdges(sim);
      else if(sim.time-sim.giant.hit<.73){
        const age=sim.time-sim.giant.hit,red=ctx.createRadialGradient(width*.5,height*.49,Math.min(width,height)*.21,width*.5,height*.49,Math.max(width,height)*.66);
        red.addColorStop(0,"#b9223100");red.addColorStop(1,"#f2484288");
        ctx.globalAlpha=1-smooth(.06,.73,age);rectangle(0,0,width,height,red);ctx.globalAlpha=1;
      }
      if(sim.groundCombat&&gameplayHud>0){
        const q=project(sim.titan.rig.focus,view);
        if(q&&q.x>27&&q.x<width-27&&q.y>warningBottom+12&&q.y<height-42){
          const r=13,tint=sim.giant.clash?"#ffe0bd":"#b2eaf3";
          ctx.globalAlpha=gameplayHud;
          for(const s of [-1,1]){
            line({x:q.x+s*r,y:q.y-5},{x:q.x+s*r,y:q.y+5},tint,1.4);
            line({x:q.x+s*r,y:q.y-5},{x:q.x+s*(r-4),y:q.y-5},tint,1.4);
            line({x:q.x+s*r,y:q.y+5},{x:q.x+s*(r-4),y:q.y+5},tint,1.4);
          }
          ctx.globalAlpha=1;
        }
      }
      dorsalPlayerHud(sim,shot,warningBottom,touch);
      return 0;
    }
    if(sim.flightEmergency?.kind==="crash")return 0;
    const sightView=sim.view,t=sim.transition,cockpit=sim.mode===2?(t?smooth(.69,1,t.t):1):t?.from===2?1-smooth(0,.36,t.t):0;
    const opacity=cockpit*gameplayHud*(sim.titan.dead<0?1:1-smooth(0,.64,sim.time-sim.titan.dead));
    const y=opacity>0?dashboard(sim,opacity):height;
    if(opacity>0)flightHud(sim,view,opacity,y,warningBottom);
    if(sim.titan.dead<0&&gameplayHud>0){
      ctx.globalAlpha=gameplayHud;
      if(sim.mode===0){
        const top=warningBottom+7;
        rectangle(17,top,58,63,"#132130e0");
        text("北",46,top+19,amber,13,"center",false,700);
        polygon([[46,top+24],[41,top+33],[51,top+33]],amber);
        line({x:46,y:top+32},{x:46,y:top+41},amber);
        text(round(bearing(sim.flight))+"°",46,top+56,"#fce4bd",12,"center",true);
        text(knots(sim.flight)+" 节",21,height-42,"#f6ddbc",13,"left",true);
        text(feet(sim.flight.p[1])+" 英尺",21,height-23,"#f6ddbc",13,"left",true);
      }
      const exterior=sim.mode!==2?gameplayHud*(t?smooth(.32,.86,t.t):1):0;
      const aim=missileAim??sim.missileSolution(sightView);
      const locked=sim.canLaunchMissile&&aim.lock;
      if(locked){
        if(sim.time-lastLockAt>=flightConfig.lockReacquireDelay)lockStartedAt=sim.time;
        lastLockAt=sim.time;
      }
      const lockAge=locked?sim.time-lockStartedAt:Infinity;
      const reticle=aimReticle(sim,view,y,warningBottom,Math.max(exterior,opacity),aim,locked,sightView);
      if(locked||!sim.enRoute&&sim.armed)targetHud(sim,view,y,warningBottom,touch,reticle,aim,lockAge);
      else if(sim.enRoute)navigationHud(sim,view,y,warningBottom);
      ctx.globalAlpha=1;
    }
    dorsalPlayerHud(sim,shot,warningBottom,touch);
    const age=sim.time-sim.playerHit;
    if(sim.freeze)iceEdges(sim);
    else if(age<1.16){
      const alpha=(1-smooth(.04,1.16,age))*(.55+.38*Math.abs(Math.cos(age*18)));
      const red=ctx.createRadialGradient(width*.5,height*.49,Math.min(width,height)*.21,width*.5,height*.49,Math.max(width,height)*.64);
      red.addColorStop(0,"#ce274200");red.addColorStop(.61,"#c51d391c");red.addColorStop(1,"#fa4c52d9");
      ctx.globalAlpha=alpha;rectangle(0,0,width,height,red);ctx.strokeStyle="#ff695b91";ctx.lineWidth=8;ctx.strokeRect(3,3,width-6,height-6);ctx.globalAlpha=1;
      if(Math.floor(age*10)%3!==1)text("受击警报 · 紧急拉起",width*.5,height*.35,"#ffc0a6",17,"center",false,700);
    }
    return height-y;
  }
  return {size,draw};
}
