# Despensa

A zero-waste pantry app for iOS and Android, built with React Native and Expo.

It keeps track of what you have at home and builds the shopping list from it: it asks only for the staples that are running low. It also compares the list across nearby supermarkets, suggests recipes that use food before it expires, and points out surplus that could go to a food bank.

The app works offline first. Every change is saved locally, then synced in the background with retries. The data is stored in Firebase (Firestore) under an anonymous account created on each install. Signing in with Google links that account, so the same pantry opens on another phone and survives losing this one.

## Features

- **Pantry.** Items are grouped by expiry: expired, use soon, fresh, and no date. Swipe right to use one, or swipe left to delete.
- **Shopping list.** Staples below their minimum are added automatically. You can quick-add in plain text, for example `Milk 2 L` or `2kg rice`. Checked items move into the pantry in one tap, and the list can be shared.
- **Compare prices.** The list is priced at each store within 10 km. Stores that sell everything on the list come first, then the cheapest.
- **Use it up.** Recipes are ranked by how much of the pantry they use, with extra weight for food that would otherwise expire. Surplus is matched with donation points that accept it.
- **Account.** Optional Google sign-in. A second phone's pantry is combined with the account's. Sign out, or delete the account and its data.
- **Deep links.** `despensa://item/<id>` opens an item. `despensa://shopping?add=Oranges&qty=6&unit=un` adds an item to the list.

Stores, prices and donation points are invented demo data (`apps/mobile/src/data/seed.ts`), because there is no public price API for supermarkets in Curitiba. The pantry and the shopping list are the user's own data: a new install starts with an empty pantry.

## Repository layout

- `apps/mobile`: the Expo app.
- `packages/shared`: TypeScript types shared with the backend (`@despensa/shared`).
- `apps/firebase`: the Firebase backend. There is no server code: Firestore security rules (`firestore.rules`) are the server, and they are tested against the emulator.

## Stack

Expo SDK 58 (development build) · React Native 0.88 · TypeScript · Expo Router (native tabs) · Zustand · expo-sqlite · React Native Firebase (anonymous and Google auth, Firestore) · Google Sign-In · Reanimated 4 · Gesture Handler · FlashList · NetInfo · expo-location · Jest + React Native Testing Library · Maestro

## How it works

### Offline-first sync (`apps/mobile/src/sync`, `apps/mobile/src/data/database.ts`)

The UI only reads from SQLite. Each write updates the table and adds an operation to an `outbox` table **in the same transaction**, so a change is never saved without being queued, or queued without being saved.

`SyncEngine` sends the outbox to Firestore, then downloads what changed on the server:

- **Last write wins, deterministic.** Each document carries `updatedAt` (the device clock at the edit) and `lastOpId` (the id of the outbox operation). A version replaces the stored one only if `updatedAt` is larger, or equal with a larger `lastOpId`. The same rule lives in `src/sync/conflict.ts` and in `firestore.rules`.
- **Idempotency.** Operations carry the full state of the item, not a delta. Re-sending an operation that already reached the server finds the same version stored and changes nothing, so a lost response is harmless.
- **Push.** One Firestore transaction per operation. If the server already holds a newer version, the operation counts as delivered and that newer version is applied locally.
- **Pull.** After the push loop (and only when no operation waits for a retry), the engine asks for the documents written since a server-time cursor, minus 60 s of overlap, and applies them to SQLite **without** writing to the outbox. An item that still has a local operation (waiting or failed) is never overwritten. Deletes travel as tombstones, so a device that was offline still learns about them.
- **Ordering.** Operations go out oldest first. An operation waiting for a retry blocks newer operations for the *same* item, so the server never sees a change before an older one. Other items keep syncing.
- **Retries.** Timeouts, 429 and 5xx responses are retried with exponential backoff and full jitter, up to 8 attempts. Other 4xx responses (for example `permission-denied`) are marked as failed, because they would fail the same way again. The user can retry from the sync bar. Firestore errors are mapped to those statuses in `src/sync/firestore-mapping.ts`.
- **Auth.** On a 401 the engine refreshes the token once and retries the same call.
- **When it runs.** On launch, on returning to the foreground, on reconnecting, and every 30 s. It skips the run when offline or in low power mode. Concurrent calls share a single run.
- **Coalescing.** If an item changes several times while offline, only the latest version is sent. Older operations are dropped only if they were never attempted, because an attempted one may already have reached the server.
- **Automatic shopping items** have a fixed id derived from the name (`auto-milk`), so two devices that both notice "milk is running low" write the same document instead of two rows.
- **Existing data.** The first launch after upgrading queues one upload for every local row (migration to schema v2).

Firestore's own offline cache is switched off: the outbox is the only queue, and `SyncEngine` owns the retries. Only four files import React Native Firebase (`firebase.ts`, `firebase-session.ts`, `firestore-remote.ts`, `firebase-account.ts`), and only `src/account/google-identity.ts` imports Google Sign-In. The rest of the app talks to interfaces such as `RemoteApi`, which in-memory fakes also implement for tests.

### Firebase backend (`apps/firebase`)

- **Data model.** `users/{uid}/pantry/{itemId}` and `users/{uid}/shopping/{itemId}`. Nothing is shared between users.
- **Rules.** Only the owner can read and write. They validate the schema (fields, units, categories, name up to 80 characters, quantities from 0 to 100000), require `serverUpdatedAt` to be the server time, reject stale versions, and accept a tombstone only without item fields. The units, categories and limits come from `packages/shared`; a rules test checks that the rules accept exactly those values.
- **Auth.** Firebase anonymous sign-in, through React Native Firebase, which can be linked to Google (see [Account](#account)). The SDK keeps the user in native storage, so the app stores no tokens.
- **Cost.** Only the free Spark plan: there are no Cloud Functions, no TTL policies and no paid sign-in providers.

### Account

(`apps/mobile/src/account`, `apps/mobile/src/data/account-store.ts`)

The account state is persisted in SQLite and changes only along this statechart. Sync runs only as `guest` or `linked`.

```mermaid
stateDiagram-v2
  [*] --> guest : first launch
  guest --> connecting : taps Continue with Google
  connecting --> guest : cancelled or failed [was guest]
  connecting --> expired : cancelled or failed [was expired]
  connecting --> linked : new to Despensa, or same account again
  connecting --> merging : Google account already has a pantry
  merging --> linked : pantries combined
  merging --> expired : session no longer valid
  linked --> leaving : signs out
  linked --> deleting : confirms delete with Google
  linked --> expired : session no longer valid
  linked --> guest : account deleted on another phone
  leaving --> guest : phone cleared
  deleting --> linked : delete failed
  deleting --> guest : account and phone cleared
  expired --> connecting : signs in again
  expired --> leaving : signs out
```

- **Linking** turns the anonymous account into a Google one. Every row is queued again, in case that account does not hold them (a phone restored from a backup gets a new anonymous account).
- **Combining.** When the Google account already has a pantry, both are kept. An item with the same name and unit on both stays once: the most recently edited side wins. A phone whose session ended asks first when the Google account is not the one it was signed in with.
- **Sign out** tries to send pending changes, warns if some would be lost (saying so when low power mode blocked the sync), and clears the phone.
- **Delete account** asks Google to confirm, then deletes the cloud data, the user and the local data.
- **Deleted on another phone:** this phone clears its data and starts again as a guest. It never uploads it again.
- **Expired session:** the data stays on the phone and sync pauses until the user signs in again. "Sign out" is offered too: it warns about what would be lost, clears the phone and starts again as a guest.
- `merging`, `leaving` and `deleting` resume after a restart.

### Native module (`apps/mobile/modules/power-mode`)

A local Expo module written in Kotlin and Swift. It exposes Android battery saver (`PowerManager.isPowerSaveMode`) and iOS Low Power Mode (`ProcessInfo.isLowPowerModeEnabled`). The sync engine pauses when either is on. In Expo Go the module is missing, and the app falls back to "normal power".

### Performance

- Lists use FlashList, with separate item types for section headers and rows.
- Rows are memoized and receive stable callbacks.
- The checkbox animation runs on the UI thread with Reanimated.
- Swipe actions need a tap after the swipe, so a fast scroll can never delete an item.

## Run it

This app uses native code (the local module, SQLite and React Native Firebase), so it needs a development build. It does not run in Expo Go.

### One-time Firebase setup

1. Create a Firebase project on the free Spark plan, enable the **Anonymous** and **Google** sign-in providers under Authentication, and create a Firestore database in production mode.
2. Register an iOS app (`com.vickie333.despensa`) and an Android app (`com.vickie333.despensa`), and download their config files into `apps/mobile/`:
   - `apps/mobile/GoogleService-Info.plist` (iOS)
   - `apps/mobile/google-services.json` (Android)

   They are specific to your project and are git-ignored.

   Google sign-in on Android also needs your debug SHA-1 in the Android app's settings. Get it with `cd apps/mobile/android && ./gradlew signingReport` (run `npx expo prebuild` in `apps/mobile` first). Then download both config files again, so they include the OAuth clients, and run `npx expo prebuild`. Without them the app still builds, and Google sign-in says it is not set up.
3. Put your project id in `apps/firebase/.firebaserc` (`{"projects":{"default":"<your-project-id>"}}`) and deploy the rules once: `npx firebase login`, then `npm run deploy:rules -w @despensa/firebase`. Deploying is manual on purpose. Without the rules, every sync is refused with `permission-denied`.

### Build and run

```bash
npm install                          # from the repo root
npm run ios                          # or: npm run android
# or, from the app folder:
cd apps/mobile && npx expo run:ios   # or: npx expo run:android
```

This is an npm-workspaces monorepo: `npm install` runs from the root, and `npx expo …` commands run from `apps/mobile`.

### Run against the emulator

To try sync without touching your real project, start the Firebase Emulator Suite (Auth on 9099, Firestore on 8080) and build the app with the emulator flag. It needs Java 25 or newer.

```bash
npm run emulators
EXPO_PUBLIC_FIREBASE_EMULATOR=1 npm run ios   # in another terminal; the Android emulator uses 10.0.2.2 to reach the host
```

In an emulator build "Continue with Google" signs in as a fake user, Ana Torres (`ana.torres@example.com`), without opening Google. It needs no OAuth client, so every account flow can be tried.

## Tests

```bash
npm test               # Jest + React Native Testing Library
npm run typecheck
npm run lint
npm run test:rules     # Firestore rules against the emulator (needs Java 25 or newer)
npm run e2e            # Maestro, with the app installed on a simulator or emulator
```

- `apps/mobile/src/sync/__tests__`: the sync engine (backoff, ordering, conflict rule, pull, token refresh, offline and low power mode) and the Firestore mapping.
- `apps/mobile/src/account/__tests__`: the statechart, how two pantries are combined, and the sign-in, sign-out, delete and restart flows with in-memory fakes.
- `apps/mobile/src/data/__tests__`: the account's SQL against a real in-memory database. It uses Node's built-in `node:sqlite`, so it needs Node 22.13 or newer.
- `apps/firebase/tests`: the security rules, with `@firebase/rules-unit-testing` (ownership, schema, last-write-wins, server time, tombstones).
- `apps/mobile/src/domain/__tests__`: expiry, shopping list reconciliation, price comparison, recipes, donations and the quick-add parser.
- `apps/mobile/src/components/__tests__`: rows, sync status messages, account screens, accessibility roles and form validation.
- `apps/mobile/.maestro/`: end-to-end flows to add an item, move items from the list to the pantry, open a deep link, swipe to use an item, and sign in and out (`account.yaml`, emulator builds only).

## Trade-offs and next steps

- **Last-write-wins depends on device clocks.** `updatedAt` is the device clock, so a phone with a wrong clock can win a conflict it should lose. The server time is used only for the pull cursor, where clock skew would lose data.
- **Anonymous accounts are not rate limited.** Anyone can create anonymous accounts without limit and use up the free Spark quota. Sync then stops until the daily reset; nothing is ever charged. App Check is planned.
- **Orphaned anonymous accounts.** A user who uninstalls leaves an anonymous account and its data behind. Restoring a backup on another phone leaves one behind too: the login is not part of the backup, so the pantry is sent again under a new anonymous account. Plain Firebase Auth does not clean up anonymous accounts (only Identity Platform does). On the free plan this only costs storage.
- **A pull can race a user edit.** If a pull deletes a row at the same moment the user edits it, the edit uploads the row again. Both run in serialized SQLite transactions and the pull skips items with a pending operation, so this needs a narrow window.
- **Changes arrive by polling.** Remote changes show up within about 30 s, not instantly. Realtime listeners were left out to keep one queue and the free quota (two queries per sync run).
- **Expiry dates are typed by hand.** The next step is a barcode scanner (`expo-camera`) that fills the product and an estimated shelf life.
- **The native module is polled.** It could emit an event when power mode changes, instead of being polled before each sync.
