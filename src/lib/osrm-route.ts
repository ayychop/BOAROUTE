import type { LngLat, MapboxRoute, MapboxStep } from '../../supabase/functions/_shared/route-analysis';
import type { LatLng } from './types';

/**
 * A keyless road-route fallback (OSRM) for when the live-traffic function is
 * unreachable or not configured. The response is Mapbox-compatible apart from
 * the spoken instruction, which OSRM leaves out; this file writes it, so the
 * existing route analysis and navigator work unchanged. No traffic data.
 */

export interface OsrmStep {
  distance: number;
  duration: number;
  name?: string;
  ref?: string;
  geometry?: { coordinates: LngLat[] };
  maneuver?: { type?: string; modifier?: string; exit?: number; location?: LngLat };
}

export interface OsrmRoute {
  distance: number;
  duration: number;
  geometry?: { coordinates: LngLat[] };
  legs: { steps: OsrmStep[] }[];
}

export const OSRM_BASE = 'https://router.project-osrm.org/route/v1/driving';

/** Request for one leg: alternatives, full geometry, turn-by-turn steps. */
export function osrmUrl(from: LatLng, to: LatLng): string {
  const coords = `${from.lng.toFixed(6)},${from.lat.toFixed(6)};${to.lng.toFixed(6)},${to.lat.toFixed(6)}`;
  return `${OSRM_BASE}/${coords}?alternatives=true&steps=true&geometries=geojson&overview=full`;
}

const MODIFIERS: Record<string, string> = {
  left: 'left',
  right: 'right',
  'slight left': 'slight left',
  'slight right': 'slight right',
  'sharp left': 'sharp left',
  'sharp right': 'sharp right',
  straight: 'straight on',
};

const ORDINALS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

/** "High Street (A404)", "M4", "Park Road", or "" for an unnamed way. */
export function roadLabel(step: Pick<OsrmStep, 'name' | 'ref'>): string {
  const name = step.name?.trim() ?? '';
  const ref = step.ref?.trim() ?? '';
  if (name && ref && !name.includes(ref)) return `${name} (${ref})`;
  return name || ref;
}

function side(modifier?: string): string {
  return modifier && MODIFIERS[modifier] ? MODIFIERS[modifier] : '';
}

/** The sentence spoken for one OSRM manoeuvre, in plain British English. */
export function osrmInstruction(step: OsrmStep): string {
  const m = step.maneuver ?? {};
  const road = roadLabel(step);
  const onto = road ? ` onto ${road}` : '';
  const dir = side(m.modifier);

  switch (m.type) {
    case 'depart':
      return road ? `Head out on ${road}` : 'Start driving';
    case 'arrive':
      return m.modifier === 'left' || m.modifier === 'right' ? `You have arrived. Your destination is on the ${m.modifier}` : 'You have arrived at your destination';
    case 'roundabout':
    case 'rotary': {
      const exit = m.exit && m.exit >= 1 ? ORDINALS[m.exit] ?? `${m.exit}th` : '';
      return exit ? `At the roundabout, take the ${exit} exit${onto}` : `At the roundabout, take the exit${onto}`;
    }
    case 'roundabout turn':
      return dir ? `At the roundabout, turn ${dir}${onto}` : `At the roundabout, continue${onto}`;
    case 'exit roundabout':
    case 'exit rotary':
      return `Leave the roundabout${onto}`;
    case 'on ramp':
      return `Take the slip road${onto}`;
    case 'off ramp':
      return `Take the exit${dir === 'left' || dir === 'right' ? ` on the ${dir}` : ''}${onto}`;
    case 'merge':
      return `Merge${dir && dir !== 'straight on' ? ` ${dir}` : ''}${onto}`;
    case 'fork':
      return `Keep ${dir === 'left' || dir === 'slight left' ? 'left' : dir === 'right' || dir === 'slight right' ? 'right' : 'straight'}${onto}`;
    case 'end of road':
      return `At the end of the road, turn ${dir || 'around'}${onto}`;
    case 'continue':
      return dir === 'straight on' || !dir ? `Continue${onto}` : `Bear ${dir}${onto}`;
    case 'turn':
      if (m.modifier === 'uturn') return 'Make a U-turn';
      return dir ? `Turn ${dir}${onto}` : `Continue${onto}`;
    case 'new name':
    case 'notification':
    default:
      return `Continue${onto}`;
  }
}

/** One OSRM route as a Mapbox-style route the existing analysis understands. */
export function osrmToMapbox(route: OsrmRoute): MapboxRoute {
  return {
    distance: route.distance,
    duration: route.duration,
    geometry: route.geometry,
    legs: route.legs.map((leg) => ({
      steps: leg.steps.map(
        (st): MapboxStep => ({
          distance: st.distance,
          duration: st.duration,
          name: st.name,
          ref: st.ref,
          geometry: st.geometry,
          maneuver: { instruction: osrmInstruction(st), location: st.maneuver?.location },
        }),
      ),
    })),
  };
}

/** Pulls the usable routes out of an OSRM response, or explains why there are none. */
export function parseOsrmResponse(data: unknown): MapboxRoute[] {
  const d = data as { code?: string; message?: string; routes?: OsrmRoute[] } | null;
  if (!d || d.code !== 'Ok' || !Array.isArray(d.routes) || d.routes.length === 0) {
    throw new Error(d?.message || (d?.code === 'NoRoute' ? 'No road route was found between these places.' : 'The road routing service returned no routes.'));
  }
  const usable = d.routes.filter((r) => (r.geometry?.coordinates?.length ?? 0) >= 2 && Array.isArray(r.legs));
  if (usable.length === 0) throw new Error('The road routing service returned an empty route.');
  return usable.map(osrmToMapbox);
}
