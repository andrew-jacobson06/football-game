import test from "node:test";
import assert from "node:assert/strict";
import { kickChance, kickingLineup } from "../src/components/league/gameplay/engine/kicking.js";
import { kickFG, kickExtraPoint } from "../src/components/league/gameplay/engine/specialTeamsEngine.js";
import { queueTouchdownTry } from "../src/components/league/gameplay/engine/conversions.js";
import { kickingSettings as settings, testKicker } from "./helpers/kicking.js";
import type { LeagueGame } from "../src/components/league/types.js";
const game: LeagueGame = {GameId:1,Home:"H",Away:"A",Possession:"Home",Qtr:1,Time:600,HomeScore:0,AwayScore:0,BallOn:77,Down:4,Distance:5};
const kicker = testKicker("H");
const close = (actual:number, expected:number) => assert.ok(Math.abs(actual-expected)<1e-10,`${actual} != ${expected}`);
test("80/80 matches all supplied baseline distances exactly, and interpolates a 27-yard PAT",()=>{
  for (const row of settings.distanceCurve) close(kickChance({...game,BallOn:117-row.distance},kicker,settings).makeChance,row.baselinePercent/100);
  close(kickChance(game,kicker,settings,true).makeChance,.962);
  const beyond = kickChance({...game,BallOn:30},kicker,settings).makeChance;
  assert.ok(beyond>0 && beyond<.005);
});
test("short kicks depend only on accuracy, and deep kicks meaningfully use leg strength",()=>{
  const short = {...game,BallOn:97}, long = {...game,BallOn:52};
  close(kickChance(short,{...kicker,"Leg Strength":20},settings).makeChance,kickChance(short,kicker,settings).makeChance);
  assert.ok(kickChance(short,{...kicker,"Kick Accuracy":95},settings).makeChance>kickChance(short,kicker,settings).makeChance);
  assert.ok(kickChance(long,{...kicker,"Leg Strength":95},settings).makeChance>kickChance(long,kicker,settings).makeChance);
});
test("clutch applies only under four minutes in Q4/OT for a tying or go-ahead FG",()=>{
  const coefficients = settings.clutchCoefficients;
  const multiplier = coefficients.reduce((v,c)=>v*80+c,0);
  for (const Qtr of [4,5,6]) for(const deficit of [0,1,2,3]) {
    const chance=kickChance({...game,Qtr,Time:239,HomeScore:10,AwayScore:10+deficit},kicker,settings);
    assert.equal(chance.clutchApplied,true);close(chance.clutchMultiplier,multiplier);
    close(chance.makeChance,Math.min(1,chance.traitChance*multiplier));
  }
  for (const changes of [{Qtr:3,Time:10},{Qtr:4,Time:240},{Qtr:4,Time:239,HomeScore:1},{Qtr:4,Time:239,AwayScore:4}])
    assert.equal(kickChance({...game,...changes},kicker,settings).clutchApplied,false);
  assert.equal(kickChance({...game,Qtr:4,Time:1},kicker,settings,true).clutchApplied,false);
  const away=kickChance({...game,Possession:"Away",BallOn:23,Qtr:4,Time:20,HomeScore:12,AwayScore:10},testKicker("A"),settings);
  assert.equal(away.distance,40);assert.equal(away.clutchApplied,true);
});
test("FG and XP resolve misses as well as makes and preserve an auditable probability and roll",()=>{
  const ctx={players:[kicker],settings:{kicking:settings},historyLength:0};
  assert.equal(kickFG(game,ctx,()=>0).game.HomeScore,3);
  const miss=kickFG(game,ctx,()=>.999999); assert.equal(miss.game.HomeScore,0);assert.equal(miss.play.player,kicker.name);
  const td=queueTouchdownTry(game,{...game,HomeScore:6,Possession:"Away",BallOn:75});
  const made=kickExtraPoint(td,ctx,()=>0), missed=kickExtraPoint(td,ctx,()=>.999999);
  assert.equal(made.game.HomeScore,7);assert.equal(missed.game.HomeScore,6);
  assert.equal(missed.play.result,"Missed XP");assert.equal(missed.play.playLength,0);
  assert.equal(missed.game.Time,game.Time);assert.equal(missed.game.PendingConversion,null);
  assert.equal((missed.play.kicking as {distance:number}).distance,27);
});
test("automatic kicking units select six largest non-kickers, a remaining offensive-star holder and strongest remaining defenders",()=>{
  const players=[kicker,...Array.from({length:9},(_,i)=>({name:`H${i}`,team:"H",position:"WR",Size:100-i,"Off Stars":i})),...Array.from({length:10},(_,i)=>({name:`A${i}`,team:"A",Size:100-i,"Def Stars":i}))];
  const lineup=kickingLineup(game,players);
  assert.equal(lineup.formation.RB1,kicker.name);assert.equal(lineup.formation.QB,"H8");
  assert.deepEqual(new Set(Object.entries(lineup.formation).filter(([s])=>s!=="QB"&&s!=="RB1").map(([,p])=>p)),new Set(["H0","H1","H2","H3","H4","H5"]));
  assert.deepEqual(lineup.defense.map(p=>p.player),["A0","A1","A2","A3","A4","A5","A9","A8"]);
  assert.equal(new Set(Object.values(lineup.formation)).size,8);
  assert.equal(new Set(lineup.defense.map(p=>p.player)).size,8);
  assert.throws(()=>kickingLineup(game,[kicker]),/requires/);
});
test("the actual player-traits API's camelCase ratings and star fields drive kicking",()=>{
  const actual={name:"Kelso",team:"H",position:"K",legStrength:94,kickAccuracy:98,clutch:99};
  assert.ok(kickChance(game,actual,settings).makeChance>kickChance(game,kicker,settings).makeChance);
  const players=[actual,...Array.from({length:9},(_,i)=>({name:`H${i}`,team:"H",position:"WR",size:100-i,offStars:i})),...Array.from({length:10},(_,i)=>({name:`A${i}`,team:"A",size:100-i,defStars:i}))];
  const lineup=kickingLineup(game,players);assert.equal(lineup.formation.QB,"H8");assert.equal(lineup.defense.at(-2)?.player,"A9");
});
