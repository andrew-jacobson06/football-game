import { useId } from 'react';
import type { LeagueGame } from './types';
import { formatBallOnForPoss } from './leagueMappers';
import './BroadcastView.css';
import { miniFieldGeometry } from './fieldPosition';
export function MiniGameField({ game, onOpen }: { game: LeagueGame; onOpen: () => void }) {
  const id = useId().replace(/:/g, ''), { ball, start, firstDown, direction } = miniFieldGeometry(game);
  const x = (yard: number) => 60 + yard * 8;
  return <button type="button" className="mini-game-field" onClick={onOpen} aria-label={`Open game field. Ball on ${formatBallOnForPoss(game.BallOn, game.Possession)}. ${(ball - start) * direction} yard drive.`}>
    <svg viewBox="0 0 920 190" role="img" aria-label="Field position and current drive">
      <defs><marker id={`drive-${id}`} markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7Z" fill="#ffffff" /></marker></defs>
      <rect x="1" y="1" width="918" height="188" rx="12" fill="#21583a" stroke="#ffffff" strokeWidth="2" />
      <rect x="2" y="2" width="58" height="186" rx="10" fill="#173c2a" /><rect x="860" y="2" width="58" height="186" rx="10" fill="#173c2a" />
      <text x="31" y="98" textAnchor="middle" fill="#ffffff" fontSize="16" transform="rotate(-90 31 98)">{game.Home}</text>
      <text x="890" y="98" textAnchor="middle" fill="#ffffff" fontSize="16" transform="rotate(90 890 98)">{game.Away}</text>
      {Array.from({ length: 11 }, (_, i) => <g key={i}><line x1={x(i * 10)} x2={x(i * 10)} y1="12" y2="178" stroke="#ffffff" strokeOpacity=".6" />
        {i > 0 && i < 10 && <text x={x(i * 10)} y="30" textAnchor="middle" fill="#ffffff" fontSize="14">{i <= 5 ? i * 10 : 100 - i * 10}</text>}</g>)}
      <line data-testid="first-down-line" x1={x(firstDown)} x2={x(firstDown)} y1="8" y2="182" stroke="#ffd43b" strokeWidth="4" />
      <line data-testid="scrimmage-line" x1={x(ball)} x2={x(ball)} y1="8" y2="182" stroke="#44aaff" strokeWidth="4" />
      <rect x={Math.min(x(start), x(ball))} y="77" width={Math.max(3, Math.abs(x(ball) - x(start)))} height="36" rx="6" fill="#ffffff" fillOpacity=".2" />
      <line data-testid="drive-arrow" x1={x(start)} x2={x(ball) + direction * 4} y1="95" y2="95" stroke="#ffffff" strokeWidth="4" markerEnd={`url(#drive-${id})`} />
      <ellipse cx={x(ball)} cy="95" rx="11" ry="7" fill="#9b561c" stroke="#ffffff" strokeWidth="2" transform={`rotate(-30 ${x(ball)} 95)`} />
    </svg><span><b>Open broadcast</b><small>Blue: ball · Gold: first down · Arrow: current drive</small><strong>↗</strong></span>
  </button>;
}
