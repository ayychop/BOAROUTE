import {
  MAX_RECENT_DESTINATIONS,
  forgetDestination,
  parseRecentDestinations,
  rememberDestination,
  samePlace,
  serialiseRecentDestinations,
  type RecentDestination,
} from '../src/lib/recent-destinations';

const dest = (label: string, lat: number, lng: number, at: number, subtitle?: string): RecentDestination => ({ label, lat, lng, at, ...(subtitle ? { subtitle } : null) });

describe('recent destinations', () => {
  it('keeps the last five, newest first', () => {
    let list: RecentDestination[] = [];
    for (let i = 0; i < 8; i++) list = rememberDestination(list, dest(`Place ${i}`, 51 + i * 0.1, -1, i));
    expect(MAX_RECENT_DESTINATIONS).toBe(5);
    expect(list).toHaveLength(5);
    expect(list.map((d) => d.label)).toEqual(['Place 7', 'Place 6', 'Place 5', 'Place 4', 'Place 3']);
  });

  it('moves a repeated place to the front instead of listing it twice', () => {
    let list = rememberDestination([], dest('Wembley Stadium', 51.556, -0.2796, 1));
    list = rememberDestination(list, dest('Kilburn Station', 51.5347, -0.2047, 2));
    list = rememberDestination(list, dest('wembley  stadium', 51.556, -0.2796, 3));
    expect(list.map((d) => d.label)).toEqual(['wembley  stadium', 'Kilburn Station']);
  });

  it('treats two names for practically the same spot as one place', () => {
    const a = dest('Tesco Extra', 51.5, -0.1, 1);
    const b = dest('Tesco car park', 51.50020, -0.1001, 2);
    expect(samePlace(a, b)).toBe(true);
    expect(samePlace(a, dest('Tesco Extra North', 51.52, -0.1, 3))).toBe(false);
  });

  it('forgets one entry', () => {
    const list = [dest('A', 51, -1, 2), dest('B', 52, -1, 1)];
    expect(forgetDestination(list, list[0]).map((d) => d.label)).toEqual(['B']);
  });

  it('ignores entries with no name or an unusable position', () => {
    expect(rememberDestination([], dest('  ', 51, -1, 1))).toEqual([]);
    expect(rememberDestination([], dest('X', Number.NaN, -1, 1))).toEqual([]);
  });

  it('round-trips through storage and survives damage', () => {
    const list = [dest('Wembley Stadium', 51.556, -0.2796, 5, 'Wembley, London'), dest('RG1 1AA', 51.45, -0.97, 4)];
    expect(parseRecentDestinations(serialiseRecentDestinations(list))).toEqual(list);
    expect(parseRecentDestinations(null)).toEqual([]);
    expect(parseRecentDestinations('{not json')).toEqual([]);
    expect(parseRecentDestinations('{"a":1}')).toEqual([]);
    const damaged = JSON.stringify([{ label: 'ok', lat: 51, lng: -1, at: 1 }, { label: '', lat: 51, lng: -1 }, { label: 'far', lat: 200, lng: 0, at: 2 }, null, { label: 'no coords' }]);
    expect(parseRecentDestinations(damaged).map((d) => d.label)).toEqual(['ok']);
  });

  it('caps a stored list that is too long and sorts it newest first', () => {
    const many = Array.from({ length: 9 }, (_, i) => dest(`P${i}`, 50 + i * 0.2, -1, i));
    const parsed = parseRecentDestinations(JSON.stringify(many));
    expect(parsed).toHaveLength(5);
    expect(parsed[0].label).toBe('P8');
  });
});
