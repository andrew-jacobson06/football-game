import { CLOCK_MODES } from "./clockRules";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { FloatingPersonnelBench } from "./FloatingPersonnelBench";
import type { LeagueGame } from "./types";
import type {
  PlayCallOptions,
  FormationSlot,
} from "./gameplay/gameEngine";
import { buildDefense } from "./formationDefense";
import { PlayerImage } from "../players/PlayerImage";
import { playerImageUrl } from "../players/playerImageUrls";
import { totalEnergy } from "./gameplay/engine/fatigueEngine";

const str = (v: unknown) => String(v ?? "");
const WR_SLOTS: FormationSlot[] = ["WR1", "WR2", "WR3", "WR4"];
const RB_SLOTS: FormationSlot[] = ["RB1", "RB2"];
const OL_SLOTS: FormationSlot[] = ["LT", "LG", "C", "RG", "RT"];
const REQUIRED = new Set<FormationSlot>(["QB", "LG", "C", "RG"]);
const EXPECTED_PLAYERS_PER_SIDE = 8;
const ROUTES = ["No Route", "Screen", "Short", "Medium", "Deep", "Bomb"];
const READS = ["1st", "2nd", "3rd", "4th", "5th"];
const PLAYER_IDENTITY_FIELDS = new Set([
  "team", "name", "position", "pos", "defpos", "image", "photo",
  "player image from ai", "translatex", "translatey", "scale", "jersey",
  "jersey image",
  // Energy bookkeeping is represented by the ring rather than raw table cells.
  "energy", "fatigue", "temporaryfatigue",
]);

type Player = Record<string, unknown>;
type Props = {
  game: LeagueGame;
  players: Player[];
  options: PlayCallOptions;
  onOptionsChange: (next: PlayCallOptions) => void;
  onAction: (label: string, options?: PlayCallOptions) => void;
  onFormationModeChange?: (active: boolean) => void;
  onSelectedFormationPlayerChange?: (player: string) => void;
  selectedFormationPlayer?: string;
  requestedFormationMode?: boolean;
  disabled?: boolean;
  onPassSetupChange?: (active: boolean) => void;
  presentationActive?: boolean;
  selectedPlayType?: "run" | "pass" | "field-goal" | "punt" | "spike" | "kneel" | null;
  onPlayTypeChange?: (playType: "run" | "pass" | "field-goal" | "punt" | "spike" | "kneel") => void;
  onRunSetupChange?: (active: boolean) => void;
  onSnap?: () => void;
  canSnap?: boolean;
  positioningLocked?: boolean;
  substitutionsLocked?: boolean;
};

/**
 * These small accessors normalize player records that may use different API
 * casing. The controls can then work with names, positions, teams, images, and
 * traits without repeating fallback property checks.
 */
function nameOf(p: Player) {
  return str(p.name ?? p.Name);
}
function posOf(p: Player) {
  return str(p.position ?? p.Pos).toUpperCase();
}
function teamOf(p: Player) {
  return str(p.team ?? p.Team);
}
function imgOf(p?: Player) {
  return playerImageUrl(p);
}

function staminaOf(player: Player) {
  // The roster ring displays usable total energy, not the underlying stamina
  // trait or either individual fatigue component.
  return totalEnergy(player);
}

function staminaColor(stamina: number) {
  if (stamina < 10) return "#ef4444";
  if (stamina < 25) return "#f97316";
  if (stamina < 50) return "#facc15";
  return "#22c55e";
}
function trait(p: Player | undefined, key: string) {
  return Number(p?.[key] ?? p?.[key[0].toUpperCase() + key.slice(1)] ?? 0);
}

function playerFieldLabel(key: string) {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\bqb\b/gi, "QB")
    .replace(/\bdef\b/gi, "Def")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function RosterDetails({ roster }: { roster: Player[] }) {
  const traitColumns = useMemo(
    () =>
      Array.from(
        new Set(
          roster.flatMap((player) =>
            Object.keys(player).filter(
              (key) => !PLAYER_IDENTITY_FIELDS.has(key.toLowerCase()) && !["offstars", "defstars"].includes(key.toLowerCase().replace(/[^a-z]/g, "")),
            ),
          ),
        ),
      ),
    [roster],
  );
  const columns = ["Position", "Image", "Name", "Off Stars", "Def Stars", ...traitColumns];
  const [sort, setSort] = useState<{ key: string; direction: "asc" | "desc" }>({
    key: "Position",
    direction: "asc",
  });
  const valueFor = (player: Player, key: string): unknown => {
    if (key === "Position")
      return [posOf(player), str(player.defPos ?? player.DefPos)]
        .filter(Boolean)
        .join(" / ");
    if (key === "Name") return nameOf(player);
    if (key === "Off Stars" || key === "Def Stars")
      return Object.entries(player).find(([field]) => field.toLowerCase().replace(/[^a-z]/g, "") === key.toLowerCase().replace(/[^a-z]/g, ""))?.[1];
    return player[key];
  };
  const sortedRoster = useMemo(
    () =>
      [...roster].sort((a, b) => {
        const aValue = valueFor(a, sort.key);
        const bValue = valueFor(b, sort.key);
        const aNumber = Number(aValue);
        const bNumber = Number(bValue);
        const result =
          aValue !== "" && bValue !== "" && Number.isFinite(aNumber) && Number.isFinite(bNumber)
            ? aNumber - bNumber
            : str(aValue).localeCompare(str(bValue), undefined, {
                numeric: true,
                sensitivity: "base",
              });
        return sort.direction === "asc" ? result : -result;
      }),
    [roster, sort],
  );
  const changeSort = (key: string) =>
    setSort((current) => ({
      key,
      direction:
        current.key === key && current.direction === "asc" ? "desc" : "asc",
    }));

  return (
    <>
      <div className="roster-details-heading">
        <div>
          <h3>Roster Details</h3>
          <p>{roster.length} players · Select any column to sort</p>
        </div>
      </div>
      <div className="roster-table-wrap">
        <table className="roster-details-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} scope="col">
                  {column === "Image" ? (
                    "Image"
                  ) : (
                    <button type="button" onClick={() => changeSort(column)}>
                      {playerFieldLabel(column)}
                      <span aria-hidden="true">
                        {sort.key === column
                          ? sort.direction === "asc" ? " ▲" : " ▼"
                          : " ↕"}
                      </span>
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedRoster.map((player, index) => (
              <tr key={`${nameOf(player)}-${index}`}>
                <td className="roster-position">{valueFor(player, "Position") as string}</td>
                <td>
                  {(() => {
                    const stamina = staminaOf(player);
                    return (
                      <div
                        className="roster-stamina-ring"
                        style={{
                          "--stamina": `${stamina * 3.6}deg`,
                          "--stamina-color": staminaColor(stamina),
                        } as React.CSSProperties}
                        role="img"
                        aria-label={`${nameOf(player)} total energy: ${Math.round(stamina)}%`}
                        title={`${Math.round(stamina)}% total energy`}
                      >
                        <div className="roster-player-image" aria-hidden="true">
                          <PlayerImage player={player} fallback={<span>👤</span>} />
                        </div>
                        <span className="roster-stamina-value">
                          {Math.round(stamina)}%
                        </span>
                      </div>
                    );
                  })()}
                </td>
                <th scope="row" title={nameOf(player)}>{nameOf(player)}</th>
                <td>{str(valueFor(player, "Off Stars")) || "—"}</td>
                <td>{str(valueFor(player, "Def Stars")) || "—"}</td>
                {traitColumns.map((column) => (
                  <td key={column}>{str(valueFor(player, column)) || "—"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
/**
 * Reusable modal shell for routes, run selection, and clock management. It
 * centralizes the close button and panel sizing classes so each modal only
 * needs to supply its specific controls.
 */
function ControlModal({
  children,
  onClose,
  wide = false,
  full = false,
}: {
  children: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
  full?: boolean;
}) {
  const modal = (
    <div className="game-modal open">
      <div
        className={`game-modal-panel formation-panel ${wide ? "routes-panel" : ""} ${full ? "formation-full-panel" : ""}`}
      >
        <button className="close-button game-modal-close" aria-label={full ? "Close roster details" : "Close dialog"} onClick={onClose} type="button">
          ×
        </button>
        {children}
      </div>
    </div>
  );

  // Field controls live inside a transformed, zero-height overlay. Portaling the
  // modal to the league root keeps viewport sizing independent of that overlay.
  const modalRoot = document.querySelector(".broadcast-view:not([hidden]) [data-broadcast-portals]") ?? document.querySelector(".league-app") ?? document.body;
  return createPortal(modal, modalRoot);
}
/**
 * Determines who can receive a pass from the current formation. Wide receivers
 * and running backs are always considered, and the outside-most occupied
 * linemen are treated as exposed eligible slots for this eight-player ruleset.
 */
function eligibleReceivers(formation: Partial<Record<FormationSlot, string>>) {
  const occupiedLinemen = OL_SLOTS.filter((slot) => formation[slot]);
  const exposedLinemen =
    occupiedLinemen.length > 1
      ? [occupiedLinemen[0], occupiedLinemen[occupiedLinemen.length - 1]]
      : occupiedLinemen;
  const eligibleSlots = [...WR_SLOTS, ...RB_SLOTS, ...exposedLinemen];
  return eligibleSlots
    .map((slot) => ({ slot, player: formation[slot] }))
    .filter((x): x is { slot: FormationSlot; player: string } =>
      Boolean(x.player),
    );
}
/**
 * Compact player avatar used throughout controls. It intentionally accepts a
 * missing player record so formation slots and route chips can still render
 * when only a name is known.
 */
function PlayerBubble({
  name,
  player,
  small = false,
}: {
  name?: string;
  player?: Player;
  small?: boolean;
}) {
  const src = imgOf(player);
  return (
    <div
      className={`${small ? "control-player-bubble" : "player-circle-static"} ${name ? "" : "empty"}`}
    >
      {name && (src ? <img src={src} alt={name} /> : <span>👤</span>)}
    </div>
  );
}
/**
 * Rebuilds the quarterback read order after a route changes. The preferred
 * player gets the requested read slot, then remaining routed receivers fill the
 * first unused read labels in stable formation order.
 */
function normalizeReads(
  nextRoutes: Record<string, string>,
  orderedPlayers: string[],
  preferred?: { player: string; readIndex: number },
) {
  const used = new Set<string>();
  const nextReads: Record<string, string> = {};
  if (
    preferred &&
    nextRoutes[preferred.player] &&
    nextRoutes[preferred.player] !== "No Route"
  ) {
    nextReads[preferred.player] =
      READS[Math.min(preferred.readIndex, READS.length - 1)] || "";
    used.add(nextReads[preferred.player]);
  }
  orderedPlayers
    .filter(
      (player) =>
        nextRoutes[player] &&
        nextRoutes[player] !== "No Route" &&
        player !== preferred?.player,
    )
    .forEach((player) => {
      const read = READS.find((r) => !used.has(r));
      if (read) {
        nextReads[player] = read;
        used.add(read);
      }
    });
  return nextReads;
}

/**
 * Play-calling panel for the team in possession. It manages formation editing,
 * route/read assignment, runner and clock options, generated defensive preview,
 * and the final play-call payload sent back to GameCenter.
 */
export function GameControls({
  game,
  players,
  options,
  onOptionsChange,
  onAction,
  onFormationModeChange,
  onSelectedFormationPlayerChange,
  selectedFormationPlayer = "",
  requestedFormationMode,
  disabled = false,
  onPassSetupChange,
  presentationActive = false,
  selectedPlayType = null,
  onPlayTypeChange,
  onRunSetupChange,
  onSnap,
  canSnap = false,
  positioningLocked = false,
  substitutionsLocked = false,
}: Props) {
  const [activeMenu, setActiveMenu] = useState<"coach" | "play" | null>(null);
  const [conversionPortal, setConversionPortal] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setConversionPortal(document.querySelector<HTMLElement>(".broadcast-view:not([hidden]) [data-broadcast-portals]") ?? document.querySelector<HTMLElement>(".league-app") ?? document.body);
  }, [presentationActive]);
  const [modal, setModal] = useState<"routes" | "run" | "clock" | "roster" | null>(null);
  const [settingFormation, setSettingFormation] = useState(false);
  const [selected, setSelected] = useState<string>("");
  const [detail, setDetail] = useState<string>("");

  const offenseTeam = game.Possession === "Home" ? game.Home : game.Away;

  const activeFormationMode = requestedFormationMode ?? settingFormation;
  const snapLabel = selectedPlayType === "field-goal" ? "Snap Field Goal"
    : selectedPlayType === "punt" ? "Snap Punt" : selectedPlayType === "spike" ? "Snap Spike"
    : selectedPlayType === "kneel" ? "Snap Kneel" : "Snap Ball";
  const setFormationMode = (active: boolean) => {
    setSettingFormation(active);
    onFormationModeChange?.(active);
  };

  // Every play selection enters GameCenter's saved pre-snap clock phase.
  // Kick choices must not take a separate immediate-action path.
  const choosePlay = (playType: NonNullable<Props["selectedPlayType"]>) => {
    if (disabled) return;
    setActiveMenu(null);
    if (playType === "field-goal" || playType === "punt") setFormationMode(false);
    onRunSetupChange?.(playType === "run");
    onPassSetupChange?.(playType === "pass");
    onPlayTypeChange?.(playType);
  };

  const roster = useMemo(
    () => players.filter((p) => teamOf(p) === offenseTeam),
    [players, offenseTeam],
  );
  const byName = (n?: string) => players.find((p) => nameOf(p) === n);
  const formation = options.formation ?? {};
  const routes = options.routes ?? {};
  const reads = options.reads ?? {};
  const receivers = eligibleReceivers(formation);
  const runners = (["QB", "RB1", "RB2", "WR1", "WR4"] as FormationSlot[])
    .map((s) => formation[s])
    .filter((r): r is string => Boolean(r));
  const formationPlayerCount = Object.values(formation).filter(Boolean).length;
  const validFormation =
    formationPlayerCount === EXPECTED_PLAYERS_PER_SIDE &&
    [...REQUIRED].every((slot) => formation[slot]);
  const pendingPointAfter = Boolean(
    game.PendingConversion,
  );
  const canPunt = Number(game.Down) === 4;
  const canKickoff =
    !pendingPointAfter && Number(game.Down) === 1 && Number(game.Distance) === 10;
  const currentTimeouts = Number(
    (game as unknown as Record<string, unknown>)[
      game.Possession === "Home" ? "HomeTimeouts" : "AwayTimeouts"
    ] ?? 3,
  );
  const setOpt = (patch: Partial<PlayCallOptions>) => {
    const nextOptions = { ...options, ...patch };
    onOptionsChange({
      ...nextOptions,
      defense: buildDefense(game, players, nextOptions.formation ?? {}),
    });
  };
  const bench = roster.filter(
    (p) => !Object.values(formation).includes(nameOf(p)),
  );
  const fieldedNames = Object.values(formation).filter((name): name is string =>
    Boolean(name),
  );
  const selectedBenchPlayer = bench.some(
    (player) => nameOf(player) === selected,
  )
    ? selected
    : "";
  const selectedFieldPlayer = fieldedNames.includes(selectedFormationPlayer)
    ? selectedFormationPlayer
    : "";

  useEffect(() => {
    if (!activeFormationMode) {
      onSelectedFormationPlayerChange?.("");
      return;
    }
    if (selectedBenchPlayer)
      onSelectedFormationPlayerChange?.(selectedBenchPlayer);
  }, [activeFormationMode, onSelectedFormationPlayerChange, selectedBenchPlayer]);
  const setRouteAndRead = (
    player: string,
    route: string,
    readIndex: number,
  ) => {
    const nextRoutes = { ...routes, [player]: route };
    const nextReads = normalizeReads(
      nextRoutes,
      receivers.map((r) => r.player),
      { player, readIndex },
    );
    setOpt({ routes: nextRoutes, reads: nextReads });
  };

  // Every offensive formation edit is held in `options.formation`; from that saved setup we deterministically generate the defensive alignment preview.
  const defense = useMemo(
    () => selectedPlayType === "field-goal" ? options.defense ?? [] : buildDefense(game, players, options.formation ?? {}),
    [game, players, options.formation, options.defense, selectedPlayType],
  );

  // Snapping a play should carry both the user-saved offense and the generated defense into the engine so the final resolver sees the same field shown in the UI.
  const optionsWithDefense = (): PlayCallOptions => ({
    ...options,
    defense,
  });

  const saveFormation = () => {
    // Saving closes the bench but keeps `options.formation` plus the generated defensive mirror available for the next play call.
    onOptionsChange(optionsWithDefense());
    setFormationMode(false);
    setActiveMenu("coach");
    setSelected("");
  };

  if (game.PendingConversion?.choice === "choose") {
    return createPortal(
      <section className="conversion-choice" aria-label="Touchdown conversion">
        <strong>Touchdown! Choose your try</strong>
        <p>{selectedPlayType === "field-goal" ? "Kicking units are automatically set. Snap to attempt the extra point." : "The scoring team keeps possession for this untimed attempt."}</p>
        <button
          type="button"
          disabled={disabled}
          onClick={() => selectedPlayType === "field-goal" ? onSnap?.() : onPlayTypeChange?.("field-goal")}
        >
          {selectedPlayType === "field-goal" ? "Snap Extra Point" : "Extra Point (27 yards)"}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onAction("Two Point", optionsWithDefense())}
        >
          Go for 2
        </button>
      </section>,
      conversionPortal ?? document.body,
    );
  }
  return (
    <div className="control-panel play-caller radial-play-caller">
      <div
        className="radial-control-dock"
        aria-label={`${offenseTeam} controls`}
      >
        <div className="radial-control-group">
          <button
            className={`radial-control-button ${activeMenu === "coach" ? "active" : ""}`}
            type="button"
            aria-expanded={activeMenu === "coach"}
            onClick={() =>
              setActiveMenu(activeMenu === "coach" ? null : "coach")
            }
          >
            <span className="radial-control-icon" aria-hidden="true">
              👤
            </span>
            <span className="radial-control-label">Coach</span>
          </button>
          {activeMenu === "coach" && (
            <div className="radial-flyout coach-flyout">
              <button
                type="button"
                disabled={disabled || positioningLocked}
                title={positioningLocked ? "Hurry Up: personnel locked until a timeout or completed snap" : "Set personnel"}
                onClick={() => {
                  setActiveMenu(null);
                  setFormationMode(!activeFormationMode);
                }}
              >
                Personnel
              </button>
              <button type="button" disabled={Boolean(game.PendingConversion)} onClick={() => setModal("clock")}>
                Clock Management
              </button>
              <button type="button" onClick={() => setModal("roster")}>
                Roster Details
              </button>
              <button
                type="button"
                disabled={disabled || Boolean(game.PendingConversion) || currentTimeouts <= 0}
                onClick={() => onAction("Timeout", optionsWithDefense())}
              >
                Call Timeout
              </button>
            </div>
          )}
        </div>
        <div className="radial-control-group">
          <button
            className={`radial-control-button ${activeMenu === "play" ? "active" : ""}`}
            type="button"
            aria-expanded={activeMenu === "play"}
            onClick={() =>
              setActiveMenu(activeMenu === "play" ? null : "play")
            }
          >
            <span className="radial-control-icon" aria-hidden="true">
              ✕○
            </span>
            <span className="radial-control-label">Call Play</span>
          </button>
          {activeMenu === "play" && (
            <div className="radial-flyout play-flyout">
              <button
                disabled={disabled || !validFormation || runners.length === 0}
                onClick={() => choosePlay("run")}
                type="button"
              >
                Run
              </button>
              <button
                disabled={disabled || !validFormation}
                onClick={() => choosePlay("pass")}
                type="button"
              >
                Pass
              </button>
              {!pendingPointAfter && <button
                disabled={disabled}
                onClick={() => choosePlay("field-goal")}
                type="button"
              >
                Field Goal
              </button>}
              {canPunt && !pendingPointAfter && (
                <button
                  disabled={disabled}
                  onClick={() => choosePlay("punt")}
                  type="button"
                >
                  Punt
                </button>
              )}
              {canKickoff && (
                <>
                  <button
                    disabled={disabled}
                    onClick={() => onAction("Kickoff", optionsWithDefense())}
                    type="button"
                  >
                    Kickoff
                  </button>
                  <button
                    disabled={disabled}
                    onClick={() => onAction("Onside", optionsWithDefense())}
                    type="button"
                  >
                    Onside
                  </button>
                </>
              )}

            </div>
          )}
        </div>
        <div className="radial-control-group">
          <button
            className={`radial-control-button snap-ball-button ${selectedPlayType ? "play-called" : ""}`}
            type="button"
            disabled={disabled || !canSnap}
            onClick={onSnap}
            aria-label={snapLabel}
            title={!selectedPlayType ? "Call a play first" : !canSnap ? "Finish setting up the play" : snapLabel}
          >
            <span className="radial-control-icon" aria-hidden="true">🏈</span>
            <span className="radial-control-label">{snapLabel}</span>
          </button>
        </div>
      </div>
      <FloatingPersonnelBench open={activeFormationMode && !positioningLocked}>
        {substitutionsLocked && <p className="personnel-bench-help">No Huddle: move fielded players between positions; bench substitutions are locked until a timeout or a change of clock mode.</p>}
          <div
            className={`bench bench-ten-wide ${selectedFieldPlayer && !substitutionsLocked ? "remove-target" : ""}`}
            onClick={(event) => {
              if (substitutionsLocked || event.currentTarget !== event.target || !selectedFieldPlayer)
                return;

              const nextFormation = Object.fromEntries(
                Object.entries(formation).filter(
                  ([, player]) => player !== selectedFieldPlayer,
                ),
              ) as Partial<Record<FormationSlot, string>>;

              setOpt({ formation: nextFormation, routes: {}, reads: {} });
              setSelected("");
              onSelectedFormationPlayerChange?.("");
            }}
            role={selectedFieldPlayer && !substitutionsLocked ? "button" : undefined}
            tabIndex={selectedFieldPlayer && !substitutionsLocked ? 0 : undefined}
            aria-label={
              selectedFieldPlayer
                ? `Remove ${selectedFieldPlayer} from the field`
                : "Offensive bench players"
            }
            onKeyDown={(event) => {
              if (
                substitutionsLocked || !selectedFieldPlayer ||
                (event.key !== "Enter" && event.key !== " ")
              )
                return;
              event.preventDefault();

              const nextFormation = Object.fromEntries(
                Object.entries(formation).filter(
                  ([, player]) => player !== selectedFieldPlayer,
                ),
              ) as Partial<Record<FormationSlot, string>>;

              setOpt({ formation: nextFormation, routes: {}, reads: {} });
              setSelected("");
              onSelectedFormationPlayerChange?.("");
            }}
          >
            {bench.map((p) => (
              <button
                type="button"
                disabled={disabled || substitutionsLocked}
                onClick={() => {
                  const benchPlayerName = nameOf(p);
                  if (selectedFieldPlayer) {
                    const replaceSlot = Object.entries(formation).find(
                      ([, player]) => player === selectedFieldPlayer,
                    )?.[0] as FormationSlot | undefined;
                    if (replaceSlot) {
                      setOpt({
                        formation: {
                          ...formation,
                          [replaceSlot]: benchPlayerName,
                        },
                        routes: {},
                        reads: {},
                      });
                      setSelected("");
                      onSelectedFormationPlayerChange?.("");
                      return;
                    }
                  }
                  setSelected(
                    selectedBenchPlayer === benchPlayerName
                      ? ""
                      : benchPlayerName,
                  );
                }}
                className={`player-item ${selectedBenchPlayer === nameOf(p) ? "selected" : ""}`}
                key={nameOf(p)}
              >
                <PlayerBubble name={nameOf(p)} player={p} />
                <span className="player-name">
                  {nameOf(p)} - {posOf(p)}
                </span>
              </button>
            ))}
          </div>
          <div className="formation-actions">
            <button
              type="button"
              onClick={() => {
                setFormationMode(false);
                setActiveMenu("coach");
                setSelected("");
              }}
            >
              Exit
            </button>
            <button type="button" onClick={saveFormation}>
              Save Formation
            </button>
          </div>
      </FloatingPersonnelBench>
      {modal === "routes" && (
        <ControlModal wide onClose={() => setModal(null)}>
          <h3>Receiver Routes</h3>
          <div className="eligible-receiver-list">
            <span>Eligible receivers:</span>
            {receivers.map(({ slot, player }) => (
              <button
                type="button"
                draggable
                onDragStart={(e) =>
                  e.dataTransfer.setData("text/plain", player)
                }
                onClick={() => setDetail(detail === player ? "" : player)}
                className="eligible-receiver-chip"
                key={`${slot}-${player}`}
              >
                <PlayerBubble small name={player} player={byName(player)} />
                <span>
                  {slot}: {player}
                </span>
              </button>
            ))}
          </div>
          <div className="routes-board">
            {ROUTES.map((r) => (
              <div className="route-zone" key={r}>
                <span>{r}</span>
                {READS.map((read, readIndex) => (
                  <div
                    className="route-read-lane"
                    key={read}
                    style={{ left: `${readIndex * 20}%`, width: "20%" }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) =>
                      setRouteAndRead(
                        e.dataTransfer.getData("text/plain"),
                        r,
                        readIndex,
                      )
                    }
                  >
                    <span className="route-read-label">{read}</span>
                  </div>
                ))}
                {receivers.map(({ player }) => {
                  const route = routes[player] || "Short";
                  const readIndex = Math.max(
                    0,
                    READS.indexOf(reads[player] || READS[0]),
                  );
                  return (
                    route === r && (
                      <button
                        type="button"
                        draggable
                        onDragStart={(e) =>
                          e.dataTransfer.setData("text/plain", player)
                        }
                        onClick={() =>
                          setDetail(detail === player ? "" : player)
                        }
                        className="player-circle"
                        style={{ left: `calc(${readIndex * 20}% + 10%)` }}
                        key={player}
                      >
                        <span className="read-badge">
                          {route === "No Route"
                            ? ""
                            : reads[player] || READS[readIndex]}
                        </span>
                        <PlayerBubble name={player} player={byName(player)} />
                      </button>
                    )
                  );
                })}
              </div>
            ))}
          </div>
          {detail && (
            <div className="player-detail">
              <h4>{detail}</h4>
              <div>Size: {trait(byName(detail), "size")}</div>
              <div>Speed: {trait(byName(detail), "speed")}</div>
              <div>RR: {trait(byName(detail), "routeRunning")}</div>
              <div>JMP: {trait(byName(detail), "jump")}</div>
              <div>HND: {trait(byName(detail), "hands")}</div>
            </div>
          )}
          <div className="read-summary">
            <div className="summary-title">Read Summary:</div>
            {READS.map((r) => {
              const player = Object.keys(reads).find((p) => reads[p] === r);
              return (
                <div className="summary-row" key={r}>
                  <span className="summary-label">{r}:</span>
                  <span>
                    {player ? `${player} - ${routes[player] || ""}` : ""}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="formation-actions">
            <button onClick={() => setOpt({ routes: {}, reads: {} })}>
              Clear
            </button>
            <button onClick={() => setModal(null)}>Save</button>
          </div>
        </ControlModal>
      )}
      {modal === "roster" && (
        <ControlModal full onClose={() => setModal(null)}>
          <RosterDetails roster={roster} />
        </ControlModal>
      )}
      {modal === "run" && (
        <ControlModal onClose={() => setModal(null)}>
          <h3>Run Play</h3>
          <div className="rusher-options">
            {runners.map((r) => (
              <button
                className={`rusher-option ${
                  (options.runner || runners[0]) === r ? "selected" : ""
                }`}
                onClick={() => setOpt({ runner: r })}
                type="button"
                key={r}
              >
                <PlayerBubble name={r} player={byName(r)} />
                <span>{r}</span>
              </button>
            ))}
          </div>
          <button
            disabled={disabled || !validFormation}
            onClick={() => {
              setModal(null);
              setOpt({ runner: options.runner || runners[0] });
              choosePlay("run");
            }}
          >
            Select Run
          </button>
        </ControlModal>
      )}
      {modal === "clock" && (
        <ControlModal onClose={() => setModal(null)}>
          <h3>Manage Clock</h3>
          <p className="clock-management-note">{game.ClockRunning ? "Clock running: runoff is applied once when the next play is selected." : "Clock stopped: no between-play runoff."}</p>
          {game.PreparedPlay && <p className="clock-management-note">Runoff is already settled for this snap. Clock management can change after the play.</p>}
          <div className="clock-options">
            {CLOCK_MODES.map((c) => (
              <button
                disabled={disabled || (Boolean(game.PreparedPlay) && Boolean(game.ClockRunning))}
                className={options.clockMode === c ? "active" : ""}
                onClick={() =>
                  setOpt({ clockMode: c as PlayCallOptions["clockMode"] })
                }
                key={c}
              >
                {c}
              </button>
            ))}
            <button disabled={disabled} onClick={() => { setModal(null); choosePlay("spike"); }}>
              Spike Ball
            </button>
            <button disabled={disabled} onClick={() => { setModal(null); choosePlay("kneel"); }}>Kneel</button>
          </div>
        </ControlModal>
      )}
    </div>
  );
}
