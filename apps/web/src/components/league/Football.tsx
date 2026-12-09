import "./Football.css";

/** A symmetrical ball; flight direction rotates the whole skin without deforming it. */
export function Football({ motion = "idle" }: { motion?: "idle" | "spiral" | "tumble" }) {
  return <span className="game-football" data-motion={motion} aria-hidden="true">
    <svg viewBox="0 0 64 40" preserveAspectRatio="xMidYMid meet" className="game-football__skin">
      <g className="game-football__trail" fill="none" stroke="#fff4df" strokeLinecap="round">
        <path d="M-25 20H10" strokeWidth="3" opacity=".32"/>
        <path d="M-14 12H8M-14 28H8" strokeWidth="1.5" opacity=".18"/>
      </g>
      <path d="M3 20C16-1 48-1 61 20C48 41 16 41 3 20Z" fill="#a45a30" stroke="#462a1b" strokeWidth="2" strokeLinejoin="round"/>
      <g className="game-football__laces" fill="none" stroke="#fff4df" strokeWidth="2" strokeLinecap="round">
        <path d="M22 20H42M24 16V24M29 16V24M35 16V24M40 16V24"/>
      </g>
    </svg>
  </span>;
}
