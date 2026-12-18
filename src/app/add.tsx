import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';

import { ItemForm } from '@/components/item-form';
import { useAppStore } from '@/state/store';

export default function AddItemScreen() {
  const savePantry = useAppStore((s) => s.savePantry);

  return (
    <ItemForm
      submitLabel="Add to pantry"
      onSubmit={async (draft) => {
        await savePantry({ ...draft, id: Crypto.randomUUID(), updatedAt: Date.now() });
        router.back();
      }}
    />
  );
}
