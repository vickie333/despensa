import { Alert } from 'react-native';

/** Asks before a product is removed from the pantry. */
export function confirmDelete(itemName: string, onConfirm: () => void): void {
  Alert.alert(`Delete ${itemName}?`, 'It will be removed from your pantry.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: onConfirm },
  ]);
}
