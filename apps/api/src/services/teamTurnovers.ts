/** Team turnovers are football outcomes, not every possession change.
 * Names remain useful when older normalized fumble/turnover flags are wrong. */
export function teamTurnoverFacts(play: {
  play_type: string; result?: string | null; defense_result?: string | null;
  turnover_type?: string | null; is_conversion?: number | null;
  is_fumble?: number | null; fumble_lost?: number | null;
  actor?: string | null; receiver?: string | null; recoverer?: string | null;
  is_complete?: number | null;
}) {
  if (play.is_conversion) return { interception: false, fumbleLost: false };
  const normalized = (value: unknown) => String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const named = (value: string) => value && !['na', 'none', 'unknown'].includes(value);
  const interception = [play.result, play.defense_result, play.turnover_type]
    .some(value => /^interception$/i.test(String(value ?? '').trim()));
  const fumble = Boolean(play.is_fumble) || /fumble/i.test(`${play.result ?? ''} ${play.defense_result ?? ''}`);
  const recoverer = normalized(play.recoverer);
  const carrier = normalized(/^pass$/i.test(play.play_type) && play.is_complete !== 0 && play.receiver ? play.receiver : play.actor);
  // Current recovery logic chooses the carrier or the defensive tackler.
  // An own recovery on fourth down still is NOT a defensive takeaway.
  const fumbleLost = fumble && !interception && (named(recoverer) && named(carrier)
    ? recoverer !== carrier
    : Boolean(play.fumble_lost) || play.turnover_type === 'fumble');
  return { interception, fumbleLost };
}
