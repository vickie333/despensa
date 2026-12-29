import { router, useLocalSearchParams } from 'expo-router';

import { ItemForm } from '@/components/item-form';
import { ItemNotFound } from '@/components/item-not-found';
import { useAppStore } from '@/state/store';

export default function EditItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useAppStore((s) => s.pantry.find((p) => p.id === id));
  const savePantry = useAppStore((s) => s.savePantry);

  if (!item) {
    return <ItemNotFound />;
  }

  return (
    <ItemForm
      key={item.id}
      initial={item}
      submitLabel="Save"
      onSubmit={async (draft) => {
        await savePantry({ ...item, ...draft });
        router.back();
      }}
    />
  );
}
