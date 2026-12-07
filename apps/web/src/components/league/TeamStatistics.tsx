import { useEffect, useState } from "react";
import { getTeamStatistics, type TeamStatistics as TeamStatisticsData } from "../../api/client";
import { AppSelect } from "../ui/AppSelect";

export function TeamStatistics({ team, seasonId }: { team: string; seasonId: string }) {
  const [scope, setScope] = useState<"regular" | "playoffs">("regular");
  const [data, setData] = useState<TeamStatisticsData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setData(null); setError("");
    if (seasonId) getTeamStatistics(team, seasonId, scope).then(result => { if (active) setData(result); })
      .catch(error => { if (active) setError(error instanceof Error ? error.message : "Unable to load team statistics"); });
    return () => { active = false; };
  }, [team, seasonId, scope]);
  return <section className="team-comparison">
    <header><h3>Team Statistics</h3><AppSelect aria-label="Team statistics season type" value={scope}
      onChange={event => setScope(event.target.value as typeof scope)}>
      <option value="regular">Regular Season</option><option value="playoffs">Playoffs</option>
    </AppSelect></header>
    {error ? <p role="alert">{error}</p> : !data ? <p role="status">Loading team statistics…</p> : <>
      <p className="team-comparison-summary">{data.gamesPlayed} completed {scope === "regular" ? "regular season" : "playoff"} games · Opponents in these games only</p>
      <div className="team-comparison-scroll" tabIndex={0} role="region" aria-label="Team and opponent statistics">
        <table><caption className="sr-only">{data.team.name} and opponents</caption><thead><tr>
          <th scope="col">Statistic</th><th scope="col"><span className="team-comparison-name">{data.team.logo && <img src={data.team.logo} alt="" />}{data.team.name}</span></th><th scope="col">Opponents</th>
        </tr></thead>{data.sections.map(section => <tbody key={section.title}>
          <tr className="team-comparison-section"><th colSpan={3} scope="rowgroup">{section.title}</th></tr>
          {section.rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.team}</td><td>{row.opponent}</td></tr>)}
        </tbody>)}</table>
      </div><p className="team-comparison-summary">— = unavailable · Avg Time to Throw uses actual release time · Possession time is per game</p>
    </>}
  </section>;
}
