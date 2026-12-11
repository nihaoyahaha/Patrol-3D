import test from "node:test";
import assert from "node:assert/strict";
import {createTitanRage,phaseForHealth,updateTitanRage,canRedPulse,spendRedPulse,redPulseContact,redPulse,pulseRadius,rageGlow} from "../src/titan-rage.js";
import {createTitanTactics,chooseTitanAttack,beginTitanAttack,finishTitanAttack} from "../src/titan-tactics.js";
import {planGroundMovement} from "../src/titan-movement.js";
test("HP phases use percentage thresholds for both practice and sortie",()=>{
  assert.equal(phaseForHealth(85,120),"normal");assert.equal(phaseForHealth(84,120),"pressure");
  assert.equal(phaseForHealth(37,120),"pressure");assert.equal(phaseForHealth(36,120),"rage");
  assert.equal(phaseForHealth(108,360),"rage");
});
test("air combat and dead titan do not enter rage; phase changes once",()=>{
  const r=createTitanRage();assert.equal(updateTitanRage(r,20,120,1,false),null);
  assert.equal(updateTitanRage(r,0,120,2,true),null);
  assert.equal(updateTitanRage(r,20,120,3,true),"rage");
  assert.equal(updateTitanRage(r,20,120,4,true),null);assert.equal(r.enteredAt,3);
});
test("red pulse requires rage and can only start once even if interrupted",()=>{
  const r=createTitanRage();assert.equal(canRedPulse(r,110,0),false);
  updateTitanRage(r,30,120,3,true);
  assert.equal(canRedPulse(r,400,0),false);assert.ok(canRedPulse(r,110,0));
  assert.ok(spendRedPulse(r));assert.equal(spendRedPulse(r),false);assert.equal(canRedPulse(r,110,0),false);
  assert.equal(createTitanRage().pulseSpent,false);
});
test("expanding red pulse respects distance, jump height and age",()=>{
  const age=.5,dist=pulseRadius(age);
  assert.ok(redPulseContact(dist,0,age,1/60));
  assert.equal(redPulseContact(dist,44,age,1/60),false);
  assert.equal(redPulseContact(301,0,age,1/60),false);
  assert.equal(redPulseContact(90,0,1.08,1/60),false);
  assert.equal(redPulseContact(100,0,-.1,1/60),false);
});
test("rage changes future skill cooldown and recovery, not pulse recovery",()=>{
  const t=createTitanTactics(0);t.combatPhase="rage";
  beginTitanAttack(t,"claw",1);assert.equal(t.ready.claw,1+2.8*.8);
  assert.equal(finishTitanAttack(t,"claw",2,true),.65*.86);
  beginTitanAttack(t,"redPulse",5);assert.equal(finishTitanAttack(t,"redPulse",8,true),redPulse.recovery);
});
test("pulse selection requires explicit eligibility and is never selected in normal phase",()=>{
  const t=createTitanTactics(0);
  const ctx={time:5,dist:110,height:0,bearing:0,lateral:0,canDorsal:true,clearRush:()=>true,clearBreath:()=>true,canPulse:true};
  assert.notEqual(chooseTitanAttack(t,ctx).kind,"redPulse");
  t.combatPhase="rage";assert.equal(chooseTitanAttack(t,ctx).kind,"redPulse");
  assert.notEqual(chooseTitanAttack(t,{...ctx,canPulse:false}).kind,"redPulse");
});
test("rage increases movement speed but does not affect idle or air visual state",()=>{
  const make=phase=>({yaw:0,tactics:Object.assign(createTitanTactics(0),{combatPhase:phase})});
  const normal=planGroundMovement(make("normal"),0,[0,0,500],500);
  const rage=planGroundMovement(make("rage"),0,[0,0,500],500);
  assert.ok(rage.speed>normal.speed);
  const state=createTitanRage();updateTitanRage(state,20,120,1,true);
  assert.equal(rageGlow(state,null,-1,2,false),0);
  assert.ok(rageGlow(state,null,-1,2,true)>0);
});
