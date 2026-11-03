import {
  MAX_PLACE_RESULTS,
  PLACES_FIELD_MASK,
  buildPlacesRequest,
  cleanPlaceQuery,
  describePlacesError,
  isSearchableQuery,
  parsePlacesResponse,
} from '../supabase/functions/_shared/places';
import { mergeSuggestions, nominatimUrl, parseNominatimRows, postcodeSuggestion } from '../src/lib/places';

describe('Google Places (New) request and response', () => {
  it('asks for UK results, biased to the phone when its position is known', () => {
    const plain = buildPlacesRequest('  Wembley   Stadium ');
    expect(plain).toMatchObject({ textQuery: 'Wembley Stadium', regionCode: 'GB', languageCode: 'en-GB', maxResultCount: MAX_PLACE_RESULTS });
    expect(plain.locationBias).toBeUndefined();

    const near = buildPlacesRequest('Kilburn Station', { lat: 51.53, lng: -0.19 });
    expect(near.locationBias).toEqual({ circle: { center: { latitude: 51.53, longitude: -0.19 }, radius: 50_000 } });
    expect(buildPlacesRequest('x', { lat: 999, lng: 0 }).locationBias).toBeUndefined();
  });

  it('only asks Google for the fields it needs', () => {
    expect(PLACES_FIELD_MASK.split(',').sort()).toEqual(['places.displayName', 'places.formattedAddress', 'places.id', 'places.location', 'places.primaryTypeDisplayName']);
  });

  it('needs three letters before it searches', () => {
    expect(isSearchableQuery('ab')).toBe(false);
    expect(isSearchableQuery('  ab  ')).toBe(false);
    expect(isSearchableQuery('Kilburn')).toBe(true);
    expect(cleanPlaceQuery('a'.repeat(300))).toHaveLength(120);
  });

  it('reads landmarks out of a Places response', () => {
    const places = parsePlacesResponse({
      places: [
        { id: 'abc', displayName: { text: 'Wembley Stadium' }, formattedAddress: 'Wembley, London HA9 0WS, UK', location: { latitude: 51.556, longitude: -0.2796 }, primaryTypeDisplayName: { text: 'Stadium' } },
        { id: 'def', displayName: { text: 'Kilburn' }, formattedAddress: 'London NW6, UK', location: { latitude: 51.5347, longitude: -0.2047 } },
      ],
    });
    expect(places).toEqual([
      { id: 'g:abc', name: 'Wembley Stadium', address: 'Wembley, London HA9 0WS, UK', lat: 51.556, lng: -0.2796, kind: 'Stadium', source: 'google' },
      { id: 'g:def', name: 'Kilburn', address: 'London NW6, UK', lat: 51.5347, lng: -0.2047, source: 'google' },
    ]);
  });

  it('drops rows with no name or no position, and tolerates nonsense', () => {
    expect(parsePlacesResponse({ places: [{ displayName: { text: '' }, location: { latitude: 1, longitude: 1 } }, { displayName: { text: 'No spot' } }, null, { displayName: { text: 'Bad' }, location: { latitude: 120, longitude: 0 } }] })).toEqual([]);
    expect(parsePlacesResponse(null)).toEqual([]);
    expect(parsePlacesResponse({})).toEqual([]);
    expect(parsePlacesResponse({ places: 'nope' })).toEqual([]);
  });

  it('explains a Google refusal without leaking the key', () => {
    const text = describePlacesError(403, {
      error: { status: 'PERMISSION_DENIED', message: 'Places API (New) has not been used. key=AIzaSyA1234567890abcdefghijKLMNOP', details: [{ reason: 'SERVICE_DISABLED' }] },
    });
    expect(text).toContain('403');
    expect(text).toContain('PERMISSION_DENIED / SERVICE_DISABLED');
    expect(text).toContain('Places API (New)');
    expect(text).not.toMatch(/AIza/);
  });
});

describe('OpenStreetMap fallback', () => {
  it('builds a UK-only search with a soft bias to the phone', () => {
    const url = new URL(nominatimUrl('Wembley Stadium', { lat: 51.5, lng: -0.2 }));
    expect(url.searchParams.get('countrycodes')).toBe('gb');
    expect(url.searchParams.get('q')).toBe('Wembley Stadium');
    expect(url.searchParams.get('limit')).toBe(String(MAX_PLACE_RESULTS));
    expect(url.searchParams.get('bounded')).toBe('0');
    expect(url.searchParams.get('viewbox')).toBeTruthy();
    expect(new URL(nominatimUrl('Wembley Stadium')).searchParams.get('viewbox')).toBeNull();
  });

  it('turns rows into suggestions with a name, an address and a kind', () => {
    const rows = [
      { place_id: 99, lat: '51.5347', lon: '-0.2047', display_name: 'Kilburn Park, Brent, London, NW6, United Kingdom', name: 'Kilburn Park', type: 'underground_station' },
      { lat: 'x', lon: '1', display_name: 'Broken' },
      { place_id: 1, lat: '51', lon: '-1', display_name: 'Reading, Berkshire, England' },
    ];
    const out = parseNominatimRows(rows);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({ id: 'o:99', name: 'Kilburn Park', address: 'Brent, London, NW6, United Kingdom', lat: 51.5347, lng: -0.2047, kind: 'Underground station', source: 'osm' });
    expect(out[1].name).toBe('Reading');
    expect(out[1].kind).toBeUndefined();
    expect(parseNominatimRows({})).toEqual([]);
  });

  it('wraps a typed postcode as an exact result', () => {
    expect(postcodeSuggestion('rg11aa', { lat: 51.45, lng: -0.97 })).toMatchObject({ name: 'RG1 1AA', kind: 'Postcode', source: 'postcode', lat: 51.45, lng: -0.97 });
  });

  it('merges lists without repeating a place', () => {
    const a = { id: 'g:1', name: 'Wembley Stadium', address: '', lat: 51.556, lng: -0.2796, source: 'google' as const };
    const b = { id: 'o:1', name: 'wembley stadium', address: '', lat: 51.5561, lng: -0.2795, source: 'osm' as const };
    const c = { id: 'o:2', name: 'Wembley Park', address: '', lat: 51.563, lng: -0.2796, source: 'osm' as const };
    expect(mergeSuggestions([a], [b, c]).map((s) => s.id)).toEqual(['g:1', 'o:2']);
  });
});
