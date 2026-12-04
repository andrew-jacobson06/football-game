import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { LeagueGame } from './types';
import { formatBallOnForPoss, formatDownDistance } from './leagueMappers';
import './BroadcastView.css';

/** A persistent field surface: closing it never interrupts a live play save. */
export function BroadcastView({ open = true, onClose, game, scoreboard, children, sidebar, replay = false }: {
  open?: boolean; onClose: () => void; game: LeagueGame; scoreboard: ReactNode;
  children: ReactNode; sidebar?: ReactNode; replay?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null), exit = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    exit.current?.focus();
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close.current(); }
      if (event.key !== 'Tab') return;
      const buttons = [...(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]') ?? [])].filter(el => el.getClientRects().length);
      const first = buttons[0], last = buttons.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', keys);
    return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', keys); previous?.focus(); };
  }, [open]);
  return createPortal(<div ref={root} className={`league-app broadcast-view${sidebar ? ' broadcast-view--sidebar' : ''}`} hidden={!open} role="dialog" aria-modal={open} aria-label={replay ? 'Game replay broadcast' : 'Live game broadcast'}>
    <header className="broadcast-view__header"><button ref={exit} type="button" onClick={onClose}>← Return to Gamecast</button>
      <span><i aria-hidden="true" /> {replay ? 'REPLAY' : /^(FINAL|F)$/i.test(String(game.Qtr)) ? 'FINAL' : 'LIVE'} <b>AFL</b></span></header>
    <div className="broadcast-view__body"><main className="broadcast-view__field">{children}</main>
      {sidebar && <aside className="broadcast-view__sidebar" aria-label="Replay navigation">{sidebar}</aside>}</div>
    <footer className="broadcast-scoreboard"><div className="broadcast-scoreboard__bug">{scoreboard}</div>
      <div className="broadcast-scoreboard__situation"><strong>{game.PendingConversion ? 'CONVERSION' : formatDownDistance(game.Down, game.Distance, game.BallOn, game.Possession)}</strong><span>Ball on {formatBallOnForPoss(game.BallOn, game.Possession)}</span></div></footer>
    <div className="broadcast-view__portals" data-broadcast-portals />
  </div>, document.body);
}
