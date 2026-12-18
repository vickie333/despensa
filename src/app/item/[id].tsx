import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Alert } from 'react-native';

import { ItemForm } from '@/components/item-form';
import { Button, EmptyState } from '@/components/ui';
import { useAppStore } from '@/state/store';

/** Also reachable by deep link: despensa://item/<id> */
export default function ItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useAppStore((s) => s.pantry.find((p) => p.id === id));
  const savePantry = useAppStore((s) => s.savePantry);
  const removePantry = useAppStore((s) => s.removePantry);

  // A deep link can point to an item that was deleted or lives on another phone.
  if (!item) {
    return (
      <>
        <Stack.Screen options={{ title: 'Not found' }} />
        <EmptyState title="Item not found" body="It may have been deleted." />
        <Button kind="plain" label="Go to pantry" onPress={() => router.replace('/')} style={{ alignSelf: 'center' }} />
      </>
    );
  }

  const confirmDelete = () =>
    Alert.alert(`Delete ${item.name}?`, 'It will be removed from your pantry.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          router.back();
          void removePantry(item.id);
        },
      },
    ]);

  return (
    <>
      <Stack.Screen options={{ title: item.name }} />
      <ItemForm
        key={item.id}
        initial={item}
        submitLabel="Save"
        onSubmit={async (draft) => {
          await savePantry({ ...item, ...draft });
          router.back();
        }}
        onDelete={confirmDelete}
      />
    </>
  );
}
