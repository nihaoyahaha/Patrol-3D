import {transforming as titanTransforming} from "./abyss.js";
import {loadHeightfield} from "./heightfield.js";
import {hasPublishedAssets} from "./asset-url.js";
import {createSimulation} from "./simulation.js";
import {createRenderer} from "./renderer.js";
import {createCockpit} from "./cockpit.js";
import {createAudio} from "./audio.js";
import {bindControls} from "./input.js";
import {flightConfig} from "./flight-config.js";
import {bone,clamp} from "./math.js";
import {TOKYO} from "./tokyo-layout.js";
import {BREATH_LOCK,titanCue} from "./titan-cues.js";
import {titanGuardPhase} from "./titan-tactics.js";
import {lightSortie,transformationCue} from "./transformation.js";

const ids=["stage","world","instruments","boss","boss-name","boss-percent","warning","intro","start","start-practice","loading","load-fill","load-label","load-percent","load-progress",
  "combat","view","view-name","touch","touch-stick","boost","fire","air-gun","gun-hint","touch-kick","touch-ground-kick","touch-throw","throw-hint","throw-state","victory","again","quick-replay","kill-time",
  "sortie","sortie-phase","sortie-range","sortie-note","ammo","sound","steering","steering-hint",
  "battle-top","battle-clock","battle-clock-label","battle-clock-value","player-state","player-label","player-percent","transform-status","transform-text","light-flash",
  "light-request","light-status","light-hint","player-points","boss-points",
  "flight-controls","giant-controls","forward-roll-hint","touch-hint","victory-title","result-label","giant-practice","base-sortie","district-name","district-detail","city-survey"];
const ui=Object.fromEntries(ids.map(id=>[id,document.getElementById(id)]));
const shell=ui.stage.closest(".shell");
const write=(id,text)=>{if(ui[id].textContent!==String(text))ui[id].textContent=text;};
const hide=(id,hidden)=>ui[id].toggleAttribute("hidden",Boolean(hidden));
const disable=(id,disabled)=>ui[id].toggleAttribute("disabled",Boolean(disabled));
const ammunition=ui.ammo.closest(".ammunition");
const playerMeter=ui["player-state"].querySelector(".health-meter");
const bossMeter=ui.boss.querySelector(".health-meter");
write("light-hint","耐久 ≤ "+Math.round(lightSortie.healthThreshold*100)+"% 可变身");
function styleValue(node,key,value){
  if(node.style.getPropertyValue(key)!==String(value))node.style.setProperty(key,value);
}
function updateHealth(id,meter,hp,max){
  // Compute before dividing so exact values such as 28/100 don't round up to 29%.
  const ratio=clamp(hp/max,0,1);
  const percent=hp<=0?0:hp>=max?100:clamp(Math.ceil(hp*100/max-1e-8),1,99);
  const points=Math.round(hp*10)/10+" / "+max;
  write(id+"-points",points);
  write(id+"-percent",percent+"%");
  styleValue(meter.parentElement,"--hp",ratio);
  if(meter.getAttribute("aria-valuenow")!==String(percent))meter.setAttribute("aria-valuenow",percent);
  if(meter.getAttribute("aria-valuetext")!==points)meter.setAttribute("aria-valuetext",points);
  return ratio;
}
const audio=createAudio(document.getElementById("bgm"));
function soundUnavailable(){
  ui.sound.setAttribute("aria-pressed","false");
  ui.sound.querySelector("span").textContent="声音不可用";
  ui.sound.disabled=true;
}
function startAudio(){
  if(ui.sound.disabled)return;
  audio.start(session?.sim).catch(error=>{
    if(error.name!=="NotAllowedError")soundUnavailable();
  });
}
function unlockAudio(event){
  if(!event.repeat&&!ui.sound.contains(event.target))startAudio();
}
document.addEventListener("pointerup",unlockAudio,true);
document.addEventListener("click",unlockAudio);
ui.sound.addEventListener("click",async ()=>{
  try{
    const active=await audio.toggle(session?.sim);
    ui.sound.setAttribute("aria-pressed",String(active));
    ui.sound.querySelector("span").textContent=active?"声音：开":"声音：关";
  }catch{
    soundUnavailable();
  }
});
function progress(amount){
  const percent=Math.round(clamp(amount,0,100));
  ui["load-fill"].style.width=percent+"%";
  write("load-percent",percent+"%");
  ui["load-progress"].setAttribute("aria-valuenow",String(percent));
  if(percent>=87)write("load-label",percent>=96?"正在准备出击":"正在装配机体");
}
function showLoadError(message){
  shell.classList.add("title-screen");
  ui.intro.hidden=false;
  ui["battle-top"].hidden=true;
  ui.combat.hidden=true;
  ui.victory.hidden=true;
  ui.loading.hidden=false;
  ui.start.disabled=ui["start-practice"].disabled=true;
  ui["load-percent"].hidden=ui["load-progress"].hidden=true;
  write("load-label",message);
}
function refresh(sim){
  const alive=sim.titan.dead<0,screenTouch=document.body.classList.contains("touch-screen");
  const air=sim.giant.phase==="flight",transforming=sim.giant.phase==="transform",ground=!air&&!transforming;
  const emergency=sim.flightEmergency,crashing=emergency?.kind==="crash";
  const volleyLocked=sim.dorsalLocksPlayer;
  const returning=emergency?.kind==="return",retreating=sim.transformingUsed&&sim.giant.phase==="down";
  const {white}=transformationCue(Math.max(sim.awakeningAge,sim.returnAge));
  hide("light-flash",white<=0);
  if(white>0)styleValue(ui["light-flash"],"opacity",white.toFixed(3));
  const ended=sim.won||sim.failed;
  const victoryPortrait=sim.giantPresentation?.kind==="victory";
  const left=sim.giantTimeLeft,returnGrace=sim.reentryProtected;
  hide("light-request",!sim.canTransform);
  hide("light-status",!air||!sim.transformingUsed||crashing||returning||ended);
  write("light-status",returnGrace?"战机接管保护":"本局变身已使用");
  hide("intro",sim.flying);
  hide("battle-top",!sim.flying||ended||victoryPortrait);
  hide("view",!alive||!air||emergency);
  disable("view",volleyLocked);
  hide("touch",!alive||emergency||transforming||sim.giant.phase==="down");
  ui.touch.classList.toggle("ground",ground);
  if(sim.input.pointer===null)hide("touch-stick",true);
  for(const id of ["touch-kick","touch-ground-kick"]){
    hide(id,!ground);
    disable(id,volleyLocked);
  }
  const throwCooldown=Math.max(0,sim.throwReady-sim.time);
  const throwSeconds=Math.max(.1,throwCooldown).toFixed(1)+"秒";
  hide("touch-throw",!ground||!sim.giantThrowAvailable);
  hide("throw-hint",!ground||!sim.giantThrowAvailable);
  disable("touch-throw",volleyLocked||throwCooldown>0||!sim.groundCombat);
  write("touch-throw",throwCooldown>0?throwSeconds:"能量球");
  write("throw-state",throwCooldown>0?"能量球 "+throwSeconds:"能量球");
  ui.stage.classList.toggle("flying",sim.flying&&!ended);
  const missileCooldown=sim.missileCooldownLeft;
  const missileSeconds=Math.max(.1,missileCooldown).toFixed(1)+" 秒";
  disable("fire",volleyLocked||!(sim.canLaunchMissile&&missileCooldown===0||sim.groundCombat));
  hide("air-gun",!air);
  hide("gun-hint",!air);
  disable("air-gun",!sim.canFireGun);
  ui["air-gun"].classList.toggle("active",sim.gunFiring);
  ui["gun-hint"].classList.toggle("secured",!sim.canFireGun);
  hide("boost",!air);
  disable("boost",volleyLocked);
  ui.boost.classList.toggle("active",sim.afterburnerActive);
  ammunition.toggleAttribute("hidden",!air);
  ammunition.classList.toggle("secured",!sim.canLaunchMissile);
  ammunition.classList.toggle("cool",missileCooldown>0);
  styleValue(ammunition,"--charge",1-missileCooldown/flightConfig.missileCooldown);
  write("ammo",!sim.canLaunchMissile?"待命":missileCooldown>0?"冷却 "+missileSeconds:"就绪");
  hide("boss",!sim.combat||transforming||crashing||retreating||returning||victoryPortrait);
  hide("sortie",!sim.enRoute||emergency||volleyLocked);
  const showDurability=!transforming&&!ended&&!victoryPortrait&&(sim.combat||air&&sim.flying);
  hide("player-state",!showDurability);
  hide("battle-clock",ui.boss.hidden);
  if(!ui["battle-clock"].hidden){
    const seconds=left===null?(alive?sim.time:sim.titan.dead)-sim.titan.started:Math.ceil(left);
    write("battle-clock-label",left===null?"交战用时":"变身剩余");
    write("battle-clock-value",sim.elapsedText(seconds));
    ui["battle-clock"].classList.toggle("critical",sim.giantTimeCritical);
  }
  hide("transform-status",ended||(!crashing&&!sim.awakeningRevealed&&!retreating&&!returning));
  write("transform-text",crashing?(emergency.impactAt===null?"战机正在坠落":"战机坠毁"):
    returning?"战机恢复 · 即将接管":retreating?(sim.giant.hp===0?"巨人失去战斗能力":"变身时间耗尽")+" · 返回战机":"光之巨人 · 觉醒");
  hide("flight-controls",!air);
  hide("giant-controls",!ground);
  hide("forward-roll-hint",!sim.giantForwardRollAvailable);
  write("giant-practice",sim.uprootPractice?"重试拔楼":sim.giantPractice?"重开巨人战":"巨人对战");
  const atHQ=!sim.flying||sim.missionPhase==="takeoff";
  const cityUnderAttack=Boolean(sim.titan.attack?.raid);
  write("district-name",atHQ?"TCP 总部":sim.crossingBay?"东京湾":"东京市中心");
  write("district-detail",atHQ?(cityUnderAttack?"东京遭袭":"夜间紧急出击"):sim.crossingBay?"跨海航行":sim.enRoute?"城区遭袭":"闹市交战");
  hide("victory",!ended);
  if(ended){
    write("again",sim.uprootPractice?"重试拔楼":sim.giantPractice?"再战巨兽":"从基地再次出击");
    write("quick-replay",sim.giantPractice?"基地出击":"直接再战");
    write("victory-title",sim.won?"战斗胜利":"任务失败");
    write("result-label",sim.won?"目标已消灭":crashing?"战机坠毁":"能量耗尽");
    const duration=(sim.won?sim.titan.dead:crashing?emergency.impactAt:sim.giant.fall)-sim.titan.started;
    write("kill-time",(sim.won?"击杀用时 ":"交战用时 ")+sim.elapsedText(duration));
    if(!refresh.priorEnded)ui.again.focus({preventScroll:true});
  }
  refresh.priorEnded=ended;
  if(!sim.flying)return {touch:screenTouch};
  const takingOff=sim.missionPhase==="takeoff", arrival=sim.missionPhase==="arrival";
  const streetPhase=sim.streetSweep?.stage;
  const streetWarning=streetPhase==="charging"?"巨兽抬头蓄能":streetPhase==="firing"?"原子吐息 · 俯仰横扫":"";
  if(sim.enRoute){
    const metres=Math.round(sim.targetDistance/10)*10;
    const liftKey=flightConfig.invertPitch?"↓":"↑";
    write("sortie-range","距目标 "+metres.toLocaleString("zh-CN")+" 米");
    write("sortie-phase",arrival?"发现巨兽":takingOff?"TCP 总部起飞":sim.crossingBay?"跨越东京湾":"深入东京市中心");
    write("sortie-note",streetWarning||(arrival?"巨兽正在袭击街区 · 准备拦截":takingOff?
      (sim.runwayRoll?(screenTouch?"长按加力 · 达到速度后自动离地":"空格加力 · "+liftKey+" 提前拉升 · 支持自动离地"):"离地成功 · 收起起落架"):
      sim.flight.gear>.02?"收起起落架 · 市中心请求支援":cityUnderAttack?"巨兽正沿街袭城 · 跟随航标拦截":
      sim.crossingBay?"保持航向 · 目标在市中心":"城区已起火 · 跟随航标拦截"));
    ui.sortie.classList.toggle("contact",arrival);
  }
  write("fire",ground?(sim.giant.clash?"连点压制":"近战"):missileCooldown>0?"导弹 "+missileSeconds:"导弹");
  write("touch-hint",volleyLocked?"齐射结束后恢复操控":ground?"上推接近 · 下拉后退防御":transforming?"光之巨人 · 觉醒":
    sim.mode===0?"拖向目标方位 · 长按加力":"左右转向 · 上拉升下俯冲 · 长按加力");
  if(showDurability){
    const hp=updateHealth("player",playerMeter,air?sim.flight.hp:sim.giant.hp,air?sim.AIRFRAME_HP:sim.GIANT_HP);
    write("player-label",air?"TCP 战机":"光之巨人");
    hide("light-hint",!sim.armed||sim.transformingUsed||hp>.5||hp<=lightSortie.healthThreshold);
    ui["player-state"].classList.toggle("fighter-health--giant",ground);
    ui["player-state"].classList.toggle("critical",hp<=.30);
    ui["player-state"].classList.toggle("timer-low",ground&&(sim.giantTimeCritical||hp<.30&&hp>0));
  }
  write("view-name",sim.dorsalCamera?.weight>.55?"背鳍特写":sim.modeNames[sim.mode]);
  const overhead=sim.mode===0;
  write("steering-hint",takingOff?"跑道辅助 · 拉升":overhead?"按方位转向":"滚转转向 · 升降");
  const steeringTip=overhead?"方向键按北/西/南/东转向，左右方向可触发滚转":
    (flightConfig.invertPitch?"↑ 俯冲，↓ 拉升":"↑ 拉升，↓ 俯冲")+"，← / → 滚转转向";
  if(ui.steering.title!==steeringTip)ui.steering.title=steeringTip;
  const {hp,lag,maxHp,attack}=sim.titan;
  const phase=sim.phaseOf(attack);
  if(!ui.boss.hidden){
    const altered=sim.titan.abyss.start!==null&&sim.time>=sim.titan.abyss.start;
    ui.boss.classList.toggle("fighter-health--abyss",altered);
    write("boss-name",altered?"哥斯拉 · 渊晶":"哥斯拉");
    const ratio=updateHealth("boss",bossMeter,hp,maxHp);
    styleValue(ui.boss,"--lag",lag-hp<maxHp*.0005?ratio:Math.round(lag/maxHp*10000)/10000);
  }
  ui.warning.classList.toggle("firing",volleyLocked||Boolean(attack&&!attack.raid&&phase>=0));
  const cue=attack?titanCue(attack.spec.kind,phase,attack.ground):null;
  const recovering=sim.groundCombat&&sim.time<sim.titan.tactics.recoverUntil&&sim.titan.releasing?.attack.ground;
  const broken=sim.groundCombat&&sim.time<sim.giant.guardBrokenUntil;
  const defense=broken?"移动躲避":sim.groundCombat?(screenTouch?"向下拖动防御":"按住 ← 防御"):"立即规避";
  let dorsalWarning="";
  if(attack?.spec.kind==="dorsal"){
    const avoid=attack.ground?(broken?"变向躲避":"变向或防御"):"变向并改变高度";
    if(attack.spec.ice){
      const cue=phase<0?"背鳍蓄电":phase<attack.spec.duration?"预判连射，"+avoid:"留意余弹";
      dorsalWarning=attack.spec.label+" · "+cue;
    }else if(volleyLocked)dorsalWarning="背鳍齐射 · "+Math.max(.1,attack.spec.strike-phase).toFixed(1)+" 秒后恢复操控";
    else if(phase<0){
      const charge=attack.raid?"背鳍蓄能":attack.dorsalTarget?"背鳍瞄准 · "+avoid:"转身蓄能";
      dorsalWarning=charge+" · "+Math.max(.1,-phase).toFixed(1)+" 秒";
    }else dorsalWarning="背鳍追扫 · "+avoid;
  }
  const aimedAtAircraft=air&&attack?.spec.kind==="breath"&&!attack.raid;
  const flightBreathWarning=aimedAtAircraft?(phase<0?"原子吐息 · 瞄准战机":"原子吐息 · 立即规避"):"";
  const giantBreathWarning=sim.groundCombat&&attack?.ground&&attack.spec.kind==="breath"&&phase>=-BREATH_LOCK?
    (broken?"原子吐息 · 寻找掩体":"原子吐息 · 锁定巨人，格挡或寻找掩体"):"";
  let abyssWarning="";
  if(titanTransforming(sim.titan))abyssWarning=sim.time<sim.titan.abyss.start?"第一形态击破":"渊晶觉醒 · 晶甲免伤";
  if(attack?.spec.frost){
    const avoid=attack.ground?(broken?"寻找掩体":"举盾或寻找掩体"):"急转并改变高度";
    const cue=attack.hit?"已命中":phase<-BREATH_LOCK?"寒气汇聚":avoid;
    abyssWarning=attack.spec.label+" · "+cue;
  }
  if(attack?.spec.kind==="eruption"){
    const avoid=attack.ground?(broken?"离开光圈":"离开光圈或防御"):"立即急转规避";
    if(phase<=attack.spec.hazard)abyssWarning=attack.locked?"晶潮重砸 · "+avoid:"晶潮追踪 · 准备变向";
    else abyssWarning="晶潮消退";
  }
  if(attack?.spec.kind==="breaker"){
    abyssWarning=phase<0?attack.spec.label+(attack.locked?" · 立刻离开红圈":" · 无法格挡"):
      attack.hit?"屏障破碎":phase<=attack.spec.hazard?"破盾震击 · 离开红圈":"震击落空 · 反击时机";
  }
  if(attack?.spec.kind==="rend"){
    abyssWarning=phase<0?"交叉爪击 · "+defense:phase<attack.spec.second?"交叉爪击 · 注意第二爪":"交叉爪击 · 收招";
  }
  if(attack?.spec.kind==="uproot"){
    const age=sim.time-attack.start,result=sim.uproot?.result;
    const response=broken?"侧移躲开":"侧移或格挡";
    const feedback={giant:"楼体碎裂 · 击飞",shield:"屏障抵挡",intercept:"成功拦截",building:"撞毁建筑",ground:"重掷落空"};
    const cue=feedback[result]??(age<attack.spec.grab?"巨兽正接近大楼":age<attack.spec.tear?"正在拔楼":
      !attack.locked?"准备躲避":phase<0?"方向锁定 · "+response:response);
    abyssWarning=attack.spec.label+" · "+cue;
  }
  const attackWarning=attack?.shattered?"碎冰击飞 · "+attack.spec.label:
    abyssWarning||dorsalWarning||flightBreathWarning||giantBreathWarning||(attack?.streetSweep?streetWarning:attack?.raid?
    (phase<0?"巨兽正蓄力袭城":"巨兽正在破坏街区 · 原子吐息"):attack?attack.spec.label+" · "+(
    cue==="locked"?"已锁线，"+defense:
    cue==="rush"?"方向已锁定，"+defense:
    cue==="sweep"?"横扫将至，"+defense:
    phase<0?(attack.spec.kind==="rush"?"压低前肩":attack.spec.kind==="tail"?"转胯蓄力":"蓄力预警"):defense):
    recovering?(sim.titan.releasing.attack.hit?"巨兽收势":"巨兽收势 · 反击时机"):"");
  const blockNotice=sim.giantGuarding&&sim.time-sim.giant.guardHit<.35?"屏障格挡":"";
  const titanGuard=sim.groundCombat?titanGuardPhase(sim.titan.tactics,sim.time):null;
  const guardNotice=titanGuard==="windup"?"巨兽抬臂 · 准备防御":titanGuard==="active"?
    (sim.time-sim.titan.tactics.guardHitAt<.28?"巨兽格挡 · 伤害降低":"巨兽防御 · 可从侧面进攻"):
    titanGuard==="recovery"?(sim.titan.tactics.guardCounter?"小心爪击 · 拉开距离":"巨兽放下防御 · 反击时机"):"";
  const braceNotice=sim.groundCombat&&sim.time-sim.titan.tactics.braceAt<.55?"正面减伤 · 绕到侧面":"";
  const airStatus=air&&sim.armed?(sim.airProvoked?"巨兽已被激怒":
    sim.tokyoActive?"巨兽正在破坏街区 · 命中后会反击":"巨兽尚未锁定战机"):"";
  const pursuit=attack?.pursuit?attack.spec:sim.titan.releasing?.pursuit;
  const iceNotice=sim.freeze?(sim.freeze.ground?"冰冻":"机翼结冰 · 暂停加力")+" · "+Math.max(.1,sim.freeze.until-sim.time).toFixed(1)+" 秒"+
    (pursuit?" · 破冰追击 · "+pursuit.label:""):"";
  ui.warning.classList.toggle("frozen",Boolean(iceNotice));
  const notice=volleyLocked?dorsalWarning:!alive?"目标已消灭":sim.giant.clash?"光线对波 · 连按 Z 压制 "+Math.round(sim.giant.pressure*100)+"%":
    iceNotice||blockNotice||attackWarning||guardNotice||braceNotice||(sim.giantHoldingGuard?"原地防御":sim.giantGuarding?"后退防御":airStatus);
  hide("warning",(ui.boss.hidden&&!volleyLocked)||(!notice&&!broken));
  const charging=Boolean(!ui.warning.hidden&&attack&&!attack.raid&&phase<0&&notice===attackWarning);
  ui.warning.classList.toggle("charging",charging);
  if(charging)styleValue(ui.warning,"--windup",clamp(1+phase/attack.spec.wind,0,1).toFixed(3));
  const lockout=broken&&!volleyLocked?"破防 "+Math.max(.1,sim.giant.guardBrokenUntil-sim.time).toFixed(1)+" 秒":"";
  write("warning",lockout?(notice?notice+" · ":"")+lockout:notice);
  return {touch:screenTouch};
}

export let session=null;
export const boot=(async ()=>{
  const field=hasPublishedAssets()?null:await loadHeightfield(progress);
  const scene=await createRenderer(ui.world,field,progress);
  const sim=createSimulation(field?.ground,audio.event,scene.harbor?.roof,scene.giantSteps,true);
  sim.selectTitanModel(scene.assetSources[1]==="custom-glb",scene.titanRig);
  const mode=new URLSearchParams(location.search).get("mode");
  if(mode==="giant"||mode==="giant-full"||mode==="abyss"||mode==="ice"||mode==="frost"||mode==="uproot")sim.restart(mode);
  const cockpit=createCockpit(ui.instruments);
  const stats={frames:0,lastFrame:0};
  let last=0,dpr=0,width=0,height=0,raf=0,running=true;
  document.addEventListener("visibilitychange",()=>{
    last=0;
    if(document.hidden)audio.pause();
  });
  let survey=null;
  const canSeeCanyon=()=>sim.armed&&sim.giant.phase==="flight"&&(sim.streetSweep?.hit.size??0)>=4;
  function toggleSurvey(kind){
    survey=kind?{kind,at:performance.now()}:null;
    sim.resetButtons({keepKeys:true});
    ui["city-survey"].setAttribute("aria-pressed",String(Boolean(survey)));
  }
  ui["city-survey"].addEventListener("click",()=>{
    if(survey)toggleSurvey(null);
    else if(!sim.won&&!sim.failed&&!sim.flightEmergency&&!sim.dorsalLocksPlayer){
      if(canSeeCanyon())toggleSurvey("canyon");
      else if(sim.giantPractice)toggleSurvey("city");
    }
  });
  for(const id of ["giant-practice","base-sortie"]){
    ui[id].addEventListener("click",()=>{if(survey)toggleSurvey(null);});
  }
  window.addEventListener("keydown",event=>{
    if(survey&&event.code==="Escape"){event.preventDefault();toggleSurvey(null);}
  });
  function surveyView(age){
    if(survey.kind==="canyon"){
      const drift=1-Math.exp(-age*.28);
      const eye=[-310+drift*2.5,18+drift*3,TOKYO.z-432+drift*20];
      const aim=[-304,73,TOKYO.z+207];
      return {...bone(eye,aim),eye,lens:.57};
    }
    const glide=Math.sin(age*.10);
    const eye=[-1040+glide*108,523+glide*25,TOKYO.z-850+glide*103];
    const aim=[24,52,TOKYO.z+254];
    return {...bone(eye,aim),eye,lens:.535};
  }
  function resize(){
    const w=Math.max(1,ui.stage.clientWidth),h=Math.max(1,ui.stage.clientHeight),ratio=window.devicePixelRatio||1;
    if(width===w&&height===h&&dpr===ratio)return;
    width=w;height=h;dpr=ratio;
    sim.resize(w,h);
    scene.resize(w,h,dpr);
    cockpit.size(w,h,dpr);
  }
  function draw(){
    shell.classList.toggle("title-screen",!sim.flying);
    resize();
    const hud=refresh(sim);
    if(!sim.flying)return false;
    const canyon=canSeeCanyon();
    const touring=survey!==null;
    hide("city-survey",(!sim.giantPractice&&!canyon&&!touring)||sim.titan.dead>=0||sim.failed||sim.flightEmergency);
    disable("city-survey",sim.dorsalLocksPlayer);
    const battleTop=ui["battle-top"];
    battleTop.classList.toggle("survey",touring);
    write("city-survey",touring?"返回战斗":canyon?"街谷镜头":"夜景巡览");
    hide("instruments",touring);
    hide("combat",touring);
    stats.frames++;
    if(touring){
      const age=(performance.now()-survey.at)*.001;
      scene.render(sim,surveyView(age),sim.time+age);
      return;
    }
    hud.warningBottom=battleTop.hidden?0:Math.ceil(battleTop.getBoundingClientRect().bottom-ui.stage.getBoundingClientRect().top);
    scene.render(sim);
    const aim=sim.canLaunchMissile?sim.missileSolution(sim.view):null;
    const deck=cockpit.draw(sim,hud,aim);
    if(hud.touch)styleValue(ui.stage,"--deck",Math.round(deck)+"px");
    return Boolean(aim?.lock);
  }
  function advance(dt){if(survey===null&&sim.flying)sim.tick(dt);}
  function frame(now){
    if(!running)return;
    raf=requestAnimationFrame(frame);
    const elapsed=last?(now-last)/1000:1/60;
    last=now;
    if(document.hidden||!sim.flying)return;
    const dt=clamp(elapsed,.001,.10),count=Math.max(1,Math.ceil(dt/(1/60)));
    for(let i=0;i<count;i++)advance(dt/count);
    scene.updateQuality(elapsed);
    const missileLocked=draw();
    audio.tick(sim,survey===null,missileLocked);
    stats.lastFrame=elapsed;
  }
  bindControls(ui.stage,ui,sim,()=>survey!==null||Boolean(sim.flightEmergency)||sim.dorsalLocksPlayer);
  window.addEventListener("keydown",unlockAudio);
  new ResizeObserver(resize).observe(ui.stage);
  ui.world.addEventListener("webglcontextlost",event=>{
    event.preventDefault();running=false;cancelAnimationFrame(raf);
    audio.pause();
    showLoadError("图形设备连接中断，请刷新后重试");
    ui["city-survey"].hidden=true;
    ui["light-flash"].hidden=true;
    ui["giant-practice"].disabled=ui["base-sortie"].disabled=true;
  });
  resize();
  progress(98);
  write("load-label","正在准备城市光影与战斗特效");
  await scene.prepare(sim);
  if(!sim.flying)scene.render(sim);
  draw();progress(100);ui.loading.hidden=true;
  ui.start.disabled=ui["start-practice"].disabled=false;
  ui["giant-practice"].disabled=ui["base-sortie"].disabled=false;
  session={sim,scene,cockpit,audio,stats,draw,advance,pause(){running=false;cancelAnimationFrame(raf);audio.pause();},resume(){if(!running){running=true;last=0;raf=requestAnimationFrame(frame);}}};
  startAudio();
  raf=requestAnimationFrame(frame);
  return session;
})().catch(error=>{
  console.error(error);
  showLoadError("场景初始化失败，请使用支持 WebGL 2 的浏览器");
});
