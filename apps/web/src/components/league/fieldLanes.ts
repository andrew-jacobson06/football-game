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
