import { useEffect, useMemo, useRef, useState } from 'react';
import { getGameReplay } from '../../api/client';
import { AppSelect } from '../ui/AppSelect';
import GameField from './GameField';
import { BroadcastView } from './BroadcastView';
import { GameScoreboard } from './GameScoreboard';
import { FormattedPlayText } from './FormattedPlayText';
import { playText } from './playDescription';
import { groupPlaysByDrive, isClockRunoff, currentBroadcastDrive } from './driveSummary';
import { buildReplayFrames, replayDriveTarget, recordedSituationPlan } from './replayFrames';
import { parseSeasonWeek } from './seasonWeeks';
import type { LeagueGame, LeagueTeam } from './types';
import './GameReplay.css';

export function GameReplay({ game, home, away, onClose, playId }: {
  game: LeagueGame; home?: LeagueTeam; away?: LeagueTeam; onClose: () => void; playId?: string;
}) {
  const [plays, setPlays] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0), [index, setIndex] = useState(0), [revision, setRevision] = useState(0);
  const [transitioning, setTransitioning] = useState(false);
  const [waitingForSnap, setWaitingForSnap] = useState(false);
  const pendingSnap = useRef<{ key: string; resolve: () => void } | null>(null);
  const [playing, setPlaying] = useState(true), [settled, setSettled] = useState(false), [gap, setGap] = useState(1500);
  const playingRef = useRef(playing); playingRef.current = playing;
  const activeFrame = useRef(''), close = useRef(onClose); close.current = onClose;
  activeFrame.current = `${index}-${revision}`;
  useEffect(() => () => { activeFrame.current = 'closed'; pendingSnap.current?.resolve(); pendingSnap.current = null; }, []);
  useEffect(() => {
    let active = true;
    getGameReplay(game.GameId).then(result => { if (!Array.isArray(result.plays)) throw new Error('Replay data is unavailable. Please try again.'); if (active) { setPlays(result.plays); setLoading(false); } })
      .catch(reason => { if (active) { setError(reason instanceof Error ? reason.message : String(reason)); setLoading(false); } });
    return () => { active = false; };
  }, [game.GameId, attempt]);
  const allFrames = useMemo(() => buildReplayFrames(game, plays), [game, plays]);
  const frames = useMemo(() => playId ? allFrames.filter(frame => frame.id === playId || frame.play.touchdownPlayId === playId) : allFrames, [allFrames, playId]);
  const starts = useMemo(() => groupPlaysByDrive(plays, game).map(drive => frames.findIndex(frame => frame.id === String(drive.plays.find(play => !isClockRunoff(play))?.playid))).filter(index => index >= 0), [plays, game, frames]);
  const frame = frames[index], complete = settled && index === frames.length - 1;
  const previousDrive = replayDriveTarget(starts, index, 'previous'), nextDrive = replayDriveTarget(starts, index, 'next');
  const moveTo = (next: number) => {
    pendingSnap.current?.resolve(); pendingSnap.current = null;
    setWaitingForSnap(false); setIndex(next); setRevision(value => value + 1); setSettled(false); setTransitioning(false);
  };
  useEffect(() => {
    if (!settled || !frame) return;
    // Finish the play and return to the next formation even when pause was
    // requested mid-play. The snap gate below is the only pause/delay point.
    if (index < frames.length - 1) { setIndex(value => value + 1); setSettled(false); return; }
    if (!playId) { setPlaying(false); return; }
    const timer = window.setTimeout(() => close.current(), 3000);
    return () => window.clearTimeout(timer);
  }, [settled, index, frames.length, frame, playId]);
  useEffect(() => {
    const pending = pendingSnap.current;
    if (!waitingForSnap || !playing || !pending) return;
    const timer = window.setTimeout(() => {
      if (!playingRef.current || pendingSnap.current !== pending || pending.key !== activeFrame.current) return;
      pendingSnap.current = null;
      setWaitingForSnap(false);
      pending.resolve();
    }, gap);
    return () => window.clearTimeout(timer);
  }, [waitingForSnap, playing, gap, index, revision]);
  const snapshot = frame ? settled ? frame.after : frame.before : game;
  const drive = useMemo(() => {
    const rawIndex = frame ? plays.findIndex(play => String(play.playid) === frame.id) : -1;
    return currentBroadcastDrive(plays.slice(0, rawIndex + (settled ? 1 : 0)), snapshot);
  }, [plays, frame, settled, snapshot]);
  const request = useMemo(() => frame ? { id: index + 1, plan: structuredClone(frame.animation ?? recordedSituationPlan(frame)) } : null, [frame, index, revision]);
  const sidebar = <div className="game-replay">
    <span className="game-replay__eyebrow">{playId ? 'Scoring play replay' : 'Full game replay'}</span><h2>{game.Away} at {game.Home}</h2>
    {loading ? <p role="status">Loading saved plays…</p> : error ? <div role="alert"><p>{error}</p><button type="button" onClick={() => { setError(''); setLoading(true); setAttempt(value => value + 1); }}>Try again</button></div>
      : !frames.length ? <p>No saved plays are available for this replay.</p> : <>
      <div className="game-replay__controls" role="group" aria-label="Replay controls">
        {!playId && <><button type="button" disabled={index === 0} onClick={() => moveTo(index - 1)}>Previous play</button>
          <button type="button" disabled={index >= frames.length - 1} onClick={() => moveTo(index + 1)}>Next play</button>
          <button type="button" disabled={previousDrive === null} onClick={() => previousDrive !== null && moveTo(previousDrive)}>Previous drive</button>
          <button type="button" disabled={nextDrive === null} onClick={() => nextDrive !== null && moveTo(nextDrive)}>Next drive</button>
          <button type="button" onClick={() => { if (complete) { moveTo(0); setPlaying(true); } else setPlaying(value => !value); }}>
            {complete ? 'Watch again' : playing ? 'Pause before next snap' : 'Resume'}</button></>}
        <button type="button" onClick={() => { moveTo(0); setPlaying(true); }}>{playId ? 'Replay play' : 'Restart'}</button>
        {!playId && <label>Between plays <AppSelect value={gap} onChange={event => setGap(Number(event.target.value))}>
          <option value={500}>0.5 seconds</option><option value={1500}>1.5 seconds</option><option value={3000}>3 seconds</option>
        </AppSelect></label>}
      </div>
      <div className="game-replay__progress">{!playId && <><label htmlFor="replay-position">Play {index + 1} of {frames.length}</label>
        <input id="replay-position" aria-label="Replay position" type="range" min={0} max={frames.length - 1} value={index} onChange={event => moveTo(Number(event.target.value))} /></>}
        <span role="status">{complete ? playId ? 'Returning to scoring plays in 3 seconds…' : 'Replay complete' : transitioning ? 'Moving to the next line of scrimmage…' : waitingForSnap ? playing ? 'Set at the LOS — next snap shortly…' : 'Paused before snap' : playing ? 'Playing' : 'Finishing the play and returning to the LOS…'}</span></div>
      <div className="game-replay__description" aria-live="polite">
        <p>{waitingForSnap || transitioning ? `${String(frame.play.playtype)} — set up for the next snap.` : settled || !frame.animation ? <FormattedPlayText text={playText(frame.play, frame.before)} /> : `${String(frame.play.playtype)} in progress…`}</p>
        {!frame.animation && <small>No saved field animation for this play. Showing the recorded result.</small>}</div>
    </>}
  </div>;
  return <BroadcastView game={snapshot} onClose={onClose} replay sidebar={sidebar}
    scoreboard={<GameScoreboard broadcast drive={drive} game={snapshot} home={home} away={away} timeoutsDisabled />}>
    {frame && <GameField keepSituationLines animateBetweenPlays key={revision} ballOn={frame.before.BallOn} distance={frame.before.Distance} possession={frame.before.Possession}
      homeTeam={game.Home} awayTeam={game.Away} homeLogo={String(home?.Logo ?? game.HomeLogo ?? '')}
      homeTeamName={String(home?.Name ?? game.Home)} homeTeamLocation={String(home?.Location ?? '')}
      homeTeamPrimaryColor={String(home?.['Primary Color'] ?? '')}
      neutralChampionship={parseSeasonWeek(game.Week) === 'National Championship'}
      onSetupTransitionChange={active => { if (activeFrame.current === `${index}-${revision}`) setTransitioning(active); }}
      onReadyToSnap={() => {
        const key = `${index}-${revision}`;
        if (activeFrame.current !== key) return Promise.resolve();
        return new Promise<void>(resolve => { pendingSnap.current = { key, resolve }; setWaitingForSnap(true); });
      }}
      animationRequest={request} onAnimationComplete={() => { if (activeFrame.current === `${index}-${revision}`) setSettled(true); }} />}
  </BroadcastView>;
}
