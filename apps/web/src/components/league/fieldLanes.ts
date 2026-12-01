// Shared field coordinates for formation previews and resolved play animations.
const squeezeFieldX = (x: number) => 10 + x * 0.8;
export const LANE_ORDER = [
  "LSD",
  "WR1L",
  "WR1",
  "SLTL",
  "SLT2",
  "LFLTL",
  "LFLT",
  "LFLTR",
  "LTL",
  "LT",
  "LGL",
  "LG",
  "CL",
  "C",
  "CR",
  "RG",
  "RGR",
  "RT",
  "RTR",
  "RFLTL",
  "RFLT",
  "RFLTR",
  "SLT1",
  "SLT1R",
  "WR2",
  "WR2L",
  "RSD",
];
export const LANES: Record<string, number> = Object.fromEntries(
  LANE_ORDER.map((lane, index) => [
    lane,
    squeezeFieldX((index / (LANE_ORDER.length - 1)) * 100),
  ]),
);

// Painted sidelines are inset from the image edges. Keep a whole player sprite
// inside them, including the small scale-up used by the catch animation.
export function clampPassPlayerX(x: number, fieldWidth = 1000, playerWidth = 64) {
  const margin = Math.min(50, 10 + Math.max(4, playerWidth * .55 / Math.max(1, fieldWidth) * 100));
  return Math.max(margin, Math.min(100 - margin, x));
}
