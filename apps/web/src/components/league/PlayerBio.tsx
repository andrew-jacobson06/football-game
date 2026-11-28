import type { Player } from "../players/types";
import { PlayerSkillBars } from "../players/PlayerSkillBars.tsx";
import { skillValue, traitGroups } from "../players/playerSkills";

export function PlayerBio({ player, season, loading, error }: { player?: Player; season: string; loading: boolean; error: string | null }) {
  const hasRatings = player && Object.values(traitGroups).flat().some(trait => skillValue(player[trait.key]) !== null);
  return <section className="player-bio-panel">
    <header><h2>Bio</h2><p>{season} player skills</p></header>
    {loading ? <p role="status">Loading season skills…</p> : error ? <p role="alert">{error}</p> : !hasRatings ? <p>No player skills recorded for {season}.</p> : <PlayerSkillBars player={player} showMissing />}
  </section>;
}
