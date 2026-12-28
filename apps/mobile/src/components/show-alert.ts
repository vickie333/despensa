import { Alert, AppState } from 'react-native';

/**
 * `Alert.alert` for an alert that follows a slow action. On Android, React Native drops an alert
 * requested while the app is in the background and calls none of its callbacks, so this waits
 * until the app is back.
 */
export function showAlert(...alert: Parameters<typeof Alert.alert>): void {
  if (AppState.currentState !== 'background') {
    Alert.alert(...alert);
    return;
  }
  const subscription = AppState.addEventListener('change', (status) => {
    if (status !== 'active') return;
    subscription.remove();
    Alert.alert(...alert);
  });
}
