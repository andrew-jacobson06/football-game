import { useId } from "react";
import "./Football.css";

/** One ball skin for carriers, snaps, passes and kicks. Motion never changes play results. */
export function Football({ motion = "idle" }: { motion?: "idle" | "spiral" | "tumble" }) {
  const id = useId().replace(/:/g, "");
  return <span className="game-football" data-motion={motion} aria-hidden="true">
    <svg viewBox="0 0 64 40" className="game-football__skin">
      <defs><linearGradient id={`leather-${id}`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#ce8851"/><stop offset=".42" stopColor="#a95125"/><stop offset="1" stopColor="#572510"/></linearGradient></defs>
      <path d="M2 20Q15-5 43 5Q56 10 62 20Q48 45 21 35Q8 31 2 20Z" fill={`url(#leather-${id})`} stroke="#3c1c10" strokeWidth="2"/>
      <path d="M4 20Q31 5 60 20M4 20Q31 34 60 20" fill="none" stroke="#713619" strokeWidth="1.3"/>
      <path d="M13 8Q20 20 13 32M51 8Q44 20 51 32" fill="none" stroke="#f8e4bc" strokeWidth="4"/>
      <path d="M23 10Q32 7 41 11" fill="none" stroke="#edb47a" strokeWidth="2" opacity=".7"/>
      <g className="game-football__laces" stroke="#fff2d6" strokeWidth="2" strokeLinecap="round"><path d="M23 18H41M25 14V22M30 14V22M35 14V22M40 14V22"/></g>
    </svg>
  </span>;
}
