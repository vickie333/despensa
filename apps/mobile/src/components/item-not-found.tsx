import { router } from 'expo-router';

import { Button, EmptyState } from './ui';

/** A link can point to an item that was deleted or lives on another phone. */
export function ItemNotFound() {
  return (
    <EmptyState title="Item not found" body="It may have been deleted.">
      <Button kind="plain" label="Go to pantry" onPress={() => router.dismissTo('/')} />
    </EmptyState>
  );
}
