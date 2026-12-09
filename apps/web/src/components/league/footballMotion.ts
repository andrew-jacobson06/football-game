/** Snaps twirl in transit; a controlled handoff stays steady. */
export function footballMotionForPhase(playType: string, phaseId: string, arcHeight?: number): "idle" | "spiral" | "tumble" {
  if (/handoff|exchange/i.test(phaseId)) return "idle";
  if (/snap/i.test(phaseId)) return "tumble";
  const airborne = Number(arcHeight) > 0;
  if (playType.toLowerCase() === "pass" && (airborne || /flight|throw/i.test(phaseId)))
    return /^incomplete-/i.test(phaseId) ? "tumble" : "spiral";
  if (/punt|field goal|extra point/i.test(playType) || /fumble|bounce|loose/i.test(phaseId)) return "tumble";
  return "idle";
}
