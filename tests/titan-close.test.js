import test from "node:test";
import assert from "node:assert/strict";
import {closeAttacks,closeCandidates,closePose,closeWindow,stompContact,stompWave} from "../src/titan-close.js";
import {createTitanTactics,chooseTitanAttack,beginTitanAttack,finishTitanAttack} from "../src/titan-tactics.js";
test("close options distinguish front and flank and respect height",()=>{
  const all=()=>true,front=closeCandidates(105,0,0,all).map(v=>v[0]);
  assert.ok(front.includes("claw")&&front.includes("bite")&&!front.includes("shortTail"));
  assert.ok(closeCandidates(155,0,2,all).some(v=>v[0]==="shortTail"));
  assert.deepEqual(closeCandidates(105,150,0,all),[]);
});
test("new skills have finite cooldown and recovery",()=>{
  const s=createTitanTactics(0);
  for(const a of Object.values(closeAttacks)){
    beginTitanAttack(s,a.kind,1);
    assert.equal(s.ready[a.kind],1+a.cooldown);
    assert.equal(finishTitanAttack(s,a.kind,2,true),a.recovery);
  }
});
test("claw has two separate windows and alternating arms",()=>{
  const a=closeAttacks.claw,used=new Set();
  assert.equal(closeWindow(a,.15,used),0);used.add(0);
  assert.equal(closeWindow(a,.15,used),-1);
  assert.equal(closeWindow(a,1.08,used),1);
  assert.ok(a.contacts[1].from-a.contacts[0].to>.7);
  assert.ok(closePose("claw",.15,-1).left>.9);
  assert.ok(closePose("claw",1.08,-1).right>.9);
});
test("stomp requires contact with expanding wave and allows jumping",()=>{
  assert.ok(stompContact(8+stompWave.speed*.4,0,.4,1/60));
  assert.equal(stompContact(8+stompWave.speed*.4,30,.4,1/60),false);
  assert.equal(stompContact(40,0,.6,1/60),false);
});
test("close decision is integrated with existing scoring and cooldown",()=>{
  const s=createTitanTactics(0),ctx={time:10,dist:108,height:0,bearing:0,lateral:0,clearBreath:()=>true,clearRush:()=>true,canDorsal:true};
  assert.equal(chooseTitanAttack(s,ctx).kind,"claw");
  beginTitanAttack(s,"claw",10);
  assert.notEqual(chooseTitanAttack(s,ctx).kind,"claw");
});
