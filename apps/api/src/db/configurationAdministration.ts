import { validateKickingSettings, type KickingSettings } from "../../../web/src/components/league/gameplay/engine/kickingSettings.js";
import { createHash, randomUUID } from "node:crypto";
import type { LeagueRepository, RecordRow } from "./leagueRepository.js";
import { StaleGameStateError } from "./gameTransactions.js";
const revision = (text: string) => createHash("sha256").update(text).digest("hex");

export class ConfigurationAdministration {
  constructor(readonly repo: LeagueRepository) {}
  list() {
    const season = this.repo.season(), version = this.repo.settingsVersion();
    return { season: { id: season.id, name: season.display_name }, version,
      tables: this.repo.all("SELECT * FROM configuration_tables WHERE settings_version_id=? ORDER BY table_key", version)
        .map(row => ({ id: row.id, key: row.table_key, schemaVersion: row.schema_version, active: Boolean(row.is_active),
          units: JSON.parse(row.units_json), values: JSON.parse(row.values_json), revision: revision(row.values_json) })) };
  }
  update(id: string, values: unknown, expectedRevision: string) {
    return this.repo.db.transaction(() => {
      const oldVersion = this.repo.settingsVersion(), season = this.repo.season();
      const row = this.repo.one("SELECT * FROM configuration_tables WHERE id=? AND settings_version_id=?", id, oldVersion);
      if (!row || revision(row.values_json) !== expectedRevision) throw new StaleGameStateError("Configuration changed. Reload before saving.");
      if (!values || typeof values !== "object" || Array.isArray(values)) throw new Error("Configuration must be a JSON object.");
      const original = JSON.parse(row.values_json), updated = values as RecordRow;
      const validateData = (template: unknown, value: unknown, path: string) => {
        if (template == null) return;
        if (Array.isArray(template)) {
          if (!Array.isArray(value)) throw new Error(`${path} must remain an array.`);
          if (template.length && !value.length) throw new Error(`${path} cannot be empty.`);
          if (template.length) value.forEach((item, index) => validateData(template[index] ?? template[0], item, `${path}[${index}]`));
        } else if (typeof template === "object") {
          if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${path} must remain an object.`);
          for (const [key, field] of Object.entries(template as RecordRow)) {
            if (!(key in value)) throw new Error(`${path}.${key} is required.`);
            validateData(field, (value as RecordRow)[key], `${path}.${key}`);
          }
        } else if (typeof value !== typeof template || typeof value === "number" && !Number.isFinite(value))
          throw new Error(`${path} must remain ${typeof template}.`);
      };
      validateData(original.data, updated.data, "data");
      if (row.table_key === "kicking_model") validateKickingSettings(updated.data as KickingSettings);
      if (Array.isArray(original.data) && !Array.isArray(updated.data)) throw new Error("Keep the data array for this configuration table.");
      if (original.source && (!updated.source || !Array.isArray(updated.source.cells) || updated.source.cells.some((r: unknown) => !Array.isArray(r))))
        throw new Error("Keep the source grid and its rows for this configuration table.");
      const version = randomUUID();
      const source = this.repo.one("SELECT * FROM settings_versions WHERE id=?", oldVersion)!;
      this.repo.insert("settings_versions", { ...source, id: version, version: this.repo.one("SELECT max(version) AS n FROM settings_versions WHERE league_id=?", season.league_id)!.n + 1,
        label: `${season.display_name} configuration edit`, content_hash: null, created_at: new Date().toISOString(), activated_at: new Date().toISOString() });
      let newId = "";
      for (const config of this.repo.all("SELECT * FROM configuration_tables WHERE settings_version_id=?", oldVersion)) {
        const copyId = randomUUID(); if (config.id === id) newId = copyId;
        this.repo.insert("configuration_tables", { ...config, id: copyId, settings_version_id: version, values_json: config.id === id ? JSON.stringify(values) : config.values_json });
      }
      const routeIds = new Map<string, string>(), depthIds = new Map<string, string>();
      for (const [table, ids] of [["routes", routeIds], ["route_depths", depthIds]] as const)
        for (const record of this.repo.all(`SELECT * FROM ${table} WHERE settings_version_id=?`, oldVersion)) {
          const key = randomUUID(); ids.set(record.id, key);
          this.repo.insert(table, { ...record, id: key, settings_version_id: version });
        }
      for (const record of this.repo.all("SELECT * FROM route_depth_eligibility WHERE settings_version_id=?", oldVersion))
        this.repo.insert("route_depth_eligibility", { ...record, settings_version_id: version, route_id: routeIds.get(record.route_id), route_depth_id: depthIds.get(record.route_depth_id) });
      for (const table of ["openness_curve_points", "award_weights"])
        for (const record of this.repo.all(`SELECT * FROM ${table} WHERE settings_version_id=?`, oldVersion)) this.repo.insert(table, { ...record, settings_version_id: version });
      this.repo.db.prepare("UPDATE seasons SET settings_version_id=? WHERE id=?").run(version, season.id);
      this.repo.db.prepare("UPDATE games SET settings_version_id=? WHERE season_id=? AND status<>'final'").run(version, season.id);
      this.repo.db.prepare(`UPDATE game_state SET version=version+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE game_id IN (SELECT id FROM games WHERE season_id=? AND status<>'final')`).run(season.id);
      // Validate through the actual engine settings reader before committing.
      this.repo.frontendSettings();
      this.repo.insert("audit_log", { id: randomUUID(), action: "edit_configuration", entity_type: "configuration_table", entity_id: newId,
        season_id: season.id, before_json: row.values_json, after_json: JSON.stringify(values), reason: `Game Settings: ${row.table_key}` });
      return { ok: true, key: row.table_key, ...this.list() };
    }).immediate();
  }
}
