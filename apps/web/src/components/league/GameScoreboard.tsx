import { TouchdownBanner } from "./TouchdownBanner";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { LeagueGame, LeagueTeam } from "./types";
import { formatClock, formatQuarter, formatDownDistance, formatBallOnForPoss } from "./leagueMappers";
import type { Drive } from "./driveSummary";
import { scoreboardTeam } from "./scoreboardTeam";

function TimeoutDots({ team, onTimeout, disabled, max }: {
  team: ReturnType<typeof scoreboardTeam>; onTimeout?: () => void; disabled: boolean; max: number;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [open]);
  return <div ref={root} className="scoreboard-timeout-control">
    <button type="button" className="game-scoreboard__timeouts" disabled={disabled || !onTimeout}
      aria-label={`${team.abbreviation}: ${team.timeouts} timeouts remaining`} aria-expanded={open}
      onClick={() => setOpen(value => !value)}>
      {Array.from({ length: max }, (_, index) => <span key={index} aria-hidden="true"
        className={`game-scoreboard__timeout${index < team.timeouts ? " game-scoreboard__timeout--available" : ""}`} />)}
    </button>
    {open && <div className={`scoreboard-timeout-popup${team.timeouts === 0 ? " is-empty" : ""}`} role="dialog" aria-label={`${team.abbreviation} timeout`}>
      <p>{team.abbreviation} · {team.timeouts} remaining</p>
      <button type="button" disabled={disabled || team.timeouts === 0} onClick={() => { setOpen(false); onTimeout?.(); }}>
        {team.timeouts > 0 ? "Call Timeout?" : "No Timeouts Remaining"}
      </button>
    </div>}
  </div>;
}

function ScoreboardTeam({
  team,
  side,
  possession,
  trailing,
  onTimeout,
  timeoutsDisabled,
  maxTimeouts,
}: {
  team: ReturnType<typeof scoreboardTeam>;
  side: "home" | "away";
  possession: boolean;
  trailing: boolean;
  onTimeout?: () => void;
  timeoutsDisabled: boolean;
  maxTimeouts: number;
}) {
  const [failedLogo, setFailedLogo] = useState("");
  return (
    <div
      className={`game-scoreboard__team game-scoreboard__team--${side}`}
      aria-label={team.fullName}
    >
      {team.logo && failedLogo !== team.logo ? (
        <img
          className="game-scoreboard__logo"
          src={team.logo}
          alt={`${team.fullName} logo`}
          onError={() => setFailedLogo(team.logo)}
        />
      ) : (
        <span
          className="game-scoreboard__logo game-scoreboard__logo--fallback"
          role="img"
          aria-label={`${team.fullName} logo`}
        >
          {team.abbreviation}
        </span>
      )}
      <div className="game-scoreboard__identity">
        <span className="game-scoreboard__name">{team.fullName}</span>
        <abbr className="game-scoreboard__abbreviation" title={team.fullName}>
          {team.abbreviation}
        </abbr>
      </div>
      <div className="game-scoreboard__meta">
        <span className="game-scoreboard__record">{team.record}</span>
        <TimeoutDots team={team} onTimeout={onTimeout} disabled={timeoutsDisabled} max={maxTimeouts} />
      </div>
      <div
        className={`game-scoreboard__score-line${trailing ? " game-scoreboard__score-line--trailing" : ""}`}
      >
        <span className="game-scoreboard__score">{team.score}</span>
        {possession && (
          <span
            className="game-scoreboard__possession"
            role="img"
            aria-label="Possession"
          />
        )}
      </div>
    </div>
  );
}

export function GameScoreboard({
  game,
  home,
  away,
  touchdown,
  scoringLabel,
  onTouchdownComplete,
  onTimeout,
  timeoutsDisabled = false,
  broadcast = false,
  drive,
}: {
  game: LeagueGame;
  home?: LeagueTeam;
  away?: LeagueTeam;
  touchdown?: "Home" | "Away" | null;
  scoringLabel?: "TOUCHDOWN" | "FIELD GOAL" | "SAFETY";
  onTouchdownComplete?: () => void;
  onTimeout?: (side: "Home" | "Away") => void;
  timeoutsDisabled?: boolean;
  broadcast?: boolean;
  drive?: Pick<Drive, "possession" | "playsCount" | "yards" | "duration">;
}) {
  const homeTeam = scoreboardTeam(game, "Home", home),
    awayTeam = scoreboardTeam(game, "Away", away);
  const final = /^(FINAL|F)$/i.test(String(game.Qtr));
  const styles = {
    "--scoreboard-home-color": homeTeam.primaryColor,
    "--scoreboard-away-color": awayTeam.primaryColor,
    "--scoreboard-possession-color": (game.Possession === "Home" ? homeTeam : awayTeam).primaryColor === "transparent" ? "var(--accent-red)" : (game.Possession === "Home" ? homeTeam : awayTeam).primaryColor,
    "--scoreboard-possession-ink": (game.Possession === "Home" ? homeTeam : awayTeam).secondaryColor,
  } as CSSProperties;
  return (
    <div
      className={`scoreboard game-scoreboard${broadcast ? " game-scoreboard--broadcast" : ""}`}
      style={styles}
      aria-label="Game scoreboard"
    >
      {touchdown && onTouchdownComplete && (
        <TouchdownBanner
          side={touchdown}
          label={scoringLabel}
          logo={(touchdown === "Home" ? homeTeam : awayTeam).logo}
          abbreviation={
            (touchdown === "Home" ? homeTeam : awayTeam).abbreviation
          }
          primary={(touchdown === "Home" ? homeTeam : awayTeam).primaryColor}
          secondary={
            (touchdown === "Home" ? homeTeam : awayTeam).secondaryColor
          }
          onDone={onTouchdownComplete}
        />
      )}
      {broadcast && drive && <div className="game-scoreboard__drive" aria-label="Current drive">
        <span className="game-scoreboard__drive-label">Current Drive <b>{String((drive.possession === "Home" ? home : away)?.Name ?? (drive.possession === "Home" ? homeTeam : awayTeam).abbreviation)}</b></span>
        <span><b>{drive.playsCount}</b> plays</span><span><b>{drive.yards}</b> yards</span><strong>{formatClock(drive.duration)}</strong>
      </div>}
      <ScoreboardTeam
        team={homeTeam}
        side="home"
        onTimeout={onTimeout ? () => onTimeout("Home") : undefined}
        timeoutsDisabled={timeoutsDisabled}
        maxTimeouts={Number(game.Qtr) >= 5 || game.Overtime ? 1 : 3}
        possession={game.Possession === "Home"}
        trailing={final && Number(game.HomeScore) < Number(game.AwayScore)}
      />
      <div className="game-scoreboard__status" aria-live="polite">
        {broadcast && !final && <strong className="game-scoreboard__down">{game.PendingConversion ? "CONVERSION" : final ? "FINAL" : formatDownDistance(game.Down, game.Distance, game.BallOn, game.Possession)}</strong>}
        <div className={broadcast ? "game-scoreboard__details" : "game-scoreboard__default-details"}>
        <span className="game-scoreboard__period">
          {game.PendingConversion
            ? "Conversion"
            : final
              ? "Final"
              : Number(game.Qtr) > 0
                ? formatQuarter(game.Qtr)
                : broadcast ? "PRE" : "Pre-game"}
        </span>
        {!final && !game.PendingConversion && (
          <span className="game-scoreboard__clock">
            {formatClock(game.Time)}
          </span>
        )}
        {broadcast && !final && !game.PendingConversion && <span className="game-scoreboard__ball" aria-label={`Ball on ${formatBallOnForPoss(game.BallOn, game.Possession)}`}>{formatBallOnForPoss(game.BallOn, game.Possession)}</span>}
        </div>
      </div>
      <ScoreboardTeam
        team={awayTeam}
        side="away"
        onTimeout={onTimeout ? () => onTimeout("Away") : undefined}
        timeoutsDisabled={timeoutsDisabled}
        maxTimeouts={Number(game.Qtr) >= 5 || game.Overtime ? 1 : 3}
        possession={game.Possession === "Away"}
        trailing={final && Number(game.AwayScore) < Number(game.HomeScore)}
      />
    </div>
  );
}
