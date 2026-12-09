import test from "node:test";
import assert from "node:assert/strict";
import { calculateQBReadTiming, calculateHurryUpRunoff, sampleReadInterval } from "../src/components/league/gameplay/engine/qbReadTiming.js";
import { runUnpressuredReadLoop } from "../src/components/league/gameplay/engine/passReadLoop.js";
import { preparePlayClock } from "../src/components/league/gameplay/engine/clockManagement.js";
import type { LeagueGame } from "../src/components/league/types.js";
const close=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<1e-5,`${actual} != ${expected}`);
const settings={curves:{Break:[{time:0,openness:50}]},qbDecisionTable:[{perceivedMax:1000,label:"None",noticeIfPrimary:0,secondReadNotice:0,thirdReadNotice:0,fourthReadNotice:0}]};
const routes=[{player:"WR",TTO:10,curveType:"Break",phaseOpenness:[]}];

test("the supplied polynomials produce the expected ranges for zero and high ratings",()=>{
  assert.deepEqual(calculateQBReadTiming(0,0),{poise:0,readDefense:0,opennessCheck:{min:.4,max:.6},betweenReads:{min:.4,max:.5}});
  const t=calculateQBReadTiming(80,90);
  close(t.opennessCheck.min,.15);close(t.opennessCheck.max,.18);
  close(t.betweenReads.min,.17);close(t.betweenReads.max,.25);
  const h=calculateHurryUpRunoff(90);close(h.min,3);close(h.max,8);
  for(const invalid of [-1,101,NaN,Infinity]){
    assert.throws(()=>calculateQBReadTiming(invalid,50),/Poise/);
    assert.throws(()=>calculateQBReadTiming(50,invalid),/Read Defense/);
    assert.throws(()=>calculateHurryUpRunoff(invalid),/Poise/);
  }
});
test("Read Defense changes only check timing and Poise changes only read-switch timing",()=>{
  assert.deepEqual(calculateQBReadTiming(20,80).opennessCheck,calculateQBReadTiming(90,80).opennessCheck);
  assert.deepEqual(calculateQBReadTiming(80,20).betweenReads,calculateQBReadTiming(80,90).betweenReads);
  assert.ok(calculateQBReadTiming(50,90).opennessCheck.max<calculateQBReadTiming(50,50).opennessCheck.min);
  assert.ok(calculateQBReadTiming(90,50).betweenReads.max<calculateQBReadTiming(50,50).betweenReads.min);
});
test("all fractional ratings have positive ordered bounds, including inverted low-Poise fits",()=>{
  for(let n=0;n<=1000;n++){
    const x=n/10,t=calculateQBReadTiming(x,x),h=calculateHurryUpRunoff(x);
    for(const range of [t.opennessCheck,t.betweenReads,h])assert.ok(range.min>0&&range.max>=range.min);
  }
  const inverted=calculateQBReadTiming(20,50).betweenReads;
  close(inverted.min,.346604724);close(inverted.max,.361589728);
});
test("each scheduled look samples afresh and the final deadline remains exact",t=>{
  t.mock.method(console,"log",()=>{});
  let draw=0;const random=()=>draw++%2===0?(draw%4===1?0:1):.5;
  const state=runUnpressuredReadLoop(settings,routes,1,80,50,{},random);
  const range=calculateQBReadTiming(50,80).opennessCheck;
  assert.equal(state.snapshots[0].opennessCheckInterval,range.min);
  assert.equal(state.snapshots[1].opennessCheckInterval,range.max);
  assert.equal(state.currentTime,1);
  assert.ok(state.snapshots.every((s,i)=>s.currentTime<=1&&(i===0||s.currentTime>state.snapshots[i-1].currentTime)));
  assert.ok(state.expirationDecision);
});
test("a declined read adds its Poise delay before the next Read Defense interval",t=>{
  t.mock.method(console,"log",()=>{});
  const ready=[{...routes[0],TTO:.01},{...routes[0],player:"WR2",TTO:.01}];
  const state=runUnpressuredReadLoop(settings,ready,2,80,90,{},()=>0);
  const ranges=calculateQBReadTiming(90,80),first=state.decisions[0];
  assert.equal(first.readDelay,ranges.betweenReads.min);
  close(state.snapshots[1].currentTime,2*ranges.opennessCheck.min+ranges.betweenReads.min);
  const capped=runUnpressuredReadLoop(settings,ready,.25,80,50,{},()=>0);
  assert.equal(capped.currentTime,.25);assert.equal(capped.snapshots.at(-1)?.currentTime,.25);
});
test("high Read Defense yields more checks without changing the pocket deadline",t=>{
  t.mock.method(console,"log",()=>{});
  const slow=runUnpressuredReadLoop(settings,routes,2,20,50,{},()=>.5);
  const fast=runUnpressuredReadLoop(settings,routes,2,90,50,{},()=>.5);
  assert.ok(fast.snapshots.length>slow.snapshots.length);assert.equal(fast.currentTime,slow.currentTime);
});
const game={GameId:1,Home:"H",Away:"A",Possession:"Home",Qtr:1,Time:100,HomeScore:0,AwayScore:0,ClockRunning:true} as LeagueGame;
const players=[{name:"Chosen",team:"H",position:"RB",poise:90},{name:"Listed QB",team:"H",position:"QB",poise:20},{name:"Opponent",team:"A",position:"QB",poise:100}];
test("Hurry Up uses the selected QB, preserves zero, and is independent of next play type",()=>{
  for(const type of ["run","pass","punt","field-goal"]){
    const prepared=preparePlayClock(game,"Hurry Up",type,{players,historyLength:0},()=>0,{formation:{QB:"Chosen"}});
    close(prepared.betweenPlayRunoff,3);assert.equal(prepared.hurryUpTiming?.quarterback,"Chosen");assert.equal(prepared.hurryUpTiming?.poise,90);
    assert.equal((prepared.play?.hurryUpTiming as {poise:number}).poise,90);
  }
  const zero=preparePlayClock(game,"Hurry Up","pass",{players:[{...players[0],poise:0}],historyLength:0},()=>0,{formation:{QB:"Chosen"}});
  assert.equal(zero.betweenPlayRunoff,15);assert.equal(zero.hurryUpTiming?.poise,0);
});
test("Hurry Up recovers the prior QB after reload, ignores opponents and bench players, and honors stopped clocks",()=>{
  const lastPlay={yards:0,animation:{players:[{name:"Chosen",unit:"offense",role:"QB"}]}};
  const prior=preparePlayClock(game,"Hurry Up","pass",{players,historyLength:0},()=>0,{lastPlay});
  assert.equal(prior.hurryUpTiming?.quarterback,"Chosen");
  const fallback=preparePlayClock(game,"Hurry Up","pass",{players,historyLength:0},()=>0);
  assert.equal(fallback.hurryUpTiming?.quarterback,"Listed QB");
  const fail=()=>{throw Error("Should not roll")};
  for(const changes of [{ClockRunning:false},{PreparedPlay:"pass"},{PendingConversion:{} as any}])
    assert.equal(preparePlayClock({...game,...changes},"Hurry Up","pass",{players,historyLength:0},fail).seconds,0);
  const cap=preparePlayClock({...game,Time:1},"Hurry Up","pass",{players,historyLength:0},()=>0,{formation:{QB:"Chosen"}});
  assert.equal(cap.seconds,1);assert.equal(cap.game.Qtr,2);assert.equal(cap.game.PreparedPlay,null);
});
