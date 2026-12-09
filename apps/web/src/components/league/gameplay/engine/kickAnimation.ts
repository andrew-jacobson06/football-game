import type { AnimationPlan } from "../../GameField";
import type { LeagueGame } from "../../types";
import { playerImageUrl, playerJerseyUrl } from "../../../players/playerImageUrls";
import { kickingLineup, kickingName, KICKING_LINE_SLOTS, selectKicker } from "./kicking";
import type { EngineContext, FormationSlot } from "./types";

export type KickOutcome = "good" | "wide-left" | "wide-right" | "post-in" | "post-out";
export type KickVisual = {
  version: 1; distance: number; outcome: KickOutcome; side: "left" | "right";
  good: boolean; roll: number; makeChance: number; centerId?: string; holderId?: string; kickerId: string;
};
/** One percentage point is .01 on the same 0–1 scale as the make roll. */
export function resolveKick(roll: number, makeChance: number, sideRoll: number) {
  const side: "left" | "right" = sideRoll < .5 ? "left" : "right";
  const good = makeChance > 0 && roll <= makeChance;
  const delta = roll - makeChance;
  const outcome: KickOutcome = good ? roll === makeChance ? "post-in" : "good"
    : delta > 0 && delta <= .01 + 1e-12 ? "post-out" : `wide-${side}`;
  return {good,side,outcome};
}
export function buildKickAnimation(game: LeagueGame, ctx: EngineContext, kick: Omit<KickVisual,"version"|"centerId"|"holderId"|"kickerId">, extraPoint = false): AnimationPlan {
  const kicker = selectKicker(game,ctx.players), side = game.PendingConversion?.team ?? game.Possession;
  const direction = side === "Home" ? 1 : -1;
  const offset=ctx.settings.kicking?.rules.fieldGoalOffset??17;
  const los = extraPoint ? side === "Home" ? 100+offset-kick.distance : kick.distance-offset : Number(game.BallOn);
  const offense = side === "Home" ? game.Home : game.Away;
  // Limited engine contexts (e.g. older fixtures) can still record the known kicker.
  const fullRoster = ctx.players.filter(p=>String(p.team ?? p.Team)===String(offense));
  const canLineUp = fullRoster.length >= 8 && ctx.players.filter(p=>String(p.team ?? p.Team)!==String(offense)).length >= 8;
  const lineup = canLineUp ? kickingLineup(game,ctx.players) : {formation:{RB1:kickingName(kicker)},defense:[]};
  const byName = (name:string) => ctx.players.find(p=>kickingName(p)===name);
  const sprite = (name:string,id:string,role:string,unit:"offense"|"defense",x:number,yard:number) => ({
    id,name,role,position:role,unit,team:unit === "offense" ? side : side === "Home" ? "Away" : "Home",x,yard,
    headUrl:playerImageUrl(byName(name)),jerseyUrl:playerJerseyUrl(byName(name)),
  });
  const players = Object.entries(lineup.formation).map(([slot,name])=>sprite(name,`kick-${slot}`,slot,"offense",
    KICKING_LINE_SLOTS.includes(slot as FormationSlot) ? 32+KICKING_LINE_SLOTS.indexOf(slot as FormationSlot)*6 : 50,
    los+direction*(slot === "QB" ? -7 : slot === "RB1" ? -10 : -.5)));
  lineup.defense.forEach((p,i)=>players.push(sprite(p.player,`kick-def-${i}`,p.position,"defense",i<6?35+i*6:i===6?47:53,los+direction*(i<6?1:5))));
  const visual: KickVisual={...kick,version:1,centerId:players.find(p=>p.role==="C")?.id,holderId:players.find(p=>p.role==="QB")?.id,kickerId:"kick-RB1"};
  const result = kick.outcome === "post-in" ? "OFF THE POST — GOOD!" : kick.outcome === "post-out" ? "OFF THE POST — NO GOOD" : kick.good ? "IT’S GOOD!" : `WIDE ${kick.side.toUpperCase()} — NO GOOD`;
  return {
    meta:{playType:extraPoint?"Extra Point":"Field Goal",homeTeam:String(game.Home),awayTeam:String(game.Away),direction:direction===1?"upfield":"downfield",startYard:los,retainBallAfterPlay:true,kicking:visual},
    players,lines:[{id:"los",label:"LOS",yard:los,type:"los"}],initialFootballCarrierId:visual.centerId,
    phases:[{id:"snap",durationMs:550,caption:"Snap"},{id:"hold",durationMs:550,caption:"Hold"},
      {id:"kick",durationMs:450,caption:"Kick"},{id:"flight",durationMs:1900,caption:`${kick.distance}-yard ${extraPoint?"extra point":"field goal"}`},
      ...(kick.outcome.startsWith("post")?[{id:"post",durationMs:650,caption:kick.outcome==="post-in"?"Off the upright and in!":"Off the upright and out!"}]:[]),
      {id:"result",durationMs:1200,caption:result}],
  };
}
