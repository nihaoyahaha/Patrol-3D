import {flightGunKey,flightKeyCodes,flightMissileKey} from "./flight-config.js";
import {giantMoveKeyCodes} from "./giant.js";
import {giantCombat} from "./giant-combat.js";
import {clamp} from "./math.js";

export function bindControls(stage,ui,sim,blocked=()=>false){
  const {input}=sim;
  const shell=stage.closest(".shell");
  const stick=ui["touch-stick"],knob=stick.querySelector("i");
  const touch=matchMedia("(pointer:coarse)");
  function detectTouch(){document.body.classList.toggle("touch-screen",touch.matches);}
  detectTouch();touch.addEventListener("change",detectTouch);
  const isButton=event=>Boolean(event.target.closest("button"));
  const isTouch=event=>event.pointerType==="touch"||event.pointerType==="pen";
  let originX=0,originY=0,stickRadius=56;
  function steer(x,y){
    const dx=x-originX,dy=y-originY;
    const divisor=Math.max(stickRadius,Math.hypot(dx,dy));
    input.x=dx/divisor;input.y=dy/divisor;
    knob.style.transform=`translate(${input.x*stickRadius*.55}px,${input.y*stickRadius*.55}px)`;
  }
  function resetStick(){
    input.pointer=null;input.x=input.y=0;
    stick.hidden=true;
  }
  // Secondary touch pointers do not always produce a native click. Commit
  // a weapon tap on release and keep native keyboard/mouse activation.
  const cancelTaps=[];
  function bindTap(button,action){
    const touches=new Set();
    let lastTouch=-Infinity;
    function clear(id){
      const held=touches.delete(id);
      button.classList.toggle("active",touches.size>0);
      return held;
    }
    button.addEventListener("pointerdown",event=>{
      if(!isTouch(event)||button.disabled)return;
      event.preventDefault();
      lastTouch=performance.now();
      button.setPointerCapture(event.pointerId);
      touches.add(event.pointerId);
      button.classList.add("active");
    });
    button.addEventListener("pointerup",event=>{
      if(!clear(event.pointerId))return;
      lastTouch=performance.now();
      const hit=document.elementFromPoint(event.clientX,event.clientY);
      if(button.contains(hit)&&!button.disabled&&!blocked())action();
    });
    for(const type of ["pointercancel","lostpointercapture"]){
      button.addEventListener(type,event=>clear(event.pointerId));
    }
    button.addEventListener("click",event=>{
      const touchClick=isTouch(event)||event.sourceCapabilities?.firesTouchEvents||
        (!event.pointerType&&event.detail>0&&performance.now()-lastTouch<500);
      if(!touchClick&&!blocked())action();
    });
    cancelTaps.push(()=>{
      touches.clear();
      button.classList.remove("active");
    });
  }
  function bindHold(button,held,allowed,activate=()=>{}){
    button.addEventListener("pointerdown",event=>{
      if(event.button!==0||!allowed())return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      held.add(event.pointerId);
      button.classList.add("active");
      activate();
    });
    for(const type of ["pointerup","pointercancel","lostpointercapture"]){
      button.addEventListener(type,event=>{
        held.delete(event.pointerId);
        button.classList.toggle("active",held.size>0);
      });
    }
  }
  const begin=()=>{if(!ui.start.disabled){sim.begin();ui.start.blur();}};
  const inFlight=()=>!blocked()&&sim.flying&&!sim.won&&sim.titan.dead<0&&sim.giant.phase==="flight";
  const canSteer=()=>inFlight()||!blocked()&&sim.groundCombat;
  const fire=()=>{if(sim.groundCombat)sim.giantPunch();else sim.shoot();};
  ui.start.addEventListener("click",begin);
  for(const button of [ui["start-practice"],ui["giant-practice"]]){
    button.addEventListener("click",()=>{sim.restart(sim.uprootPractice?"uproot":"giant");button.blur();});
  }
  ui["base-sortie"].addEventListener("click",()=>{sim.restart("base");ui["base-sortie"].blur();});
  bindTap(ui.view,sim.cycle);
  ui.again.addEventListener("click",()=>{sim.restart(sim.uprootPractice?"uproot":sim.giantPractice?"giant":"base");ui.again.blur();});
  ui["quick-replay"].addEventListener("click",()=>{sim.restart(sim.giantPractice?"base":"combat");ui["quick-replay"].blur();});
  bindTap(ui.fire,fire);
  bindTap(ui["light-request"],sim.requestLight);
  const touchGun=ui["air-gun"];
  touchGun.addEventListener("click",event=>{if(event.detail===0&&!blocked())sim.fireGun();});
  bindHold(touchGun,input.gunPointers,()=>!blocked()&&sim.canFireGun,sim.fireGun);
  bindHold(ui.boost,input.boosts,inFlight);
  bindTap(ui["touch-kick"],sim.giantKick);
  bindTap(ui["touch-ground-kick"],sim.giantGroundKick);
  bindTap(ui["touch-throw"],sim.giantThrow);
  shell.addEventListener("pointerdown",event=>{
    if(isTouch(event))document.body.classList.add("touch-screen");
  },true);
  stage.addEventListener("pointermove",event=>{
    if(canSteer()&&input.pointer===event.pointerId)steer(event.clientX,event.clientY);
  });
  stage.addEventListener("pointerdown",event=>{
    if(!isTouch(event)||!canSteer()||isButton(event)||input.pointer!==null)return;
    event.preventDefault();
    const rect=stage.getBoundingClientRect();
    originX=event.clientX;originY=event.clientY;
    stickRadius=clamp(Math.min(rect.width,rect.height)*.15,42,66);
    const margin=stickRadius*.65;
    stick.style.left=clamp(originX-rect.left,margin,Math.max(margin,rect.width-margin))+"px";
    stick.style.top=clamp(originY-rect.top,margin,Math.max(margin,rect.height-margin))+"px";
    stick.style.width=stick.style.height=margin*2+"px";
    stick.hidden=false;
    input.pointer=event.pointerId;stage.setPointerCapture(event.pointerId);
    steer(event.clientX,event.clientY);
  });
  for(const type of ["pointerup","pointercancel","lostpointercapture"]){
    stage.addEventListener(type,event=>{
      if(input.pointer===event.pointerId)resetStick();
    });
  }
  stage.addEventListener("mousedown",event=>{
    if(!canSteer()||isButton(event)||event.sourceCapabilities?.firesTouchEvents)return;
    if(sim.groundCombat)return;
    if(event.button===0)input.left=true;
    if(event.button===2)fire();
    event.preventDefault();
  });
  window.addEventListener("mouseup",event=>{
    if(event.button===0)input.left=false;
  });
  shell.addEventListener("contextmenu",event=>{
    if(stage.contains(event.target)||document.body.classList.contains("touch-screen"))event.preventDefault();
  });
  shell.addEventListener("selectstart",event=>{
    if(stage.contains(event.target)||document.body.classList.contains("touch-screen"))event.preventDefault();
  });
  function releaseControls(){
    sim.resetButtons();resetStick();
    ui.boost.classList.remove("active");
    touchGun.classList.remove("active");
    for(const cancel of cancelTaps)cancel();
  }
  window.addEventListener("blur",releaseControls);
  screen.orientation?.addEventListener("change",releaseControls);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)releaseControls();});
  window.addEventListener("keyup",event=>input.keys.delete(event.code));
  window.addEventListener("keydown",event=>{
    if(event.altKey||event.ctrlKey||event.metaKey)return;
    const {code,repeat}=event;
    if(blocked()){
      // During the cutaway only remember held controls. Discrete moves and
      // double-taps must never queue an attack after control is returned.
      const held=sim.groundCombat?giantMoveKeyCodes.has(code):flightKeyCodes.has(code)||code===flightGunKey;
      if(sim.dorsalLocksPlayer&&held&&!sim.flightEmergency){
        event.preventDefault();
        if(!repeat)input.keys.add(code);
      }
      return;
    }
    if(code==="KeyR"&&!repeat&&sim.uprootPractice){
      event.preventDefault();
      sim.restart("uproot");
      // The beam has a longer windup than the throw. Start charging at
      // the opening frame for the optional interception rehearsal.
      if(event.shiftKey)sim.giantFire();
      return;
    }
    if(code==="Enter"&&!repeat&&!sim.flying&&!event.target?.closest?.("button")){event.preventDefault();begin();}
    if(sim.groundCombat){
      const stamp=event.timeStamp/1000,inputWindow=giantCombat.energyThrow.inputWindow;
      if(code==="KeyZ"){
        event.preventDefault();
        if(!repeat){
          const combo=sim.giantThrowAvailable&&((input.keys.has("ArrowDown")&&input.keys.has("ArrowRight"))||stamp<=input.throwUntil);
          input.throwDownAt=input.throwUntil=-Infinity;
          if(combo)sim.giantThrow();else sim.giantPunch();
        }
        return;
      }
      const action=code==="KeyS"?sim.giantKick:code==="KeyA"?sim.giantGroundKick:null;
      if(action){
        event.preventDefault();
        if(!repeat){input.throwDownAt=input.throwUntil=-Infinity;action();}
        return;
      }
      if(giantMoveKeyCodes.has(code)){
        event.preventDefault();
        if(!repeat&&!input.keys.has(code)){
          input.keys.add(code);
          if(code==="ArrowDown"){
            input.throwDownAt=stamp;
            input.throwUntil=-Infinity;
          }else if(code==="ArrowRight"){
            if(sim.giantThrowAvailable&&(input.keys.has("ArrowDown")||stamp-input.throwDownAt<=inputWindow)){
              input.throwUntil=stamp+inputWindow;
              input.throwDownAt=sim.giant.forwardTapAt=-Infinity;
            }else sim.giantForwardTap(stamp);
          }else input.throwDownAt=input.throwUntil=-Infinity;
        }
      }
      return;
    }
    if(!inFlight())return;
    if(code==="KeyE"&&sim.canTransform){
      event.preventDefault();
      if(!repeat)sim.requestLight();
      return;
    }
    if(code===flightGunKey){
      event.preventDefault();
      if(!repeat){input.keys.add(code);sim.fireGun();}
      return;
    }
    if(flightKeyCodes.has(code)){
      event.preventDefault();
      if(!repeat)input.keys.add(code);
      return;
    }
    const action=code==="KeyV"?sim.cycle:code===flightMissileKey?fire:null;
    if(action){event.preventDefault();if(!repeat)action();}
  });
}
