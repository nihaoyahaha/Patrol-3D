import {flightGunKey,flightKeyCodes,flightMissileKey} from "./flight-config.js";
import {giantMoveKeyCodes} from "./giant.js";
import {giantCombat} from "./giant-combat.js";

export function bindControls(stage,ui,sim,blocked=()=>false){
  const {input}=sim;
  const touch=matchMedia("(pointer:coarse)");
  function detectTouch(){document.body.classList.toggle("touch-screen",touch.matches);}
  detectTouch();touch.addEventListener("change",detectTouch);
  const isButton=event=>Boolean(event.target.closest("button"));
  function steer(x,y){
    const r=stage.getBoundingClientRect();
    input.x=Math.max(-1,Math.min(1,(x-r.left)/r.width*2-1));
    input.y=Math.max(-1,Math.min(1,(y-r.top)/r.height*2-1));
  }
  const begin=()=>{if(!ui.start.disabled){sim.begin();ui.start.blur();}};
  const inFlight=()=>!blocked()&&sim.flying&&!sim.won&&sim.titan.dead<0&&sim.giant.phase==="flight";
  const canSteer=()=>inFlight()||!blocked()&&sim.groundCombat;
  const fire=()=>{if(sim.groundCombat)sim.giantPunch();else sim.shoot();};
  ui.start.addEventListener("click",begin);
  for(const button of [ui["start-practice"],ui["giant-practice"]]){
    button.addEventListener("click",()=>{sim.restart("giant");button.blur();});
  }
  ui["base-sortie"].addEventListener("click",()=>{sim.restart("base");ui["base-sortie"].blur();});
  ui.view.addEventListener("click",event=>{sim.cycle();if(event.detail>0)ui.view.blur();});
  ui.again.addEventListener("click",()=>{sim.restart(sim.giantPractice?"giant":"base");ui.again.blur();});
  ui["quick-replay"].addEventListener("click",()=>{sim.restart(sim.giantPractice?"base":"combat");ui["quick-replay"].blur();});
  ui.fire.addEventListener("click",fire);
  const touchGun=ui["air-gun"];
  touchGun.addEventListener("click",event=>{if(event.detail===0&&!blocked())sim.fireGun();});
  touchGun.addEventListener("pointerdown",event=>{
    if(blocked()||!sim.canFireGun)return;
    event.preventDefault();touchGun.setPointerCapture(event.pointerId);
    input.gunPointers.add(event.pointerId);sim.fireGun();
  });
  ui["touch-kick"].addEventListener("click",sim.giantKick);
  ui["touch-ground-kick"].addEventListener("click",sim.giantGroundKick);
  ui["touch-throw"].addEventListener("click",sim.giantThrow);
  stage.addEventListener("pointermove",event=>{
    if(canSteer()&&input.pointer===event.pointerId)steer(event.clientX,event.clientY);
  });
  stage.addEventListener("pointerdown",event=>{
    if(event.pointerType!=="touch"||!canSteer()||isButton(event)||input.pointer!==null)return;
    document.body.classList.add("touch-screen");
    input.pointer=event.pointerId;stage.setPointerCapture(event.pointerId);
    steer(event.clientX,event.clientY);
  });
  for(const type of ["pointerup","pointercancel","lostpointercapture"]){
    stage.addEventListener(type,event=>{
      if(input.pointer===event.pointerId){input.pointer=null;input.x=0;input.y=0;}
    });
    ui.boost.addEventListener(type,event=>{
      input.boosts.delete(event.pointerId);ui.boost.classList.toggle("active",input.boosts.size>0);
    });
    touchGun.addEventListener(type,event=>input.gunPointers.delete(event.pointerId));
  }
  ui.boost.addEventListener("pointerdown",event=>{
    if(!inFlight())return;
    event.preventDefault();ui.boost.setPointerCapture(event.pointerId);
    input.boosts.add(event.pointerId);ui.boost.classList.add("active");
  });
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
  stage.addEventListener("contextmenu",event=>event.preventDefault());
  function releaseControls(){sim.resetButtons();ui.boost.classList.remove("active");}
  window.addEventListener("blur",releaseControls);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)releaseControls();});
  window.addEventListener("keyup",event=>input.keys.delete(event.code));
  window.addEventListener("keydown",event=>{
    if(event.altKey||event.ctrlKey||event.metaKey)return;
    const {code,repeat}=event;
    if(blocked()){
      // During the cutaway only remember held controls. Discrete moves and
      // double-taps must never queue an attack after control is returned.
      const held=sim.groundCombat?giantMoveKeyCodes.has(code):flightKeyCodes.has(code)||code===flightGunKey;
      if(sim.dorsalFiring&&held&&!sim.flightEmergency){
        event.preventDefault();
        if(!repeat)input.keys.add(code);
      }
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
