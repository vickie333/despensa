import { CATEGORIES, NAME_MAX, QTY_MAX, UNITS } from '@despensa/shared';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { Timestamp, deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';

const OWNER = 'owner-uid';
const OTHER = 'other-uid';
const ITEM_ID = 'item-1';

/** Op ids are 36 characters, like a UUID. Only the first characters differ, so they sort. */
const OP_A = 'a0000000-0000-4000-8000-000000000000';
const OP_B = 'b0000000-0000-4000-8000-000000000000';
const OP_C = 'c0000000-0000-4000-8000-000000000000';

let testEnv: RulesTestEnvironment;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-despensa',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

after(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

const pantryFields = (overrides: Record<string, unknown> = {}) => ({
  name: 'Rice',
  category: 'grains',
  quantity: 2,
  minQuantity: 1,
  unit: 'kg',
  expiresOn: null,
  updatedAt: 1_000,
  lastOpId: OP_B,
  deleted: false,
  serverUpdatedAt: serverTimestamp(),
  ...overrides,
});

const shoppingFields = (overrides: Record<string, unknown> = {}) => ({
  name: 'Milk',
  quantity: 2,
  unit: 'L',
  checked: false,
  source: 'manual',
  updatedAt: 1_000,
  lastOpId: OP_B,
  deleted: false,
  serverUpdatedAt: serverTimestamp(),
  ...overrides,
});

const tombstoneFields = (overrides: Record<string, unknown> = {}) => ({
  deleted: true,
  updatedAt: 2_000,
  lastOpId: OP_B,
  serverUpdatedAt: serverTimestamp(),
  ...overrides,
});

/** Firestore handle for a signed-in user. */
const asUser = (uid: string) => testEnv.authenticatedContext(uid).firestore();

const pantryDoc = (firestore: ReturnType<typeof asUser>, uid = OWNER) =>
  doc(firestore, 'users', uid, 'pantry', ITEM_ID);

const shoppingDoc = (firestore: ReturnType<typeof asUser>, uid = OWNER) =>
  doc(firestore, 'users', uid, 'shopping', ITEM_ID);

/** Writes a document as the owner, so a later write has something stored to compare with. */
async function seedPantry(fields: Record<string, unknown>) {
  await assertSucceeds(setDoc(pantryDoc(asUser(OWNER)), fields));
}

describe('firestore.rules', () => {
  it('lets the owner create a valid pantry doc and a valid shopping doc', async () => {
    const firestore = asUser(OWNER);
    await assertSucceeds(setDoc(pantryDoc(firestore), pantryFields()));
    await assertSucceeds(setDoc(shoppingDoc(firestore), shoppingFields()));
    await assertSucceeds(getDoc(pantryDoc(firestore)));
  });

  it('denies another uid both read and write', async () => {
    await seedPantry(pantryFields());
    const intruder = asUser(OTHER);
    await assertFails(getDoc(pantryDoc(intruder)));
    await assertFails(setDoc(pantryDoc(intruder), pantryFields({ updatedAt: 5_000 })));
  });

  it('denies unauthenticated requests', async () => {
    await seedPantry(pantryFields());
    const anonymous = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(pantryDoc(anonymous)));
    await assertFails(setDoc(pantryDoc(anonymous), pantryFields({ updatedAt: 5_000 })));
  });

  it('denies a stale updatedAt', async () => {
    await seedPantry(pantryFields({ updatedAt: 2_000 }));
    await assertFails(setDoc(pantryDoc(asUser(OWNER)), pantryFields({ updatedAt: 1_999, lastOpId: OP_C })));
  });

  it('breaks an equal updatedAt by lastOpId', async () => {
    await seedPantry(pantryFields({ updatedAt: 2_000, lastOpId: OP_B }));
    const firestore = asUser(OWNER);
    await assertFails(setDoc(pantryDoc(firestore), pantryFields({ updatedAt: 2_000, lastOpId: OP_A })));
    await assertSucceeds(setDoc(pantryDoc(firestore), pantryFields({ updatedAt: 2_000, lastOpId: OP_C })));
  });

  it('denies a serverUpdatedAt chosen by the client', async () => {
    const fixedTime = Timestamp.fromMillis(1_700_000_000_000);
    await assertFails(setDoc(pantryDoc(asUser(OWNER)), pantryFields({ serverUpdatedAt: fixedTime })));
  });

  it('denies an extra field, an invalid unit, an 81-character name and a quantity of 100001', async () => {
    const firestore = asUser(OWNER);
    await assertFails(setDoc(pantryDoc(firestore), pantryFields({ surprise: true })));
    await assertFails(setDoc(pantryDoc(firestore), pantryFields({ unit: 'lb' })));
    await assertFails(setDoc(pantryDoc(firestore), pantryFields({ name: 'x'.repeat(NAME_MAX + 1) })));
    await assertFails(setDoc(pantryDoc(firestore), pantryFields({ quantity: QTY_MAX + 1 })));
    await assertSucceeds(setDoc(pantryDoc(firestore), pantryFields({ name: 'x'.repeat(NAME_MAX), quantity: QTY_MAX })));
  });

  it('denies a tombstone that carries item fields and accepts a bare tombstone', async () => {
    await seedPantry(pantryFields({ updatedAt: 1_000 }));
    const firestore = asUser(OWNER);
    await assertFails(setDoc(pantryDoc(firestore), pantryFields({ deleted: true, updatedAt: 2_000 })));
    await assertSucceeds(setDoc(pantryDoc(firestore), tombstoneFields()));
  });

  it('allows a hard delete for the owner only', async () => {
    await seedPantry(pantryFields());
    await assertFails(deleteDoc(pantryDoc(asUser(OTHER))));
    await assertSucceeds(deleteDoc(pantryDoc(asUser(OWNER))));
  });

  it('accepts exactly the shared units and categories', async () => {
    const firestore = asUser(OWNER);
    let counter = 0;
    const nextDoc = () => doc(firestore, 'users', OWNER, 'pantry', `item-${counter++}`);

    for (const unit of UNITS) {
      await assertSucceeds(setDoc(nextDoc(), pantryFields({ unit })));
    }
    for (const category of CATEGORIES) {
      await assertSucceeds(setDoc(nextDoc(), pantryFields({ category })));
    }
    await assertFails(setDoc(nextDoc(), pantryFields({ unit: 'x' })));
    await assertFails(setDoc(nextDoc(), pantryFields({ category: 'x' })));
  });
});
