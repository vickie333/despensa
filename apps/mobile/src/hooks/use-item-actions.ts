import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useCallback, useMemo } from 'react';

import { type ItemActions, openItemMenu } from '@/components/item-menu';
import { listAmountFor } from '@/domain/quantity';
import type { PantryItem } from '@/domain/types';
import { useAppStore } from '@/state/store';

/** Stable callbacks, so memoized products don't re-render on every store change. */
export function useItemActions() {
  const consume = useAppStore((s) => s.consume);
  const addToListOnce = useAppStore((s) => s.addToListOnce);
  const removePantry = useAppStore((s) => s.removePantry);

  const actions = useMemo<ItemActions>(
    () => ({
      useOne: (item) => {
        void Haptics.selectionAsync();
        void consume(item.id);
      },
      addToList: (item) => {
        void Haptics.selectionAsync();
        return addToListOnce(item.name, listAmountFor(item.unit), item.unit);
      },
      remove: (item) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        void removePantry(item.id);
      },
    }),
    [consume, addToListOnce, removePantry],
  );

  const onOpen = useCallback((id: string) => router.push(`/item/${id}`), []);
  const onMenu = useCallback((item: PantryItem) => openItemMenu(item, actions), [actions]);

  return { actions, onOpen, onMenu };
}
