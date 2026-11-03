import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import type { LatLng } from '@/lib/types';

/**
 * Roughly where the phone is, to rank place-search results nearby first.
 * Never asks for permission: without one it uses `fallback` (home).
 */
export function useNearPoint(fallback: LatLng | null): LatLng | null {
  const [here, setHere] = useState<LatLng | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted) return;
      const last = await Location.getLastKnownPositionAsync({ maxAge: 30 * 60_000 });
      if (alive && last) setHere({ lat: last.coords.latitude, lng: last.coords.longitude });
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return here ?? fallback;
}
