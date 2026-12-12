import { useEffect, useState } from 'react';
import { getPlayers, getSeasons, updatePlayerTraits, type LeagueSeason } from '../../api/client';
import { AppSelect } from '../ui/AppSelect';
import { traitGroups, skillValue } from './playerSkills';
import type { Player } from './types';
import './PlayerTraitEditor.css';

const groups = { 'Stars': [{ key: 'Off Stars', label: 'Off Stars' }, { key: 'Def Stars', label: 'Def Stars' }], ...traitGroups };
export function PlayerTraitEditor({ onDirtyChange, onSaved }: { onDirtyChange: (dirty: boolean) => void; onSaved: () => void }) {
  const [seasons, setSeasons] = useState<LeagueSeason[]>([]);
  const [seasonId, setSeasonId] = useState('');
  const [reload, setReload] = useState(0);
  const [players, setPlayers] = useState<Player[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [group, setGroup] = useState('All skills');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState('');
  const dirty = Object.keys(drafts).length > 0;
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => {
    let active = true;
    getSeasons().then(({ seasons }) => { if (active) { setSeasons(seasons); setSeasonId(seasons[0]?.id ?? ''); if (!seasons.length) setLoading(false); } })
      .catch(error => { if (active) { setError(error.message); setLoading(false); } });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!seasonId) return;
    let active = true;
    setLoading(true); setError(''); setPlayers([]); setNotice('');
    getPlayers(seasonId).then(({ players }) => { if (active) setPlayers(players); })
      .catch(error => { if (active) setError(error.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [seasonId, reload]);
  const shownGroups = Object.entries(groups).filter(([name]) => group === 'All skills' || name === group);
  const traits = shownGroups.flatMap(([, traits]) => traits);
  const update = (player: Player, key: string, value: string) => {
    setNotice('');
    setDrafts(previous => {
      const row = { ...previous[player.id!] };
      if (value === String(player[key as keyof Player] ?? '')) delete row[key]; else row[key] = value;
      const next = { ...previous };
      if (Object.keys(row).length) next[player.id!] = row; else delete next[player.id!];
      return next;
    });
  };
  const save = async (player: Player) => {
    const changes = Object.fromEntries(Object.entries(drafts[player.id!] ?? {}).map(([key, value]) => [key, value.trim() === '' ? null : Number(value)]));
    for (const [key, value] of Object.entries(changes)) {
      const max = key.endsWith('Stars') ? 5 : 100;
      if (value !== null && (!Number.isFinite(value) || value < 0 || value > max)) { setError(`${key} must be between 0 and ${max}.`); return; }
    }
    setSaving(player.id!); setError(''); setNotice('');
    try {
      const result = await updatePlayerTraits(player.id!, seasonId, Number(player.RatingVersion ?? 0), changes);
      setPlayers(previous => previous.map(row => row.id === player.id ? { ...row, ...Object.fromEntries(Object.entries(changes).map(([key, value]) => [key, value ?? ''])), RatingVersion: result.version } : row));
      setDrafts(previous => { const next = { ...previous }; delete next[player.id!]; return next; });
      setNotice(`Saved ${player.Name} for ${seasons.find(season => season.id === seasonId)?.name}.`); onSaved();
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to save traits.'); }
    finally { setSaving(''); }
  };
  return <section className="trait-editor">
    <header><h1>Edit Player Traits</h1><p>Choose any season to edit its ratings. Saving updates only that season; completed game statistics stay as recorded. Blank cells mean no recorded rating.</p></header>
    <div className="trait-editor-controls">
      <label>Season<AppSelect aria-label="Season" value={seasonId} disabled={dirty || !!saving} onChange={event => setSeasonId(event.target.value)}>{seasons.map(season => <option key={season.id} value={season.id}>{season.name}{season.year ? ` (${season.year})` : ''}</option>)}</AppSelect></label>
      <label>Skill group<AppSelect aria-label="Skill group" value={group} onChange={event => setGroup(event.target.value)}>{['All skills', ...Object.keys(groups)].map(name => <option key={name}>{name}</option>)}</AppSelect></label>
      <label>Find player<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Player name" /></label>
      <button type="button" disabled={dirty || !!saving || !seasonId} onClick={() => setReload(value => value + 1)}>Reload traits</button>
      <button type="button" disabled={!dirty || !!saving} onClick={() => { setDrafts({}); setError(''); }}>Discard unsaved edits</button>
    </div>
    {dirty && <p className="trait-editor-hint">Save each edited row or discard edits before switching seasons or tabs.</p>}
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {loading ? <p role="status">Loading season traits…</p> : <div className="trait-editor-scroll"><table>
      <thead><tr><th rowSpan={2} className="trait-editor-identity">Player / Team</th>{shownGroups.map(([name, traits]) => <th colSpan={traits.length} key={name}>{name}</th>)}<th rowSpan={2} className="trait-editor-actions">Changes</th></tr><tr>{traits.map(trait => <th key={trait.key}>{trait.label}</th>)}</tr></thead>
      <tbody>{players.filter(player => String(player.Name).toLowerCase().includes(search.toLowerCase())).map(player => <tr key={player.id}>
        <th className="trait-editor-identity" scope="row">{player.Name}<small>{player.Team || 'Free agent'} · {player.Pos || '—'} / {player.DefPos || '—'}</small></th>
        {traits.map(trait => <td key={trait.key}><input aria-label={`${player.Name} ${trait.label}`} type="number" min={0} max={trait.key.endsWith('Stars') ? 5 : 100} step="any" disabled={!!saving || !player.id} value={drafts[player.id!]?.[trait.key] ?? skillValue(player[trait.key as keyof Player]) ?? ''} onChange={event => update(player, trait.key, event.target.value)} /></td>)}
        <td className="trait-editor-actions"><button type="button" disabled={!drafts[player.id!] || !!saving || !player.id} onClick={() => void save(player)}>{saving === player.id ? 'Saving…' : 'Save'}</button></td>
      </tr>)}</tbody>
    </table>{!players.length && !error && <p>No players in this season.</p>}</div>}
  </section>;
}
