import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import type { LatLng } from '@/lib/types';

/**
 * Where the phone is, when location is already allowed (never asks): the last known fix
 * at once, then updates as it moves. Null until then, or when location is off.
 */
export function useHere(): LatLng | null {
  const [here, setHere] = useState<LatLng | null>(null);
  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted || cancelled) return;
      const last = await Location.getLastKnownPositionAsync().catch(() => null);
      if (last && !cancelled) setHere({ lat: last.coords.latitude, lng: last.coords.longitude });
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 50, timeInterval: 15_000 }, (fix) =>
        setHere({ lat: fix.coords.latitude, lng: fix.coords.longitude }),
      );
      if (cancelled) sub.remove();
    })().catch(() => {});
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, []);
  return here;
}
