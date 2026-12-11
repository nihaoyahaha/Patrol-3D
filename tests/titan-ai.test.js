import test from "node:test";
import assert from "node:assert/strict";
import {angle,axes} from "../src/math.js";
import {trackGroundBreath,titanHitReaction,titanState} from "../src/titan-ai-policy.js";
import {createTitanTactics,chooseTitanAttack,beginTitanAttack,finishTitanAttack,recordTitanOutcome,groundTitanMovement} from "../src/titan-tactics.js";
const yaw=v=>Math.atan2(v[0],v[2]);
const params={time:10,dist:300,height:0,bearing:0,lateral:0,canDorsal:true,clearBreath:()=>true,clearRush:()=>true};
test("lock freezes aim; active tracking caps angular velocity",()=>{
  const start=axes(0,0).forward,target=axes(1,.5).forward,dt=1/60;
  assert.deepEqual(trackGroundBreath(start,target,-.2,dt),start);
  const out=trackGroundBreath(start,target,.1,dt);
  assert.ok(yaw(out)>0&&yaw(out)<=.43*dt+1e-9);
  assert.ok(Math.asin(out[1])>0&&Math.asin(out[1])<=.36*dt+1e-9);
  const before=axes(Math.PI-.02,0).forward,after=axes(-Math.PI+.02,0).forward;
  assert.ok(angle(yaw(trackGroundBreath(before,after,1,dt))-yaw(before))>0);
});
test("windup interruption, active armor, beam clash",()=>{
  const attack={ground:true};
  assert.equal(titanHitReaction(attack,-.1,235).interrupt,true);
  assert.equal(titanHitReaction(attack,.1,235).resisted,true);
  assert.equal(titanHitReaction(attack,.1,290).interrupt,true);
});
test("cooldown and recovery",()=>{
  const state=createTitanTactics(0),a=chooseTitanAttack(state,params);
  assert.ok(a);beginTitanAttack(state,a.kind,10);
  assert.ok(state.ready[a.kind]>10);
  finishTitanAttack(state,a.kind,12,false);
  assert.equal(chooseTitanAttack(state,{...params,time:12.1}),null);
  assert.equal(state.history.at(-1).outcome,"miss");
});
test("obstruction and bounded history",()=>{
  const state=createTitanTactics(0);
  assert.notEqual(chooseTitanAttack(state,{...params,clearBreath:()=>false})?.kind,"breath");
  assert.ok(state.decision.scores.some(x=>x.kind==="breath"&&x.blocked));
  for(let i=0;i<10;i++)recordTitanOutcome(state,"rush",i,"interrupted");
  assert.equal(state.history.length,6);
});
test("locked movement and state priority",()=>{
  const t={yaw:0,dead:-1,stagger:0,tactics:createTitanTactics(0),attack:{ground:true,spec:{kind:"breath"},breathAim:axes(.4,0).forward}};
  assert.equal(groundTitanMovement(t,10,[100,0,100],141,-.2).turn,0);
  assert.equal(titanState(t,10,-.2,null),"windup");
  assert.equal(titanState(t,10,.2,null),"active");
  t.dead=10;assert.equal(titanState(t,10,.2,null),"dead");
});
