import type { DefensiveAssignment, EngineContext } from './types';
import { playerName, teamPlayers } from './utils';

/** A roster is not a lineup: only assigned defenders can make this play. */
export function defendersOnField(ctx: EngineContext, team: string, assignments: readonly DefensiveAssignment[]) {
  const names = new Set(assignments.map(assignment => assignment.player));
  return teamPlayers(ctx, team).filter(player => names.has(playerName(player)));
}

export function requireDefenderOnField(ctx: EngineContext, team: string, assignments: readonly DefensiveAssignment[], name: string) {
  if (!defendersOnField(ctx, team, assignments).some(player => playerName(player) === name))
    throw new Error(`Cannot credit ${name}: player is not on the field for ${team}.`);
}
