import test from "node:test";
import assert from "node:assert/strict";
import {angle} from "../src/math.js";
import {createGroundMovement,planGroundMovement,chooseGroundRoute,noteGroundTravel,movementPausesAttack,cancelGroundManeuver} from "../src/titan-movement.js";
import {createTitanTactics,groundTitanMovement,beginTitanAttack} from "../src/titan-tactics.js";
const make=()=>({yaw:0,stagger:0,attack:null,tactics:createTitanTactics(0)});
const noMelee=t=>{t.tactics.ready.claw=t.tactics.ready.bite=100;};
test("pursue at long distance and hold the close gap",()=>{
  const t=make(),far=planGroundMovement(t,0,[0,0,500],500);
  assert.equal(far.mode,"pursue");assert.ok(far.speed>60);
  const near=planGroundMovement(t,.2,[0,0,100],100);
  assert.equal(near.mode,"hold");assert.equal(near.speed,0);
});
test("retreat faces the hero while walking backwards",()=>{
  const t=make();noMelee(t);
  const p=planGroundMovement(t,2,[0,0,115],115);
  assert.equal(p.mode,"retreat");assert.equal(p.yaw,0);
  assert.ok(Math.abs(Math.abs(angle(p.travelYaw))-Math.PI)<.001);
  assert.ok(movementPausesAttack(t.tactics.movement,2.1));
  assert.equal(movementPausesAttack(t.tactics.movement,2.6),false);
});
test("orbit has separate facing and travel direction and ends",()=>{
  const t=make();
  const p=planGroundMovement(t,2,[0,0,210],210);
  assert.equal(p.mode,"orbit");assert.equal(p.yaw,0);
  assert.ok(Math.abs(p.travelYaw)>1&&Math.abs(p.travelYaw)<2);
  assert.notEqual(planGroundMovement(t,3.2,[0,0,210],210).mode,"orbit");
});
test("route prefers a clear alternative and stops if all blocked",()=>{
  const p=chooseGroundRoute(0,1,yaw=>yaw>.4&&yaw<1.7?100:0);
  assert.ok(p.yaw>0&&p.clear===100);
  assert.equal(chooseGroundRoute(0,1,()=>0).clear,0);
  const t=make(),blocked=planGroundMovement(t,0,[0,0,500],500,()=>0);
  assert.equal(blocked.speed,0);assert.ok(t.tactics.movement.blocked);
});
test("collision-limited movement triggers timed escape; actual travel clears stuck",()=>{
  const t=make(),move=t.tactics.movement;
  const p=planGroundMovement(t,0,[0,0,500],500,()=>0);
  for(let i=1;i<=60;i++)noteGroundTravel(move,i/60,1/60,[0,0,0],p);
  assert.equal(move.escapes,1);
  const escape=planGroundMovement(t,1.01,[0,0,500],500);
  assert.equal(escape.mode,"escape");assert.ok(escape.speed>0);
  const travel=[Math.sin(escape.travelYaw),0,Math.cos(escape.travelYaw)];
  for(let i=0;i<60;i++)noteGroundTravel(move,1.02+i/60,1/60,travel,escape);
  assert.equal(move.stuck,0);
});
test("begin attack cancels maneuver and existing attack movement has priority",()=>{
  const t=make();noMelee(t);
  planGroundMovement(t,2,[0,0,110],110);
  beginTitanAttack(t.tactics,"claw",2.1);
  assert.equal(t.tactics.movement.mode,"idle");
  t.attack={spec:{kind:"claw"},ground:true};
  const wind=groundTitanMovement(t,2.2,[0,0,128],128,-.3);
  assert.ok(wind.speed>0);assert.equal(wind.tactical,undefined);
  assert.equal(groundTitanMovement(t,2.5,[0,0,128],128,.1).speed,0);
});
test("guard, recovery and stagger do not run tactical movement",()=>{
  const t=make();
  t.tactics.guardAt=2;assert.equal(groundTitanMovement(t,2.2,[0,0,200],200,-1).speed,0);
  t.tactics.guardAt=-Infinity;t.tactics.recoverUntil=4;
  assert.equal(groundTitanMovement(t,3,[0,0,200],200,-1).speed,0);
  t.tactics.recoverUntil=0;t.stagger=5;
  assert.equal(groundTitanMovement(t,4,[0,0,200],200,-1).speed,0);
});

test("short safe direct approach is not diverted just because the hero is ahead",()=>{
  const t=make();
  const p=planGroundMovement(t,0,[0,0,145],145,yaw=>Math.abs(angle(yaw))<.1?48:100);
  assert.equal(p.mode,"approach");
  assert.equal(p.travelYaw,0);
  assert.ok(p.speed>0);
});
