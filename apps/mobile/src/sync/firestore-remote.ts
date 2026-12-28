import {
  collection,
  doc,
  type DocumentData,
  type Firestore,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  runTransaction,
  serverTimestamp,
  startAfter,
  Timestamp,
  where,
} from '@react-native-firebase/firestore';

import { isNewerVersion } from './conflict';
import { fromRemoteData, mapFirestoreError, toRemoteFields } from './firestore-mapping';
import {
  ApiError,
  type EntityType,
  type OutboxOp,
  type PushResult,
  type RemoteApi,
  type RemoteDoc,
} from './types';

const ENTITIES: EntityType[] = ['pantry', 'shopping'];
const PULL_PAGE_SIZE = 500;

/** Wraps each download request, for a caller that limits how long one may take. */
export type RunRequest = <T>(request: Promise<T>) => Promise<T>;

const runAsIs: RunRequest = (request) => request;

/**
 * RemoteApi on Firestore: `users/{uid}/pantry/{id}` and `users/{uid}/shopping/{id}`.
 * Each push is one transaction that applies the last-write-wins rule (`isNewerVersion`);
 * `firestore.rules` enforces the same rule as a backstop.
 */
export class FirestoreRemote implements RemoteApi {
  constructor(
    private readonly firestore: Firestore,
    private readonly getUid: () => string | null,
    private readonly runRequest: RunRequest = runAsIs,
  ) {}

  async push(op: OutboxOp): Promise<PushResult> {
    try {
      const uid = this.requireUid();
      const incoming = toRemoteFields(op);
      const ref = doc(this.firestore, 'users', uid, op.entity, op.entityId);

      return await runTransaction(this.firestore, async (transaction): Promise<PushResult> => {
        const snapshot = await transaction.get(ref);
        const stored = snapshot.exists() ? fromRemoteData(op.entity, op.entityId, snapshot.data()) : null;
        if (stored && !isNewerVersion(incoming, stored)) return { status: 'stale', current: stored };

        // A full replace, so a tombstone never keeps stale item fields.
        transaction.set(ref, { ...incoming, serverUpdatedAt: serverTimestamp() });
        return { status: 'applied' };
      });
    } catch (error) {
      throw mapFirestoreError(error);
    }
  }

  async pull(sinceMs: number): Promise<RemoteDoc[]> {
    try {
      const uid = this.requireUid();
      const docs: RemoteDoc[] = [];
      for (const entity of ENTITIES) {
        docs.push(...(await this.pullCollection(uid, entity, sinceMs)));
      }
      return docs;
    } catch (error) {
      throw mapFirestoreError(error);
    }
  }

  private requireUid(): string {
    const uid = this.getUid();
    if (!uid) throw new ApiError('Signed out', 401);
    return uid;
  }

  /** Reads every doc written after `sinceMs`, page by page. Invalid docs are skipped. */
  private async pullCollection(uid: string, entity: EntityType, sinceMs: number): Promise<RemoteDoc[]> {
    const docs: RemoteDoc[] = [];
    let rejectedCount = 0;
    const entityCollection = collection(this.firestore, 'users', uid, entity);
    let lastSnapshot: QueryDocumentSnapshot<DocumentData, DocumentData> | null = null;

    while (true) {
      const constraints: QueryConstraint[] = [
        where('serverUpdatedAt', '>', Timestamp.fromMillis(sinceMs)),
        orderBy('serverUpdatedAt'),
        limit(PULL_PAGE_SIZE),
      ];
      if (lastSnapshot) constraints.push(startAfter(lastSnapshot));

      const page = await this.runRequest(getDocsFromServer(query(entityCollection, ...constraints)));
      for (const snapshot of page.docs) {
        const remoteDoc = fromRemoteData(entity, snapshot.id, snapshot.data());
        if (remoteDoc) docs.push(remoteDoc);
        else rejectedCount++;
      }
      if (page.docs.length < PULL_PAGE_SIZE) break;
      lastSnapshot = page.docs[page.docs.length - 1];
    }

    if (rejectedCount > 0) console.warn(`[sync] ignored ${rejectedCount} invalid ${entity} docs`);
    return docs;
  }
}
