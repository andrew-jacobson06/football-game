import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessNoticedReceiver, prioritizationActive, type ReceiverSituation } from '../src/components/league/gameplay/engine/receiverPrioritization';
import { runUnpressuredReadLoop } from '../src/components/league/gameplay/engine/passReadLoop';
const game:ReceiverSituation={Down:4,Distance:8,Qtr:1,Time:900,Possession:'Home',BallOn:50,HomeScore:0,AwayScore:0};
const settings={curves:{Break:[{time:0,openness:70}]},qbDecisionTable:[{perceivedMax:1000,label:'Open',noticeIfPrimary:100,secondReadNotice:100,thirdReadNotice:100,fourthReadNotice:100}]};
const routes=[{player:'Short',TTO:.1,curveType:'Break',phaseOpenness:[],airYards:2},{player:'Sticks',TTO:.1,curveType:'Break',phaseOpenness:[],airYards:10}];
test('priority gate is third/fourth down OR final four minutes of either half or OT',()=>{
  assert.equal(prioritizationActive(game),true);
  for(const Qtr of [1,2,3,4,5,'OT','2OT'])for(const Time of [241,240,0])assert.equal(prioritizationActive({...game,Down:1,Qtr,Time}),[2,4,5,'OT','2OT'].includes(Qtr)&&Time<=240,`${Qtr}/${Time}`);
  assert.equal(prioritizationActive({...game,Down:1,Qtr:2,Time:'4:00'}),true);
  assert.equal(prioritizationActive({...game,Down:1,Qtr:2,Time:'4:00.1'}),false);
  assert.equal(prioritizationActive({...game,Down:1,Qtr:2,Time:'bad'}),false);
  assert.equal(prioritizationActive({...game,Down:1,Distance:2,BallOn:98,AwayScore:30}),false);
});
test('poise changes score error, not base score or notice chances',()=>{
  const short=assessNoticedReceiver(game,100,{player:'Short',perceivedOpenness:90,airYards:2},.5,4);
  const sticks=assessNoticedReceiver(game,100,{player:'Sticks',perceivedOpenness:60,airYards:10},.5,4);
  assert.equal(short.accepted,false);assert.equal(sticks.accepted,true);assert.equal(short.errorMargin,0);
  const low=assessNoticedReceiver(game,50,{player:'Sticks',perceivedOpenness:60,airYards:10},.5,4,()=>1);
  assert.equal(low.throwError,20);assert.equal(low.continueError,20);assert.equal(low.rawThrowScore,sticks.rawThrowScore);
});
test('noticed short current read can be declined, rotating normally to a noticed conversion target',t=>{
  t.mock.method(console,'log',()=>{});
  const result=runUnpressuredReadLoop(settings,routes,4,80,100,{},()=>.5,game);
  assert.equal(result.targetPlayer,'Sticks');assert.equal(result.decisions[0].noticed,true);assert.equal(result.decisions[0].throw,false);assert.ok(result.decisions[0].readDelay!>0);assert.equal(result.decisions[1].readRank,1);
  assert.deepEqual(result.receiverPrioritization?.map(a=>[a.player,a.accepted]),[['Short',false],['Sticks',true]]);
  assert.equal(result.receiverPrioritization![1].perceivedOpenness,result.decisions[1].perceivedOpenness);
});
test('waiting scans score successes only; zero/failed notice and forced throws keep their rules',t=>{
  t.mock.method(console,'log',()=>{});const waiting=routes.map(r=>({...r,TTO:3}));
  const result=runUnpressuredReadLoop(settings,waiting,4,80,100,{},()=>.5,game);
  assert.equal(result.targetPlayer,'Sticks');assert.equal(result.decisions[0].noticeType,'scan');assert.deepEqual(result.receiverPrioritization?.map(a=>a.player),['Short','Sticks']);
  for(const chance of [0,1]){
    const config={...settings,qbDecisionTable:[{...settings.qbDecisionTable[0],noticeIfPrimary:chance,secondReadNotice:chance}]};
    const expired=runUnpressuredReadLoop(config,waiting,.8,80,100,{},()=>.1,game);
    assert.deepEqual(expired.receiverPrioritization,[]);assert.equal(expired.expirationDecision?.action,'force-throw');assert.equal(expired.decision,'throw');
  }
});
test('outside the gate both the original path and random draw count are unchanged',t=>{
  t.mock.method(console,'log',()=>{});let draws=0;const random=()=>{draws++;return .5;};
  const normal=runUnpressuredReadLoop(settings,routes,4,80,70,{},random);const originalDraws=draws;draws=0;
  assert.deepEqual(runUnpressuredReadLoop(settings,routes,4,80,70,{},random,{...game,Down:1}),normal);assert.equal(draws,originalDraws);
});
