import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { DefensiveAssignment, FormationSlot } from "./gameplay/gameEngine";
import { PlayerImage } from "../players/PlayerImage";
import { playerImageUrl, playerJerseyUrl } from "../players/playerImageUrls";
import { AppSelect } from "../ui/AppSelect";
import { routePreviewDepth, type RouteDepthRange } from "./gameplay/engine/routeCatalog";

import { Football } from "./Football";
import { footballMotionForPhase } from "./footballMotion";
import { KickField } from "./KickField";
import { KICKING_LINE_SLOTS } from "./gameplay/engine/kicking";
import { LANE_ORDER, LANES, clampPassPlayerX } from "./fieldLanes";

import "./GameField.css";

type FormationPlayer = Record<string, unknown>;
type FormationSlotSetup = { lane: string; yardOffsetFromLos: number };
type SpriteFacing = "left" | "right";

type PlayerAssignment = {
  type?: string;
  targetId?: string;
  cushionYards?: number;
  shade?: "inside" | "outside" | string;
};
type AnimationPlayer = {
  id: string;
  name: string;
  team: string;
  position?: string;
  role?: string;
  lane?: string;
  x?: number;
  yard?: number;
  headUrl?: string;
  jerseyUrl?: string;
  className?: string;
  action?: string;
  /** Optional horizontal art direction; it is not the player's field direction. */
  facing?: SpriteFacing;
  unit?: "offense" | "defense";
  alignmentSlot?: FormationSlot;
  assignment?: PlayerAssignment;
};
type PlayerMoveStep = {
  /** Explicit receiver/coverage overlap, below all field UI overlays. */
  zIndex?: number;
  lane?: string;
  x?: number;
  yard?: number;
  className?: string;
  action?: string;
  /** Mirrors only the sprite for explicitly lateral choreography. */
  facing?: SpriteFacing;
  durationMs?: number;
  easing?: string;
};
type PlayerMove = PlayerMoveStep & {
  playerId: string;
  path?: PlayerMoveStep[];
};
type FootballPhase = PlayerMoveStep & {
  mode?: "hidden" | "carrier" | "free" | string;
  carrierId?: string;
  /** Visual lift above the flight path, in pixels. */
  arcHeight?: number;
};
type PhaseLabel = PlayerMoveStep & {
  id: string;
  text?: string;
  visible?: boolean;
};
type FieldLine = { id: string; label: string; yard: number; type?: string };
type AnimationPhase = {
  id?: string;
  durationMs?: number;
  holdMs?: number;
  caption?: string;
  situationText?: string;
  scoreText?: string;
  camera?: { note?: string };
  lines?: FieldLine[];
  labels?: PhaseLabel[];
  football?: FootballPhase;
  players?: PlayerMove[];
  fieldEffects?: {
    firstDownFlash?: boolean;
    touchdownFlash?: boolean;
    turnoverFlash?: boolean;
  };
};
export type AnimationPlan = {
  meta?: {
    playId?: string;
    retainBallAfterPlay?: boolean;
    playType?: string;
    homeTeam?: string;
    awayTeam?: string;
    direction?: string;
    startYard?: number;
    endYard?: number;
    yardsGained?: number;
    kicking?: import("./gameplay/engine/kickAnimation").KickVisual;
    receiverOpenness?: {
      version: 1; decisionTime: number; animationReleaseTime: number;
      routes: Array<{ player: string; defender: string | null; routeType: string }>;
      samples: Array<{ time: number; sampledTime: number; receivers: Array<{
        player: string; actualOpenness: number | null; perceivedOpenness: number | null;
        source: "read" | "curve" | "unavailable";
      }> }>;
    };
  };
  scoreboard?: { scoreText?: string; situationText?: string };
  camera?: { note?: string };
  initialFootballCarrierId?: string;
  lines: FieldLine[];
  players: AnimationPlayer[];
  phases: AnimationPhase[];
};
type RuntimePlayer = Omit<AnimationPlayer, "yard"> & {
  x: number;
  yard: number;
  className: string;
  isRunner: boolean;
  el: HTMLDivElement;
  zIndex?: number;
};

const DEFAULT_PHASE_DURATION_MS = 1100;
const DEFAULT_LINEUPS_BY_POSITION: Record<
  string,
  { lane: string; yardOffsetFromLos: number }
> = {
  WR1: { lane: "WR1", yardOffsetFromLos: -1 },
  WR2: { lane: "WR2", yardOffsetFromLos: -1 },
  WR3: { lane: "SLT1", yardOffsetFromLos: -1.5 },
  WR4: { lane: "SLT2", yardOffsetFromLos: -1.5 },

  RB1: { lane: "LG", yardOffsetFromLos: -6 },
  RB2: { lane: "RG", yardOffsetFromLos: -6 },
  QB: { lane: "C", yardOffsetFromLos: -3.5 },

  LT: { lane: "LT", yardOffsetFromLos: -1 },
  LG: { lane: "LG", yardOffsetFromLos: -0.75 },
  C: { lane: "C", yardOffsetFromLos: -0.5 },
  RG: { lane: "RG", yardOffsetFromLos: -0.75 },
  RT: { lane: "RT", yardOffsetFromLos: -1 },

  DB1: { lane: "LSD", yardOffsetFromLos: 1.25 },
  DB2: { lane: "RSD", yardOffsetFromLos: 1.25 },
  DB3: { lane: "RFLT", yardOffsetFromLos: 1.25 },

  LB1: { lane: "LGL", yardOffsetFromLos: 5 },
  LB2: { lane: "RGR", yardOffsetFromLos: 5 },
  LB3: { lane: "C", yardOffsetFromLos: 6 },

  DL1: { lane: "LT", yardOffsetFromLos: 1.5 },
  DL2: { lane: "LG", yardOffsetFromLos: 1.5 },
  DL3: { lane: "C", yardOffsetFromLos: 1.5 },
  DL4: { lane: "RG", yardOffsetFromLos: 1.5 },
  DL5: { lane: "RT", yardOffsetFromLos: 1.5 },

  FS: { lane: "C", yardOffsetFromLos: 14 },
  S1: { lane: "LG", yardOffsetFromLos: 13 },
  S2: { lane: "RG", yardOffsetFromLos: 13 },

  TE1: { lane: "RT", yardOffsetFromLos: -1 },
  TE2: { lane: "LT", yardOffsetFromLos: -1 },
};

/**
 * Maps a defensive position label to a default field lane and depth. Numbered
 * labels such as DB4 or DL7 are clamped to the available template positions so
 * generated defenses still receive reasonable coordinates.
 */
const defensiveLineupForPosition = (position?: string) => {
  const normalized = String(position || "").toUpperCase();
  if (DEFAULT_LINEUPS_BY_POSITION[normalized])
    return DEFAULT_LINEUPS_BY_POSITION[normalized];
  const [, group, rawIndex] = normalized.match(/^(DB|LB|DL|S)(\d+)?$/) || [];
  const index = Number(rawIndex || 1);
  if (group === "DB")
    return DEFAULT_LINEUPS_BY_POSITION[`DB${Math.min(Math.max(index, 1), 3)}`];
  if (group === "LB")
    return DEFAULT_LINEUPS_BY_POSITION[`LB${Math.min(Math.max(index, 1), 3)}`];
  if (group === "DL")
    return DEFAULT_LINEUPS_BY_POSITION[`DL${Math.min(Math.max(index, 1), 5)}`];
  if (group === "S")
    return DEFAULT_LINEUPS_BY_POSITION[`S${Math.min(Math.max(index, 1), 2)}`];
  if (normalized === "FS") return DEFAULT_LINEUPS_BY_POSITION.FS;
  return undefined;
};

/**
 * Resolves the complete starting alignment for every supported position label.
 * Animation payloads are not required to use formation-slot names (for
 * example, they may identify a halfback as RB or a receiver as WR), so keep
 * those aliases from falling back to the line of scrimmage. Numbered reserve
 * labels use the last defined alignment in their position group.
 */
const startingLineupForPlayer = (
  player: Pick<AnimationPlayer, "unit" | "id" | "role" | "position">,
) => {
  const position = String(player.role || player.position || "").toUpperCase();
  if (player.unit === "defense" || unitClassForPlayer(player) === "defense")
    return defensiveLineupForPosition(position);
  if (DEFAULT_LINEUPS_BY_POSITION[position])
    return DEFAULT_LINEUPS_BY_POSITION[position];
  const [, group, rawIndex] = position.match(/^(WR|RB|TE)(\d+)?$/) || [];
  const index = Number(rawIndex || 1);
  if (group === "WR")
    return DEFAULT_LINEUPS_BY_POSITION[`WR${Math.min(Math.max(index, 1), 4)}`];
  if (group === "RB")
    return DEFAULT_LINEUPS_BY_POSITION[`RB${Math.min(Math.max(index, 1), 2)}`];
  if (group === "TE")
    return DEFAULT_LINEUPS_BY_POSITION[`TE${Math.min(Math.max(index, 1), 2)}`];
  return undefined;
};

const FORMATION_SLOT_LINEUP: Record<FormationSlot, FormationSlotSetup> = {
  WR1: DEFAULT_LINEUPS_BY_POSITION.WR1,
  WR2: DEFAULT_LINEUPS_BY_POSITION.WR2,
  WR3: DEFAULT_LINEUPS_BY_POSITION.WR3,
  RB1: DEFAULT_LINEUPS_BY_POSITION.RB1,
  RB2: DEFAULT_LINEUPS_BY_POSITION.RB2,
  QB: DEFAULT_LINEUPS_BY_POSITION.QB,
  LT: DEFAULT_LINEUPS_BY_POSITION.LT,
  LG: DEFAULT_LINEUPS_BY_POSITION.LG,
  C: DEFAULT_LINEUPS_BY_POSITION.C,
  RG: DEFAULT_LINEUPS_BY_POSITION.RG,
  RT: DEFAULT_LINEUPS_BY_POSITION.RT,
  WR4: DEFAULT_LINEUPS_BY_POSITION.WR4,
};
const FORMATION_SLOTS: FormationSlot[] = [
  "WR1",
  "LT",
  "LG",
  "C",
  "RG",
  "RT",
  "WR2",
  "WR3",
  "WR4",
  "QB",
  "RB1",
  "RB2",
];
const REQUIRED_FORMATION_SLOTS = new Set<FormationSlot>([
  "QB",
  "LG",
  "C",
  "RG",
]);
const PASS_ROUTE_SLOTS: FormationSlot[] = ["WR1", "WR2", "WR3", "WR4", "RB1", "RB2", "LT", "RT"];
const RUNNER_SLOTS = new Set<FormationSlot>(["QB", "RB1", "RB2", "WR1", "WR4"]);
type RouteInfo = { routeType?: string; shape?: string };

/** Builds a route in field percentage coordinates from its football landmarks. */
const routePath = (route: string, startX: number, startYard: number, yards: number, direction: number) => {
  const y = (pct: number) => yardToYPct(startYard + direction * yards * pct);
  const startY = yardToYPct(startYard);
  const towardSideline = startX < 50 ? -1 : 1;
  const out = (amount: number) => Math.max(9, Math.min(91, startX + towardSideline * amount));
  const inside = (amount: number) => Math.max(12, Math.min(88, startX - towardSideline * amount));
  const p = (x: number, yy: number) => `${x.toFixed(1)} ${yy.toFixed(1)}`;
  switch (route) {
    case "Flat": return `M ${p(startX, startY)} Q ${p(out(4), y(.45))} ${p(out(10), y(1))} L ${p(out(18), y(1))}`;
    case "Swing": return `M ${p(startX, startY)} Q ${p(out(7), y(-.5))} ${p(out(12), y(-.5))} Q ${p(out(18), y(.25))} ${p(out(22), y(1))}`;
    case "Hitch": case "Curl": return `M ${p(startX, startY)} L ${p(startX, y(1.1))} L ${p(inside(5), y(1))}`;
    case "Comeback": return `M ${p(startX, startY)} L ${p(startX, y(1.1))} L ${p(out(5), y(1))}`;
    case "Out": return `M ${p(startX, startY)} L ${p(startX, y(1))} L ${p(out(15), y(1))}`;
    case "In": case "Dig": return `M ${p(startX, startY)} L ${p(startX, y(1))} L ${p(inside(17), y(1))}`;
    case "Slant": return `M ${p(startX, startY)} L ${p(startX, y(.4))} L ${p(inside(14), y(1))}`;
    case "Drag": case "Cross": return `M ${p(startX, startY)} L ${p(startX, y(.8))} Q ${p(inside(3), y(1))} ${p(inside(8), y(1))} L ${p(inside(22), y(1))}`;
    case "Wheel": return `M ${p(startX, startY)} L ${p(out(9), startY)} Q ${p(out(16), y(.1))} ${p(out(17), y(.25))} L ${p(out(17), y(1))}`;
    case "Corner": return `M ${p(startX, startY)} L ${p(startX, y(.5))} L ${p(out(15), y(1))}`;
    case "Post": return `M ${p(startX, startY)} L ${p(startX, y(.5))} L ${p(inside(15), y(1))}`;
    case "Seam": return `M ${p(startX, startY)} Q ${p(inside(3), y(.5))} ${p(inside(4), y(1))}`;
    case "Fade": return `M ${p(startX, startY)} Q ${p(out(4), y(.25))} ${p(out(5), y(.5))} L ${p(out(5), y(1))}`;
    case "WR Screen": return `M ${p(startX, startY)} L ${p(inside(3), y(-.25))}`;
    default: return `M ${p(startX, startY)} L ${p(startX, y(1))}`;
  }
};
const nameOf = (p?: FormationPlayer) => String(p?.name ?? p?.Name ?? "");
const imgOf = (p?: FormationPlayer) => playerImageUrl(p);

const OFFENSIVE_DEFAULT_LANES: Record<string, string> = Object.fromEntries(
  Object.entries(DEFAULT_LINEUPS_BY_POSITION).map(([position, setup]) => [
    position,
    setup.lane,
  ]),
);
const exampleLaneBasedPlay: AnimationPlan = {
  meta: {
    playId: "EXAMPLE_EMPTY_TEMPLATE",
    playType: "Run",
    homeTeam: "HOME",
    awayTeam: "AWAY",
    direction: "upfield",
    startYard: 55,
    endYard: 55,
    yardsGained: 0,
  },
  scoreboard: {
    scoreText: "HOME 7 | AWAY 3",
    situationText: "Paste a full play JSON and run it.",
  },
  camera: { note: "Manual scroll field" },
  initialFootballCarrierId: "tweety",
  lines: [
    { id: "los", label: "LOS", yard: 55, type: "los" },
    { id: "firstDown", label: "1ST", yard: 61, type: "firstDown" },
  ],
  players: [],
  phases: [],
};
const wait = (ms: number) =>
  new Promise((resolve) => window.setTimeout(resolve, ms));
const resolveMoveX = (move?: PlayerMoveStep) =>
  move?.x !== undefined ? move.x : move?.lane ? LANES[move.lane] : undefined;
// The painted field includes ten-yard end zones beyond both goal lines. Keep
// player offsets in that space instead of pinning every formation player whose
// alignment crosses a goal line directly on top of the goal line.
const yardToYPct = (yard: number) => {
  const fieldYard = Math.max(-10, Math.min(110, yard));
  return 91.8 - (fieldYard / 100) * (91.8 - 8.2);
};
// Players nearer the bottom of the vertical field must paint over players
// farther upfield. Keep that depth ordering inside the field-content range;
// GUI overlays begin at z-index 300 and must always remain above the players.
// A one-point step per vertical percentage still gives every contact pair a
// stable ordering without allowing a player's field position to outrank UI.
const playerDepthZIndex = (yard: number) =>
  100 + Math.round(yardToYPct(yard));
const normalizeYard = (yard: string | number) =>
  Number.isFinite(Number(yard)) ? Number(yard) : 55;
const normalizeDistance = (distance: string | number) =>
  Number.isFinite(Number(distance)) ? Number(distance) : 10;
const clampYard = (yard: number) => Math.max(0, Math.min(100, yard));
const possessionDirection = (possession?: string) =>
  String(possession ?? "Home").toLowerCase() === "away" ? -1 : 1;

/**
 * Converts a team name into a CSS-safe side class. Known home/away names map to
 * stable classes, and arbitrary animation JSON team names are sanitized so they
 * can still be used in token class names.
 */
const sideClassForTeam = (
  team: string,
  homeTeam?: string,
  awayTeam?: string,
) => {
  const normalizedTeam = team.trim().toLowerCase();
  if (homeTeam && normalizedTeam === homeTeam.trim().toLowerCase())
    return "home";
  if (awayTeam && normalizedTeam === awayTeam.trim().toLowerCase())
    return "away";
  if (normalizedTeam === "home" || normalizedTeam === "away")
    return normalizedTeam;
  return normalizedTeam.replace(/[^a-z0-9_-]+/g, "-") || "home";
};
/**
 * Builds a deterministic DOM-safe player id from unit, slot/position, and name.
 * Animation phases reference these ids, so the sanitization rules must stay
 * consistent between setup generation and movement application.
 */
const animationPlayerId = (
  prefix: string,
  slotOrPosition: string,
  playerName: string,
) =>
  `${prefix}-${slotOrPosition}-${playerName}`
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
/**
 * Infers whether a token should use offense or defense styling. Explicit unit
 * data wins, otherwise defensive position markers and generated def-* ids are
 * treated as defense with offense as the default fallback.
 */
const unitClassForPlayer = (
  player: Pick<AnimationPlayer, "unit" | "id" | "role" | "position">,
) => {
  if (player.unit) return player.unit;
  const marker = String(
    player.role || player.position || player.id,
  ).toUpperCase();
  return /^(DB|LB|DL|FS|S\d*)/.test(marker) ||
    String(player.id).startsWith("def-")
    ? "defense"
    : "offense";
};

const PLAYER_ACTIONS = new Set([
  "idle", "juke", "truck", "spin", "stiff-arm", "tackle", "juked",
  "trucked", "stiff-armed", "tackled", "dl-win", "dl-loss", "celebration", "catch", "qb-hit",
]);

/** Keeps older class-based play JSON visually compatible with action states. */
const playerActionForStep = (step: PlayerMoveStep) => {
  const requested = String(step.action || "").trim().toLowerCase();
  if (PLAYER_ACTIONS.has(requested)) return requested;
  const classes = ` ${step.className || ""} `;
  const legacyActions: Array<[RegExp, string]> = [
    [/\scelebrating\s/, "celebration"], [/\sstiff-arming\s/, "stiff-arm"],
    [/\sstiff-armed\s/, "stiff-armed"], [/\slowering-shoulder\s|\strucking\s/, "truck"],
    [/\strucked\s/, "trucked"], [/\sspinning\s/, "spin"],
    [/\sjuking\s/, "juke"], [/\sjuked\s|\smissed\s/, "juked"],
    [/\stackling\s/, "tackle"], [/\stackled\s/, "tackled"],
    [/\sdl-win\s|\spenetrating\s/, "dl-win"],
    [/\sdl-loss\s|\sdl-lost\s/, "dl-loss"],
  ];
  return legacyActions.find(([pattern]) => pattern.test(classes))?.[1] || "idle";
};

/**
 * Visual football field and animation runner. It can render formation-editing
 * slots, build a static setup preview from selected personnel, or execute a
 * PlayAnimationPlan by imperatively moving DOM tokens and the football.
 */
export default function GameField({
  presentationActive = true,
  keepSituationLines = false,
  animateBetweenPlays = false,
  kickingSetup = false,
  kickingDistance,
  formationMode = false,
  formation = {},
  defense = [],
  players = [],
  selectedFormationPlayer = "",
  onFormationSlotClick,
  onPlayerSubstitute,
  onPlayerChangePosition,
  positioningLocked = false,
  substitutionsLocked = false,
  ballOn = 55,
  distance = 10,
  possession = "Home",
  homeLogo,
  neutralChampionship = false,
  homeTeam,
  homeTeamName,
  homeTeamLocation,
  homeTeamPrimaryColor,
  awayTeam,
  onSetupTransitionChange,
  onReadyToSnap,
  animationRequest,
  onAnimationComplete,
  passSetup = false,
  runSetup = false,
  runner,
  routes = {},
  routeDepths = {},
  routeInfo = [],
  routeTypeAirYards = [],
  routesByDepth = {},
  reads = {},
  selectedRoutePlayer = "",
  onRoutePlayerSelect,
  onPassOptionsChange,
  onPassSetupClose,
  onRunnerSelect,
  onRunSetupClose,
  children,
}: {
  presentationActive?: boolean;
  keepSituationLines?: boolean;
  animateBetweenPlays?: boolean;
  kickingSetup?: boolean;
  kickingDistance?: number;
  formationMode?: boolean;
  formation?: Partial<Record<FormationSlot, string>>;
  defense?: DefensiveAssignment[];
  players?: FormationPlayer[];
  selectedFormationPlayer?: string;
  onFormationSlotClick?: (slot: FormationSlot) => void;
  onPlayerSubstitute?: (playerName: string) => void;
  onPlayerChangePosition?: (playerName: string) => void;
  positioningLocked?: boolean;
  substitutionsLocked?: boolean;
  ballOn?: string | number;
  distance?: string | number;
  possession?: string;
  homeLogo?: string;
  neutralChampionship?: boolean;
  homeTeam?: string;
  homeTeamName?: string;
  homeTeamLocation?: string;
  homeTeamPrimaryColor?: string;
  awayTeam?: string;
  onSetupTransitionChange?: (active: boolean) => void;
  onReadyToSnap?: () => Promise<void>;
  animationRequest?: { id: number; plan: unknown } | null;
  onAnimationComplete?: (id: number) => void;
  passSetup?: boolean;
  runSetup?: boolean;
  runner?: string;
  routes?: Record<string, string>;
  routeDepths?: Record<string, string>;
  routeInfo?: unknown[];
  routeTypeAirYards?: RouteDepthRange[];
  routesByDepth?: Record<string, string[]>;
  reads?: Record<string, string>;
  selectedRoutePlayer?: string;
  onRoutePlayerSelect?: (player: string) => void;
  onPassOptionsChange?: (patch: { routes?: Record<string, string>; routeDepths?: Record<string, string>; reads?: Record<string, string> }) => void;
  onPassSetupClose?: () => void;
  onRunnerSelect?: (player: string) => void;
  onRunSetupClose?: () => void;
  children?: ReactNode;
}) {
  const [kickPlayback,setKickPlayback] = useState<{plan:AnimationPlan;phaseIndex:number}|null>(null);
  const fieldViewportRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const footballRef = useRef<HTMLDivElement>(null);
  const footballFlightRef = useRef<Animation | null>(null);
  const captionRef = useRef<HTMLDivElement>(null);
  const situationTextRef = useRef<HTMLDivElement>(null);
  const scoreMainRef = useRef<HTMLDivElement>(null);
  const cameraNoteRef = useRef<HTMLDivElement>(null);
  const jsonInputRef = useRef<HTMLTextAreaElement>(null);
  const errorBoxRef = useRef<HTMLDivElement>(null);
  const currentPlanRef = useRef<AnimationPlan | null>(null);
  const playersRef = useRef<Record<string, RuntimePlayer>>({});
  const labelsRef = useRef<Record<string, HTMLDivElement>>({});
  const footballCarrierIdRef = useRef<string | null>(null);
  const isRunningRef = useRef(false);
  const presentationActiveRef = useRef(presentationActive);
  presentationActiveRef.current = presentationActive;
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  const lastAnimationRequestRef = useRef<number | null>(null);
  const isSetupTransitionRef = useRef(false);
  const footballFollowRafRef = useRef<number | null>(null);
  const activePhaseDurationMsRef = useRef(DEFAULT_PHASE_DURATION_MS);
  const playbackDurationScaleRef = useRef(1);
  const passFieldMetricsRef = useRef({ width: 1000, playerWidth: 64 });
  const passSetupRef = useRef(passSetup);
  const runSetupRef = useRef(runSetup);
  const formationRef = useRef(formation);
  const onRoutePlayerSelectRef = useRef(onRoutePlayerSelect);
  const onRunnerSelectRef = useRef(onRunnerSelect);
  const teamEndStyle = !neutralChampionship && homeTeamPrimaryColor
    ? { background: homeTeamPrimaryColor }
    : undefined;
  const teamEndTopText = neutralChampionship ? "AFL" : homeTeamName || homeTeam || "HOME";
  const teamEndBottomText = neutralChampionship ? "AFL" : homeTeamLocation || homeTeam || "HOME";
  const midfieldLogo = neutralChampionship
    ? "https://raw.githubusercontent.com/andrew-jacobson06/public-audio/main/afllogo.png"
    : homeLogo;

  const [selectedPlayerMenu, setSelectedPlayerMenu] = useState<{
    player: AnimationPlayer;
    leftPct: number;
    topPct: number;
  } | null>(null);
  const [revealedFormationSlot, setRevealedFormationSlot] =
    useState<FormationSlot | null>(null);
  const findFormationPlayer = useCallback(
    (playerName?: string) =>
      players.find((player) => nameOf(player) === playerName),
    [players],
  );

  const formationLosYard = normalizeYard(ballOn);
  const offenseDirection = possessionDirection(possession);
  const formationDistance = Math.max(0, normalizeDistance(distance));
  const formationFirstDownYard = clampYard(
    formationLosYard + offenseDirection * formationDistance,
  );
  const eligibleRoutePlayers = PASS_ROUTE_SLOTS.flatMap((slot) =>
    formation[slot] ? [{ slot, player: formation[slot] as string }] : [],
  );
  const routedPlayers = eligibleRoutePlayers
    .map(({ player }) => player)
    .filter((player) => Boolean(routes[player]));
  const orderedReads = [...routedPlayers].sort(
    (a, b) => Number(reads[a] || 999) - Number(reads[b] || 999),
  );
  const routeShapeNames = new Map(
    routeInfo.flatMap((value) => {
      const info = value as RouteInfo;
      return info.routeType && info.shape ? [[info.routeType, info.shape] as const] : [];
    }),
  );
  const presnapRoutes = eligibleRoutePlayers.flatMap(({ slot, player }) => {
    const route = routes[player];
    if (!route) return [];
    const lineup = FORMATION_SLOT_LINEUP[slot];
    const startX = LANES[lineup.lane] ?? 50;
    const range = routeTypeAirYards.find((range) => range.routeType === routeDepths[player]);
    if (!range || !routesByDepth[range.routeType]?.includes(route)) return [];
    const depth = routePreviewDepth(range, offenseDirection === 1 ? 100 - formationLosYard : formationLosYard);
    return [{ player, route, shape: routeShapeNames.get(route) || route, startX, startYard: formationLosYard + offenseDirection * lineup.yardOffsetFromLos, depth }];
  });
  const updateReadOrder = (order: string[]) =>
    onPassOptionsChange?.({
      reads: Object.fromEntries(order.map((player, index) => [player, String(index + 1)])),
    });

  // Player tokens are created imperatively and keep the click handler from the
  // scene build. Update its inputs before the browser can accept another click
  // so opening pass setup never leaves the QB handler on the previous mode.
  useLayoutEffect(() => {
    passSetupRef.current = passSetup;
    runSetupRef.current = runSetup;
    formationRef.current = formation;
    onRoutePlayerSelectRef.current = onRoutePlayerSelect;
    onRunnerSelectRef.current = onRunnerSelect;
  }, [formation, onRoutePlayerSelect, onRunnerSelect, passSetup, runSetup]);

  useEffect(() => {
    const eligiblePlayers = new Set(eligibleRoutePlayers.map(({ player }) => player));
    Object.values(playersRef.current).forEach((player) => {
      const isQuarterback = player.name === formation.QB;
      const isEligible = eligiblePlayers.has(player.name) || isQuarterback;
      if (!passSetup && unitClassForPlayer(player) === "defense") {
        // Animation phases can leave an inline opacity behind. Pass setup also
        // hides the defense, so clear any imperative visibility state when the
        // user exits and let the normal defensive token styling take over.
        player.el.style.removeProperty("opacity");
      }
      player.el.classList.toggle("pass-route-eligible", passSetup && isEligible);
      const runnerSlot = Object.entries(formation).find(([, name]) => name === player.name)?.[0] as FormationSlot | undefined;
      const isRunnerEligible = Boolean(runnerSlot && RUNNER_SLOTS.has(runnerSlot));
      player.el.classList.toggle("run-player-eligible", runSetup && isRunnerEligible);
      player.el.classList.toggle("run-player-selected", runSetup && runner === player.name);
      player.el.classList.toggle(
        "pass-route-selected",
        passSetup && selectedRoutePlayer === player.name,
      );
      player.el.classList.toggle(
        "pass-route-assigned",
        passSetup && Boolean(routes[player.name]),
      );
      if (passSetup && isEligible) {
        player.el.setAttribute(
          "aria-label",
          isQuarterback
            ? `Set read order for ${player.name}`
            : `Set route for ${player.name}`,
        );
      } else {
        player.el.setAttribute("aria-label", `Open ${player.name} player actions`);
      }
    });
  }, [eligibleRoutePlayers, formation, formation.QB, passSetup, routes, runSetup, runner, selectedRoutePlayer]);

  useEffect(() => {
    if (!passSetup) return;
    const viewport = fieldViewportRef.current;
    const field = fieldRef.current;
    if (!viewport || !field) return;
    const boundaryYard = formationLosYard - offenseDirection * 6;
    const boundaryPx = field.offsetHeight * (yardToYPct(boundaryYard) / 100);
    viewport.scrollTo({
      top: offenseDirection === 1 ? boundaryPx - viewport.clientHeight : boundaryPx,
      behavior: "smooth",
    });
  }, [formationLosYard, offenseDirection, passSetup]);

  const buildFormationSetupPlan = useCallback((): AnimationPlan => {
    const losYard = formationLosYard;
    const offensePlayers = FORMATION_SLOTS.flatMap((slot) => {
      const playerName = formation[slot];
      if (!playerName) return [];
      const player = findFormationPlayer(playerName);
      return [
        {
          id: animationPlayerId("off", slot, playerName),
          name: playerName,
          team: sideClassForTeam(
            String(player?.team ?? player?.Team ?? "home"),
            homeTeam,
            awayTeam,
          ),
          position: slot,
          role: slot,
          ...(kickingSetup ? {
            x: KICKING_LINE_SLOTS.includes(slot) ? 32+KICKING_LINE_SLOTS.indexOf(slot)*6 : 50,
            yard: losYard+offenseDirection*(slot === "QB" ? -7 : slot === "RB1" ? -10 : -.5),
          } : {}),
          unit: "offense" as const,
          headUrl: imgOf(player),
          jerseyUrl: playerJerseyUrl(player),
        },
      ];
    });
    const defensePlayers = defense.map((assignment) => {
      const player = findFormationPlayer(assignment.player);
      return {
        id: animationPlayerId("def", assignment.position, assignment.player),
        name: assignment.player,
        team: sideClassForTeam(
          String(player?.team ?? player?.Team ?? "away"),
          homeTeam,
          awayTeam,
        ),
        position: assignment.position,
        role: assignment.position,
        ...(kickingSetup ? {
          x: assignment.position.startsWith("DL") ? 35+(Number(assignment.position.slice(2))-1)*6 : assignment.position === "LB1" ? 47 : 53,
          yard: losYard+offenseDirection*(assignment.position.startsWith("DL") ? 1 : 5),
        } : {}),
        unit: "defense" as const,
        alignmentSlot: assignment.align as FormationSlot | undefined,
        headUrl: imgOf(player),
        jerseyUrl: playerJerseyUrl(player),
      };
    });

    return {
      meta: {
        playId: "FORMATION_SETUP",
        playType: "Setup",
        direction: offenseDirection === 1 ? "upfield" : "downfield",
        startYard: losYard,
        endYard: losYard,
        yardsGained: 0,
      },
      scoreboard: {
        scoreText: scoreMainRef.current?.textContent || "Formation set",
        situationText:
          "Formation saved. Players are ready for the upcoming play.",
      },
      camera: { note: "Upcoming play setup" },
      initialFootballCarrierId:
        offensePlayers.find((player) => player.position === "C")?.id ||
        offensePlayers.find((player) => player.position === "QB")?.id ||
        offensePlayers[0]?.id,
      lines: [
        { id: "los", label: "LOS", yard: losYard, type: "los" },
        {
          id: "firstDown",
          label: "1ST",
          yard: formationFirstDownYard,
          type: "firstDown",
        },
      ],
      players: [...offensePlayers, ...defensePlayers],
      phases: [],
    };
  }, [
    awayTeam,
    defense,
    findFormationPlayer,
    kickingSetup,
    formation,
    formationFirstDownYard,
    formationLosYard,
    homeTeam,
    offenseDirection,
  ]);

  const showError = useCallback((message: string) => {
    if (errorBoxRef.current) {
      errorBoxRef.current.style.display = "block";
      errorBoxRef.current.textContent = message;
    }
  }, []);
  const clearError = useCallback(() => {
    if (errorBoxRef.current) {
      errorBoxRef.current.style.display = "none";
      errorBoxRef.current.textContent = "";
    }
  }, []);
  const getDefaultLaneForPlayer = useCallback(
    (player: AnimationPlayer, allPlayers: AnimationPlayer[]) => {
      if (player.lane && LANES[player.lane] !== undefined) return player.lane;
      if (
        player.alignmentSlot &&
        FORMATION_SLOT_LINEUP[player.alignmentSlot]?.lane
      )
        return FORMATION_SLOT_LINEUP[player.alignmentSlot].lane;
      if (player.role && OFFENSIVE_DEFAULT_LANES[player.role])
        return OFFENSIVE_DEFAULT_LANES[player.role];
      if (player.position && LANES[player.position] !== undefined)
        return player.position;
      if (player.position === "QB") return "C";
      if (player.position === "RB" || player.position === "WR") {
        const teammates = allPlayers
          .filter(
            (candidate) =>
              candidate.team === player.team &&
              candidate.position === player.position,
          )
          .sort(
            (a, b) =>
              String(a.role || "").localeCompare(String(b.role || "")) ||
              String(a.id).localeCompare(String(b.id)),
          );
        const index = teammates.findIndex(
          (candidate) => candidate.id === player.id,
        );
        if (player.position === "RB")
          return index === 0 ? "LG" : index === 1 ? "RG" : "C";
        return index === 0
          ? "WR1"
          : index === 1
            ? "WR2"
            : index === 2
              ? "SLT1"
              : "SLT2";
      }
      if (player.position === "TE")
        return player.role && OFFENSIVE_DEFAULT_LANES[player.role]
          ? OFFENSIVE_DEFAULT_LANES[player.role]
          : "RT";
      return player.lane || "C";
    },
    [],
  );
  const kickPreview = useMemo(() => {
    if (!kickingSetup) return null;
    const plan=buildFormationSetupPlan();
    const kickoffDistance=(offenseDirection===1?100-formationLosYard:formationLosYard)+17;
    plan.meta={...plan.meta,kicking:{version:1,distance:kickingDistance??kickoffDistance,side:"left",outcome:"good",good:false,roll:0,makeChance:0,
      centerId:plan.players.find(p=>p.role==="C")?.id,holderId:plan.players.find(p=>p.role==="QB")?.id,kickerId:plan.players.find(p=>p.role==="RB1")?.id??""}};
    return plan;
  },[kickingSetup,kickingDistance,buildFormationSetupPlan,formationLosYard,offenseDirection]);
  useEffect(()=>{
    if (!kickingSetup && !animationRequest && !isRunningRef.current) setKickPlayback(null);
  },[kickingSetup,animationRequest]);
  const kickingView=kickPlayback?.plan??kickPreview;
  const normalizePlayerLane = useCallback(
    (
      player: AnimationPlayer,
      allPlayers: AnimationPlayer[] = [],
    ): AnimationPlayer & { x: number; yard: number } => {
      const yard = player.yard ?? 50;
      if (player.x !== undefined) return { ...player, x: player.x, yard };
      const lane = player.lane || getDefaultLaneForPlayer(player, allPlayers);
      return { ...player, lane, x: LANES[lane] ?? 50, yard };
    },
    [getDefaultLaneForPlayer],
  );

  const stopFootballFollow = useCallback(() => {
    if (footballFollowRafRef.current)
      cancelAnimationFrame(footballFollowRafRef.current);
    footballFollowRafRef.current = null;
  }, []);
  const syncFootballToCarrierDom = useCallback(() => {
    const carrierId = footballCarrierIdRef.current;
    const field = fieldRef.current;
    const footballEl = footballRef.current;
    if (!carrierId || !field || !footballEl || !field.offsetWidth) return;
    const player = playersRef.current[carrierId];
    if (!player?.el) return;
    const fieldRect = field.getBoundingClientRect();
    const playerRect = player.el.getBoundingClientRect();
    footballEl.dataset.motion = "idle";
    footballEl.style.setProperty("--football-heading","-20deg");
    footballEl.style.opacity = "1";
    footballEl.style.transition = "opacity 120ms ease, transform 300ms ease";
    footballEl.style.left = `${((playerRect.left - fieldRect.left + playerRect.width / 2 + 13) / fieldRect.width) * 100}%`;
    footballEl.style.top = `${((playerRect.top - fieldRect.top + playerRect.height / 2 - 3) / fieldRect.height) * 100}%`;
  }, []);
  const scrollViewportToFootball = useCallback(() => {
    const fieldViewport = fieldViewportRef.current;
    const field = fieldRef.current;
    const footballEl = footballRef.current;
    if (!fieldViewport || !field || !footballEl || !fieldViewport.clientHeight) return;
    // offsetTop follows the interpolated flight position, rather than the
    // inline destination, so deep passes remain visible without a camera jump.
    const footballTop = footballEl.offsetTop;
    fieldViewport.scrollTop = Math.max(
      0,
      Math.min(
        field.scrollHeight - fieldViewport.clientHeight,
        footballTop -
          fieldViewport.clientHeight / 2,
      ),
    );
  }, []);
  const startFootballCarrierFollow = useCallback(() => {
    stopFootballFollow();
    if (!footballCarrierIdRef.current || !presentationActiveRef.current) return;
    const tick = () => {
      syncFootballToCarrierDom();
      scrollViewportToFootball();
      footballFollowRafRef.current = footballCarrierIdRef.current
        ? requestAnimationFrame(tick)
        : null;
    };
    footballFollowRafRef.current = requestAnimationFrame(tick);
  }, [scrollViewportToFootball, stopFootballFollow, syncFootballToCarrierDom]);
  const startFootballFlightFollow = useCallback(() => {
    stopFootballFollow();
    if (!presentationActiveRef.current) return;
    const tick = () => {
      scrollViewportToFootball();
      footballFollowRafRef.current = requestAnimationFrame(tick);
    };
    footballFollowRafRef.current = requestAnimationFrame(tick);
  }, [scrollViewportToFootball, stopFootballFollow]);
  const setFootballTransition = (durationMs: number) => {
    if (footballRef.current)
      footballRef.current.style.transition = `left ${durationMs}ms linear, top ${durationMs}ms linear, opacity 200ms ease, transform 300ms ease`;
  };

  const centerIdForPlan = useCallback((plan?: AnimationPlan | null) => {
    if (!plan) return null;
    return (
      plan.players.find(
        (player) =>
          unitClassForPlayer(player) === "offense" &&
          (player.position === "C" || player.role === "C"),
      )?.id || null
    );
  }, []);

  const resetFootballToCenter = useCallback(
    (plan?: AnimationPlan | null) => {
      const centerId = centerIdForPlan(plan);
      const footballEl = footballRef.current;

      stopFootballFollow();
      footballCarrierIdRef.current = centerId;

      if (!footballEl) return;

      footballFlightRef.current?.cancel();
      footballFlightRef.current = null;
      setFootballTransition(0);

      if (!centerId || !playersRef.current[centerId]) {
        footballEl.style.opacity = "0";
        return;
      }

      syncFootballToCarrierDom();
      scrollViewportToFootball();
      startFootballCarrierFollow();
    },
    [
      centerIdForPlan,
      scrollViewportToFootball,
      startFootballCarrierFollow,
      stopFootballFollow,
      syncFootballToCarrierDom,
    ],
  );
  const updateLinePositions = useCallback(() => {
    const field = fieldRef.current;
    if (!field) return;
    const knownIds = ["los", "firstDown", "end"];
    knownIds.forEach(id => {
      const line = field.querySelector<HTMLElement>(`#${id}Line`);
      const label = field.querySelector<HTMLElement>(`#${id}Label`);
      if (line) line.style.opacity = "0";
      if (label) label.style.opacity = "0";
    });
    const saved = currentPlanRef.current?.lines ?? [];
    const lines = keepSituationLines ? [
      ...saved.filter(line => line.id !== "los" && line.id !== "firstDown"),
      { id: "los", label: "LOS", yard: formationLosYard },
      { id: "firstDown", label: "1ST", yard: formationFirstDownYard },
    ] : saved;
    lines.forEach(line => {
      if (!knownIds.includes(line.id)) return;
      // A hidden live field and a replay can coexist; update only this field.
      const lineEl = field.querySelector<HTMLElement>(`#${line.id}Line`);
      const labelEl = field.querySelector<HTMLElement>(`#${line.id}Label`);
      if (!lineEl || !labelEl) return;
      const y = yardToYPct(line.yard);
      lineEl.style.top = `${y}%`;
      labelEl.style.top = `${y}%`;
      labelEl.textContent = line.label;
      lineEl.style.opacity = "1";
      labelEl.style.opacity = "1";
    });
  }, [keepSituationLines, formationLosYard, formationFirstDownYard]);
  const updateScreenPositionsWithoutFootball = useCallback(() => {
    Object.values(playersRef.current).forEach((player) => {
      player.el.style.top = `${yardToYPct(player.yard)}%`;
      player.el.style.zIndex = String(player.zIndex ?? playerDepthZIndex(player.yard));
    });
    Object.values(labelsRef.current).forEach((labelEl) => {
      const yard = Number(labelEl.dataset.yard);
      if (!Number.isNaN(yard)) labelEl.style.top = `${yardToYPct(yard)}%`;
    });
    updateLinePositions();
    document
      .querySelectorAll<HTMLElement>(".hash, .yard-number")
      .forEach((el) => {
        const yard = Number(el.dataset.yard);
        el.style.top = `${yardToYPct(yard)}%`;
        el.style.opacity = "1";
      });
  }, [updateLinePositions]);
  const applyPlayerMove = useCallback(
    async (move: PlayerMove) => {
      const player = playersRef.current[move.playerId];
      if (!player) {
        console.warn(`Unknown playerId in phase: ${move.playerId}`);
        return;
      }
      const applyStep = async (step: PlayerMoveStep, durationMs: number) => {
        if (!mountedRef.current) return;
        player.el.style.transition = `left ${durationMs}ms ${step.easing ?? "linear"}, top ${durationMs}ms ${step.easing ?? "linear"}, transform 280ms ease, filter 280ms ease, opacity 280ms ease`;
        if (step.className !== undefined) player.className = step.className;
        const action = playerActionForStep(step);
        const sprite = player.el.querySelector<HTMLElement>(".player-sprite");
        if (sprite) {
          // Only restart repeated one-shot actions. Ordinary route/pocket
          // steps must not force a layout for every player on every update.
          if (action !== "idle" && player.el.dataset.action === action) {
            delete player.el.dataset.action;
            void sprite.offsetWidth;
          }
          player.el.dataset.action = action;
          if (step.facing === "left" || step.facing === "right")
            player.el.dataset.facing = step.facing;
        }
        const resolvedX = resolveMoveX(step);
        if (resolvedX !== undefined) player.x = currentPlanRef.current?.meta?.playType?.toLowerCase() === "pass"
          ? clampPassPlayerX(resolvedX, passFieldMetricsRef.current.width, passFieldMetricsRef.current.playerWidth)
          : resolvedX;
        if (step.lane !== undefined) player.lane = step.lane;
        if (step.yard !== undefined) player.yard = step.yard;
        player.el.style.left = `${player.x}%`;
        player.el.style.top = `${yardToYPct(player.yard)}%`;
        player.zIndex = step.zIndex;
        player.el.style.zIndex = String(player.zIndex ?? playerDepthZIndex(player.yard));
        player.el.className = `token ${player.team.toLowerCase()} ${unitClassForPlayer(player)} ${player.isRunner ? "runner" : ""} ${player.className || ""}`;
        // Each move updates its own position. Updating the entire field here
        // repeatedly interrupts other players' transitions in the same phase.
        // Scale sprite keyframes along with movement, without slowing the
        // already-scaled CSS position transitions a second time.
        if (action !== "idle") {
          player.el.getAnimations({ subtree: true }).forEach((animation) => {
            if (animation instanceof CSSAnimation)
              animation.playbackRate = 1 / playbackDurationScaleRef.current;
          });
        }
        await wait(durationMs);
        if (action !== "idle" && action !== "celebration" && action !== "tackled" && player.el.dataset.action === action)
          player.el.dataset.action = "idle";
      };
      if (Array.isArray(move.path) && move.path.length > 0) {
        const phaseDuration = activePhaseDurationMsRef.current;
        const pathLength = move.path.length;
        const totalStepDuration = move.path.reduce(
          (sum, step) => sum + (step.durationMs || phaseDuration / pathLength),
          0,
        );
        const scale =
          totalStepDuration > 0 ? phaseDuration / totalStepDuration : 1;
        for (const step of move.path)
          await applyStep(
            step,
            Math.round((step.durationMs || phaseDuration / pathLength) * scale),
          );
      } else
        await applyStep(
          move,
          move.durationMs || activePhaseDurationMsRef.current,
        );
      // Keep pass transitions active between adjacent route samples so they
      // flow into the next segment without snapping at phase boundaries.
      if (currentPlanRef.current?.meta?.playType?.toLowerCase() !== "pass")
        player.el.style.transition = "";
    },
    [],
  );
  const applyFootballPhase = useCallback(
    (football?: FootballPhase, phaseId = "") => {
      const footballEl = footballRef.current;
      if (!footballEl) return;
      if (!football) {
        if (footballCarrierIdRef.current) startFootballCarrierFollow();
        return;
      }
      footballFlightRef.current?.cancel();
      footballFlightRef.current = null;
      if (football.mode === "hidden") {
        footballEl.dataset.motion = "idle";
        stopFootballFollow();
        footballCarrierIdRef.current = null;
        footballEl.style.opacity = "0";
        return;
      }
      if (football.mode === "carrier") {
        footballCarrierIdRef.current = football.carrierId || null;
        if (football.carrierId && !playersRef.current[football.carrierId])
          console.warn(`Unknown football carrierId: ${football.carrierId}`);
        syncFootballToCarrierDom();
        startFootballCarrierFollow();
        return;
      }
      if (football.mode === "free") {
        const motion=footballMotionForPhase(currentPlanRef.current?.meta?.playType??"",phaseId,football.arcHeight);
        footballEl.dataset.motion = motion;
        stopFootballFollow();
        footballCarrierIdRef.current = null;
        setFootballTransition(football.durationMs ?? 250);
        footballEl.style.opacity = "1";
        const x = resolveMoveX(football) ?? football.x ?? 50;
        // Catch destinations follow the receiver's viewport-safe position;
        // explicit sideline throwaways and their bounces remain out of bounds.
        const passDestination = currentPlanRef.current?.meta?.playType?.toLowerCase() === "pass" && x >= 14 && x <= 86;
        const targetX=passDestination ? clampPassPlayerX(x,passFieldMetricsRef.current.width,passFieldMetricsRef.current.playerWidth) : x;
        const fieldBox=fieldRef.current?.getBoundingClientRect(), ballBox=footballEl.getBoundingClientRect();
        if (fieldBox && motion !== "idle") {
          const dx=fieldBox.left+fieldBox.width*targetX/100-(ballBox.left+ballBox.width/2);
          const dy=fieldBox.top+fieldBox.height*yardToYPct(football.yard??50)/100-(ballBox.top+ballBox.height/2);
          if (Math.abs(dx)+Math.abs(dy)>1) footballEl.style.setProperty("--football-heading",`${Math.atan2(dy,dx)*180/Math.PI}deg`);
        }
        footballEl.style.left = `${targetX}%`;
        footballEl.style.top = `${yardToYPct(football.yard ?? 50)}%`;
        if (football.arcHeight) {
          footballFlightRef.current = footballEl.animate([
            { transform: "translate(-50%, -50%)" },
            { transform: `translate(-50%, calc(-50% - ${football.arcHeight}px))` },
            { transform: "translate(-50%, -50%)" },
          ], { duration: football.durationMs ?? 250, easing: "ease-in-out" });
          startFootballFlightFollow();
        }
      }
    },
    [startFootballCarrierFollow, startFootballFlightFollow, stopFootballFollow, syncFootballToCarrierDom],
  );
  const resetAnimationScene = useCallback(
    (plan: AnimationPlan) => {
      const field = fieldRef.current;
      if (!field) return;
      currentPlanRef.current = plan;
      field
        .querySelectorAll(".token, .battle-label, .hash, .yard-number")
        .forEach((el) => el.remove());
      stopFootballFollow();
      playersRef.current = {};
      labelsRef.current = {};
      setSelectedPlayerMenu(null);
      footballCarrierIdRef.current = null;
      if (scoreMainRef.current)
        scoreMainRef.current.textContent =
          plan.scoreboard?.scoreText || "HOME 7 | AWAY 3";
      if (situationTextRef.current)
        situationTextRef.current.textContent =
          plan.scoreboard?.situationText || "";
      if (captionRef.current)
        captionRef.current.textContent = "Animation ready.";
      if (cameraNoteRef.current)
        cameraNoteRef.current.textContent =
          plan.camera?.note || "Manual scroll field";
      if (!Array.isArray(plan.players))
        throw new Error("Invalid animation plan: players must be an array.");
      for (let yard = 1; yard < 100; yard++)
        [42, 58].forEach((x) => {
          const hash = document.createElement("div");
          hash.className = "hash";
          hash.dataset.yard = String(yard);
          hash.style.left = `${x}%`;
          hash.style.top = `${yardToYPct(yard)}%`;
          field.appendChild(hash);
        });
      for (let yard = 10; yard <= 90; yard += 5) {
        const el = document.createElement("div");
        el.className = "yard-number";
        el.dataset.yard = String(yard);
        el.textContent = yard >= 50 ? `AWAY ${100 - yard}` : `HOME ${yard}`;
        el.style.top = `${yardToYPct(yard)}%`;
        field.appendChild(el);
      }
      const homeTeam = plan.meta?.homeTeam;
      const homePlayers = plan.players.filter((player) =>
        homeTeam
          ? player.team === homeTeam
          : player.team !== plan.meta?.awayTeam,
      );
      if (
        !homePlayers.some(
          (player) =>
            player.position === "C" ||
            player.role === "C" ||
            (player.lane === "C" && player.position !== "QB"),
        )
      )
        console.warn(
          "No home Center found. Add a home player with position: 'C'.",
        );
      const losYard =
        plan.lines.find((line) => line.id === "los")?.yard ??
        plan.meta?.startYard ??
        50;
      const normalizedPlayers = plan.players.map((player) => {
        const lineup = startingLineupForPlayer(player);
        return normalizePlayerLane(
          {
            ...player,
            yard:
              player.yard ??
              (lineup
                ? losYard + offenseDirection * lineup.yardOffsetFromLos
                : losYard),
          },
          plan.players,
        );
      });
      const byId = Object.fromEntries(
        normalizedPlayers.map((player) => [player.id, player]),
      );
      const runnerIds = new Set(
        plan.phases.flatMap((phase) =>
          (phase.players || []).flatMap((move) => {
            const steps = [move, ...(move.path || [])];
            return steps.some((step) =>
              /(?:^|\s)(?:active-runner|handoff-target|ball-carrier)(?:\s|$)/.test(
                step.className || "",
              ),
            )
              ? [move.playerId]
              : [];
          }),
        ),
      );
      plan.players = normalizedPlayers.map((player) => {
        if (player.assignment?.type !== "manCoverage") return player;
        const target = player.assignment.targetId
          ? byId[player.assignment.targetId]
          : undefined;
        if (!target) {
          if (player.assignment.targetId)
            console.warn(
              `Coverage target not found: ${player.assignment.targetId}`,
            );
          return player;
        }
        const index = LANE_ORDER.indexOf(target.lane || "");
        const lane =
          player.assignment.shade === "inside" && index !== -1
            ? LANE_ORDER[index < 4 ? index + 1 : index > 4 ? index - 1 : index]
            : player.assignment.shade === "outside" && index !== -1
              ? LANE_ORDER[
                  index < 4
                    ? Math.max(0, index - 1)
                    : index > 4
                      ? Math.min(LANE_ORDER.length - 1, index + 1)
                      : index
                ]
              : target.lane;
        return {
          ...player,
          lane,
          x: lane ? (LANES[lane] ?? target.x) : target.x,
          yard:
            losYard +
            offenseDirection * (player.assignment.cushionYards ?? 1.9),
        };
      });
      plan.players.forEach((rawPlayer) => {
        const player = normalizePlayerLane(rawPlayer, plan.players);
        const el = document.createElement("div");
        const isRunner = runnerIds.has(player.id);
        el.className = `token ${player.team.toLowerCase()} ${unitClassForPlayer(player)} ${isRunner ? "runner" : ""} reset`;
        el.id = `player-${player.id}`;
        el.style.left = `${player.x}%`;
        el.style.top = `${yardToYPct(player.yard)}%`;
        el.style.zIndex = String(playerDepthZIndex(player.yard));
        const portrait = document.createElement("span");
        portrait.className = "player-sprite";
        if (player.jerseyUrl) {
          const jersey = document.createElement("img");
          jersey.className = "player-jersey";
          jersey.src = player.jerseyUrl;
          jersey.alt = "";
          jersey.draggable = false;
          portrait.appendChild(jersey);
        }
        const img = document.createElement("img");
        img.className = "player-character";
        img.src = player.headUrl || "";
        img.alt = player.name;
        img.draggable = false;
        portrait.appendChild(img);
        const impactFlash = document.createElement("span");
        impactFlash.className = "impact-flash";
        impactFlash.setAttribute("aria-hidden", "true");
        portrait.appendChild(impactFlash);
        for (const effectClass of ["motion-swipe", "action-burst"]) {
          const effect = document.createElement("span");
          effect.className = effectClass;
          effect.setAttribute("aria-hidden", "true");
          portrait.appendChild(effect);
        }
        for (const indicatorClass of ["player-shadow", "player-marker", "player-aura"]) {
          const indicator = document.createElement("span");
          indicator.className = indicatorClass;
          indicator.setAttribute("aria-hidden", "true");
          el.appendChild(indicator);
        }
        el.appendChild(portrait);
        el.dataset.action = playerActionForStep(player);
        // The field runs vertically, so team/possession must not imply a
        // horizontal facing. Unspecified sprites keep their source artwork's
        // orientation; JSON may opt into a mirror for a lateral interaction.
        el.dataset.facing = player.facing === "left" ? "left" : "right";
        portrait.addEventListener("animationend", (event) => {
          if (
            event.target !== portrait ||
            el.dataset.action === "celebration" ||
            el.dataset.action === "tackled"
          ) return;
          el.dataset.action = "idle";
        });
        el.tabIndex = 0;
        el.setAttribute("role", "button");
        el.setAttribute("aria-label", `Open ${player.name} player actions`);
        const openPlayerMenu = (event: MouseEvent | KeyboardEvent) => {
          event.stopPropagation();
          if (passSetupRef.current) {
            const currentFormation = formationRef.current;
            const eligibleNames = PASS_ROUTE_SLOTS.map(
              (slot) => currentFormation[slot],
            );
            const quarterback = currentFormation.QB;
            // The currently rendered scene can briefly contain the previous
            // formation's player metadata while the setup transition moves
            // everyone into place. Treat the QB slot/role as authoritative so
            // that its token still opens the read-order editor during that
            // transition, and select the QB from the saved formation.
            if (
              player.name === quarterback ||
              player.position === "QB" ||
              player.role === "QB"
            ) {
              if (quarterback)
                onRoutePlayerSelectRef.current?.(quarterback);
            } else if (eligibleNames.includes(player.name)) {
              onRoutePlayerSelectRef.current?.(player.name);
            }
            return;
          }
          if (runSetupRef.current) {
            const runnerEntry = Object.entries(formationRef.current).find(
              ([slot, name]) => name === player.name && RUNNER_SLOTS.has(slot as FormationSlot),
            );
            if (runnerEntry) onRunnerSelectRef.current?.(player.name);
            return;
          }
          const target = event.currentTarget as HTMLDivElement;
          const leftPct = parseFloat(target.style.left) || player.x;
          const topPct =
            parseFloat(target.style.top) || yardToYPct(player.yard);
          setSelectedPlayerMenu({ player, leftPct, topPct });
        };
        el.addEventListener("click", openPlayerMenu);
        el.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") openPlayerMenu(event);
        });
        field.appendChild(el);
        playersRef.current[player.id] = {
          ...player,
          className: "reset",
          isRunner,
          el,
        };
      });
      if (plan.meta?.playType?.toLowerCase() === "pass") {
        const activePlayers = Object.values(playersRef.current);
        const width = field.clientWidth;
        const playerWidth = Math.max(0, ...activePlayers.map(player => player.el.offsetWidth));
        passFieldMetricsRef.current = { width, playerWidth };
        activePlayers.forEach(player => {
          player.x = clampPassPlayerX(player.x, width, playerWidth);
          player.el.style.transition = "none";
          player.el.style.left = `${player.x}%`;
        });
        // Establish safe starting positions before any movement transition.
        void field.offsetWidth;
        activePlayers.forEach(player => { player.el.style.transition = ""; });
      }
      footballCarrierIdRef.current =
        centerIdForPlan(plan) ||
        plan.initialFootballCarrierId ||
        plan.players.find((player) => player.position === "QB")?.id ||
        plan.players[0]?.id ||
        null;
      setFootballTransition(0);
      updateScreenPositionsWithoutFootball();
      if (footballCarrierIdRef.current) {
        syncFootballToCarrierDom();
        scrollViewportToFootball();
        startFootballCarrierFollow();
      } else if (footballRef.current) footballRef.current.style.opacity = "0";
      const startYard = plan.meta?.startYard ?? losYard;
      if (fieldViewportRef.current)
        fieldViewportRef.current.scrollTop = Math.max(
          0,
          field.offsetHeight * (yardToYPct(startYard) / 100) -
            fieldViewportRef.current.clientHeight / 2,
        );
      field.classList.remove(
        "first-down-flash",
        "touchdown-flash",
        "turnover-flash",
      );
    },
    [
      centerIdForPlan,
      normalizePlayerLane,
      offenseDirection,
      scrollViewportToFootball,
      startFootballCarrierFollow,
      stopFootballFollow,
      syncFootballToCarrierDom,
      updateScreenPositionsWithoutFootball,
    ],
  );
  const validatePlan = (plan: unknown): AnimationPlan => {
    if (!plan || typeof plan !== "object")
      throw new Error("JSON must be an object.");
    const candidate = plan as Partial<AnimationPlan>;
    if (!Array.isArray(candidate.players))
      throw new Error("Plan must include players array.");
    if (!Array.isArray(candidate.phases))
      throw new Error("Plan must include phases array.");
    return {
      ...candidate,
      lines: Array.isArray(candidate.lines) ? candidate.lines : [],
      camera: candidate.camera || { note: "Manual scroll field" },
      scoreboard: candidate.scoreboard || {
        scoreText: "HOME 7 | AWAY 3",
        situationText: "",
      },
    } as AnimationPlan;
  };
  const runAnimationPlan = useCallback(
    async (plan: AnimationPlan) => {
      if (isRunningRef.current) return;
      isRunningRef.current = true;
      fieldRef.current?.classList.add("play-animating");
      clearError();
      try {
        if (plan.meta?.kicking) {
          resetAnimationScene(plan);
          setKickPlayback({plan,phaseIndex:-1});
          await onReadyToSnap?.();
          if (!mountedRef.current) return;
          for (let phaseIndex=0;phaseIndex<plan.phases.length;phaseIndex++) {
            if (!mountedRef.current) break;
            setKickPlayback({plan,phaseIndex});
            await wait((plan.phases[phaseIndex].durationMs??0)+(plan.phases[phaseIndex].holdMs??0));
          }
          return;
        }
        setKickPlayback(null);
        const previousPlayers = animateBetweenPlays ? Object.values(playersRef.current) : [];
        const previousPositions = new Map(previousPlayers.map(player => [player.name, { x: player.x, yard: player.yard }]));
        const previousScroll = fieldViewportRef.current?.scrollTop ?? 0;
        const nextNames = new Set(plan.players.map(player => player.name));
        const leaving = previousPlayers.filter(player => !nextNames.has(player.name)).map(player => {
          const token = player.el.cloneNode(true) as HTMLDivElement;
          token.removeAttribute("id");
          token.tabIndex = -1;
          token.setAttribute("aria-hidden", "true");
          token.className = `token ${player.team.toLowerCase()} ${unitClassForPlayer(player)} reset`;
          token.dataset.action = "idle";
          return token;
        });
        resetAnimationScene(plan);
        if (previousPlayers.length && plan.players.length) {
          // Use the live setup cadence: markers shift first, then players jog
          // from their last positions to the next recorded formation. Names
          // survive slot/role changes and substitutions between saved plans.
          onSetupTransitionChange?.(true);
          try {
            const targets = Object.values(playersRef.current).map(player => ({
              playerId: player.id, x: player.x, yard: player.yard, lane: player.lane,
            }));
            Object.values(playersRef.current).forEach(player => {
              const origin = previousPositions.get(player.name) ?? { x: player.x < 50 ? 3 : 97, yard: player.yard };
              player.x = origin.x;
              player.yard = origin.yard;
              player.el.style.transition = "none";
            });
            updateScreenPositionsWithoutFootball();
            leaving.forEach(token => fieldRef.current?.appendChild(token));
            if (fieldViewportRef.current) fieldViewportRef.current.scrollTop = previousScroll;
            if (fieldRef.current) void fieldRef.current.offsetWidth;
            Object.values(playersRef.current).forEach(player => { player.el.style.transition = ""; });
            syncFootballToCarrierDom();
            await wait(350);
            if (!mountedRef.current) return;
            activePhaseDurationMsRef.current = 700;
            leaving.forEach(token => {
              token.style.transition = "left 700ms linear, opacity 700ms linear";
              token.style.left = parseFloat(token.style.left) < 50 ? "1%" : "99%";
              token.style.opacity = "0";
            });
            await Promise.all(targets.map(target => applyPlayerMove({ ...target, durationMs: 700, action: "idle", className: "reset" })));
          } finally {
            leaving.forEach(token => token.remove());
            activePhaseDurationMsRef.current = DEFAULT_PHASE_DURATION_MS;
            onSetupTransitionChange?.(false);
          }
        }
        if (!mountedRef.current) return;
        // Replay may hold here after setup; never start the snap while paused.
        await onReadyToSnap?.();
        if (!mountedRef.current) return;
        // Playback only: preserve the saved plan's real route/throw timings.
        const durationScale = plan.meta?.playType?.toLowerCase() === "pass" ? 2 / 1.5 : 1;
        playbackDurationScaleRef.current = durationScale;
        function scaleStep<T extends PlayerMoveStep>(step: T): T {
          return { ...step, ...(step.durationMs === undefined ? {} : { durationMs: step.durationMs * durationScale }) };
        }
        for (const source of plan.phases) {
          if (!mountedRef.current) break;
          const phase: AnimationPhase = {
            ...source,
            durationMs: (source.durationMs || DEFAULT_PHASE_DURATION_MS) * durationScale,
            holdMs: (source.holdMs ?? 0) * durationScale,
            football: source.football ? { ...source.football, durationMs: (source.football.durationMs ?? 250) * durationScale } : undefined,
            players: source.players?.map((move) => ({ ...scaleStep(move), path: move.path?.map(scaleStep) })),
          };
          activePhaseDurationMsRef.current =
            phase.durationMs || DEFAULT_PHASE_DURATION_MS;
          if (phase.caption && captionRef.current)
            captionRef.current.textContent = phase.caption;
          if (phase.situationText && situationTextRef.current)
            situationTextRef.current.textContent = phase.situationText;
          if (phase.scoreText && scoreMainRef.current)
            scoreMainRef.current.textContent = phase.scoreText;
          if (phase.camera?.note && cameraNoteRef.current)
            cameraNoteRef.current.textContent = phase.camera.note;
          if (phase.lines) {
            currentPlanRef.current!.lines = phase.lines;
            updateLinePositions();
          }
          phase.labels?.forEach((labelData) => {
            const field = fieldRef.current;
            if (!field) return;
            let el = labelsRef.current[labelData.id];
            if (!el) {
              el = document.createElement("div");
              el.className = "battle-label";
              el.id = `battle-${labelData.id}`;
              field.appendChild(el);
              labelsRef.current[labelData.id] = el;
            }
            el.textContent = labelData.text || "";
            el.style.left = `${resolveMoveX(labelData) ?? 50}%`;
            el.style.top = `${yardToYPct(labelData.yard ?? 50)}%`;
            el.dataset.yard = String(labelData.yard ?? 50);
            el.className = labelData.visible
              ? `battle-label show ${labelData.className || "neutral"}`
              : "battle-label";
          });
          applyFootballPhase(phase.football,phase.id);
          if (phase.players?.length)
            await Promise.all(phase.players.map(applyPlayerMove));
          else await wait(activePhaseDurationMsRef.current);
          if (phase.fieldEffects) {
            const field = fieldRef.current;
            if (field) {
              const className = phase.fieldEffects.firstDownFlash
                ? "first-down-flash"
                : phase.fieldEffects.touchdownFlash
                  ? "touchdown-flash"
                  : phase.fieldEffects.turnoverFlash
                    ? "turnover-flash"
                    : "";
              if (className) {
                field.classList.remove(
                  "first-down-flash",
                  "touchdown-flash",
                  "turnover-flash",
                );
                void field.offsetWidth;
                field.classList.add(className);
              }
            }
          }
          updateScreenPositionsWithoutFootball();
          if (phase.holdMs) await wait(phase.holdMs);
        }
      } catch (error) {
        console.error(error);
        showError(error instanceof Error ? error.message : String(error));
      } finally {
        activePhaseDurationMsRef.current = DEFAULT_PHASE_DURATION_MS;
        if (footballRef.current) footballRef.current.dataset.motion="idle";
        playbackDurationScaleRef.current = 1;
        Object.values(playersRef.current).forEach((player) => {
          player.el.style.transition = "";
        });
        if (mountedRef.current && !plan.meta?.retainBallAfterPlay) resetFootballToCenter(plan);
        if (!mountedRef.current) stopFootballFollow();
        isRunningRef.current = false;
        fieldRef.current?.classList.remove("play-animating");
      }
    },
    [
      animateBetweenPlays,
      onSetupTransitionChange,
      onReadyToSnap,
      syncFootballToCarrierDom,
      applyFootballPhase,
      applyPlayerMove,
      clearError,
      resetAnimationScene,
      resetFootballToCenter,
      showError,
      stopFootballFollow,
      updateLinePositions,
      updateScreenPositionsWithoutFootball,
    ],
  );
  useEffect(() => {
    if (!animationRequest) return;
    if (lastAnimationRequestRef.current === animationRequest.id) return;
    lastAnimationRequestRef.current = animationRequest.id;

    const executeRequestedAnimation = async () => {
      try {
        await runAnimationPlan(validatePlan(animationRequest.plan));
      } catch (error) {
        console.error(error);
        showError(error instanceof Error ? error.message : String(error));
      } finally {
        onAnimationComplete?.(animationRequest.id);
      }
    };
    void executeRequestedAnimation();
  }, [animationRequest, onAnimationComplete, runAnimationPlan, showError]);
  const loadExampleJson = useCallback(() => {
    if (jsonInputRef.current)
      jsonInputRef.current.value = JSON.stringify(
        exampleLaneBasedPlay,
        null,
        2,
      );
    clearError();
    if (captionRef.current)
      captionRef.current.textContent =
        "Example JSON loaded. Click “Run JSON Play”.";
  }, [clearError]);
  useEffect(() => {
    if (!formationMode) return;
    stopFootballFollow();
    footballCarrierIdRef.current = null;
    playersRef.current = {};
    labelsRef.current = {};
    if (footballRef.current) footballRef.current.style.opacity = "0";
    fieldRef.current
      ?.querySelectorAll(".token, .battle-label, .hash, .yard-number")
      .forEach((el) => el.remove());
  }, [formationMode, stopFootballFollow]);

  useEffect(() => {
    // A requested play owns the scene until GameCenter clears the request.
    // Formation prop refreshes must not replace its sprites or route positions.
    if (formationMode || animationRequest || isRunningRef.current) return;
    const nextPlan = buildFormationSetupPlan();
    const currentPlan = currentPlanRef.current;
    if (!currentPlan || !Object.keys(playersRef.current).length) {
      resetAnimationScene(nextPlan);
      if (!nextPlan.players.length) applyFootballPhase({ mode: "free", x: 50, yard: formationLosYard, durationMs: 1 });
      return;
    }

    const currentLos = currentPlan.lines.find(
      (line) => line.id === "los",
    )?.yard;
    const nextLos = nextPlan.lines.find((line) => line.id === "los")?.yard;
    const currentFirstDown = currentPlan.lines.find(
      (line) => line.id === "firstDown",
    )?.yard;
    const nextFirstDown = nextPlan.lines.find(
      (line) => line.id === "firstDown",
    )?.yard;
    if (currentLos === nextLos && currentFirstDown === nextFirstDown) {
      resetAnimationScene(nextPlan);
      return;
    }

    let cancelled = false;
    const runSetupTransition = async () => {
      isSetupTransitionRef.current = true;
      onSetupTransitionChange?.(true);
      try {
        currentPlanRef.current = nextPlan;
        Object.values(playersRef.current).forEach((player) => {
          player.className = "reset";
          player.el.className = `token ${player.team.toLowerCase()} ${unitClassForPlayer(player)} reset`;
          player.el.dataset.action = "idle";
        });
        fieldRef.current
          ?.querySelectorAll(".battle-label")
          .forEach((label) => label.remove());
        labelsRef.current = {};
        fieldRef.current?.classList.remove(
          "first-down-flash",
          "touchdown-flash",
          "turnover-flash",
        );
        updateLinePositions();
        await wait(350);
        if (cancelled) return;
        activePhaseDurationMsRef.current = 700;
        const moves = nextPlan.players.flatMap((targetPlayer) => {
          if (!playersRef.current[targetPlayer.id]) return [];
          const lineup = startingLineupForPlayer(targetPlayer);
          const normalized = normalizePlayerLane(
            {
              ...targetPlayer,
              yard:
                targetPlayer.yard ??
                (lineup && nextLos !== undefined
                  ? nextLos + offenseDirection * lineup.yardOffsetFromLos
                  : nextLos),
            },
            nextPlan.players,
          );
          return [
            applyPlayerMove({
              playerId: targetPlayer.id,
              lane: normalized.lane,
              x: normalized.x,
              yard: normalized.yard,
              durationMs: 700,
            }),
          ];
        });
        await Promise.all(moves);
        if (!cancelled) {
          syncFootballToCarrierDom();
          scrollViewportToFootball();
        }
      } finally {
        if (!cancelled) {
          activePhaseDurationMsRef.current = DEFAULT_PHASE_DURATION_MS;
          isSetupTransitionRef.current = false;
          onSetupTransitionChange?.(false);
        }
      }
    };
    void runSetupTransition();
    return () => {
      cancelled = true;
      isSetupTransitionRef.current = false;
      onSetupTransitionChange?.(false);
    };
  }, [
    animationRequest,
    applyFootballPhase,
    formationLosYard,
    applyPlayerMove,
    buildFormationSetupPlan,
    formation,
    formationMode,
    normalizePlayerLane,
    offenseDirection,
    onSetupTransitionChange,
    resetAnimationScene,
    scrollViewportToFootball,
    syncFootballToCarrierDom,
    updateLinePositions,
  ]);

  useEffect(() => {
    loadExampleJson();
    return stopFootballFollow;
  }, [loadExampleJson, stopFootballFollow]);

  useEffect(() => {
    if (!presentationActive) { stopFootballFollow(); return; }
    if (footballCarrierIdRef.current) startFootballCarrierFollow();
    else if (animationRequest && isRunningRef.current) startFootballFlightFollow();
    else if (fieldViewportRef.current && fieldRef.current) {
      fieldViewportRef.current.scrollTop = Math.max(0,
        fieldRef.current.offsetHeight * (yardToYPct(formationLosYard) / 100) - fieldViewportRef.current.clientHeight / 2);
    }
  }, [presentationActive, formationLosYard, animationRequest, startFootballCarrierFollow, startFootballFlightFollow, stopFootballFollow]);

  return (
    <div className={`game-shell${kickingView ? " game-shell--kicking" : ""}`}>
      {kickingView && <KickField plan={kickingView} phaseIndex={kickPlayback?.phaseIndex??-1}
        endzoneText={offenseDirection===1?teamEndTopText:teamEndBottomText} endzoneColor={homeTeamPrimaryColor||undefined} championship={neutralChampionship}/>}
      <div className="field-viewport" id="fieldViewport" ref={fieldViewportRef}>
        {children && <div className="field-controls-overlay">{children}</div>}
        <div
          className={`field-wrap ${passSetup ? "pass-setup-active" : ""} ${runSetup ? "run-setup-active" : ""}`}
          id="field"
          ref={fieldRef}
          onClick={() => {
            setSelectedPlayerMenu(null);
            setRevealedFormationSlot(null);
            if (runSetup) onRunSetupClose?.();
          }}
        >
          <div className="field-title">Dynamic Football Animation View</div>
          <div
            className={`team-end team-end--top${neutralChampionship ? " team-end--championship" : ""}`}
            id="awayEnd"
            style={teamEndStyle}
          >
            {teamEndTopText}
          </div>
          <div
            className={`team-end team-end--bottom${neutralChampionship ? " team-end--championship" : ""}`}
            id="homeEnd"
            style={teamEndStyle}
          >
            {teamEndBottomText}
          </div>
          {midfieldLogo && (
            <img
              className={`field-midfield-logo${neutralChampionship ? " field-midfield-logo--championship" : ""}`}
              src={midfieldLogo}
              alt={neutralChampionship ? "AFL logo at midfield" : "Home team logo at midfield"}
            />
          )}
          <div className="field-line los-line" id="losLine" />
          <div className="field-line first-down-line" id="firstDownLine" />
          <div className="field-line end-line" id="endLine" />
          <div className="line-label" id="losLabel">
            LOS
          </div>
          <div className="line-label" id="firstDownLabel">
            1ST
          </div>
          <div className="line-label" id="endLabel">
            END
          </div>
          <div className="football" id="football" ref={footballRef} data-motion="idle"><Football/></div>
          {presnapRoutes.length > 0 && !formationMode && !animationRequest && (
            <svg className="presnap-routes" viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Selected receiver routes">
              <defs><marker id="route-arrowhead" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><path d="M 0 0 L 5 2.5 L 0 5 z" /></marker></defs>
              {presnapRoutes.map(({ player, route, shape, startX, startYard, depth }) => (
                <path key={player} d={routePath(route, startX, startYard, depth, offenseDirection)} data-shape={shape} aria-label={`${player}: ${route}`} />
              ))}
            </svg>
          )}
          {formationMode &&
            FORMATION_SLOTS.map((slot) => {
              const lineup = FORMATION_SLOT_LINEUP[slot];
              const playerName = formation[slot];
              const player = findFormationPlayer(playerName);
              const playerImage = imgOf(player);
              return (
                <button
                  key={slot}
                  type="button"
                  className={`field-formation-slot ${slot.startsWith("WR") ? "wr" : slot.startsWith("RB") ? "rb" : slot === "QB" ? "qb" : "teol"} ${REQUIRED_FORMATION_SLOTS.has(slot) ? "required" : ""} ${playerName ? "filled" : "open"} ${selectedFormationPlayer ? "targetable" : ""} ${playerName && selectedFormationPlayer === playerName ? "selected" : ""}`}
                  style={{
                    left: `${LANES[lineup.lane] ?? 50}%`,
                    top: `${yardToYPct(formationLosYard + offenseDirection * lineup.yardOffsetFromLos)}%`,
                    zIndex: playerDepthZIndex(
                      formationLosYard + offenseDirection * lineup.yardOffsetFromLos,
                    ),
                  }}
                  aria-label={
                    playerName
                      ? `${slot}: ${playerName}`
                      : selectedFormationPlayer
                        ? `Place ${selectedFormationPlayer} at ${slot}`
                        : `${slot} open`
                  }
                  onClick={(event) => {
                    event.stopPropagation();
                    setRevealedFormationSlot((current) =>
                      playerName && current !== slot ? slot : null,
                    );
                    onFormationSlotClick?.(slot);
                  }}
                >
                  {playerName ? (
                    <>
                      <span className="player-shadow" aria-hidden="true" />
                      <span className="player-marker" aria-hidden="true" />
                      <span className="player-aura" aria-hidden="true" />
                      <span className="player-sprite">
                        {playerImage ? <PlayerImage player={player} alt={playerName} /> : <span className="field-formation-avatar">👤</span>}
                      </span>
                    </>
                  ) : (
                    <span className="field-formation-label">{slot}</span>
                  )}
                  {playerName && revealedFormationSlot === slot && (
                    <span className="field-formation-name">
                      <span className="player-number">{slot}</span>
                      <span className="player-name">{playerName}</span>
                    </span>
                  )}
                </button>
              );
            })}

          {passSetup && selectedRoutePlayer === formation.QB && (
            <div
              className="qb-read-modal"
              role="presentation"
              onClick={(event) => {
                event.stopPropagation();
                if (event.target === event.currentTarget) onRoutePlayerSelect?.("");
              }}
            >
              <section
                className="qb-read-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="qb-read-title"
              >
                <header>
                  <div>
                    <h3 id="qb-read-title">Quarterback read order</h3>
                    <p>All eligible receivers with assigned routes are shown below.</p>
                  </div>
                  <button
                    type="button"
                    className="qb-read-close"
                    aria-label="Close quarterback read order"
                    onClick={() => onRoutePlayerSelect?.("")}
                  >
                    ×
                  </button>
                </header>
                <ol className="qb-read-list">
                  {orderedReads.map((player, index) => (
                    <li
                      key={player}
                      draggable
                      onDragStart={(event) => event.dataTransfer.setData("text/plain", player)}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={(event) => {
                        event.preventDefault();
                        const moved = event.dataTransfer.getData("text/plain");
                        if (!orderedReads.includes(moved)) return;
                        const next = orderedReads.filter((name) => name !== moved);
                        next.splice(index, 0, moved);
                        updateReadOrder(next);
                      }}
                    >
                      <b aria-label={`Read ${index + 1}`}>{index + 1}</b>
                      <span>
                        <strong>{player}</strong>
                        <small>{routes[player]}{routeDepths[player] ? ` · ${routeDepths[player]}` : ""}</small>
                      </span>
                      <div className="qb-read-actions" aria-label={`Reorder ${player}`}>
                        <button
                          type="button"
                          disabled={index === 0}
                          aria-label={`Move ${player} earlier`}
                          onClick={() => {
                            const next = [...orderedReads];
                            [next[index - 1], next[index]] = [next[index], next[index - 1]];
                            updateReadOrder(next);
                          }}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={index === orderedReads.length - 1}
                          aria-label={`Move ${player} later`}
                          onClick={() => {
                            const next = [...orderedReads];
                            [next[index], next[index + 1]] = [next[index + 1], next[index]];
                            updateReadOrder(next);
                          }}
                        >
                          ↓
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
                {!orderedReads.length && (
                  <p className="qb-read-empty">Assign a route to an eligible receiver first.</p>
                )}
                <footer>
                  <span>Drag rows or use the arrow buttons to set the progression.</span>
                  <button type="button" onClick={() => onRoutePlayerSelect?.("")}>Done</button>
                </footer>
              </section>
            </div>
          )}

          {passSetup && selectedRoutePlayer && selectedRoutePlayer !== formation.QB && (
            <div className="pass-route-sheet" onClick={(event) => event.stopPropagation()}>
              <div><strong>{selectedRoutePlayer}</strong><span>Choose depth, then route</span></div>
              <label>
                Route depth
                <AppSelect disabled={!routeTypeAirYards.length} value={routeDepths[selectedRoutePlayer] || ""} onChange={(event) => {
                  const depth = event.target.value;
                  onPassOptionsChange?.({
                    routeDepths: { ...routeDepths, [selectedRoutePlayer]: depth },
                    routes: { ...routes, [selectedRoutePlayer]: "" },
                  });
                }}>
                  <option value="" disabled>Select depth</option>
                  {routeTypeAirYards.map(({ routeType }) => <option key={routeType}>{routeType}</option>)}
                </AppSelect>
              </label>
              <label>
                Route
                <AppSelect disabled={!routeDepths[selectedRoutePlayer]} value={routes[selectedRoutePlayer] || ""} onChange={(event) => {
                  const route = event.target.value;
                  const nextRoutes = { ...routes, [selectedRoutePlayer]: route };
                  const nextOrder = orderedReads.includes(selectedRoutePlayer) ? orderedReads : [...orderedReads, selectedRoutePlayer];
                  onPassOptionsChange?.({ routes: nextRoutes, reads: Object.fromEntries(nextOrder.map((name, index) => [name, String(index + 1)])) });
                }}>
                  <option value="" disabled>Select route</option>
                  {(routesByDepth[routeDepths[selectedRoutePlayer]] || []).map((route) => <option key={route}>{route}</option>)}
                </AppSelect>
              </label>
              <button type="button" onClick={() => onRoutePlayerSelect?.("")}>Done</button>
            </div>
          )}

          {passSetup && (
            <div className="pass-setup-toolbar" onClick={(event) => event.stopPropagation()}>
              <div><strong>Design pass play</strong><span>Select a highlighted receiver or the QB.</span></div>
              <button type="button" onClick={onPassSetupClose}>Done</button>
            </div>
          )}

          {runSetup && (
            <div className="pass-setup-toolbar run-setup-toolbar" onClick={(event) => event.stopPropagation()}>
              <div><strong>Choose ball carrier</strong><span>Select a highlighted QB, RB1, RB2, WR1, or WR4.</span></div>
              <button type="button" onClick={onRunSetupClose}>Cancel</button>
              <button type="button" disabled={!runner} onClick={onRunSetupClose}>Set runner</button>
            </div>
          )}

          {/* The generated defense remains in the pending play data, but is
              deliberately not previewed while the offense is being placed. */}

          {selectedPlayerMenu && (
            <div
              className="player-action-menu"
              style={{
                left: `${selectedPlayerMenu.leftPct}%`,
                top: `${selectedPlayerMenu.topPct}%`,
              }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="player-action-menu-title">
                {selectedPlayerMenu.player.name}
              </div>
              <button
                type="button"
                disabled={substitutionsLocked}
                onClick={() => {
                  onPlayerSubstitute?.(selectedPlayerMenu.player.name);
                  setSelectedPlayerMenu(null);
                }}
              >
                Substitute
              </button>
              <button
                type="button"
                disabled={positioningLocked}
                onClick={() => {
                  onPlayerChangePosition?.(selectedPlayerMenu.player.name);
                  setSelectedPlayerMenu(null);
                }}
              >
                Change Position
              </button>
            </div>
          )}
        </div>
      </div>
     
    </div>
  );
}
