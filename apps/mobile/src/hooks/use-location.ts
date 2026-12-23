import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';

import { DEFAULT_LOCATION } from '@/data/seed';
import type { GeoPoint } from '@/domain/types';

export type LocationSource = 'device' | 'default';

interface LocationResult {
  point: GeoPoint | null;
  canAskAgain: boolean;
}

async function findLocation(ask: boolean): Promise<LocationResult> {
  try {
    let permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted && ask && permission.canAskAgain) {
      permission = await Location.requestForegroundPermissionsAsync();
    }
    if (!permission.granted) return { point: null, canAskAgain: permission.canAskAgain };
    const position =
      (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 })) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    return {
      point: { latitude: position.coords.latitude, longitude: position.coords.longitude },
      canAskAgain: true,
    };
  } catch {
    // Location services off or unavailable: keep the default.
    return { point: null, canAskAgain: false };
  }
}

/**
 * Uses the location only if permission was already given; asks only when the
 * user taps "Use my location". If they say no, the app uses the city centre.
 */
export function useLocation() {
  const [point, setPoint] = useState<GeoPoint>(DEFAULT_LOCATION);
  const [source, setSource] = useState<LocationSource>('default');
  const [canAskAgain, setCanAskAgain] = useState(true);

  const apply = useCallback((result: LocationResult) => {
    setCanAskAgain(result.canAskAgain);
    if (result.point) {
      setPoint(result.point);
      setSource('device');
    }
  }, []);

  useEffect(() => {
    let active = true;
    void findLocation(false).then((result) => {
      if (active) apply(result);
    });
    return () => {
      active = false;
    };
  }, [apply]);

  const requestLocation = useCallback(() => findLocation(true).then(apply), [apply]);

  return { point, source, canAskAgain, requestLocation };
}
