import { useEffect } from 'react';
import { BackHandler } from 'react-native';

/** Swallows Android's back button and gesture while `isBlocked`. */
export function useBlockAndroidBack(isBlocked: boolean): void {
  useEffect(() => {
    if (!isBlocked) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [isBlocked]);
}
