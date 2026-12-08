import { useEffect, useMemo, useState } from "react";
import { getConfigurationTables, saveConfigurationTable, type ConfigurationTable, type ConfigurationTables } from "../../api/client";
import { AppSelect } from "../ui/AppSelect";
import { cellKey, configurationGroup, configurationSections, configurationTitle, editedConfiguration, type ConfigEdits } from "./configurationRows";

const GROUPS = ["Kicking", "Passing & interceptions", "Rushing & tackles", "Receiving & YAC", "Routes & coverage", "Timing & fatigue", "Other settings", "Compatibility & references"];
const ROUTE_REFERENCES = new Set(["route_type_air_yards", "openness_curves", "route_tree", "routes_by_depth"]);

export function ConfigurationSettings() {
  const [data, setData] = useState<ConfigurationTables | null>(null);
  const [drafts, setDrafts] = useState<Record<string, ConfigEdits>>({});
  const [group, setGroup] = useState("All settings"), [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [status, setStatus] = useState<{ key: string; message: string; error?: boolean } | null>(null);
  useEffect(() => {
    let active = true;
    getConfigurationTables().then(result => { if (active) setData(result); }).catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, []);
  const reload = async () => {
    setBusy(true); setError(""); setStatus(null);
    try { setData(await getConfigurationTables()); setDrafts({}); }
    catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  };
  const save = async (table: ConfigurationTable) => {
    setBusy(true); setStatus(null);
    try {
      const values = editedConfiguration(table.values, drafts[table.key] ?? {});
      const result = await saveConfigurationTable(table, values);
      setData(result);
      // Versioning changes all table IDs. Keep other unsaved drafts by table key.
      setDrafts(current => { const next = { ...current }; delete next[table.key]; return next; });
      setStatus({ key: table.key, message: `Saved for ${result.season.name}. Reopen the game to use these settings.` });
    } catch (error) { setStatus({ key: table.key, message: (error as Error).message, error: true }); }
    finally { setBusy(false); }
  };
  const tables = (data?.tables ?? []).filter(table =>
    (group === "All settings" || configurationGroup(table.key) === group) &&
    `${configurationTitle(table)} ${table.key} ${configurationGroup(table.key)}`.toLowerCase().includes(search.trim().toLowerCase()));
  const dirtyCount = Object.values(drafts).filter(edits => Object.keys(edits).length).length;
  return <section className="configuration-settings"><header><h2>Configuration Settings</h2><p>Settings are organized by type. Expand a settings table to edit its rows. Saves apply to {data?.season.name ?? "the selected season"}; earlier seasons keep their settings.</p></header>
    <div className="configuration-filters"><label>Settings type<AppSelect aria-label="Settings type" value={group} onChange={event => setGroup(event.target.value)}>
      <option>All settings</option>{GROUPS.filter(name => data?.tables.some(table => configurationGroup(table.key) === name)).map(name => <option key={name}>{name}</option>)}
    </AppSelect></label><label>Search settings<input type="search" value={search} placeholder="Accuracy, rushing, YAC…" onChange={event => setSearch(event.target.value)} /></label></div>
    <div className="settings-actions"><button type="button" disabled={busy} title="Reload settings and discard all unsaved edits" onClick={() => void reload()}>Reload settings</button>{dirtyCount > 0 && <span role="status">{dirtyCount} unsaved {dirtyCount === 1 ? "table" : "tables"}</span>}</div>
    {error && <p role="alert">{error}</p>}{!data && !error && <p role="status">Loading settings…</p>}
    {data && !tables.length && <p>No settings match your search.</p>}
    {GROUPS.map(name => { const rows = tables.filter(table => configurationGroup(table.key) === name); return rows.length > 0 && <section className="configuration-group" key={name} aria-label={name}><h3>{name}<span>{rows.length} {rows.length === 1 ? "table" : "tables"}</span></h3>
      {rows.map(table => <ConfigurationCard key={table.key} table={table} edits={drafts[table.key] ?? {}} busy={busy}
        status={status?.key === table.key ? status : null}
        onEdit={(key, value) => setDrafts(current => ({ ...current, [table.key]: { ...(current[table.key] ?? {}), [key]: value } }))}
        onDiscard={() => { setDrafts(current => { const next = { ...current }; delete next[table.key]; return next; }); setStatus(null); }}
        onSave={() => void save(table)} />)}
    </section>; })}
  </section>;
}
function ConfigurationCard({ table, edits, busy, status, onEdit, onDiscard, onSave }: {
  table: ConfigurationTable; edits: ConfigEdits; busy: boolean; status: { message: string; error?: boolean } | null;
  onEdit: (key: string, value: string | boolean) => void; onDiscard: () => void; onSave: () => void;
}) {
  const [open, setOpen] = useState(false);
  const sections = useMemo(() => configurationSections(table.values), [table.values]);
  const title = configurationTitle(table), dirty = Object.keys(edits).length > 0;
  return <details className="configuration-card" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><span>{title}</span><small>{sections.reduce((count, section) => count + section.rows.length, 0)} rows{dirty ? " · Unsaved" : ""}</small></summary>
    {open && <div className="configuration-card-body">
      {ROUTE_REFERENCES.has(table.key) && <p>Stored route reference: live route definitions are managed separately.</p>}
      {sections.map((section, index) => <div className="configuration-row-section" key={index}>
        {(sections.length > 1 || section.title !== "Settings") && <h4>{section.title}</h4>}
        <div className="configuration-rows-scroll" role="region" tabIndex={0} aria-label={`${title} ${section.title} rows`}>
          <table><thead><tr><th scope="col">Setting</th>{section.columns.map((column, index) => <th scope="col" key={index}>{column}</th>)}</tr></thead><tbody>
            {section.rows.map((row, rowIndex) => <tr key={rowIndex}><th scope="row">{row.label}</th>{row.cells.map((cell, column) => {
              if (!cell) return <td key={column}>—</td>;
              const key = cellKey(cell.path), value = edits[key] ?? cell.value;
              const label = `${title} · ${section.title} · ${row.label} · ${section.columns[column]}`;
              return <td key={column}>{cell.kind === "boolean" ? <input type="checkbox" aria-label={label} checked={Boolean(value)} disabled={busy} onChange={event => onEdit(key, event.target.checked)} />
                : <input type="text" inputMode={cell.kind === "number" ? "decimal" : undefined} aria-label={label}
                  value={value == null ? "" : String(value)} placeholder={cell.value == null ? "Not set" : undefined}
                  disabled={busy} onChange={event => onEdit(key, event.target.value)} />}</td>;
            })}</tr>)}
          </tbody></table>
        </div>
      </div>)}
      {!sections.length && <p>No editable rows in this settings table.</p>}
      <div className="settings-actions"><button type="button" disabled={busy || !dirty} onClick={onDiscard}>Discard changes</button><button type="button" disabled={busy || !dirty} onClick={onSave}>{busy ? "Saving…" : "Save changes"}</button></div>
      {status && <p role={status.error ? "alert" : "status"}>{status.message}</p>}
    </div>}
  </details>;
}
