import { OP_ID_LENGTH } from '@despensa/shared';

import { RequestTimeoutError } from '@/account/account-types';
import { firebaseAccount } from '@/sync/firebase-account';

const mockDeleteUser = jest.fn();
const mockRunTransaction = jest.fn();
const mockGetDocsFromServer = jest.fn();

jest.mock('@react-native-firebase/auth', () => ({
  deleteUser: () => mockDeleteUser(),
}));
jest.mock('@react-native-firebase/firestore', () => ({
  collection: (_firestore: unknown, ...path: string[]) => path.join('/'),
  getDocsFromServer: (query: unknown) => mockGetDocsFromServer(query),
  limit: () => null,
  orderBy: () => null,
  query: (collection: unknown) => collection,
  runTransaction: (_firestore: unknown, update: unknown) => mockRunTransaction(update),
  startAfter: () => null,
  Timestamp: { fromMillis: (ms: number) => ms },
  where: () => null,
}));

const signedIn = { currentUser: { uid: 'uid-ana' } } as unknown as Parameters<typeof firebaseAccount>[0];
const firestore = {} as Parameters<typeof firebaseAccount>[1];

const FULL_PAGE = 500;
const tombstone = {
  deleted: true,
  updatedAt: 1,
  lastOpId: 'x'.repeat(OP_ID_LENGTH),
  serverUpdatedAt: { toMillis: () => 1 },
};

/** A page of docs that the server sends after `delayMs`. */
function pageAfter(delayMs: number, size: number) {
  const docs = Array.from({ length: size }, (_, index) => ({ id: `doc-${index}`, data: () => tombstone }));
  return () => new Promise((resolve) => setTimeout(() => resolve({ docs }), delayMs));
}

afterEach(() => {
  jest.useRealTimers();
  jest.resetAllMocks();
});

describe('firebaseAccount', () => {
  it('deletes docs in a transaction, which is never queued offline', async () => {
    const deleted: string[] = [];
    mockGetDocsFromServer
      .mockResolvedValueOnce({ docs: [{ ref: 'milk' }] })
      .mockResolvedValue({ docs: [] });
    mockRunTransaction.mockImplementation(
      async (update: (transaction: { delete: (ref: string) => void }) => Promise<void>) =>
        update({ delete: (ref) => deleted.push(ref) }),
    );

    await firebaseAccount(signedIn, firestore).deleteAllDocs();

    expect(mockRunTransaction).toHaveBeenCalledTimes(1);
    expect(deleted).toEqual(['milk']);
  });

  it('limits each page of a download, not the whole download', async () => {
    jest.useFakeTimers();
    mockGetDocsFromServer
      .mockImplementationOnce(pageAfter(15_000, FULL_PAGE))
      .mockImplementationOnce(pageAfter(15_000, 1))
      .mockImplementationOnce(pageAfter(15_000, 1));

    const download = firebaseAccount(signedIn, firestore).pullAll();
    const downloaded = expect(download).resolves.toHaveLength(FULL_PAGE + 2);
    await jest.advanceTimersByTimeAsync(45_000);

    await downloaded;
  });

  it('gives up on a page that takes longer than 20 s', async () => {
    jest.useFakeTimers();
    mockGetDocsFromServer.mockImplementationOnce(pageAfter(21_000, 1));

    const download = firebaseAccount(signedIn, firestore).pullAll();
    const rejection = expect(download).rejects.toBeInstanceOf(RequestTimeoutError);
    await jest.advanceTimersByTimeAsync(21_000);

    await rejection;
  });

  it('says when a request got no answer in time', async () => {
    jest.useFakeTimers();
    mockDeleteUser.mockReturnValue(new Promise(() => {}));

    const deletion = firebaseAccount(signedIn, firestore).deleteUser();
    const rejection = expect(deletion).rejects.toBeInstanceOf(RequestTimeoutError);
    await jest.advanceTimersByTimeAsync(20_000);

    await rejection;
  });
});
