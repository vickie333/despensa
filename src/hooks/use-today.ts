import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { toIsoDate } from '@/domain/expiry';

/**
 * Today's date, updated when the app comes back to the foreground on a new day,
 * so "Expires today" doesn't stay stale overnight.
 */
export function useToday(): Date {
  const [today, setToday] = useState(() => new Date());

  useEffect(() => {
    const sub = AppState.addEventListener('change', (status) => {
      if (status !== 'active') return;
      const now = new Date();
      setToday((prev) => (toIsoDate(prev) === toIsoDate(now) ? prev : now));
    });
    return () => sub.remove();
  }, []);

  return today;
}
