import crypto from 'node:crypto';
import type { Assignment, Participant } from './types.js';

function shuffleInPlace<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * Generates a valid Secret Santa derangement using randomized backtracking with
 * Minimum Remaining Values (MRV) ordering so exclusions are respected deterministically
 * whenever a valid matching exists.
 */
export function generateSecretSantaAssignments(participants: Participant[]): Assignment[] {
  if (participants.length < 2) {
    throw new Error('Se necesitan al menos 2 participantes para realizar el sorteo.');
  }

  const allowedByGiver = new Map<string, string[]>();
  for (const giver of participants) {
    const excluded = new Set(giver.excludedIds);
    excluded.add(giver.id);
    const candidates = participants
      .filter((candidate) => !excluded.has(candidate.id))
      .map((candidate) => candidate.id);

    if (candidates.length === 0) {
      throw new Error(
        `No hay destinatarios posibles para "${giver.name}" debido a las exclusiones configuradas.`
      );
    }
    allowedByGiver.set(giver.id, shuffleInPlace(candidates));
  }

  const giverOrder = [...participants]
    .sort((a, b) => (allowedByGiver.get(a.id)?.length ?? 0) - (allowedByGiver.get(b.id)?.length ?? 0))
    .map((p) => p.id);

  const usedReceivers = new Set<string>();
  const chosen = new Map<string, string>();

  function backtrack(index: number): boolean {
    if (index === giverOrder.length) {
      return true;
    }

    const giverId = giverOrder[index];
    const candidates = allowedByGiver.get(giverId) ?? [];

    for (const receiverId of candidates) {
      if (usedReceivers.has(receiverId)) continue;
      usedReceivers.add(receiverId);
      chosen.set(giverId, receiverId);

      if (backtrack(index + 1)) {
        return true;
      }

      chosen.delete(giverId);
      usedReceivers.delete(receiverId);
    }

    return false;
  }

  if (!backtrack(0)) {
    throw new Error(
      'No fue posible generar un sorteo válido con las exclusiones actuales. Revisa las restricciones entre participantes.'
    );
  }

  return participants.map((p) => ({
    giverId: p.id,
    receiverId: chosen.get(p.id)!,
  }));
}
