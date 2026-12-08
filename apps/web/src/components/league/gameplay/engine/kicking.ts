import { parseGameClockSeconds } from "./playClock";
import type { LeagueGame } from "../../types";
import type { DefensiveAssignment, FormationSlot, PlayerTrait } from "./types";

import { validateKickingSettings, type KickingSettings } from "./kickingSettings";
export type { KickingSettings } from "./kickingSettings";
export const kickingName = (p: PlayerTrait) => String(p.name ?? p.Name ?? "");
const position = (p: PlayerTrait) => String(p.position ?? p.Pos ?? "").toUpperCase();
const keyName = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, "");
const value = (p: PlayerTrait, field: string, alias: string) => p[field] ?? p[alias] ?? Object.entries(p).find(([key]) => keyName(key) === keyName(field))?.[1];
const number = (p: PlayerTrait, field: string, alias: string) => Number(value(p,field,alias) ?? 0);
const stars = (p: PlayerTrait, defense = false) => number(p, defense ? "Def Stars" : "Off Stars", defense ? "defenseStars" : "offenseStars");
const roster = (game: LeagueGame, players: PlayerTrait[], offense: boolean) => {
  const side = game.PendingConversion?.team ?? game.Possession;
  const team = (side === "Home") === offense ? game.Home : game.Away;
  return players.filter(p => String(p.team ?? p.Team) === String(team));
};
export function selectKicker(game: LeagueGame, players: PlayerTrait[]) {
  const kicker = roster(game, players, true).filter(p => position(p) === "K")
    .sort((a,b) => number(b,"Kick Accuracy","kick_accuracy") - number(a,"Kick Accuracy","kick_accuracy") || number(b,"Leg Strength","leg_strength") - number(a,"Leg Strength","leg_strength") || kickingName(a).localeCompare(kickingName(b)))[0];
  if (!kicker) throw new Error("This team needs an assigned kicker before attempting a kick.");
  return kicker;
}
export const KICKING_LINE_SLOTS: FormationSlot[] = ["WR1", "LT", "LG", "C", "RG", "RT"];
/** Eight players per side; the designated kicker and holder never occupy line slots. */
export function kickingLineup(game: LeagueGame, players: PlayerTrait[]) {
  const kicker = selectKicker(game, players);
  const nonKickers = roster(game, players, true).filter(p => position(p) !== "K");
  const biggest = (pool: PlayerTrait[]) => [...pool].sort((a,b) => number(b,"Size","size") - number(a,"Size","size") || kickingName(a).localeCompare(kickingName(b)));
  const line = biggest(nonKickers).slice(0,6);
  const holder = nonKickers.filter(p => !line.includes(p)).sort((a,b) => stars(b) - stars(a) || kickingName(a).localeCompare(kickingName(b)))[0];
  const opponents = roster(game, players, false), defensiveLine = biggest(opponents).slice(0,6);
  const secondary = opponents.filter(p => !defensiveLine.includes(p)).sort((a,b) => stars(b,true)-stars(a,true) || kickingName(a).localeCompare(kickingName(b))).slice(0,2);
  if (line.length !== 6 || !holder || defensiveLine.length !== 6 || secondary.length !== 2)
    throw new Error("Kicking requires a kicker plus seven non-kickers on offense and eight defenders.");
  const formation: Partial<Record<FormationSlot,string>> = Object.fromEntries(line.map((p,i) => [KICKING_LINE_SLOTS[i],kickingName(p)]));
  formation.QB = kickingName(holder); formation.RB1 = kickingName(kicker);
  const defense: DefensiveAssignment[] = [...defensiveLine.map((p,i) => ({position:`DL${i+1}`,player:kickingName(p)})), ...secondary.map((p,i) => ({position:`LB${i+1}`,player:kickingName(p)}))];
  return {formation,defense};
}
const clamp = (n: number) => Math.min(1, Math.max(0,n));
export function kickChance(game: LeagueGame, kicker: PlayerTrait, settings: KickingSettings | undefined, extraPoint = false) {
  validateKickingSettings(settings);
  const {rules} = settings;
  const distance = extraPoint ? rules.extraPointDistance : (game.Possession === "Home" ? 100-Number(game.BallOn) : Number(game.BallOn)) + rules.fieldGoalOffset;
  const curve = [...settings.distanceCurve].sort((a,b) => a.distance-b.distance);
  if (!curve.length || rules.ratingPointsPerLogit <= 0) throw new Error("Invalid kicking distance curve or rating scale.");
  const high = curve.find(row => row.distance >= distance) ?? curve.at(-1)!;
  const low = [...curve].reverse().find(row => row.distance <= distance) ?? curve[0];
  const t = high.distance === low.distance ? 0 : (distance-low.distance)/(high.distance-low.distance);
  let base = (low.baselinePercent + t*(high.baselinePercent-low.baselinePercent))/100;
  const accuracyWeight = low.accuracyWeight+t*(high.accuracyWeight-low.accuracyWeight);
  const logit = (p: number) => Math.log(p/(1-p));
  // Beyond the final distance, continue the last segment's decline in log odds.
  if (distance > high.distance && curve.length > 1) {
    const prior = curve.at(-2)!;
    const slope = (logit(high.baselinePercent/100)-logit(prior.baselinePercent/100))/(high.distance-prior.distance);
    base = 1/(1+Math.exp(-(logit(base)+slope*(distance-high.distance))));
  }
  const rating = (field: string, alias: string) => {
    const raw = value(kicker,field,alias);
    if (raw == null || raw === "" || !Number.isFinite(Number(raw))) throw new Error(`${kickingName(kicker)} is missing ${field}. Set the kicker's season ratings before kicking.`);
    return Math.max(0,Math.min(100,Number(raw)));
  };
  const accuracy = rating("Kick Accuracy","kick_accuracy"), legStrength = rating("Leg Strength","leg_strength");
  const adjustment = (accuracyWeight*(accuracy-rules.referenceRating)+(1-accuracyWeight)*(legStrength-rules.referenceRating))/rules.ratingPointsPerLogit;
  const traitChance = base <= 0 ? 0 : base >= 1 ? 1 : 1/(1+Math.exp(-(logit(base)+adjustment)));
  const ourScore = Number(game.Possession === "Home" ? game.HomeScore : game.AwayScore);
  const otherScore = Number(game.Possession === "Home" ? game.AwayScore : game.HomeScore);
  const clutchApplied = !extraPoint && Number(game.Qtr)>=4 && (parseGameClockSeconds(game.Time) ?? Infinity)<rules.clutchSeconds && ourScore<=otherScore && ourScore+3>=otherScore;
  const clutchMultiplier = clutchApplied ? Math.max(0,settings.clutchCoefficients.reduce((value,coefficient) => value*rating("Clutch","clutch")+coefficient,0)) : 1;
  return {distance,accuracy,legStrength,accuracyWeight,traitChance,clutchApplied,clutchMultiplier,makeChance:clamp(traitChance*clutchMultiplier)};
}
