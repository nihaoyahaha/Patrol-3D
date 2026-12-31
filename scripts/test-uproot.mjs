// Run with node scripts/test-uproot.mjs. No browser or development server needed.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createSimulation} from "../src/simulation.js";
import {TOKYO,tokyoRoof} from "../src/tokyo-layout.js";
import {uprootAttack} from "../src/uproot.js";

const steps=JSON.parse(await readFile(new URL("../assets/giant-dj-steps.json",import.meta.url),"utf8"));
const sim=createSimulation(()=>TOKYO.grade,()=>{},undefined,steps,true);
sim.selectTitanModel(true);
sim.resize(1280,720);

// Measure the simulation clock against the supplied frame time. The short
// impact stop is separate from the slow motion that follows a direct hit.
function checkImpactClock(action,fps,retry){
  const hit=action==="hit",dt=1/fps,at=sim.uproot.burstAt;
  const label=`${action} at ${fps} fps`;
  let stopped=0,previous=0,ramping=false,recovered=false;
  for(let i=0;i<fps*(hit?1.25:.65);i++){
    const before=sim.time,age=before-at;
    sim.tick(dt);
    const rate=(sim.time-before)/dt;
    assert(sim.view.eye.every(Number.isFinite),label);
    if(!previous&&rate===0){
      stopped+=dt;
      assert(stopped<=(hit?.03:.06)+dt+1e-8,`${label}: impact stop lasted too long`);
      continue;
    }
    if(!hit||age>=.36){
      assert(Math.abs(rate-1)<1e-6,`${label}: expected normal speed`);
      recovered=true;
    }else if(age<.16){
      assert(Math.abs(rate-.27)<1e-6,`${label}: expected slow motion`);
    }else{
      assert(rate>=previous-1e-6&&rate<=1+1e-6,`${label}: uneven recovery`);
      if(rate>.4&&rate<.9)ramping=true;
    }
    previous=rate;
    if(retry&&age>.06){
      assert(rate<.3,"Retry must interrupt active slow motion");
      sim.restart("uproot");
      assert.equal(sim.uproot,null);
      assert.equal(sim.giant.hp,100);
      assert.equal(sim.cityDamage.buildings.size,0);
      const start=sim.time;
      for(let j=0;j<fps/2;j++)sim.tick(dt);
      assert(Math.abs(sim.time-start-.5)<1e-6,"Retry inherited slow motion");
      return;
    }
  }
  assert(!retry,"Retry never ran");
  assert(recovered,`${label}: normal speed did not resume`);
  if(hit){
    assert(stopped>=.03-1e-8,`${label}: missing impact stop`);
    assert(ramping,`${label}: recovery skipped intermediate speeds`);
  }
}

function replay(action,expected,fps=60,retry=false){
  sim.restart("uproot");
  const {giant,titan,cityDamage,input}=sim;
  assert.equal(sim.uproot,null);
  assert.equal(giant.hp,100);
  assert.equal(cityDamage.buildings.size,0);
  const start=sim.time,stages=new Set();
  let triggered=false,building;
  for(let i=0;i<fps*6;i++){
    const age=sim.time-start;
    if(action==="beam"&&i===0)sim.giantFire();
    if(action==="orb"&&age>3.45&&!triggered){sim.giantThrow();triggered=true;}
    if(age>3.33){
      if(action==="shield")["ArrowDown","ArrowLeft"].forEach(code=>input.keys.add(code));
      if(action==="sidestep")input.keys.add("ArrowUp");
    }
    if(action==="interrupt"&&age>1.62&&!triggered){
      giant.p=[titan.base[0],TOKYO.grade,titan.base[2]-96];
      sim.giantPunch();triggered=true;
    }
    sim.tick(1/fps);
    assert(sim.view.eye.every(Number.isFinite));
    const u=sim.uproot;
    if(!u)continue;
    assert(u.p.every(Number.isFinite));
    stages.add(u.stage);building=u.building;
    if(u.result){
      assert.equal(u.result,expected,action);
      if(action==="hit"){
        assert(giant.reaction?.launch);
        assert(u.burstAt-u.releaseAt>.35);
      }
      break;
    }
  }
  assert.deepEqual([...stages],action==="interrupt"?["grip","burst"]:["grip","held","flight","burst"]);
  assert(cityDamage.buildings.get(building.id)?.uprooted);
  assert(tokyoRoof(building.x,TOKYO.z+building.z,0,cityDamage.buildings,sim.time)<TOKYO.grade+15);
  assert.equal(cityDamage.uproot(building,sim.time),false);
  assert.equal(giant.hp,action==="hit"?100-uprootAttack.damage:100);
  const hp=giant.hp;
  checkImpactClock(action,fps,retry);
  if(!retry)assert.equal(giant.hp,hp,"Debris must not deal repeated damage");
}
for(const fps of [30,60,120])replay("hit","giant",fps);
replay("hit","giant",60,true);
replay("shield","shield");
replay("sidestep","ground");
replay("orb","intercept");
replay("beam","intercept");
replay("interrupt","drop");

sim.restart("uproot");
for(let i=0;i<90&&!sim.titan.attack;i++)sim.tick(1/60);
assert.equal(sim.titan.attack?.spec,uprootAttack);
const b=sim.titan.attack.building;
sim.cityDamage.hitBuilding(b,[b.x,60,TOKYO.z+b.z],100,sim.time);
for(let i=0;i<90;i++)sim.tick(1/60);
assert.equal(sim.uproot,null);
assert.equal(sim.titan.attack?.spec===uprootAttack,false);
assert.equal(sim.cityDamage.buildings.get(b.id).uprooted,undefined);
sim.restart("giant");
assert.equal(sim.uprootPractice,false);
assert.equal(sim.cityDamage.buildings.size,0);
let used=false;
for(let i=0;i<60*30&&!used;i++){
  sim.tick(1/60);
  used=sim.uproot?.stage==="flight";
}
assert(used,"Second form must also be able to use the skill outside practice.");
console.log("Uproot simulation checks passed.");
