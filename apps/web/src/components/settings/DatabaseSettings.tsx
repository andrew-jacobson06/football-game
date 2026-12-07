import { useEffect, useState } from "react";
import { AppSelect } from "../ui/AppSelect";
import { getLeagueSlots, selectedLeagueId, selectLeague, getGamesList, getLastEntry, undoLastEntry, getConfigurationTables, saveConfigurationTable,
  type LeagueSummary, type LastEntryPreview, type ConfigurationTables } from "../../api/client";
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
function ConfigurationSettings() {
  const [data, setData] = useState<ConfigurationTables | null>(null), [key, setKey] = useState("");
  const [draft, setDraft] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const table = data?.tables.find(row => row.key === key);
  useEffect(() => { let active = true; getConfigurationTables().then(result => { if (active) { setData(result); setKey(result.tables[0]?.key ?? ""); } }).catch(error => { if (active) setError(error.message); }); return () => { active = false; }; }, []);
  useEffect(() => { if (table) setDraft(JSON.stringify(table.values, null, 2)); }, [table]);
  const reload = async () => {
    setBusy(true); setError(""); setMessage("");
    try { const result = await getConfigurationTables(); setData(result); setKey(current => result.tables.some(row => row.key === current) ? current : result.tables[0]?.key ?? ""); }
    catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  };
  const save = async () => { if (!table) return; setBusy(true); setError(""); setMessage("");
    try { const result = await saveConfigurationTable(table, JSON.parse(draft)); setData(result); setMessage(`${table.key} saved for ${result.season.name}. Reopen the game to load updated settings.`); }
    catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  };
  let parsed: Record<string, unknown> | null = null;
  try { parsed = JSON.parse(draft); } catch { /* JSON editor can contain a partial edit. */ }
  const source = parsed?.source as { cells?: unknown[][] } | undefined;
  const records = Array.isArray(parsed?.data) && parsed.data.length > 0 && parsed.data.every(row => row && typeof row === "object" && !Array.isArray(row)) ? parsed.data as Record<string, unknown>[] : null;
  const fields = records ? [...new Set(records.flatMap(Object.keys))] : [];
  const grid = records ? records.map(row => fields.map(field => row[field])) : source?.cells ?? (Array.isArray(parsed?.data) && parsed.data.every(Array.isArray) ? parsed.data as unknown[][] : null);
  const editCell = (row: number, column: number, value: string) => {
    const next = JSON.parse(draft);
    const original = table?.values as { data?: unknown[][] | Record<string, unknown>[]; source?: { cells?: unknown[][] } };
    const old = records ? (original.data?.[row] as Record<string, unknown> | undefined)?.[fields[column]]
      : source?.cells ? original.source?.cells?.[row]?.[column] : (original.data?.[row] as unknown[] | undefined)?.[column];
    // Keep partial numeric input (e.g. "0.") editable, while using the saved
    // cell type rather than a partially typed value to interpret the final input.
    const converted = (typeof old === "number" || old === null) && value.trim() !== "" && !/[.eE+-]$/.test(value) && Number.isFinite(Number(value))
      ? Number(value) : old === null && value === "" ? null : typeof old === "boolean" && /^(true|false)$/.test(value) ? value === "true" : value;
    if (records) next.data[row][fields[column]] = converted;
    else (source?.cells ? next.source.cells : next.data)[row][column] = converted;
    setDraft(JSON.stringify(next, null, 2));
  };
  return <section><h2>Configuration Tables</h2><p>View and edit stored settings. Saves create a new version for the selected season; earlier seasons keep their settings.</p>
    <label>Table<AppSelect aria-label="Configuration table" value={key} disabled={busy || draft !== JSON.stringify(table?.values, null, 2)} onChange={event => { setKey(event.target.value); setError(""); setMessage(""); }}>
      {data?.tables.map(row => <option key={row.key} value={row.key}>{row.key}</option>)}
    </AppSelect></label>
    {table && draft !== JSON.stringify(table.values, null, 2) && <p>Save or discard edits before switching tables.</p>}
    {table && <><p>{data?.season.name} · Schema {table.schemaVersion} · {table.active ? "Active" : "Inactive"}</p>
      {["route_type_air_yards", "openness_curves", "route_tree", "routes_by_depth"].includes(table.key) && <p>This document is a stored route reference. Live route definitions use separate route tables; editing this document does not change those definitions.</p>}
      {grid && <details><summary>{records ? "Edit engine data" : "Edit settings grid"}</summary><div className="settings-grid-scroll"><table>{records && <thead><tr>{fields.map(field => <th key={field}>{field}</th>)}</tr></thead>}<tbody>{grid.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}><input aria-label={`Row ${r + 1}, column ${c + 1}`} value={cell == null ? "" : typeof cell === "object" ? JSON.stringify(cell) : String(cell)} disabled={busy || typeof cell === "object" && cell !== null} onChange={event => editCell(r, c, event.target.value)} /></td>)}</tr>)}</tbody></table></div></details>}
      <label>Stored configuration JSON<textarea aria-label="Stored configuration JSON" spellCheck={false} value={draft} disabled={busy} onChange={event => setDraft(event.target.value)} /></label>
      <p>Engine data and source grids are stored separately inside this document. Edit the section used by the setting you want to change.</p>
      <div className="settings-actions"><button type="button" disabled={busy} title="Reload tables and discard unsaved edits" onClick={() => void reload()}>Reload tables</button><button type="button" disabled={busy} onClick={() => { setDraft(JSON.stringify(table.values, null, 2)); setError(""); }}>Discard edits</button><button type="button" disabled={busy || draft === JSON.stringify(table.values, null, 2)} onClick={() => void save()}>{busy ? "Saving…" : "Save configuration"}</button></div></>}
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
  </section>;
}
