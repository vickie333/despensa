# Despensa

A zero-waste pantry app for iOS and Android, built with React Native and Expo.

It keeps track of what you have at home and builds the shopping list from it: it asks only for the staples that are running low. It also compares the list across nearby supermarkets, suggests recipes that use food before it expires, and points out surplus that could go to a food bank.

The app works offline first. Every change is saved locally, then synced in the background with retries.

## Features

- **Pantry.** Items are grouped by expiry: expired, use soon, fresh, and no date. Swipe right to use one, or swipe left to delete.
- **Shopping list.** Staples below their minimum are added automatically. You can quick-add in plain text, for example `Milk 2 L` or `2kg rice`. Checked items move into the pantry in one tap, and the list can be shared.
- **Compare prices.** The list is priced at each store within 10 km. Stores that sell everything on the list come first, then the cheapest.
- **Use it up.** Recipes are ranked by how much of the pantry they use, with extra weight for food that would otherwise expire. Surplus is matched with donation points that accept it.
- **Deep links.** `despensa://item/<id>` opens an item. `despensa://shopping?add=Oranges&qty=6&unit=un` adds an item to the list.

Stores, prices and donation points are invented demo data (`apps/mobile/src/data/seed.ts`), because there is no public price API for supermarkets in Curitiba.

## Repository layout

- `apps/mobile`: the Expo app.
- `packages/shared`: TypeScript types shared with the backend (`@despensa/shared`).
- `apps/firebase`: the Firebase backend (Firestore rules and emulator tests), coming next.

## Stack

Expo SDK 58 (development build) · React Native 0.88 · TypeScript · Expo Router (native tabs) · Zustand · expo-sqlite · expo-secure-store · Reanimated 4 · Gesture Handler · FlashList · NetInfo · expo-location · Jest + React Native Testing Library · Maestro

## How it works

### Offline-first sync (`apps/mobile/src/sync`, `apps/mobile/src/data/database.ts`)

The UI only reads from SQLite. Each write updates the table and adds an operation to an `outbox` table **in the same transaction**, so a change is never saved without being queued, or queued without being saved.

`SyncEngine` sends the outbox to the server:

- **Idempotency.** Each operation has a UUID that is sent as the idempotency key. If the response is lost and the request is retried, the server applies it only once.
- **Ordering.** Operations go out oldest first. An operation waiting for a retry blocks newer operations for the *same* item, so the server never sees a change before an older one. Other items keep syncing.
- **Retries.** Timeouts, 429 and 5xx responses are retried with exponential backoff and full jitter, up to 8 attempts. Other 4xx responses are marked as failed, because they would fail the same way again. The user can retry from the sync bar.
- **Auth.** On a 401 the engine refreshes the token once and retries the same operation.
- **When it runs.** On launch, on returning to the foreground, on reconnecting, and every 30 s. It skips the run when offline or in low power mode. Concurrent calls share a single run.
- **Coalescing.** If an item changes several times while offline, only the latest version is sent. Older operations are dropped only if they were never attempted, because an attempted one may already have reached the server.

The backend is simulated by `FakeRemote`, which follows the same contract: it deduplicates by idempotency key and applies last-write-wins by `updatedAt`. It fails 20% of requests on purpose, so the retries can be seen working in the app.

### Secure storage (`apps/mobile/src/sync/session.ts`)

Access and refresh tokens are kept in the iOS Keychain and in Android Keystore-backed storage, with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`. They are never stored in AsyncStorage or SQLite, which are plain files on disk.

### Native module (`apps/mobile/modules/power-mode`)

A local Expo module written in Kotlin and Swift. It exposes Android battery saver (`PowerManager.isPowerSaveMode`) and iOS Low Power Mode (`ProcessInfo.isLowPowerModeEnabled`). The sync engine pauses when either is on. In Expo Go the module is missing, and the app falls back to "normal power".

### Performance

- Lists use FlashList, with separate item types for section headers and rows.
- Rows are memoized and receive stable callbacks.
- The checkbox animation runs on the UI thread with Reanimated.
- Swipe actions need a tap after the swipe, so a fast scroll can never delete an item.

## Run it

This app uses native code (the local module, SQLite and SecureStore), so it needs a development build. It does not run in Expo Go.

```bash
npm install                          # from the repo root
npm run ios                          # or: npm run android
# or, from the app folder:
cd apps/mobile && npx expo run:ios   # or: npx expo run:android
```

This is an npm-workspaces monorepo: `npm install` runs from the root, and `npx expo …` commands run from `apps/mobile`.

## Tests

```bash
npm test               # Jest + React Native Testing Library
npm run typecheck
npm run lint
npm run e2e            # Maestro, with the app installed on a simulator or emulator
```

- `apps/mobile/src/sync/__tests__`: the sync engine (backoff, ordering, idempotency, token refresh, offline and low power mode).
- `apps/mobile/src/domain/__tests__`: expiry, shopping list reconciliation, price comparison, recipes, donations and the quick-add parser.
- `apps/mobile/src/components/__tests__`: rows, sync status messages, accessibility roles and form validation.
- `apps/mobile/.maestro/`: end-to-end flows to add an item, move items from the list to the pantry, open a deep link, and swipe to use an item.

## Trade-offs and next steps

- **Last-write-wins depends on device clocks.** A real backend should use a server timestamp or a version per record.
- **Pull sync is missing.** The fake server only receives changes. A real backend needs a delta endpoint (`GET /changes?since=`) to bring in changes from other devices.
- **Expiry dates are typed by hand.** The next step is a barcode scanner (`expo-camera`) that fills the product and an estimated shelf life.
- **The native module is polled.** It could emit an event when power mode changes, instead of being polled before each sync.
