import test from "node:test";
import assert from "node:assert/strict";
import { resolveKick, buildKickAnimation } from "../src/components/league/gameplay/engine/kickAnimation.js";
import { kickFG, kickExtraPoint } from "../src/components/league/gameplay/engine/specialTeamsEngine.js";
import { kickChance } from "../src/components/league/gameplay/engine/kicking.js";
import { queueTouchdownTry } from "../src/components/league/gameplay/engine/conversions.js";
import { kickBallFrame } from "../src/components/league/kickChoreography.js";
import { buildReplayFrames } from "../src/components/league/replayFrames.js";
import { kickingSettings, testKicker } from "./helpers/kicking.js";
import type { LeagueGame } from "../src/components/league/types.js";
const game:LeagueGame={GameId:1,Home:"H",Away:"A",Possession:"Home",Qtr:1,Time:600,HomeScore:0,AwayScore:0,BallOn:77,Down:4,Distance:5};
const players=[testKicker("H"),testKicker("A"),...['H','A'].flatMap(team=>Array.from({length:9},(_,i)=>({name:`${team}${i}`,team,position:"WR",size:100-i,offStars:i,defStars:i})))];
const ctx={players,settings:{kicking:kickingSettings},historyLength:0};
test("the exact cutoff is a post-in make; only misses within one percentage point bounce out",()=>{
 assert.equal(resolveKick(.749999,.75,0).outcome,"good");
 assert.equal(resolveKick(.75,.75,0).outcome,"post-in");assert.equal(resolveKick(.75,.75,0).good,true);
 for(const roll of [.750001,.755,.76])assert.equal(resolveKick(roll,.75,0).outcome,"post-out");
 assert.equal(resolveKick(.76001,.75,0).outcome,"wide-left");assert.equal(resolveKick(.9,.75,.9).outcome,"wide-right");
 assert.equal(resolveKick(0,0,0).good,false);
});
test("FG and PAT use identical roll/bounce rules and save complete snap-hold-kick footage",()=>{
 const p=kickChance(game,players[0],kickingSettings).makeChance;
 for(const [roll,outcome,good]of [[p,"post-in",true],[p+.005,"post-out",false],[.99999,"wide-right",false]] as const){
  let i=0;const result=kickFG(game,ctx,()=>i++===0?roll:.9);
  assert.equal(result.game.HomeScore,good?3:0);
  const animation=result.play.animation as ReturnType<typeof buildKickAnimation>;
  assert.equal(animation.meta?.kicking?.outcome,outcome);assert.equal(animation.players.length,16);
  assert.deepEqual(animation.phases.slice(0,4).map(p=>p.id),["snap","hold","kick","flight"]);
  assert.equal(animation.phases.some(p=>p.id==="post"),outcome.startsWith("post"));
  const [replay]=buildReplayFrames(result.game,[{...result.play,animation:JSON.parse(JSON.stringify(animation))}]);
  assert.deepEqual(replay.animation?.meta?.kicking,animation.meta?.kicking);
 }
 const td=queueTouchdownTry(game,{...game,HomeScore:6,Possession:"Away"});
 const xpChance=kickChance(td,players[0],kickingSettings,true).makeChance;
 const xp=kickExtraPoint(td,ctx,()=>xpChance);
 assert.equal(xp.game.HomeScore,7);assert.equal(xp.play.playLength,0);
 assert.equal((xp.play.animation as ReturnType<typeof buildKickAnimation>).meta?.kicking?.outcome,"post-in");
 assert.equal((xp.play.animation as ReturnType<typeof buildKickAnimation>).meta?.kicking?.distance,27);
});
test("the same camera works for away kicks and the ball contacts the selected upright before bouncing in or out",()=>{
 const plan=buildKickAnimation({...game,Possession:"Away",BallOn:23},ctx,{distance:40,roll:.8,makeChance:.795,...resolveKick(.8,.795,.9)});
 assert.equal(plan.meta?.direction,"downfield");
 assert.equal(plan.players.find(p=>p.id===plan.meta?.kicking?.kickerId)?.name,"A Kicker");
 for(const side of ["left","right"] as const)for(const outcome of ["post-in","post-out"] as const){
   const kick={side,outcome,good:outcome==="post-in"};
   const flight=kickBallFrame(kick,"flight",1,500),bounce=kickBallFrame(kick,"post",0,500),end=kickBallFrame(kick,"post",1,500);
   assert.equal(flight.x,side==="left"?401:599);assert.equal(flight.y,180);assert.equal(bounce.x,flight.x);assert.equal(bounce.y,flight.y);
   assert.ok(outcome==="post-in"?Math.abs(end.x-500)<Math.abs(flight.x-500):Math.abs(end.x-500)>Math.abs(flight.x-500));
 }
});
