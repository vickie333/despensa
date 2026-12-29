import * as Haptics from 'expo-haptics';
import { ActionSheetIOS, type AlertButton, Platform } from 'react-native';

import { expiryLabel } from '@/domain/expiry';
import type { PantryItem } from '@/domain/types';

import { confirmDelete } from './confirm-delete';
import { showAlert } from './show-alert';

/** What can be done with a product without opening it. */
export interface ItemActions {
  useOne: (item: PantryItem) => void;
  /** Resolves to false when the product was already on the list or in the basket. */
  addToList: (item: PantryItem) => Promise<boolean>;
  /** Removes without asking: see `removeFromMenu`. */
  remove: (item: PantryItem) => void;
}

/** "Add to list" for the menu and its accessibility action, which have no button to say the result. */
export async function addFromMenu(item: PantryItem, actions: ItemActions): Promise<void> {
  const wasAdded = await actions.addToList(item);
  if (!wasAdded) showAlert('Already on the list', `${item.name} is on your shopping list or in the basket.`);
}

/** "Delete" for the menu and its accessibility action. */
export function removeFromMenu(item: PantryItem, actions: ItemActions): void {
  confirmDelete(item.name, () => actions.remove(item));
}

/** The menu of a long press. */
export function openItemMenu(item: PantryItem, actions: ItemActions): void {
  void Haptics.selectionAsync();
  const useOne: AlertButton = { text: 'Use 1', onPress: () => actions.useOne(item) };
  const addToList: AlertButton = { text: 'Add to list', onPress: () => void addFromMenu(item, actions) };
  const remove: AlertButton = { text: 'Delete', style: 'destructive', onPress: () => removeFromMenu(item, actions) };
  const isNoneLeft = item.quantity <= 0;

  if (Platform.OS === 'ios') {
    const cancel: AlertButton = { text: 'Cancel', style: 'cancel' };
    const buttons = isNoneLeft ? [addToList, remove, cancel] : [useOne, addToList, remove, cancel];
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: item.name,
        options: buttons.map((button) => button.text ?? ''),
        destructiveButtonIndex: buttons.indexOf(remove),
        cancelButtonIndex: buttons.indexOf(cancel),
      },
      (index) => buttons[index]?.onPress?.(),
    );
    return;
  }

  // An Android alert has three buttons at most, so there is no Cancel: Back and a tap outside close it.
  // The last button takes the place of "Use 1", so "Delete" is never last.
  const buttons = isNoneLeft ? [remove, addToList] : [addToList, remove, useOne];
  showAlert(item.name, expiryLabel(item, new Date()), buttons, { cancelable: true });
}
