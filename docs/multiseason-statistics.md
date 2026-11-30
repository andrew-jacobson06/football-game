# Historical season statistics

The stats page lists every season belonging to the selected league, newest first.
Season selection is local to statistics reads; it never changes the league's live
season or the season used by saves, drafts, or advancement.

`GET /api/seasons` returns season IDs, names, numbers, optional display years and
statuses. Statistics reads accept `?seasonId=<id>` with the existing
`X-League-Id` header. Supported reads are players, teams, standings, games,
player-stats, team-season-stats, team-defense-stats, player game logs and team
player stats. Unknown or cross-league season IDs cannot return another league's
data. Omitting the parameter retains the existing current-season behavior.

Season leaderboards aggregate completed regular-season game statistics. Team
leaders use the recorded team_game_stats team IDs. A player's season total may
span teams; team roster statistics include only contributions for that team.
The player game log uses player_game_stats participation and historical team
IDs, not the player's latest roster assignment. Completed postseason games are
shown in their own section and total separately from the regular season.

Offensive game logs use grouped columns for QB (passing/rushing), RB
(rushing/receiving), WR (receiving/rushing), TE (receiving/blocking), and OL
(blocking). Totals sum counts, retain longest plays and recalculate rates from
the summed counts. Passing rating is calculated from completions, attempts,
yards, touchdowns and interceptions; no QBR is invented. Blocking plays and win
percentage use the recorded OL wins/losses. Missing historical game stats are
not reconstructed from current rosters or invented as zero-stat appearances.

No database schema migration is needed: existing season IDs and normalized
player/team game statistics already support this history.

Verification includes API integration coverage for simultaneous old/current
season reads, rejected cross-league access, historical team contributions, and
read-only season selection; game-log unit coverage checks position groups,
longest-play totals, and weighted averages. The UI was checked with controlled
API fixtures at desktop/mobile sizes in both light and dark themes.

## Player Stats tab

`GET /api/players/:playerName/career-stats?scope=regular` returns all completed
season/team stat lines and a career total within the selected league. Use
`scope=playoffs` for postseason totals. A player who changes teams has separate
rows for each historical team. Career GP counts distinct games; longest plays
use maxima, while counting metrics sum. The Stats tab calculates rates from
these counts, shows historical season/year and team logos, and always renders
Passing, Rushing, Receiving and Blocking in positional priority order.
Uncalculated QBR is displayed as unavailable.

The game-log calculation helper is named `gameLogStats.ts` to avoid Windows
resolving the helper instead of the `PlayerGameLog.tsx` component. Component
imports explicitly use `.tsx`.

## Defensive player statistics

The player profile offense/defense toggle controls Overview, its Recent Games,
Game Log, and Stats together. Defensive tables are available for every player,
even when no defensive position is assigned. They show Tackling & Pass Rush,
Pass Defense, Fumbles & Returns, and Defensive Line groups, prioritizing coverage
for DBs and line results for DLs. All recorded defensive fields remain available
regardless of position. Switching sides preserves the current tab and season
filters and uses the already-loaded game/career data.

Game logs now expose deflections, recoveries and return yards/TDs, safeties, and
DL losses in addition to their existing defensive fields. Defensive sacks and
interceptions use defensive columns, never sacks taken or picks thrown. Line
win percentages use summed wins and losses for season/career totals. Half sacks
are preserved. No database migration is required.

## Player Bio and News

Bio uses the selected season's player ratings and shares `PlayerSkillBars` with
the home Players screen. All six existing skill groups are shown. A recorded
zero remains zero; an unavailable skill displays a dash. Loading failures or a
season without ratings do not fall back to another season's skills.

`GET /api/players/:playerName/articles` performs a literal, case-insensitive name
search over published article titles, summaries and markdown bodies across all
seasons of the selected league. It returns matches newest first and excludes
drafts and other leagues. The player News tab presents a stack of cards, with
season/week/publication metadata and expandable bodies using the existing
sanitized article renderer. News does not filter by the Bio/game-log season
selector, so past-season mentions remain visible.

## Live game deflections and pass tracking

The live box score increments Defl for the recorded deflector (the tackler field
on current pass-engine records) and includes it in team totals. Deflections and
interceptions do not award tackles. A broken-up pass remains an incompletion,
including fourth-down plays recorded as TO on Downs. The shared live pass facts
also feed the in-game team completion totals.

Pass timing and pressure facts are already stored in dedicated plays columns:
`time_to_throw` (available pocket time), `time_until_throw` (release time after
the snap, including throwaways), `qb_pressures`, `qb_hits`, `qb_hit_by`, `blitz`,
`blitz_by`, `covering_defender`, and `play_length` (elapsed game-clock seconds).
Pressure/hit fields are 0/1 per play. Sacks and scrambles have no release time;
unknown historical play fields remain NULL. Player aggregates are described below;
broader team pressure/timing aggregates are deferred.


## QB pressure and defender coverage totals

Migration 0009 adds player_game_stats columns `qb_pressures_taken`,
`qb_hits_taken`, `qb_hits` (defensive), `blitzes`, `targets_against`,
`completions_against`, and `yards_against`. The season/career SQL views and API
aggregates include them. Existing summaries are backfilled only from recorded
play facts and participant IDs; existing rushing, passing and defensive totals
are preserved. Historical plays without tracking cannot supply these counts.

Live and saved player stats credit pressure/hits suffered to the QB, hits made
to qb_hit_by, blitzes called to blitz_by (including blocked blitzes), and targets,
completions and yards against to covering_defender. The tackler is not used as
a substitute for the guard. Coverage yards include YAC, counting only completed
passes. Sacks, throwaways, scrambles and conversion attempts add no coverage
targets; pressured scrambles still count as a pressure suffered by the QB.

The new columns appear in game box scores, season leader tables, team player
stats, and player Overview/Game Log/Stats tabs. Broader team metrics such as line
win rate, pressures/hits allowed and pocket timing are left for the upcoming
team-stat work.


Team turnover totals use saved plays for each completed regular-season game in
that league/season, rather than cached zero counters or summed player stats.
Interceptions and lost fumbles count once as both an offensive giveaway and an
opponent takeaway. An offensive recovery (including turnover on downs afterward)
does not count as a takeaway, and conversion plays are excluded. Games without
play history retain their imported turnover summary. Updating/restarting the
API and refreshing Stats is sufficient to display corrected turnover totals;
no extra database repair is required for this read path.
