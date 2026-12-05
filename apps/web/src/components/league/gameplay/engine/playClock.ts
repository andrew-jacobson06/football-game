export function parseGameClockSeconds(value: unknown): number | null {
  if (value == null || String(value).trim() === "") return null;
  const parts = String(value).split(":").map(Number);
  const result =
    parts.length === 2
      ? parts[0] * 60 + parts[1]
      : parts.length === 1
        ? parts[0]
        : NaN;
  return Number.isFinite(result) && result >= 0 && result <= 900
    ? result
    : null;
}

/** Game-clock seconds consumed, including a reset to 15:00 at a period boundary.
 * Missing/invalid clocks stay unknown; never infer a duration from the next play.
 */
export function elapsedPlaySeconds(
  before: { period: unknown; seconds: unknown },
  after: { period: unknown; seconds: unknown },
): number | null {
  const period = (value: unknown) => {
    const text = String(value).trim().toUpperCase();
    const overtime = /^(\d*)OT$/.exec(text);
    const result = overtime ? 4 + Number(overtime[1] || 1) : Number(text);
    return Number.isInteger(result) && result > 0 ? result : null;
  };
  const start = parseGameClockSeconds(before.seconds),
    end = parseGameClockSeconds(after.seconds),
    first = period(before.period);
  const last = /^(FINAL|F)$/i.test(String(after.period).trim())
    ? first
    : period(after.period);
  if (
    start === null ||
    end === null ||
    first === null ||
    last === null ||
    last < first ||
    last > first + 1
  )
    return null;
  const elapsed = (last - first) * 900 + start - end;
  return elapsed >= 0 && elapsed <= 900 ? elapsed : null;
}

const finite = (value: number) => Number.isFinite(value) ? value : 0;
const nonnegative = (value: number) => Math.max(0, finite(value));
const randomSeconds = (min: number, max: number, random: () => number) => min + Math.floor(random() * (max - min + 1));
/** Movement time uses credited yards and the runner's effective Speed trait. */
export function runningSeconds(yards: number, speed: number) {
  return Math.abs(finite(yards)) / 6 * (60 / (Number.isFinite(speed) && speed > 0 ? speed : 50));
}
export function runPlaySeconds(yards: number, speed: number, jukes = 0, trucks = 0, random: () => number = Math.random) {
  return randomSeconds(2, 4, random) + runningSeconds(yards, speed) + nonnegative(jukes) + nonnegative(trucks);
}
export function passPlaySeconds(timeToThrow: number, airYards: number, yac: number, receiverSpeed: number) {
  // Air yards stay signed, as in the supplied formula (including quick screens).
  return Math.max(0, nonnegative(timeToThrow) + finite(airYards) / 15 + runningSeconds(yac, receiverSpeed));
}
export function sackPlaySeconds(timeToPressure: number, random: () => number = Math.random) {
  return nonnegative(timeToPressure) + randomSeconds(3, 6, random);
}
export function scramblePlaySeconds(decisionTime: number, yards: number, speed: number, jukes = 0, trucks = 0) {
  return nonnegative(decisionTime) + 1 + runningSeconds(yards, speed) + nonnegative(jukes) + nonnegative(trucks);
}
