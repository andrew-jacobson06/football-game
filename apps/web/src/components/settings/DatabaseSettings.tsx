import { ConfigurationSettings } from "./ConfigurationSettings";
import { useEffect, useState } from "react";
import { AppSelect } from "../ui/AppSelect";
import { getLeagueSlots, selectedLeagueId, selectLeague, getGamesList, getLastEntry, undoLastEntry,
  type LeagueSummary, type LastEntryPreview } from "../../api/client";
import type { LeagueGame } from "../league/types";
import { formatClock, normalizeGames } from "../league/leagueMappers";

export function DatabaseSettings({ mode }: { mode: "history" | "configuration" }) {
  const [leagues, setLeagues] = useState<LeagueSummary[]>([]);
  const [league, setLeague] = useState(selectedLeagueId() ?? "");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    getLeagueSlots().then(result => { if (active) { setLeagues(result.leagues); if (!selectedLeagueId() && result.leagues[0]) { selectLeague(result.leagues[0].id); setLeague(result.leagues[0].id); } } })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, []);
  return <div className="database-settings"><label>League<AppSelect value={league} onChange={event => { selectLeague(event.target.value); setLeague(event.target.value); }} aria-label="Settings league">
    {!league && <option value="">Select a league</option>}{leagues.map(row => <option key={row.id} value={row.id}>{row.name} · Season {row.seasonNumber}</option>)}
  </AppSelect></label>{error && <p role="alert">{error}</p>}{league ? mode === "history" ? <GameHistorySettings key={league} /> : <ConfigurationSettings key={league} /> : <p>Select a league to continue.</p>}</div>;
}
function GameHistorySettings() {
  const [games, setGames] = useState<LeagueGame[]>([]), [game, setGame] = useState("");
  const [preview, setPreview] = useState<LastEntryPreview | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    getGamesList().then(result => { if (active) { const rows = normalizeGames(result.games); setGames(rows); setGame(String((rows.find(g => !/FINAL|PREGAME/i.test(String(g.Qtr))) ?? rows[0])?.GameId ?? "")); } })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, []);
  useEffect(() => { let active = true; setPreview(null); setError(""); setMessage("");
    if (game) getLastEntry(game).then(result => { if (active) setPreview(result); }).catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [game]);
  const refresh = async () => { setError(""); setBusy(true); try { setPreview(await getLastEntry(game)); } catch (error) { setError((error as Error).message); } finally { setBusy(false); } };
  const undo = async () => {
    if (!preview?.canUndo) return;
    setBusy(true); setError(""); setMessage("");
    try { await undoLastEntry(game, preview); setMessage(`Removed entry ${preview.entry?.sequence}. Game state and statistics restored. Refresh the preview to review another entry.`);
      const before = preview.before;
      if (before) setGames(rows => rows.map(row => String(row.GameId) === game ? { ...row, Qtr: before.period, Time: before.seconds_remaining, Down: before.down, Distance: before.distance, BallOn: before.ball_on, HomeScore: before.home_score, AwayScore: before.away_score } : row));
      setPreview(null); }
    catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  };
  return <section><h2>Undo Last Logged Entry</h2><p>Clock runoff, timeouts, conversions and snaps are separate entries. Undo removes only the last row and restores its previous game state.</p>
    <label>Game<AppSelect aria-label="Game to undo" value={game} disabled={busy} onChange={event => setGame(event.target.value)}>{!games.length && <option value="">No games</option>}{games.map(g => <option value={g.GameId} key={g.GameId}>Week {g.Week} · {g.Away} at {g.Home} · {g.Qtr}</option>)}</AppSelect></label>
    {preview?.entry && <article className="settings-entry"><h3>Last entry · #{preview.entry.sequence}</h3><strong>{preview.entry.play_type} · {preview.entry.result}</strong><p>{preview.entry.description_raw}</p><p>Q{preview.entry.period_before} {formatClock(preview.entry.seconds_before)} → Q{preview.entry.period_after} {formatClock(preview.entry.seconds_after)}</p><small>{preview.entry.id}</small>
      {preview.before && <div className="settings-restore-preview"><h4>Restore to</h4><p>Q{preview.before.period} · {formatClock(preview.before.seconds_remaining)} · {preview.before.down} &amp; {preview.before.distance} · Ball on {preview.before.ball_on}</p><p>Home {preview.before.home_score} — Away {preview.before.away_score} · Timeouts {preview.before.home_timeouts} / {preview.before.away_timeouts}</p>{preview.before.possessionLabel && <p>Possession: {preview.before.possessionLabel} · {preview.before.clock_mode} · Clock {preview.before.clock_running ? "running" : "stopped"}</p>}</div>}
    </article>}
    {preview && !preview.canUndo && <p role="status">{preview.reason}</p>}
    <div className="settings-actions"><button type="button" disabled={!game || busy} onClick={() => void refresh()}>Refresh preview</button><button className="settings-danger" type="button" disabled={!preview?.canUndo || busy} onClick={() => void undo()}>{busy ? "Working…" : "Delete last entry & restore game"}</button></div>
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message} Reopen the game to load the restored state.</p>}
  </section>;
}
