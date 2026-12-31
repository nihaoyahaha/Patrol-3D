import {add,angle,axes,blend,bone,clamp,cross,dot,local,mix,mul,smooth,sub,unit} from "./math.js";
import {BRIDGE_Z,bridgeTop} from "./harbor-layout.js";
import {ZEPERION_WIND,ZEPERION_RECOVERY} from "./zeperion.js";

const duelOffset=[0,0,0];

function easeCamera(t){
  const p=clamp(t,0,1);
  return p*p*p*(p*(p*6-15)+10);
}

function blendShots(from,to,k,lift=0){
  if(k<=0)return from;
  if(k>=1)return to;
  const eye=blend(from.eye,to.eye,k),focus=blend(from.focus,to.focus,k);
  eye[1]+=Math.sin(Math.PI*k)*lift;
  return {...bone(eye,focus),eye,focus,lens:mix(from.lens,to.lens,k)};
}

function headLens(mouth,eye,view,aspect,margin){
  const head=sub(add(mouth,[0,20,0]),eye);
  const depth=Math.max(20,dot(head,view.forward));
  return Math.max(Math.abs(dot(head,view.right))/(depth*aspect*margin),Math.abs(dot(head,view.up))/(depth*margin));
}

function clearBridge(eye,position){
  const subject=[position[0],Math.max(5,position[1]+8),position[2]];
  const dz=eye[2]-subject[2],horizontal=Math.hypot(eye[0]-position[0],dz);
  if(horizontal<1||Math.abs(dz)<1)return eye;
  let lift=0,stop=1;
  const samples=Math.ceil(horizontal/9);
  for(let i=1;i<=samples;i++){
    const k=i/samples,x=mix(position[0],eye[0],k),z=mix(position[2],eye[2],k);
    const obstacle=bridgeTop(x,z,6);
    const needed=obstacle+12-mix(subject[1],eye[1],k);
    if(needed<=0)continue;
    lift=Math.max(lift,needed/k);
    stop=Math.min(stop,k);
  }
  if(lift<=65)return lift>0?[eye[0],eye[1]+lift,eye[2]]:eye;
  if(Math.abs(position[2]-BRIDGE_Z)>17){
    const side=Math.sign(eye[0]-position[0])||1;
    return [position[0]+side*Math.max(Math.abs(eye[0]-position[0]),horizontal*.73),eye[1],
      position[2]+Math.sign(position[2]-BRIDGE_Z)*clamp(horizontal*.40,65,128)];
  }
  return blend(subject,eye,Math.max(.05,stop-15/horizontal));
}

export function createGiantCamera({ground,surfaceAt,obstructions}){
  let intensity=0,roarAt=-Infinity;
  let nextScout=-Infinity,shotOffset=duelOffset;
  let defeatBearing=null;
  let victoryPlacement=null;
  let portraitPlacement=null,closeUpPlacement=null;
  let dorsal=null,lastDorsalAttack=null;
  const clear=(eye,scene)=>scene.city?eye:clearBridge(eye,scene.position);

  function duelView(scene,distance,near,basis){
    const {position,bossPosition,city,time,aspect,launch}=scene;
    const span=clamp(distance,92,680);
    const growth=scene.crystalGrowth??0;
    const lateral=clamp(197+span*.068+near*24,208,267);
    const height=87+near*4+growth*17;
    const raised=scene.crystalLift??0;
    // Keep the camera on one side of the fighters so forward and back keep
    // their screen direction even when the giant lands on the opposite side.
    const eyeAt=([depth,side,lift])=>add(position,local([lateral+side,height+lift,span*.47+depth],basis));
    const low=launch?smooth(.08,.40,launch.age)*(1-smooth(launch.duration-.60,launch.duration-.14,launch.age)):0;
    const center=clamp(117/distance,.42,.49);
    const focus=add(blend(position,bossPosition,center),[0,mix(85+growth*15+raised*6,63,low),0]);
    if(city&&time>=nextScout){
      nextScout=time+.14;
      const hero=add(position,[0,mix(75,22,low),0]),boss=add(bossPosition,[0,92,0]);
      const previousOffset=shotOffset;
      let best=Infinity;
      const depths=launch?[0,-27,27,-51,51,-83,83]:[0,-27,27,-51,51];
      const candidates=depths.map(depth=>[depth,0,0]);
      candidates.push([0,-36,8],[-51,-38,14],[51,-38,14],[0,32,21]);
      for(const offset of candidates){
        const [depth,side,lift]=offset;
        const candidate=eyeAt(offset);
        const inside=surfaceAt(candidate[0],candidate[2],5)>candidate[1]-5;
        const score=(inside?16:0)+3*(obstructions(candidate,hero)+obstructions(candidate,boss))
          +Math.abs(depth)*.024+Math.abs(side)*.033+lift*.052+Math.hypot(...sub(offset,previousOffset))*.014;
        if(score<best){best=score;shotOffset=offset;}
        if(best===0)break;
      }
    }
    const offset=city?shotOffset:duelOffset;
    const eye=eyeAt(offset);
    if(city)eye[1]=Math.max(eye[1],surfaceAt(eye[0],eye[2],5)+6);
    const ratio=Math.max(.55-.15*growth,aspect);
    let lens=Math.max(.55+near*.025+growth*.139+raised*.083,(span*.51+73+growth*9)/((lateral+offset[1])*ratio));
    if(scene.bossMouth){
      lens=Math.max(lens,headLens(scene.bossMouth,eye,bone(eye,focus),ratio,.84));
    }
    // Widen the field on phones without moving the camera behind buildings.
    const portrait=1-smooth(.55,.9,aspect);
    return {eye,focus,lens:clamp(lens,.55,1.05+.74*growth*portrait)};
  }

  function awakeningView(scene,combat){
    const {bossPosition:base,bossMouth:mouth,bossChest:chest,bossHead:head=mouth,aspect,roarFront:front}=scene;
    const yaw=closeUpPlacement?.yaw??scene.bossYaw;
    const basis=axes(yaw,0);
    // Orbit around the neck, aligned with the actual head rather than the root.
    const offset=dot(sub(head,base),basis.right);
    const position=add(base,local([offset,0,58],basis));
    const focus=blend(blend(chest,mouth,.34),blend(chest,head,.78),front);
    const shot={position,yaw,aspect,focus,subjects:[mouth],minLens:mix(.40,.245,scene.roar)};
    if(!closeUpPlacement){
      const side=dot(sub(combat.eye,position),basis.right)>=0?1:-1;
      let best=Infinity;
      for(const bearing of [1.53,1.32,1.72])for(const radius of [144,122,164]){
        const candidate={yaw,bearing:side*bearing,radius,height:76};
        const {eye}=titanShotFrame(shot,candidate);
        const score=Math.abs(bearing-1.53)*4+Math.abs(radius-144)*.04+
          (eye[1]-position[1]-candidate.height)*.25+
          (scene.city?obstructions(eye,mouth)*6+obstructions(eye,chest)*4:0);
        if(score<best){best=score;closeUpPlacement=candidate;}
      }
    }
    // Rise above the player before crossing the line between the fighters.
    const {bearing,radius,height}=closeUpPlacement;
    const side=Math.sign(bearing);
    const approach=side*angle(scene.lookYaw+Math.PI-yaw);
    const dodge=smooth(.08,1.26,approach)*(1-smooth(2.25,Math.PI,approach));
    return titanShotFrame(shot,{
      bearing:mix(bearing,side*2.12,dodge)*(1-front),
      radius:mix(mix(radius,103,dodge),112,front),
      height:mix(height,161,smooth(.11,1-.52*dodge,front))
    });
  }

  function portraitView(scene){
    const {position,yaw}=scene;
    const feet=add(position,[0,9,0]),head=add(position,[0,128,0]),focus=add(position,[0,72,0]);
    const shot={position,yaw,aspect:scene.aspect,focus,subjects:[feet,head]};
    if(!portraitPlacement){
      let best=Infinity;
      const sides=scene.phase==="transform"?[1]:[1,-1];
      for(const side of sides)for(const bearing of [.63,.38,.89]){
        for(const [radius,height] of [[184,65],[208,81],[233,103]]){
          const candidate={bearing:bearing*side,radius,height};
          const {eye}=titanShotFrame(shot,candidate);
          let score=(radius-184)*.05+Math.abs(bearing-.63)*2+(side>0?0:.35)+
            (eye[1]-position[1]-height)*.29;
          if(scene.city)score+=obstructions(eye,focus)*8+obstructions(eye,head)*5+obstructions(eye,feet)*3;
          if(score<best){best=score;portraitPlacement=candidate;}
        }
      }
    }
    const view=titanShotFrame(shot,portraitPlacement);
    return {...view,focus,lens:Math.max(.60,view.lens)};
  }

  function frame(scene){
    const {phase,position,yaw,lookYaw,bossPosition,bossYaw,city,time}=scene;
    if(phase!=="down")defeatBearing=null;
    if(phase!=="victory")victoryPlacement=null;
    if(!scene.presentation)portraitPlacement=null;
    if(!scene.closeUp)closeUpPlacement=null;
    if(scene.presentation?.weight>=1)return portraitView(scene);
    if(phase==="victory"){
      const {center,lobes,surface}=scene.detonation;
      const spread=smooth(.42,2.26,scene.age);
      const focus=add(blend(center,lobes.at(-1).p,.19),[0,spread*25,0]);
      const blastScene={position:bossPosition,yaw:bossYaw,city,aspect:scene.aspect,focus,
        subjects:[center,lobes[1].p,lobes.at(-1).p,surface]};
      victoryPlacement??=findTitanPlacement(blastScene,{eye:scene.entryEye??position});
      const {bearing,radius,height}=victoryPlacement;
      const shot=titanShotFrame(blastScene,{bearing,radius:radius+spread*75,height:height+spread*43});
      const blast={...shot,focus,lens:Math.max(.63,shot.lens)};
      if(!scene.presentation)return blast;
      const portrait=portraitView(scene);
      const mid=blend(blast.eye,portrait.eye,.5);
      const lift=Math.max(27,surfaceAt(mid[0],mid[2],7)+16-mid[1]);
      return blendShots(blast,portrait,scene.presentation.weight,lift);
    }
    if(phase==="down"){
      const stepIn=smooth(.32,3.48,scene.age);
      const focus=add(scene.defeatFocus??add(position,[0,64,0]),[0,mix(2,8,stepIn),0]);
      const radius=mix(220,163,stepIn);
      const eyeAt=(subject,bearing,distance,height)=>
        add(subject,[Math.sin(bearing)*distance,height,Math.cos(bearing)*distance]);
      if(defeatBearing===null){
        const entry=scene.entryEye?sub(scene.entryEye,focus):local([1,0,0],axes(yaw,0));
        const entryBearing=Math.atan2(entry[0],entry[2]);
        const route=[focus,...(scene.defeatPath??[])];
        let best=Infinity;
        for(const turn of [0,.46,-.46,.89,-.89,1.32,-1.32,1.82,-1.82,2.42,-2.42,Math.PI]){
          const bearing=entryBearing+turn;
          let score=Math.abs(turn)*3;
          for(const [i,subject] of route.entries()){
            const p=eyeAt(subject,bearing,220-i*27,mix(42,67,i*.5));
            const floor=surfaceAt(p[0],p[2]),height=Math.max(0,floor+12-p[1]);
            const bossDistance=Math.hypot(p[0]-bossPosition[0],p[2]-bossPosition[2]);
            score+=height*.12+(city?obstructions(p,subject)*5:0)+Math.max(0,122-bossDistance)*.11;
          }
          if(score<best){best=score;defeatBearing=bearing;}
          if(score===0)break;
        }
      }
      const eye=eyeAt(focus,defeatBearing,radius,mix(39,58,stepIn));
      eye[1]=Math.max(eye[1],surfaceAt(eye[0],eye[2])+12);
      return {...bone(eye,focus),eye,focus,lens:mix(.60,.54,stepIn)};
    }
    const distance=Math.hypot(position[0]-bossPosition[0],position[2]-bossPosition[2]);
    const near=1-smooth(94,225,distance);
    const {melee,beam}=scene;
    const action=melee?smooth(.05,melee.windup,time-melee.at)*(1-smooth(melee.impact,melee.duration,time-melee.at)):0;
    const recovering=!beam.active&&time-beam.finishedAt<ZEPERION_RECOVERY;
    const beamAge=(recovering?beam.finishedAt:time)-beam.startedAt;
    const shot=phase==="giant"&&(beam.active||recovering)
      ? smooth(0,1.12,beamAge)*(recovering?1-smooth(0,ZEPERION_RECOVERY,time-beam.finishedAt):1) : 0;
    const wide=smooth(ZEPERION_WIND-.80,ZEPERION_WIND+.04,beamAge);
    const basis=axes(lookYaw,0);
    const duel=duelView(scene,distance,near,basis);
    // Frame the heave from the side. Pull back before lock-on, then
    // follow the point of impact into the knockback.
    const u=scene.uproot,lift=scene.lifting;
    if(lift&&phase==="giant"&&u?.stage!=="burst"&&time-lift.start<3.22){
      const age=time-lift.start;
      const rise=smooth(1.26,1.91,age);
      const hold=smooth(.04,.71,age)*(1-smooth(1.97,2.73,age));
      const facing=axes(lift.grabYaw,0);
      const focus=add(bossPosition,local([0,84+rise*73,48],facing));
      const sideEye=add(bossPosition,local([-219-rise*19,69+rise*27,25],facing));
      duel.focus=blend(duel.focus,focus,hold);
      duel.eye=blend(duel.eye,sideEye,hold);
      duel.lens=mix(duel.lens,Math.max(.56+.145*rise,Math.min(1.14,.75/scene.aspect)),hold);
      // Maintain headroom for the roof while returning to the duel camera.
      const release=rise*(1-smooth(2.71,3.21,age))*(1-hold);
      duel.focus[1]+=release*39;
      duel.lens+=release*.094;
    }
    if(u?.stage==="burst"&&phase==="giant"&&["giant","shield","intercept"].includes(u.result)){
      const age=time-u.burstAt;
      const impact=smooth(0,u.result==="giant"?.036:.085,age)*(1-smooth(.54,1.25,age));
      const center=blend(add(position,[0,72,0]),u.impact,.36);
      duel.focus=blend(duel.focus,center,impact);
      duel.eye=blend(duel.eye,add(center,local([183,9,11],basis)),impact);
      duel.lens=mix(duel.lens,Math.max(.53,Math.min(.96,.64/scene.aspect)),impact);
    }
    const beamFocus=add(position,local([4,mix(74,83,wide),mix(4,clamp(distance*.30,28,95),wide)],basis));
    const bearing=mix(.96,1.64,wide);
    const radius=mix(225,clamp(210+distance*.27,260,385),wide);
    const beamEye=add(position,local([Math.sin(bearing)*radius,mix(72,86,wide),Math.cos(bearing)*radius],basis));
    duel.eye[1]-=action*12;
    const eye=blend(duel.eye,beamEye,shot);
    const focus=blend(duel.focus,beamFocus,shot);
    const floor=city?Math.max(0,ground(eye[0],eye[2])):surfaceAt(eye[0],eye[2]);
    eye[1]=Math.max(eye[1],floor+43);
    const clearEye=clear(eye,scene);
    const combat={...bone(clearEye,focus),eye:clearEye,focus,lens:mix(duel.lens-action*.015,mix(.51,.64,wide),shot)};
    if(scene.closeUp)return blendShots(combat,awakeningView(scene,combat),scene.closeUp);
    return scene.presentation?blendShots(combat,portraitView(scene),scene.presentation.weight):combat;
  }

  function follow(previous,scene,dt,translation){
    const target=frame(scene);
    if(!previous)return target;
    const breaking=scene.uproot?.result==="giant"&&scene.time-scene.uproot.burstAt<.28;
    const speed=breaking?17:scene.presentation?11:scene.phase==="down"?4.3:scene.phase==="victory"?5.4:7.1;
    const weight=1-Math.exp(-speed*dt);
    let forward=unit(blend(previous.forward,target.forward,weight));
    const closeUp=scene.closeUp??0;
    const followed=scene.phase==="giant"?add(previous.eye,mul(translation,.84*(1-closeUp))):previous.eye;
    let eye=blend(followed,target.eye,weight);
    if(scene.phase!=="victory"){
      const adjusted=clear(eye,scene),correction=sub(adjusted,eye);
      if(Math.hypot(...correction)>.02)forward=unit(sub(mul(forward,270),correction));
      eye=adjusted;
      const floor=scene.city?ground(eye[0],eye[2]):surfaceAt(eye[0],eye[2]);
      eye[1]=Math.max(eye[1],floor+4);
    }
    if(scene.phase==="down"||scene.phase==="victory"){
      const aimed=bone(eye,target.focus);
      const lock=smooth(.08,scene.phase==="victory"?.47:.58,scene.age);
      forward=unit(blend(forward,aimed.forward,lock));
      const right=unit(cross([0,1,0],forward));
      return {eye,forward,right,up:cross(forward,right),lens:mix(previous.lens,target.lens,weight)};
    }
    // Track the fast head lift independently of the slower camera travel.
    if(closeUp)forward=unit(blend(forward,bone(eye,target.focus).forward,(1-Math.exp(-39*dt))*closeUp));
    const right=unit(cross(blend(previous.up,target.up,weight),forward));
    const view={eye,forward,right,closeUp,up:cross(forward,right),lens:mix(previous.lens,target.lens,weight)};
    if(!breaking&&scene.bossMouth&&!scene.beam.active&&scene.time-scene.beam.finishedAt>=ZEPERION_RECOVERY){
      const handover=scene.presentation?1-smooth(0,.48,scene.presentation.weight):1;
      const needed=headLens(scene.bossMouth,eye,view,Math.max(.55,scene.aspect),.90);
      view.lens=Math.max(view.lens,mix(.55,Math.min(needed,1.12),handover));
    }
    return view;
  }

  function view(camera,time,overhead){
    const age=time-roarAt;
    const roaring=camera.closeUp&&age>=0&&age<1.4;
    if(intensity<=0&&!roaring)return camera;
    const j=intensity*intensity,x=Math.sin(time*99)*.61+Math.sin(time*173)*.39;
    const y=Math.cos(time*119)*.58+Math.sin(time*151)*.42;
    const k=j*(overhead?.021:.039);
    const forward=unit(add(camera.forward,add(mul(camera.right,k*x),mul(camera.up,k*y))));
    const right=unit(cross(camera.up,forward));
    const eye=add(camera.eye,add(mul(camera.right,j*x*5.5),mul(camera.up,j*y*4)));
    const result={...camera,eye,right,forward,up:cross(forward,right)};
    if(roaring){
      // A short push back followed by a low rumble. Keep the follow camera undisturbed.
      const attack=smooth(0,.075,age),fade=1-smooth(.55,1.4,age);
      const strength=attack*fade*(.40+.60*Math.exp(-age*3));
      const sway=Math.sin(39*age)*.38+Math.sin(63*age)*.17;
      const rise=Math.sin(52*age)*.78+Math.sin(31*age)*.29;
      const kick=attack*(1-smooth(.10,.48,age));
      result.eye=add(eye,local([sway*strength,rise*strength,-4.2*kick],camera));
      result.roarAge=age;
    }
    return result;
  }

  function titanShotFrame(scene,placement,orbit=0){
    const {position,yaw,subjects,player,aspect}=scene;
    const {bearing,radius,height}=placement;
    const azimuth=yaw+bearing+orbit;
    const eye=add(position,[Math.sin(azimuth)*radius,height,Math.cos(azimuth)*radius]);
    eye[1]=Math.max(eye[1],surfaceAt(eye[0],eye[2],7)+12);
    let focus=scene.focus,playerLens=0;
    if(player){
      const basis=bone(eye,focus),depth=dot(sub(player,eye),basis.forward);
      // The fins stay the main subject. Share the frame with the player
      // when that can be done without turning away from the volley.
      const shift=Math.min(.34,114/Math.max(1,Math.hypot(...sub(player,focus))))*smooth(20,130,depth);
      focus=blend(focus,player,shift);
    }
    const orientation=bone(eye,focus);
    let lens=scene.minLens??.43;
    for(const p of subjects){
      const offset=sub(p,eye),depth=Math.max(10,dot(offset,orientation.forward));
      lens=Math.max(lens,Math.abs(dot(offset,orientation.right))/(depth*aspect*.68),
        Math.abs(dot(offset,orientation.up))/(depth*.69));
    }
    if(player){
      const offset=sub(player,eye),depth=dot(offset,orientation.forward);
      const height=scene.attack.ground?66:12;
      playerLens=depth>20?Math.max((Math.abs(dot(offset,orientation.right))+23)/(depth*aspect*.82),
        (Math.abs(dot(offset,orientation.up))+height)/(depth*.77)):2.4;
      lens=Math.max(lens,Math.min(.82,playerLens));
    }
    return {eye,...orientation,lens,focus,playerLens};
  }

  function findTitanPlacement(scene,normal,orbiting=false){
    const entry=sub(normal.eye,scene.position);
    const preferred=angle(Math.atan2(entry[0],entry[2])-scene.yaw)>=0?1:-1;
    let best=Infinity,placement;
    const bearings=scene.player?[1.88,2.22,2.62]:[1.88,2.22,1.52,2.62];
    const distances=scene.player?[[287,144],[326,178],[370,210]]:[[252,134],[268,174],[306,199]];
    for(const direction of [preferred,-preferred])for(const side of bearings){
      for(const [radius,height] of distances){
        const candidate={bearing:direction*side,radius,height};
        const view=titanShotFrame(scene,candidate);
        let score=Math.abs(side-1.88)*1.9+(radius-252)*.036+(height-134)*.021+
          (direction===preferred?0:.8)+(view.eye[1]-scene.position[1]-height)*.19;
        if(scene.player){
          score+=Math.max(0,view.playerLens-.62)*12;
          if(scene.city&&view.playerLens<1)score+=obstructions(view.eye,scene.player)*2;
        }
        if(scene.city){
          for(const p of scene.subjects)score+=obstructions(view.eye,p)*4;
          score+=obstructions(view.eye,scene.focus)*8;
          if(orbiting){
            const exit=titanShotFrame(scene,candidate,direction*.14);
            const approach=titanShotFrame(scene,{bearing:candidate.bearing+direction*.22,radius:radius+94,height:height+50});
            score+=Math.abs(exit.eye[1]-view.eye[1])*.34+obstructions(exit.eye,scene.focus)*3+
              Math.max(0,approach.eye[1]-scene.position[1]-height-50)*.12+obstructions(approach.eye,scene.focus)*2;
          }
        }
        if(score<best){best=score;placement=candidate;}
      }
    }
    return placement;
  }

  function dorsalTravel(normal,target,weight,look,shot,dt){
    if(weight>=1){shot.turn=undefined;shot.floorLift=0;return target;}
    const eye=blend(normal.eye,target.eye,weight),travel=Math.hypot(...sub(target.eye,normal.eye));
    let lift=clamp(travel*.13,12,107);
    for(const at of [.16,.32,.50,.68,.84]){
      const ahead=blend(normal.eye,target.eye,at);
      const roof=surfaceAt(ahead[0],ahead[2],10)+13;
      lift=Math.max(lift,(roof-ahead[1])/Math.sin(Math.PI*at));
    }
    shot.lift=mix(shot.lift??lift,lift,1-Math.exp(-dt*6.5));
    const overhead=Math.sin(Math.PI*weight);
    eye[1]+=overhead*shot.lift;
    // Both endpoints can be near occluding walls. Ease around the roof along
    // the corridor instead of jumping to its height on the first frame.
    const clearance=Math.max(0,surfaceAt(eye[0],eye[2],4)+4-eye[1]);
    const floorLift=shot.floorLift??0;
    shot.floorLift=floorLift+clamp((clearance-floorLift)*(1-Math.exp(-dt*9)),-dt*140,dt*140);
    eye[1]+=shot.floorLift*smooth(.025,.26,weight)*(1-smooth(.84,1,weight));
    const attitude=({forward,right})=>{
      const yaw=Math.atan2(forward[0],forward[2]),pitch=Math.asin(clamp(forward[1],-1,1));
      const level=axes(yaw,pitch);
      return [yaw,pitch,Math.atan2(dot(right,level.up),dot(right,level.right))];
    };
    const [yaw,pitch,roll]=attitude(normal),[nextYaw,nextPitch,nextRoll]=attitude(bone(eye,target.focus));
    const turn=angle(nextYaw-yaw);
    const stableTurn=shot.turn===undefined?turn:shot.turn+angle(turn-shot.turn);
    shot.turn=mix(stableTurn,turn,1-smooth(.04,.29,look));
    const basis=axes(yaw+shot.turn*look,mix(pitch,nextPitch,look),roll+angle(nextRoll-roll)*look);
    return {eye,...basis,lens:mix(normal.lens,target.lens,weight)+overhead*.074};
  }

  function updateDorsal(normal,scene,dt){
    if(scene&&(scene.attack===lastDorsalAttack?dorsal?.attack!==scene.attack||dorsal.exitAge>0:scene.phase>=-.70)){
      scene=null;
    }
    if(scene){
      if(dorsal?.attack!==scene.attack){
        lastDorsalAttack=scene.attack;
        dorsal={attack:scene.attack,placement:findTitanPlacement(scene,normal,true),weight:0,exitAge:0,
          entryPhase:Math.max(-scene.lead,scene.phase),yaw:scene.yaw};
      }
      const close=easeCamera((scene.phase+1.06)/.94),side=Math.sign(dorsal.placement.bearing);
      const progress=smooth(0,scene.duration,scene.phase);
      const approach=1-close;
      const {bearing,radius,height}=dorsal.placement;
      const placement={bearing:bearing+side*(approach*.22+progress*.14),radius:radius+approach*94,height:height+approach*50};
      let target;
      if(scene.player){
        const follow=1-Math.exp(-dt*6);
        dorsal.yaw+=angle(scene.yaw-dorsal.yaw)*follow;
        target=titanShotFrame({...scene,yaw:dorsal.yaw},placement);
        if(dorsal.target){
          target.eye[1]=mix(dorsal.target.eye[1],target.eye[1],follow);
          Object.assign(target,bone(target.eye,target.focus));
          target.lens=mix(dorsal.target.lens,target.lens,follow);
        }
      }else target=titanShotFrame(scene,placement);
      dorsal.target=target;
      const {entryPhase}=dorsal,elapsed=scene.phase-entryPhase;
      const returnBlend=scene.attack.raid?easeCamera((scene.duration-scene.phase)/.65):1;
      dorsal.weight=easeCamera(elapsed/(-.09-entryPhase))*returnBlend;
      const look=easeCamera(elapsed/Math.max(.75,-.54-entryPhase))*returnBlend;
      dorsal.result=dorsalTravel(normal,dorsal.target,dorsal.weight,look,dorsal,dt);
      dorsal.exitAge=0;
      dorsal.exitWeight=dorsal.weight;
      dorsal.exitDuration=undefined;
    }else if(dorsal){
      dorsal.exitDuration??=mix(1.22,1.88,smooth(320,1400,Math.hypot(...sub(normal.eye,dorsal.target.eye))));
      dorsal.exitAge+=dt;
      dorsal.weight=dorsal.exitWeight*(1-easeCamera(dorsal.exitAge/dorsal.exitDuration));
      if(dorsal.weight<=0){dorsal=null;return;}
      const look=dorsal.exitWeight*(1-easeCamera(dorsal.exitAge/(dorsal.exitDuration*.92)));
      dorsal.result=dorsalTravel(normal,dorsal.target,dorsal.weight,look,dorsal,dt);
    }
  }

  function dorsalView(time){
    if(!dorsal?.weight)return null;
    return {view:view(dorsal.result,time,false),weight:dorsal.weight,combat:!dorsal.attack.raid};
  }
  return {frame,follow,view,updateDorsal,dorsalView,get intensity(){return intensity;},
    impact(strength){intensity=Math.max(intensity,strength);},
    // The roar sound starts just before the jaw reaches its widest point.
    roar(time){roarAt=time+.13;},
    decay(dt){intensity=Math.max(0,intensity-dt*.78);},
    reset(){intensity=0;roarAt=nextScout=-Infinity;shotOffset=duelOffset;defeatBearing=victoryPlacement=portraitPlacement=closeUpPlacement=dorsal=lastDorsalAttack=null;}
  };
}
