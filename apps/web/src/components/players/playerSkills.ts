import type { Player } from "./types";

export const traitGroups: Record<
  string,
  Array<{ key: keyof Player; label: string }>
> = {
  "General Traits": [
    { key: "Size", label: "Size" },
    { key: "Strength", label: "Strength" },
    { key: "Stamina", label: "Stamina" },
    { key: "Ball Security", label: "Ball Security" },
  ],
  "Passing Skills": [
    { key: "Poise", label: "Poise" },
    { key: "Accuracy", label: "Accuracy" },
    { key: "Arm-Strength", label: "Arm-Strength" },
    { key: "Read Defense", label: "Read Defense" },
  ],
  "Kicking Skills": [
    { key: "Leg Strength", label: "Leg Strength" },
    { key: "Kick Accuracy", label: "Kick Accuracy" },
    { key: "Clutch", label: "Clutch" },
  ],
  "Running Skill": [
    { key: "Acceleration", label: "Acceleration" },
    { key: "Speed", label: "Speed" },
    { key: "Juke", label: "Juke" },
    { key: "Vision", label: "Vision" },
  ],
  "Receiving Skill": [
    { key: "Route Running", label: "Route Running" },
    { key: "Jump", label: "Jump" },
    { key: "Hands", label: "Hands" },
  ],
  "Off Ball Skills": [
    { key: "Run Blocking", label: "Run Blocking" },
    { key: "Pass Protect", label: "Pass Protect" },
  ],
  "Defensive Skills": [
    { key: "RunStop", label: "RunStop" },
    { key: "PassRush", label: "PassRush" },
    { key: "Tackling", label: "Tackling" },
    { key: "Strip", label: "Strip" },
    { key: "Ball Hawk", label: "Ball Hawk" },
    { key: "Read QB", label: "Read QB" },
    { key: "Coverage", label: "Coverage" },
  ],
};

export function skillValue(value: unknown): number | null {
  if (value == null || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
export function skillBarColor(value: number) {
  if (value <= 30) return "red";
  if (value <= 50) return "orange";
  if (value <= 70) return "yellow";
  if (value <= 90) return "light-green";
  return "dark-green";
}
