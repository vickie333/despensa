import { selectDue } from './select-due';
import type { OutboxOp, OutboxStore } from './types';

/** OutboxStore kept in memory. Used in tests and as a reference for the SQLite one. */
export class MemoryOutbox implements OutboxStore {
  ops: OutboxOp[] = [];

  add(op: OutboxOp) {
    this.ops.push(op);
  }

  /** Queues an op like the SQLite `enqueue`: unsent and failed ops for the same item are dropped. */
  enqueue(op: OutboxOp) {
    this.ops = this.ops.filter(
      (queued) =>
        queued.entity !== op.entity ||
        queued.entityId !== op.entityId ||
        (queued.status === 'pending' && queued.attempts > 0),
    );
    this.ops.push(op);
  }

  async due(now: number) {
    return selectDue(this.ops, now);
  }

  async markDone(id: string) {
    this.ops = this.ops.filter((op) => op.id !== id);
  }

  async markRetry(id: string, attempts: number, nextAttemptAt: number, error: string) {
    this.update(id, { attempts, nextAttemptAt, lastError: error });
  }

  async markFailed(id: string, error: string) {
    this.update(id, { status: 'failed', lastError: error });
  }

  private update(id: string, patch: Partial<OutboxOp>) {
    this.ops = this.ops.map((op) => (op.id === id ? { ...op, ...patch } : op));
  }
}
