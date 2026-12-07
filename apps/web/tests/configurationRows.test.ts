import test from "node:test";
import assert from "node:assert/strict";
import { cellKey, configurationSections, editedConfiguration, configurationGroup } from "../src/components/settings/configurationRows";
const cells = (values: Record<string, unknown>) => configurationSections(values).flatMap(section => section.rows.flatMap(row => row.cells.filter(cell => cell !== null)));

test("nested matrices and route dictionaries expose every editable leaf exactly once", () => {
  const values = { family: "Jump effects", data: [{ label: "Open", minOpen: 60, multipliers: { Perfect: .1, Accurate: .5 }, ranges: [{ min: 1, max: 4 }] }], source: { cells: [["Metadata"], ["Original"]] } };
  const paths = cells(values).map(cell => cellKey(cell.path));
  assert.deepEqual(new Set(paths), new Set([
    '["data",0,"label"]', '["data",0,"minOpen"]', '["data",0,"multipliers","Perfect"]', '["data",0,"multipliers","Accurate"]', '["data",0,"ranges",0,"min"]', '["data",0,"ranges",0,"max"]',
  ]));
  assert.equal(paths.length, new Set(paths).size);
  const routes = { data: { Go: { phases: { Release: 10, Stem: 70 }, curveType: "Stem" }, Flat: { phases: { Release: 20, Stem: 20 }, curveType: "Break" } } };
  assert.equal(cells(routes).length, 6);
  assert.equal(configurationSections(routes)[0].rows[0].label, "Go");
  const eligibility = { data: { Quick: ["Flat", "Screen"], Deep: ["Go"] } };
  assert.equal(cells(eligibility).length, 3);
});

test("row edits preserve numerical/boolean/null semantics and leave source metadata unchanged", () => {
  const original = { data: [{ name: "A", min: 1, max: null, enabled: true }, { name: "B", min: 2, max: 10, enabled: false }], source: { cells: [["Min"], [1]], formulas: { A2: "=1" } } };
  const updated = editedConfiguration(original, {
    [cellKey(["data", 0, "min"])]: "0.75", [cellKey(["data", 0, "max"])]: "25", [cellKey(["data", 0, "enabled"])]: false,
  }) as typeof original;
  assert.equal(updated.data[0].min, .75);
  assert.equal(updated.data[0].max, 25);
  assert.equal(updated.data[0].enabled, false);
  assert.deepEqual(updated.source, original.source);
  assert.equal(original.data[0].min, 1);
  assert.equal((editedConfiguration(original, { [cellKey(["data", 0, "max"])]: "" }) as typeof original).data[0].max, null);
  assert.throws(() => editedConfiguration(original, { [cellKey(["data", 0, "min"])]: "bad" }), /enter a number/);
});

test("source-only settings use labeled rows and preserve headers, formats and nested special cells", () => {
  const original = { data: null, source: { cells: [["Type", "Percentage"], ["Short", 20], ["Date", { excel_date: "2025-10-20T00:00:00" }]], number_formats: { B2: "0%" } } };
  const sections = configurationSections(original);
  assert.deepEqual(sections[0].columns, ["Type", "Percentage"]);
  assert.equal(sections[0].rows[0].label, "Short");
  assert.ok(cells(original).some(cell => cellKey(cell.path) === '["source","cells",2,1,"excel_date"]'));
  const updated = editedConfiguration(original, { [cellKey(["source", "cells", 1, 1])]: "30" }) as typeof original;
  assert.equal(updated.source.cells[1][1], 30);
  assert.deepEqual(updated.source.cells[0], original.source.cells[0]);
  assert.deepEqual(updated.source.number_formats, original.source.number_formats);
});

test("grouping separates active setting types and compatibility documents", () => {
  assert.equal(configurationGroup("pick_accuracy_multipliers"), "Passing & interceptions");
  assert.equal(configurationGroup("yac_basis"), "Receiving & YAC");
  assert.equal(configurationGroup("negative_yardage"), "Rushing & tackles");
  assert.equal(configurationGroup("route_phase_weights"), "Routes & coverage");
  assert.equal(configurationGroup("time_to_throw_ranges"), "Timing & fatigue");
  assert.equal(configurationGroup("legacy_stamina_drains"), "Compatibility & references");
});

test("every stored workbook configuration exposes every data leaf without JSON cells", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../../../docs/imports/core/04-configuration-tables.sql", import.meta.url), "utf8");
  let count = 0;
  const leaves = (value: unknown, path: (string | number)[]): string[] => value !== null && typeof value === "object"
    ? Object.entries(value).flatMap(([key, item]) => leaves(item, [...path, Array.isArray(value) ? Number(key) : key])) : [cellKey(path)];
  for (const line of source.split("\n")) {
    const match = line.match(/^\('[^']+', '[^']+', '([^']+)', 1, '(?:[^']|'')*', '((?:[^']|'')*)', [01]\)/);
    if (!match) continue;
    const values = JSON.parse(match[2].replace(/''/g, "'"));
    const expected = values.data != null ? leaves(values.data, ["data"])
      : (values.source?.cells ?? []).slice(1).flatMap((row: unknown[], index: number) => leaves(row, ["source", "cells", index + 1]));
    const result = cells(values);
    assert.deepEqual(new Set(result.map(cell => cellKey(cell.path))), new Set(expected), match[1]);
    assert.equal(result.length, expected.length, match[1]);
    assert.ok(result.every(cell => cell.value === null || typeof cell.value !== "object"), match[1]);
    count++;
  }
  assert.equal(count, 38);
});
