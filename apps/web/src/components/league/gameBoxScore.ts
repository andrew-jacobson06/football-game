import { isConversionPlay } from "./conversionFacts";
import { playFlag } from "./gameplay/engine/playLogger";
type Play = Record<string, unknown>;
const str = (value: unknown) => String(value ?? "");
const num = (value: unknown) => Number(value) || 0;
const normalizedFieldKey = (value: unknown) => str(value).trim().toLowerCase().replace(/[^a-z0-9]/g, "");
type LineStatMatchup = {
  offensePlayer?: string;
  defensePlayer?: string;
  winner?: "OL" | "DL" | string;
};
/**
 * Converts line matchup data from the play record into a uniform array.
 * The backend may send this as a parsed array or as a JSON string, so this
 * helper accepts both shapes and safely falls back to an empty list when the
 * value is absent or malformed.
 */
function parseLineMatchups(value: unknown): LineStatMatchup[] {
  if (Array.isArray(value)) return value as LineStatMatchup[];
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as LineStatMatchup[]) : [];
  } catch {
    return [];
  }
}
export type Stat = {
  playername: string;
  team: string;
  attempts?: number;
  completions?: number;
  yards: number;
  tds?: number;
  ints?: number;
  carries?: number;
  receptions?: number;
  targets?: number;
  sacks?: number;
  sackYds?: number;
  tackles?: number;
  tfl?: number;
  ff?: number;
  fr?: number;
  deflections?: number;
  qbPressures?: number;
  qbHitsTaken?: number;
  qbHits?: number;
  blitzes?: number;
  targetsAgainst?: number;
  completionsAgainst?: number;
  yardsAgainst?: number;
  fumbles?: number;
  long?: number;
  trucks?: number;
  jukes?: number;
  dLineWins?: number;
  dLineLosses?: number;
  oLineWins?: number;
  oLineLosses?: number;
  leadBlocks?: number;
};
/**
 * Reads the first populated value from a play record using several possible
 * key names. Play history can contain backend-style PascalCase, lower-case, or
 * legacy field names, and a new game has no first play yet. This compatibility
 * layer handles both cases instead of hard-coding one spelling everywhere.
 */
export const playField = (p: Play | null | undefined, ...keys: string[]) => {
  const populated = (value: unknown) =>
    value !== undefined && value !== null && value !== "";
  const directValue = keys.map((key) => p?.[key]).find(populated);
  if (directValue !== undefined || !p) return directValue;

  const normalizedKeys = new Set(keys.map(normalizedFieldKey));
  return Object.entries(p).find(
    ([key, value]) => normalizedKeys.has(normalizedFieldKey(key)) && populated(value),
  )?.[1];
};

/** A broken-up pass is an incompletion even on fourth down or in legacy rows. */
export function gamePassFacts(play: Play) {
  const result = str(playField(play, "Result", "ResultCategory", "result"));
  const description = str(playField(play, "Description", "description"));
  const defenseResult = str(playField(play, "DefenseResult", "defenseresult"));
  const isSack = playFlag(playField(play, "isSack"), description === "Sack" || result === "Sack");
  const isDeflection = playFlag(playField(play, "isDeflected"), false) || /deflect/i.test(`${defenseResult} ${result}`);
  const isInterception = /interception/i.test(`${defenseResult} ${result}`);
  const isComplete = !isSack && !isDeflection && !isInterception && playFlag(playField(play, "isComplete"),
    !/incomplete|incompletion/i.test(`${result} ${description}`));
  return { isSack, isDeflection, isInterception, isComplete };
}

/**
 * Aggregates player box-score stats from the normalized play history. This is
 * intentionally derived in the UI so passing, rushing, receiving, defensive,
 * and line-play tables all update immediately after an optimistic play result.
 */
export function calcStats(history: Play[]) {
  const pass: Stat[] = [],
    rush: Stat[] = [],
    recs: Stat[] = [],
    def: Stat[] = [],
    offball: Stat[] = [];
  const get = (arr: Stat[], name: string, team: string) => {
    let s = arr.find((x) => x.playername === name && x.team === team);
    if (!s) {
      s = { playername: name, team, yards: 0 };
      arr.push(s);
    }
    return s;
  };
  history.forEach((p) => {
    if(isConversionPlay(p))return;
    const team = str(playField(p, "Possession", "possession"));
    if (!team) return;
    const defTeam = team === "Home" ? "Away" : "Home";
    const type = str(playField(p, "PlayType", "playtype"));
    const result = str(playField(p, "Result", "ResultCategory", "result"));
    const { isSack, isDeflection, isInterception, isComplete } = gamePassFacts(p);
    const y = num(playField(p, "Yards", "yards"));
    const player = str(playField(p, "Player", "player"));
    const qb = str(playField(p, "Passer", "Player", "player"));
    const receiver = str(playField(p, "Receiver", "Target", "receiver"));
    const tackler = str(playField(p, "Tackler", "tackler"));
    const recoveredBy = str(playField(p, "RecoveredBy", "recoveredby"));
    const named = (name: string) => name.trim() && !/^(na|n\/a|none)$/i.test(name.trim());
    const pressured = playFlag(playField(p, "qbPressures"), false);
    const hit = playFlag(playField(p, "qbHits"), false);
    if (named(qb) && (pressured || hit)) {
      const s = get(pass, qb, team);
      s.qbPressures = (s.qbPressures || 0) + Number(pressured);
      s.qbHitsTaken = (s.qbHitsTaken || 0) + Number(hit);
    }
    const hitter = str(playField(p, "qbHitBy")), blitzer = str(playField(p, "blitzBy"));
    if (hit && named(hitter)) { const s = get(def, hitter, defTeam); s.qbHits = (s.qbHits || 0) + 1; }
    if (playFlag(playField(p, "blitz"), false) && named(blitzer)) { const s = get(def, blitzer, defTeam); s.blitzes = (s.blitzes || 0) + 1; }
    const guard = str(playField(p, "coveringDefender"));
    if (type === "Pass" && !isSack && named(receiver) && named(guard)) {
      const s = get(def, guard, defTeam);
      s.targetsAgainst = (s.targetsAgainst || 0) + 1;
      if (isComplete) { s.completionsAgainst = (s.completionsAgainst || 0) + 1; s.yardsAgainst = (s.yardsAgainst || 0) + y; }
    }

    if (type === "Run" && player) {
      const s = get(rush, player, team);
      s.carries = (s.carries || 0) + 1;
      s.yards += y;
      s.long = Math.max(s.long || 0, y);
      s.trucks =
        (s.trucks || 0) +
        num(playField(p, "Trucks", "trucks", "BrokenTackles", "brokenTackles"));
      s.jukes = (s.jukes || 0) + num(playField(p, "Jukes", "jukes"));
      if (result === "Touchdown") s.tds = (s.tds || 0) + 1;
      if (result === "Fumble") s.fumbles = (s.fumbles || 0) + 1;
    }
    const matchups = parseLineMatchups(
      playField(p, "lineMatchups", "LineMatchups"),
    );
    matchups.forEach((m) => {
      if (m.offensePlayer) {
        const s = get(offball, m.offensePlayer, team);
        if (m.winner === "OL") s.oLineWins = (s.oLineWins || 0) + 1;
        else if (m.winner === "DL") s.oLineLosses = (s.oLineLosses || 0) + 1;
      }
      if (m.defensePlayer) {
        const s = get(def, m.defensePlayer, defTeam);
        if (m.winner === "DL") s.dLineWins = (s.dLineWins || 0) + 1;
        else if (m.winner === "OL") s.dLineLosses = (s.dLineLosses || 0) + 1;
      }
    });
    const leadBlocker = str(
      playField(p, "leadblocker", "LeadBlocker", "leadBlocker"),
    ).trim();
    if (leadBlocker) {
      const s = get(offball, leadBlocker, team);
      s.leadBlocks = (s.leadBlocks || 0) + 1;
    }
    if (type === "Pass" || isSack) {
      if (qb) {
        const s = get(pass, qb, team);
        if (isSack) {
          s.sacks = (s.sacks || 0) + 1;
          s.sackYds = (s.sackYds || 0) + y;
        } else {
          s.attempts = (s.attempts || 0) + 1;
          if (isComplete) {
            s.completions = (s.completions || 0) + 1;
            s.yards += y;
            if (result === "Touchdown") s.tds = (s.tds || 0) + 1;
          }
          if (isInterception) s.ints = (s.ints || 0) + 1;
        }
      }
      if (receiver && !isSack) {
        const s = get(recs, receiver, team);
        s.targets = (s.targets || 0) + 1;
        if (isComplete) {
          s.receptions = (s.receptions || 0) + 1;
          s.yards += y;
          s.long = Math.max(s.long || 0, y);
          if (result === "Touchdown") s.tds = (s.tds || 0) + 1;
        }
        if (result === "Fumble") s.fumbles = (s.fumbles || 0) + 1;
      }
    }
    const deflector = str(playField(p, "Deflector", "deflector", "Tackler", "tackler")).trim();
    if (isDeflection && deflector && !/^(na|n\/a)$/i.test(deflector)) {
      const s = get(def, deflector, defTeam);
      s.deflections = (s.deflections || 0) + 1;
    }
    if (tackler && tackler !== "NA" && !isDeflection && !isInterception) {
      const s = get(def, tackler, defTeam);
      s.tackles = (s.tackles || 0) + 1;
      if (y < 0 || isSack) s.tfl = (s.tfl || 0) + 1;
      if (isSack) s.sacks = (s.sacks || 0) + 1;
      if (result === "Fumble") {
        s.ff = (s.ff || 0) + 1;
        if (recoveredBy === tackler) s.fr = (s.fr || 0) + 1;
      }
    }
    if (isInterception && (recoveredBy || tackler)) {
      const s = get(def, recoveredBy || tackler, defTeam);
      s.ints = (s.ints || 0) + 1;
    }
  });
  return { pass, rush, recs, def, offball };
}

