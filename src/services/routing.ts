import { buildRouteOptions, type MapboxRoute } from '../../supabase/functions/_shared/route-analysis';
import { osrmUrl, parseOsrmResponse } from '@/lib/osrm-route';
import type { LatLng } from '@/lib/types';
import { fetchRouteOptions, type RouteOptionsResponse } from '@/services/functions';

const OSRM_TIMEOUT_MS = 12_000;

async function fetchOsrmLeg(from: LatLng, to: LatLng): Promise<MapboxRoute[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OSRM_TIMEOUT_MS);
  try {
    const res = await fetch(osrmUrl(from, to), { signal: controller.signal, headers: { Accept: 'application/json' } });
    const data = await res.json().catch(() => null);
    if (!res.ok && !data) throw new Error(`Road routing failed (HTTP ${res.status}).`);
    return parseOsrmResponse(data);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Plans a route: live traffic first (Google through the route-options
 * function). If that is unavailable, a real road route from the free OSRM
 * service takes its place, with turn-by-turn steps, so the map always shows
 * the road to follow and the camera alerts can measure along it. It carries no
 * traffic, so it is marked as an estimate and the screen says why live traffic
 * was skipped. Only if both fail does the old straight-line estimate remain.
 */
export async function planRoute(points: LatLng[]): Promise<RouteOptionsResponse> {
  const live = await fetchRouteOptions(points);
  if (!live.liveError) return live;
  try {
    const legs = await Promise.all(points.slice(1).map((to, i) => fetchOsrmLeg(points[i], to)));
    return { result: buildRouteOptions(legs, new Date(), 'estimate'), liveError: live.liveError };
  } catch (e) {
    console.log('[routing] road route fallback failed:', e instanceof Error ? e.message : e);
    return live;
  }
}
