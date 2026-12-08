export type ConfigPath = (string | number)[];
export type ConfigCell = { path: ConfigPath; value: unknown; kind?: "number" | "string" | "boolean" };
export type ConfigRow = { label: string; cells: (ConfigCell | null)[] };
export type ConfigSection = { title: string; columns: string[]; rows: ConfigRow[] };
export type ConfigEdits = Record<string, string | boolean>;
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const primitive = (value: unknown) => value == null || typeof value !== "object";
export const cellKey = (path: ConfigPath) => JSON.stringify(path);
export const settingLabel = (value: string) => value.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ")
  .replace(/\b(qb|db|wr|yac|tto)\b/gi, word => word.toUpperCase()).replace(/^./, letter => letter.toUpperCase());
export const configurationTitle = (table: { key: string; values: Record<string, unknown> }) => String(table.values.family || settingLabel(table.key));
export function configurationGroup(key: string) {
  if (/^kicking/.test(key)) return "Kicking";
  if (/^(legacy_|reference_)/.test(key)) return "Compatibility & references";
  if (/time|tto|stamina|fatigue|clock/.test(key)) return "Timing & fatigue";
  if (/^(hands_|jump_|yac_)/.test(key)) return "Receiving & YAC";
  if (/^(route_|routes_|openness_curves|base_trait)/.test(key)) return "Routes & coverage";
  if (/negative_yardage|accel_to_lb|secondary_|tackle|rush/.test(key)) return "Rushing & tackles";
  if (/completion|accuracy|qb_decision|pick_/.test(key)) return "Passing & interceptions";
  return "Other settings";
}
const flatten = (value: Record<string, unknown>, prefix: ConfigPath = []): { field: ConfigPath; value: unknown }[] =>
  Object.entries(value).flatMap(([key, item]) => primitive(item) ? [{ field: [...prefix, key], value: item }]
    : object(item) ? flatten(item, [...prefix, key]) : []);

const rowLabel = (row: Record<string, unknown>, index: number) => String(row.label ?? row.throwType ?? row.route ?? row.routeType ?? row.name ??
  (row.maxAirYards != null ? `Up to ${row.maxAirYards} air yards` : row.min != null && row.max != null ? `${row.min}–${row.max}` : `Row ${index + 1}`));

/** Only editable values become cells; metadata, source formulas and coordinates stay intact. */
export function configurationSections(values: Record<string, unknown>): ConfigSection[] {
  const sections: ConfigSection[] = [];
  const visit = (value: unknown, path: ConfigPath, title: string) => {
    if (Array.isArray(value)) {
      if (!value.length) return;
      if (value.every(object)) {
        const leaves = value.map(row => flatten(row));
        const fields = [...new Map(leaves.flat().map(leaf => [cellKey(leaf.field), leaf.field])).values()];
        if (fields.length) sections.push({ title, columns: fields.map(field => field.map(String).map(settingLabel).join(" / ")),
          rows: value.map((row, index) => ({ label: rowLabel(row, index),
            cells: fields.map(field => { const found = leaves[index].find(leaf => cellKey(leaf.field) === cellKey(field));
              return found ? { path: [...path, index, ...field], value: found.value } : null; }) })) });
        value.forEach((row, index) => {
          const label = rowLabel(row, index);
          const nestedArrays = (record: Record<string, unknown>, prefix: ConfigPath) => Object.entries(record).forEach(([key, item]) => {
            if (Array.isArray(item)) visit(item, [...prefix, key], `${label} · ${settingLabel(key)}`);
            else if (object(item)) nestedArrays(item, [...prefix, key]);
          });
          nestedArrays(row, [...path, index]);
        });
      } else if (value.every(Array.isArray)) {
        const width = Math.max(...value.map(row => row.length));
        sections.push({ title, columns: Array.from({ length: width }, (_, index) => `Column ${index + 1}`),
          rows: value.map((row, index) => ({ label: `Row ${index + 1}`, cells: Array.from({ length: width }, (_, column) =>
            column < row.length && primitive(row[column]) ? { path: [...path, index, column], value: row[column] } : null) })) });
        value.forEach((row, index) => row.forEach((cell, column) => { if (!primitive(cell)) visit(cell, [...path, index, column], `${title} · Row ${index + 1} · Column ${column + 1}`); }));
      } else if (value.every(primitive)) sections.push({ title, columns: ["Value"], rows: value.map((item, index) => ({ label: `Item ${index + 1}`, cells: [{ path: [...path, index], value: item }] })) });
      else value.forEach((item, index) => visit(item, [...path, index], `${title} · Item ${index + 1}`));
    } else if (object(value)) {
      const entries = Object.entries(value);
      if (entries.length && entries.every(([, item]) => object(item))) {
        const fields = [...new Map(entries.flatMap(([, item]) => flatten(item as Record<string, unknown>)).map(leaf => [cellKey(leaf.field), leaf.field])).values()];
        if (fields.length) sections.push({ title, columns: fields.map(field => field.map(String).map(settingLabel).join(" / ")),
          rows: entries.map(([key, item]) => { const leaves = flatten(item as Record<string, unknown>);
            return { label: settingLabel(key), cells: fields.map(field => { const found = leaves.find(leaf => cellKey(leaf.field) === cellKey(field));
              return found ? { path: [...path, key, ...field], value: found.value } : null; }) }; }) });
        // Arrays nested inside dictionary entries need their own rows too.
        const arrays = (item: unknown, prefix: ConfigPath, label: string) => {
          if (Array.isArray(item)) visit(item, prefix, label);
          else if (object(item)) Object.entries(item).forEach(([key, value]) => { if (!primitive(value)) arrays(value, [...prefix, key], `${label} · ${settingLabel(key)}`); });
        };
        entries.forEach(([key, item]) => arrays(item, [...path, key], settingLabel(key)));
      } else {
        const simple = entries.filter(([, item]) => primitive(item));
        if (simple.length) sections.push({ title, columns: ["Value"], rows: simple.map(([key, item]) => ({ label: settingLabel(key), cells: [{ path: [...path, key], value: item }] })) });
        entries.filter(([, item]) => !primitive(item)).forEach(([key, item]) => visit(item, [...path, key], settingLabel(key)));
      }
    } else sections.push({ title, columns: ["Value"], rows: [{ label: title, cells: [{ path, value }] }] });
  };
  if (values.data != null) visit(values.data, ["data"], "Settings");
  else {
    const cells = (values.source as { cells?: unknown[][] } | undefined)?.cells;
    if (cells?.length) {
      const [headers, ...rows] = cells;
      const width = Math.max(headers.length, ...rows.map(row => row.length));
      sections.push({ title: "Settings", columns: Array.from({ length: width }, (_, index) => String(headers[index] || `Column ${index + 1}`)),
        rows: rows.map((row, index) => ({ label: String(row[0] ?? `Row ${index + 1}`), cells: Array.from({ length: width }, (_, column) =>
          column < row.length && primitive(row[column]) ? { path: ["source", "cells", index + 1, column], value: row[column] } : null) })) });
      rows.forEach((row, index) => row.forEach((cell, column) => { if (!primitive(cell)) visit(cell, ["source", "cells", index + 1, column], `${row[0] || `Row ${index + 1}`} · ${headers[column] || `Column ${column + 1}`}`); }));
    }
  }
  // Nullable numeric cells retain number semantics; nullable route descriptions remain text.
  for (const section of sections) for (let column = 0; column < section.columns.length; column++) {
    const peers = section.rows.map(row => row.cells[column]?.value).filter(value => value != null);
    const inferred = peers.length && peers.every(value => typeof value === "number") ? "number" : "string";
    for (const row of section.rows) {
      const cell = row.cells[column];
      if (cell) cell.kind = typeof cell.value === "boolean" ? "boolean" : typeof cell.value === "number" ? "number" : cell.value == null ? inferred : "string";
    }
  }
  return sections;
}
export function editedConfiguration(values: Record<string, unknown>, edits: ConfigEdits): Record<string, unknown> {
  const next = structuredClone(values);
  for (const section of configurationSections(values)) for (const row of section.rows) for (const cell of row.cells) {
    if (!cell || !(cellKey(cell.path) in edits)) continue;
    const raw = edits[cellKey(cell.path)];
    let value: unknown = raw;
    if (cell.kind === "number") {
      if (String(raw).trim() === "" && cell.value == null) value = null;
      else if (String(raw).trim() === "" || !Number.isFinite(Number(raw))) throw new Error(`${section.title} · ${row.label} · ${section.columns[row.cells.indexOf(cell)]}: enter a number.`);
      else value = Number(raw);
    } else if (cell.kind === "boolean") {
      if (typeof raw !== "boolean") throw new Error(`${row.label}: choose on or off.`);
    } else value = raw === "" && cell.value === null ? null : String(raw);
    let parent: Record<string | number, unknown> = next;
    for (const key of cell.path.slice(0, -1)) parent = parent[key] as Record<string | number, unknown>;
    parent[cell.path.at(-1)!] = value;
  }
  return next;
}
