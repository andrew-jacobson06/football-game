import type { Player } from "./types";
import { skillBarColor, skillValue, traitGroups } from "./playerSkills";

/** Shared by the home Players screen and the selected-season player Bio. */
export function PlayerSkillBars({ player, id, showMissing = false }: { player: Player; id?: string; showMissing?: boolean }) {
  return <div id={id} className="player-trait-bars">
    {Object.entries(traitGroups).map(([group, traits]) => <details className="trait-group" open key={group}>
      <summary>{group}</summary>
      {traits.map(trait => {
        const recorded = skillValue(player[trait.key]);
        const value = recorded ?? (showMissing ? null : 0);
        return <div className="trait-bar-card" key={trait.key}>
          <div className="trait-bar-header"><span className="trait-name">{trait.label}</span><span className="trait-value">{value ?? "—"}</span></div>
          <div className="progress" role={value === null ? undefined : "progressbar"} aria-label={trait.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value === null ? undefined : Math.max(0, Math.min(100, value))}>
            <div className={`progress-bar ${skillBarColor(value ?? 0)}`} style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
          </div>
        </div>;
      })}
    </details>)}
  </div>;
}
