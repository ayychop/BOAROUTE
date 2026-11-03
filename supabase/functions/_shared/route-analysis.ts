// Pure route analysis shared by the `route-options` Edge Function and the
// Jest suite. No Deno or React Native imports allowed in this file.

export type LngLat = [number, number];

/** Subset of a Mapbox Directions API step that we rely on. */
export interface MapboxStep {
  distance: number;
  duration: number;
  name?: string;
  ref?: string;
  geometry?: { coordinates: LngLat[] };
  intersections?: { mapbox_streets_v8?: { class?: string } }[];
  /** Turn instruction and where it happens (present when steps are requested). */
  maneuver?: { instruction?: string; location?: LngLat };
}

/** Subset of a Mapbox Directions API route that we rely on. */
export interface MapboxRoute {
  distance: number;
  duration: number;
  duration_typical?: number;
  geometry?: { coordinates: LngLat[] };
  legs: { steps: MapboxStep[] }[];
  /** Provider warnings for this route, e.g. "This route has restricted usage roads". */
  warnings?: string[];
}

export type RoadClass = 'motorway' | 'dual' | 'primary' | 'secondary' | 'minor';

export interface RouteStats {
  durationS: number;
  typicalDurationS: number;
  distanceM: number;
  motorwayM: number;
  dualM: number;
  minorM: number;
  /** Share of distance on motorways and dual carriageways (0..1). */
  fastRoadShare: number;
  /** Share of distance on lanes and minor roads (0..1). */
  minorShare: number;
  /** Distance on long unnumbered lanes and long B-road stretches: the country roads to avoid. */
  ruralM: number;
  /** Midpoint of the longest motorway / dual carriageway stretch. */
  anchor: LngLat | null;
  /** Road numbers used, e.g. ["M4", "A404(M)"]. */
  roads: string[];
}

export interface LegChoice {
  standardIndex: number;
  motorwayIndex: number;
  /** Lowest score once country roads are penalised: the default pick. */
  recommendedIndex: number;
  shortestIndex: number;
  standard: RouteStats;
  motorway: RouteStats;
  stats: RouteStats[];
  /** True when the leg is long enough for road choice to matter. */
  significant: boolean;
}

/** Legs shorter than this are town hops where road type is irrelevant. */
export const SIGNIFICANT_LEG_M = 5000;
/** Motorway option may be at most this much slower than the fastest route. */
export const MOTORWAY_TIME_TOLERANCE = 1.3;
export const MOTORWAY_TIME_SLACK_S = 300;
/** Below this fast-road distance a day has no meaningful motorway option. */
export const MIN_MOTORWAY_KM = 5;
/**
 * Country-road heuristics. Town streets come in short steps between junctions;
 * a single unnumbered step this long is a lane between villages, and a B road
 * this long is a rural B road.
 */
export const RURAL_LANE_STEP_M = 800;
export const RURAL_B_ROAD_STEP_M = 1500;
/** Score penalty per km of country road: 2 minutes, so main roads win unless they are much slower. */
export const COUNTRY_PENALTY_S_PER_KM = 120;
/** When even the recommended route needs this much country road, the driver is warned. */
export const FORCED_RURAL_KM = 3;
/** Most options shown for one trip. */
export const MAX_ROUTE_OPTIONS = 4;

const MOTORWAY_CLASSES = new Set(['motorway', 'motorway_link']);
// OSM "trunk" roads are the UK's primary A roads, overwhelmingly dual carriageway.
const DUAL_CLASSES = new Set(['trunk', 'trunk_link']);
const PRIMARY_CLASSES = new Set(['primary', 'primary_link']);
const SECONDARY_CLASSES = new Set(['secondary', 'secondary_link']);
const MINOR_CLASSES = new Set(['tertiary', 'tertiary_link', 'street', 'street_limited', 'track', 'service', 'unclassified', 'residential']);

export function classifyStep(step: MapboxStep): RoadClass {
  const cls = step.intersections?.find((i) => i.mapbox_streets_v8?.class)?.mapbox_streets_v8?.class;
  if (cls) {
    if (MOTORWAY_CLASSES.has(cls)) return 'motorway';
    if (DUAL_CLASSES.has(cls)) return 'dual';
    if (PRIMARY_CLASSES.has(cls)) return 'primary';
    if (SECONDARY_CLASSES.has(cls)) return 'secondary';
    if (MINOR_CLASSES.has(cls)) return 'minor';
  }
  // Fall back to UK road numbering when the class is missing.
  const label = `${step.ref ?? ''} ${step.name ?? ''}`;
  if (/\bM\d+\b/.test(label) || /\bA\d+\(M\)/.test(label)) return 'motorway';
  if (/\bA\d+\b/.test(label)) return 'primary';
  if (/\bB\d+\b/.test(label)) return 'secondary';
  return 'secondary';
}

function roadNumbers(step: MapboxStep): string[] {
  const label = `${step.ref ?? ''};${step.name ?? ''}`;
  return label.match(/\b[MA]\d+(\(M\))?/g) ?? [];
}

function midpoint(coords: LngLat[] | undefined): LngLat | null {
  if (!coords || coords.length === 0) return null;
  return coords[Math.floor(coords.length / 2)];
}

export function analyseRoute(route: MapboxRoute): RouteStats {
  let motorwayM = 0;
  let dualM = 0;
  let minorM = 0;
  let ruralM = 0;
  let longestFast: MapboxStep | null = null;
  const roads: string[] = [];

  for (const leg of route.legs) {
    for (const step of leg.steps) {
      const cls = classifyStep(step);
      if (cls === 'motorway') motorwayM += step.distance;
      else if (cls === 'dual') dualM += step.distance;
      else if (cls === 'minor') minorM += step.distance;
      if ((cls === 'minor' && step.distance >= RURAL_LANE_STEP_M) || (cls === 'secondary' && step.distance >= RURAL_B_ROAD_STEP_M)) ruralM += step.distance;

      if ((cls === 'motorway' || cls === 'dual') && (!longestFast || step.distance > longestFast.distance)) {
        longestFast = step;
      }
      if (cls === 'motorway' || cls === 'dual') {
        for (const r of roadNumbers(step)) if (!roads.includes(r)) roads.push(r);
      }
    }
  }

  const distanceM = route.distance || 1;
  return {
    durationS: route.duration,
    typicalDurationS: route.duration_typical ?? route.duration,
    distanceM: route.distance,
    motorwayM,
    dualM,
    minorM,
    fastRoadShare: (motorwayM + dualM) / distanceM,
    minorShare: minorM / distanceM,
    ruralM,
    anchor: longestFast ? midpoint(longestFast.geometry?.coordinates) : null,
    roads,
  };
}

/**
 * Picks, for one leg, the fastest route and the route that best favours
 * motorways and dual carriageways without being unreasonably slower.
 */
export function chooseLeg(routes: MapboxRoute[]): LegChoice {
  if (routes.length === 0) throw new Error('No routes returned for leg');
  const stats = routes.map(analyseRoute);

  let standardIndex = 0;
  stats.forEach((s, i) => {
    if (s.durationS < stats[standardIndex].durationS) standardIndex = i;
  });
  const standard = stats[standardIndex];
  const limit = standard.durationS * MOTORWAY_TIME_TOLERANCE + MOTORWAY_TIME_SLACK_S;

  let motorwayIndex = standardIndex;
  stats.forEach((s, i) => {
    if (s.durationS > limit) return;
    const best = stats[motorwayIndex];
    // More fast road wins; then fewer country lanes; then the quicker route.
    const fastGain = s.fastRoadShare - best.fastRoadShare;
    const laneGain = best.minorShare - s.minorShare;
    if (fastGain > 0.02 || (Math.abs(fastGain) <= 0.02 && (laneGain > 0.02 || (Math.abs(laneGain) <= 0.02 && s.durationS < best.durationS)))) {
      motorwayIndex = i;
    }
  });

  let recommendedIndex = 0;
  let shortestIndex = 0;
  stats.forEach((s, i) => {
    if (routeScore(s) < routeScore(stats[recommendedIndex])) recommendedIndex = i;
    if (s.distanceM < stats[shortestIndex].distanceM) shortestIndex = i;
  });

  return {
    standardIndex,
    motorwayIndex,
    recommendedIndex,
    shortestIndex,
    standard,
    motorway: stats[motorwayIndex],
    stats,
    significant: standard.distanceM >= SIGNIFICANT_LEG_M,
  };
}

/** Drive time plus the country-road penalty; lower is better. */
export function routeScore(s: Pick<RouteStats, 'durationS' | 'ruralM'>): number {
  return s.durationS + (s.ruralM / 1000) * COUNTRY_PENALTY_S_PER_KM;
}

export interface OptionLeg {
  durationS: number;
  typicalDurationS: number;
  distanceM: number;
  /** Extra point that steers turn-by-turn apps onto the chosen road. */
  via: LngLat | null;
}

/** One turn-by-turn instruction for in-app navigation. */
export interface NavStep {
  instruction: string;
  distanceM: number;
  durationS: number;
  /** Where the manoeuvre happens. */
  location: LngLat;
}

/**
 * recommended: lowest score with country roads penalised (the default).
 * standard: fastest. motorway: most motorway within the time tolerance.
 * shortest: fewest miles. alternative: another distinct route the provider offered.
 */
export type RouteKind = 'recommended' | 'standard' | 'motorway' | 'shortest' | 'alternative';

export interface RouteOption {
  kind: RouteKind;
  available: boolean;
  durationS: number;
  typicalDurationS: number;
  distanceM: number;
  fastRoadShare: number;
  minorShare: number;
  /** Country-road distance (see RouteStats.ruralM); 0 for estimates. */
  ruralM?: number;
  roads: string[];
  legs: OptionLeg[];
  geometry: LngLat[];
  /** Turn-by-turn steps for the in-app navigator (empty for estimates). */
  steps: NavStep[];
}

export interface RouteOptionsResult {
  source: 'google' | 'mapbox' | 'estimate';
  motorway: RouteOption;
  standard: RouteOption;
  /** Both options follow exactly the same roads. */
  identical: boolean;
  /**
   * Every distinct whole-trip option, recommended first, at most
   * MAX_ROUTE_OPTIONS. Missing from estimates and older function deployments.
   */
  alternatives?: RouteOption[];
  /** Set when even the recommended route needs country roads, e.g. a main road is closed. */
  countryRoadWarning?: { ruralKm: number; warnings: string[] } | null;
  generatedAt: string;
}

function sumOption(kind: RouteKind, picks: { stats: RouteStats; route: MapboxRoute; via: LngLat | null }[]): RouteOption {
  const durationS = picks.reduce((a, p) => a + p.stats.durationS, 0);
  const typicalDurationS = picks.reduce((a, p) => a + p.stats.typicalDurationS, 0);
  const distanceM = picks.reduce((a, p) => a + p.stats.distanceM, 0);
  const fastM = picks.reduce((a, p) => a + p.stats.motorwayM + p.stats.dualM, 0);
  const minorM = picks.reduce((a, p) => a + p.stats.minorM, 0);
  const ruralM = picks.reduce((a, p) => a + p.stats.ruralM, 0);
  const roads: string[] = [];
  for (const p of picks) for (const r of p.stats.roads) if (!roads.includes(r)) roads.push(r);
  return {
    kind,
    available: true,
    durationS,
    typicalDurationS,
    distanceM,
    fastRoadShare: distanceM ? fastM / distanceM : 0,
    minorShare: distanceM ? minorM / distanceM : 0,
    ruralM,
    roads,
    legs: picks.map((p) => ({
      durationS: p.stats.durationS,
      typicalDurationS: p.stats.typicalDurationS,
      distanceM: p.stats.distanceM,
      via: p.via,
    })),
    geometry: picks.flatMap((p) => p.route.geometry?.coordinates ?? []),
    steps: picks.flatMap((p) => routeSteps(p.route)),
  };
}

function routeSteps(route: MapboxRoute): NavStep[] {
  const out: NavStep[] = [];
  for (const leg of route.legs) {
    for (const step of leg.steps) {
      const location = step.maneuver?.location ?? step.geometry?.coordinates[0];
      const instruction = step.maneuver?.instruction?.trim();
      if (location && instruction) out.push({ instruction, distanceM: step.distance, durationS: step.duration, location });
    }
  }
  return out;
}

/** Builds the two whole-day options from per-leg alternatives. */
export function buildRouteOptions(legsAlternatives: MapboxRoute[][], now = new Date(), source: RouteOptionsResult['source'] = 'mapbox'): RouteOptionsResult {
  const choices = legsAlternatives.map(chooseLeg);

  const standard = sumOption(
    'standard',
    choices.map((c, i) => ({ stats: c.standard, route: legsAlternatives[i][c.standardIndex], via: null })),
  );
  const motorway = sumOption(
    'motorway',
    choices.map((c, i) => {
      const useMotorway = c.significant ? c.motorwayIndex : c.standardIndex;
      const stats = c.significant ? c.motorway : c.standard;
      // Only steer navigation when the motorway pick differs from the fastest.
      const via = c.significant && c.motorwayIndex !== c.standardIndex ? stats.anchor : null;
      return { stats, route: legsAlternatives[i][useMotorway], via };
    }),
  );

  const fastKm = (motorway.fastRoadShare * motorway.distanceM) / 1000;
  motorway.available = fastKm >= MIN_MOTORWAY_KM;
  const identical = choices.every((c) => !c.significant || c.motorwayIndex === c.standardIndex);

  // Whole-trip options from each leg's pick. Two options with the same pick on
  // every leg drive the same roads, so only the first (higher-priority) one stays.
  const picksFor = (index: (c: LegChoice) => number) => choices.map((c, i) => ({ stats: c.stats[index(c)], route: legsAlternatives[i][index(c)], via: null }));
  const candidates: { kind: RouteKind; key: string; build: () => RouteOption }[] = [
    { kind: 'recommended', key: choices.map((c) => c.recommendedIndex).join(','), build: () => sumOption('recommended', picksFor((c) => c.recommendedIndex)) },
    { kind: 'standard', key: choices.map((c) => c.standardIndex).join(','), build: () => standard },
    { kind: 'motorway', key: choices.map((c) => (c.significant ? c.motorwayIndex : c.standardIndex)).join(','), build: () => motorway },
    { kind: 'shortest', key: choices.map((c) => c.shortestIndex).join(','), build: () => sumOption('shortest', picksFor((c) => c.shortestIndex)) },
  ];
  const seen = new Set<string>();
  const alternatives: RouteOption[] = [];
  for (const c of candidates) {
    if (seen.has(c.key) || alternatives.length >= MAX_ROUTE_OPTIONS) continue;
    if (c.kind === 'motorway' && !motorway.available) continue;
    seen.add(c.key);
    alternatives.push(c.build());
  }
  // One leg (Go Anywhere, a single store): offer the provider's other distinct
  // routes too, best score first. Across several legs the combinations explode.
  if (choices.length === 1) {
    const order = choices[0].stats.map((s, i) => ({ s, i })).sort((a, b) => routeScore(a.s) - routeScore(b.s));
    for (const { i } of order) {
      if (alternatives.length >= MAX_ROUTE_OPTIONS) break;
      if (seen.has(String(i))) continue;
      seen.add(String(i));
      alternatives.push(sumOption('alternative', [{ stats: choices[0].stats[i], route: legsAlternatives[0][i], via: null }]));
    }
  }

  const recommended = alternatives[0];
  const ruralKm = (recommended.ruralM ?? 0) / 1000;
  const warnings = [...new Set(choices.flatMap((c, i) => legsAlternatives[i][c.recommendedIndex].warnings ?? []))];
  const countryRoadWarning = ruralKm >= FORCED_RURAL_KM ? { ruralKm: Math.round(ruralKm * 10) / 10, warnings } : null;

  return { source, motorway, standard, identical, alternatives, countryRoadWarning, generatedAt: now.toISOString() };
}

/** Short name for an option in pickers and on the car screen. */
export function routeKindLabel(kind: RouteKind): string {
  return kind === 'recommended' ? 'Recommended' : kind === 'motorway' ? 'Motorway' : kind === 'shortest' ? 'Shortest' : kind === 'alternative' ? 'Alternative' : 'Fastest';
}

/** Options to offer, recommended first; falls back to the motorway / standard pair from older deployments and estimates. */
export function routeChoices(r: RouteOptionsResult): RouteOption[] {
  if (r.alternatives?.length) return r.alternatives;
  return [r.motorway.available ? r.motorway : null, r.identical && r.motorway.available ? null : r.standard].filter((o): o is RouteOption => !!o);
}

// ---------------------------------------------------------------------------
// Google Directions adapter: converts Google routes into the shape analysed
// above, so the motorway-preferred logic is identical for both providers.

/** Subset of a Google Directions API route that we rely on. */
export interface GoogleRoute {
  legs: {
    distance: { value: number };
    duration: { value: number };
    /** Present when departure_time is set: the live-traffic duration. */
    duration_in_traffic?: { value: number };
    steps: {
      distance: { value: number };
      duration: { value: number };
      html_instructions?: string;
      polyline: { points: string };
      start_location: { lat: number; lng: number };
    }[];
  }[];
  warnings?: string[];
}

/** Decodes a Google encoded polyline into [lng, lat] pairs. */
export function decodePolyline(encoded: string): LngLat[] {
  const out: LngLat[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    for (const axis of [0, 1]) {
      let result = 0;
      let shift = 0;
      let byte: number;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && index < encoded.length);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta;
      else lng += delta;
    }
    out.push([lng / 1e5, lat / 1e5]);
  }
  return out;
}

/** Plain text from Google's HTML instructions ("Turn <b>left</b> onto <b>A404</b>"). */
export function stripHtml(html: string): string {
  return html
    .replace(/<div[^>]*>/gi, '. ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .replace(/(\. )+/g, '. ')
    .trim();
}

/**
 * Google has no road class, so it comes from UK road numbers in the
 * instruction: M roads and A(M) are motorways, A roads primary, B roads
 * secondary, and unnumbered roads count as lanes and streets.
 */
export function googleRoadClass(text: string): string {
  if (/\bM\d+\b/.test(text) || /\bA\d+\(M\)/.test(text)) return 'motorway';
  if (/\bA\d+\b/.test(text)) return 'primary';
  if (/\bB\d+\b/.test(text)) return 'secondary';
  return 'street';
}

export function googleRouteToMapbox(route: GoogleRoute): MapboxRoute {
  let distance = 0;
  let duration = 0;
  let typical = 0;
  const coordinates: LngLat[] = [];
  const legs = route.legs.map((leg) => {
    const live = leg.duration_in_traffic?.value ?? leg.duration.value;
    // Spread the live-traffic delay across the leg's steps.
    const ratio = leg.duration.value > 0 ? live / leg.duration.value : 1;
    distance += leg.distance.value;
    duration += live;
    typical += leg.duration.value;
    const steps: MapboxStep[] = leg.steps.map((st) => {
      const text = stripHtml(st.html_instructions ?? '');
      const coords = decodePolyline(st.polyline.points);
      coordinates.push(...coords);
      const numbers = text.match(/\b[MAB]\d+(\(M\))?/g) ?? [];
      return {
        distance: st.distance.value,
        duration: st.duration.value * ratio,
        ref: numbers.join(';'),
        name: text,
        geometry: { coordinates: coords },
        intersections: [{ mapbox_streets_v8: { class: googleRoadClass(text) } }],
        maneuver: { instruction: text, location: [st.start_location.lng, st.start_location.lat] },
      };
    });
    return { steps };
  });
  return { distance, duration, duration_typical: typical, geometry: { coordinates }, legs, ...(route.warnings?.length ? { warnings: route.warnings } : null) };
}

// ---------------------------------------------------------------------------
// Google Routes API adapter. The legacy Directions API cannot be enabled on
// new Google Cloud projects, so live traffic comes from computeRoutes with
// routingPreference TRAFFIC_AWARE_OPTIMAL. Its routes are converted into the
// Directions shape above.

/** Subset of a Routes API (directions/v2:computeRoutes) route that we rely on. */
export interface RoutesApiRoute {
  legs?: {
    distanceMeters?: number;
    /** Live-traffic duration, e.g. "1955s". */
    duration?: string;
    /** Duration without traffic. */
    staticDuration?: string;
    steps?: {
      distanceMeters?: number;
      staticDuration?: string;
      polyline?: { encodedPolyline?: string };
      startLocation?: { latLng?: { latitude?: number; longitude?: number } };
      navigationInstruction?: { instructions?: string };
    }[];
  }[];
  /** e.g. ["DEFAULT_ROUTE"], ["DEFAULT_ROUTE_ALTERNATE"], ["FUEL_EFFICIENT"]. */
  routeLabels?: string[];
  warnings?: string[];
}

/** The Routes API field mask matching RoutesApiRoute. */
export const ROUTES_API_FIELD_MASK = [
  'routes.routeLabels',
  'routes.warnings',
  'routes.legs.distanceMeters',
  'routes.legs.duration',
  'routes.legs.staticDuration',
  'routes.legs.steps.distanceMeters',
  'routes.legs.steps.staticDuration',
  'routes.legs.steps.polyline.encodedPolyline',
  'routes.legs.steps.startLocation',
  'routes.legs.steps.navigationInstruction.instructions',
].join(',');

/** "1955s" or "12.5s" to seconds; anything else is 0. */
export function parseRoutesDuration(value: string | undefined): number {
  const m = /^(\d+(?:\.\d+)?)s$/.exec(value ?? '');
  return m ? Number(m[1]) : 0;
}

export function routesApiToGoogle(route: RoutesApiRoute): GoogleRoute {
  return {
    ...(route.warnings?.length ? { warnings: route.warnings } : null),
    legs: (route.legs ?? []).map((leg) => {
      const typical = parseRoutesDuration(leg.staticDuration);
      const live = parseRoutesDuration(leg.duration) || typical;
      return {
        distance: { value: leg.distanceMeters ?? 0 },
        duration: { value: typical || live },
        duration_in_traffic: { value: live },
        steps: (leg.steps ?? [])
          .filter((st) => st.polyline?.encodedPolyline)
          .map((st) => ({
            distance: { value: st.distanceMeters ?? 0 },
            duration: { value: parseRoutesDuration(st.staticDuration) },
            // Multi-line instructions ("Turn right onto A404\nContinue to follow A404") read as sentences.
            html_instructions: (st.navigationInstruction?.instructions ?? '').replace(/\n+/g, '. '),
            polyline: { points: st.polyline?.encodedPolyline ?? '' },
            start_location: { lat: st.startLocation?.latLng?.latitude ?? 0, lng: st.startLocation?.latLng?.longitude ?? 0 },
          })),
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Reading Google Routes API refusals, so the function logs say exactly why.

/** Google's error envelope: { error: { code, status, message, details: [{ reason, metadata }] } }. */
export interface GoogleErrorBody {
  error?: {
    code?: number;
    status?: string;
    message?: string;
    details?: { reason?: string; domain?: string; metadata?: Record<string, string> }[];
  };
}

/** What each Google refusal means for this project, so the logs say what to fix. */
export function googleHint(httpStatus: number, status: string | null, reason: string | null): string | null {
  switch (reason) {
    case 'SERVICE_DISABLED':
      return 'The Routes API is not enabled in the Google Cloud project that owns this key. Enable "Routes API" there.';
    case 'API_KEY_SERVICE_BLOCKED':
      return 'This key has an API restriction that does not include "Routes API". Add it under the key\'s API restrictions.';
    case 'API_KEY_ANDROID_APP_BLOCKED':
    case 'API_KEY_IOS_APP_BLOCKED':
    case 'API_KEY_HTTP_REFERRER_BLOCKED':
      return 'This key is restricted to apps or websites, so a server cannot use it. The Supabase secret needs its own server key restricted to the Routes API only, not the Android Maps key.';
    case 'API_KEY_IP_ADDRESS_BLOCKED':
      return 'This key is restricted to certain IP addresses and Supabase is not one of them. Remove the IP restriction on the server key.';
    case 'API_KEY_INVALID':
      return 'Google does not recognise this key. The secret value is wrong, truncated or was deleted. Paste the current key again.';
    case 'BILLING_DISABLED':
      return 'Billing is not enabled on the Google Cloud project that owns this key.';
  }
  if (httpStatus === 429 || status === 'RESOURCE_EXHAUSTED') return 'Quota or rate limit reached on the Routes API.';
  if (httpStatus === 403) return 'Google refused the key (403). Check the key restrictions and that Routes API is enabled.';
  if (httpStatus === 400 && status === 'INVALID_ARGUMENT') return 'Google rejected the request or the key as invalid (400).';
  return null;
}

/** Pulls the exact reason out of Google's error body. Contains no secrets. */
export function describeGoogleError(httpStatus: number, body: GoogleErrorBody | null) {
  const e = body?.error;
  const detail = e?.details?.find((d) => d.reason);
  const reason = detail?.reason ?? null;
  const status = e?.status ?? null;
  return {
    httpStatus,
    googleStatus: status,
    reason,
    message: e?.message ?? null,
    service: detail?.metadata?.service ?? null,
    keyProject: detail?.metadata?.consumer ?? null,
    hint: googleHint(httpStatus, status, reason),
  };
}
