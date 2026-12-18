import type { OutboxOp } from './types';

/**
 * Pending ops that can be sent now, oldest first.
 * An op waiting for its retry time blocks newer ops of the same entity,
 * so the server never sees a change to an item before an older one.
 */
export function selectDue(ops: OutboxOp[], now: number): OutboxOp[] {
  const blocked = new Set<string>();
  const due: OutboxOp[] = [];
  const pending = ops
    .filter((op) => op.status === 'pending')
    .sort((a, b) => a.createdAt - b.createdAt);

  for (const op of pending) {
    const key = `${op.entity}:${op.entityId}`;
    if (blocked.has(key)) continue;
    if (op.nextAttemptAt > now) {
      blocked.add(key);
      continue;
    }
    due.push(op);
  }
  return due;
}
