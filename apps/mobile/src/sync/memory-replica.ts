import type { PantryItem, ShoppingItem } from '@/domain/types';

import { planApply } from './apply-rule';
import type { MemoryOutbox } from './memory-outbox';
import { docKey, type LocalReplica, type RemoteDoc } from './types';

/** LocalReplica kept in memory. Used in tests and as a reference for the SQLite one. */
export class MemoryReplica implements LocalReplica {
  readonly rows = new Map<string, PantryItem | ShoppingItem>();
  cursor = 0;

  constructor(private readonly outbox: MemoryOutbox) {}

  async getCursor() {
    return this.cursor;
  }

  async setCursor(ms: number) {
    this.cursor = ms;
  }

  async apply(docs: RemoteDoc[]) {
    let changed = 0;
    for (const doc of docs) {
      const key = docKey(doc.entity, doc.id);
      const hasLocalOp = this.outbox.ops.some((op) => op.entity === doc.entity && op.entityId === doc.id);
      const action = planApply(this.rows.get(key) ?? null, doc, hasLocalOp);
      if (action === 'skip') continue;
      if (action === 'delete') this.rows.delete(key);
      else if (doc.item) this.rows.set(key, doc.item);
      changed++;
    }
    return changed;
  }
}
