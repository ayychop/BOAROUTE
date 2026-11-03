import { ARRIVED_M, NO_STORES_MESSAGE, NO_STORES_TITLE, burnInOffset, clockButtonState, clockTapAction, formatDistance, metresBetween, nearestStores, pickableStores } from '../src/lib/drive-mode';
import { MIN_VISIT_MS } from '../src/lib/visit-timer';

const startedAt = new Date(2026, 9, 29, 10, 0).toISOString();
const t0 = new Date(startedAt).getTime();
const base = { storeId: 's1', storeName: 'Tesco Reading', activeStoreName: 'Tesco Reading', visitsLeft: 1, now: t0 };

describe('screen saver clock button', () => {
  it('asks for a store before clocking in', () => {
    const s = clockButtonState({ ...base, activeVisit: null, storeId: null, storeName: null });
    expect(s.kind).toBe('pick');
    expect(s.label).toBe('Clock In');
  });

  it('clocks in at the chosen store', () => {
    const s = clockButtonState({ ...base, activeVisit: null });
    expect(s).toMatchObject({ kind: 'start', label: 'Clock In', sub: 'Tesco Reading' });
  });

  it('refuses at the OM weekly limit', () => {
    const s = clockButtonState({ ...base, activeVisit: null, visitsLeft: 0 });
    expect(s.kind).toBe('limit');
    expect(s.sub).toContain('weekly limit');
  });

  it('is locked for the first 25 minutes, then free to clock out', () => {
    const visit = { storeId: 's1', startedAt };
    const early = clockButtonState({ ...base, activeVisit: visit, now: t0 + 10 * 60_000 });
    expect(early.kind).toBe('locked');
    expect(early.label).toBe('Clock Out');
    expect(early.kind === 'locked' && early.remainingMs).toBe(MIN_VISIT_MS - 10 * 60_000);

    const done = clockButtonState({ ...base, activeVisit: visit, now: t0 + 26 * 60_000 });
    expect(done.kind).toBe('complete');
    expect(done.label).toBe('Clock Out');
  });

  it('stays on the active visit even when a different store is picked or the limit is hit', () => {
    const s = clockButtonState({ ...base, activeVisit: { storeId: 's2', startedAt }, activeStoreName: 'Boots', storeId: 's1', visitsLeft: 0, now: t0 + 30 * 60_000 });
    expect(s).toMatchObject({ kind: 'complete', sub: 'Boots' });
  });
});

describe('what a tap on the clock button does', () => {
  const pick = clockButtonState({ ...base, activeVisit: null, storeId: null, storeName: null });

  it('opens the store picker when stores are assigned', () => {
    expect(clockTapAction(pick, 3)).toEqual({ action: 'pick-store' });
    expect(clockTapAction(pick, 1)).toEqual({ action: 'pick-store' });
  });

  it('tells someone with no stores to contact admin, and never opens an empty picker', () => {
    expect(clockTapAction(pick, 0)).toEqual({ action: 'no-stores' });
    expect(NO_STORES_MESSAGE).toBe('Please contact admin to assign a store.');
    expect(NO_STORES_TITLE).toBeTruthy();
  });

  it('answers every state with an action (a tap is never ignored)', () => {
    const visit = { storeId: 's1', startedAt };
    expect(clockTapAction(clockButtonState({ ...base, activeVisit: null }), 2)).toEqual({ action: 'start' });
    expect(clockTapAction(clockButtonState({ ...base, activeVisit: null, visitsLeft: 0 }), 2)).toEqual({ action: 'limit' });
    expect(clockTapAction(clockButtonState({ ...base, activeVisit: visit, now: t0 + 10 * 60_000 }), 2)).toEqual({ action: 'locked', remainingMs: MIN_VISIT_MS - 10 * 60_000 });
    expect(clockTapAction(clockButtonState({ ...base, activeVisit: visit, now: t0 + 30 * 60_000 }), 2)).toEqual({ action: 'complete' });
  });

  it('invites the tap on the button itself', () => {
    expect(pick.sub).toBe('Tap to choose your store');
  });
});

describe('store picker list', () => {
  const stores = [
    { id: 'far', name: 'Carphone Warehouse High Wycombe Eden Shopping Centre', address: 'Eden, High Wycombe', latitude: 51.63, longitude: -0.75 },
    { id: 'none', name: 'Argos Marlow', address: 'High Street, Marlow', latitude: null, longitude: null },
    { id: 'near', name: 'Currys Reading', address: 'Reading', latitude: 51.4545, longitude: -0.9785 },
    { id: 'also-none', name: 'Boots Aylesbury', address: 'Aylesbury', latitude: null, longitude: null },
  ];
  const here = { lat: 51.455, lng: -0.978 };

  it('lists every store, nearest first, then those without a position A to Z', () => {
    expect(pickableStores(here, stores).map((r) => r.store.id)).toEqual(['near', 'far', 'none', 'also-none']);
  });

  it('lists A to Z when the position is unknown, and keeps stores without coordinates', () => {
    const out = pickableStores(null, stores);
    expect(out.map((r) => r.store.name)).toEqual(['Argos Marlow', 'Boots Aylesbury', 'Carphone Warehouse High Wycombe Eden Shopping Centre', 'Currys Reading']);
    expect(out.every((r) => r.distanceM === null)).toBe(true);
  });

  it('searches name and address, every word', () => {
    expect(pickableStores(here, stores, 'wycombe').map((r) => r.store.id)).toEqual(['far']);
    expect(pickableStores(here, stores, 'high street').map((r) => r.store.id)).toEqual(['none']);
    expect(pickableStores(here, stores, 'HIGH wycombe eden').map((r) => r.store.id)).toEqual(['far']);
    expect(pickableStores(here, stores, 'nothing')).toEqual([]);
  });

  it('does not cut the list', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ id: String(i), name: `Store ${i}`, address: '', latitude: 51 + i / 100, longitude: 0 }));
    expect(pickableStores(here, many)).toHaveLength(40);
  });

  it('writes distances for people', () => {
    expect(formatDistance(0)).toBe('0 m');
    expect(formatDistance(347)).toBe('350 m');
    expect(formatDistance(1609.344)).toBe('1.0 mi');
    expect(formatDistance(3862)).toBe('2.4 mi');
  });
});

describe('distance helpers', () => {
  it('measures great-circle metres', () => {
    expect(metresBetween({ lat: 51, lng: 0 }, { lat: 52, lng: 0 })).toBeGreaterThan(111_000);
    expect(metresBetween({ lat: 51, lng: 0 }, { lat: 52, lng: 0 })).toBeLessThan(111_400);
    expect(metresBetween({ lat: 51, lng: 0 }, { lat: 51, lng: 0 })).toBe(0);
  });

  it('sorts stores by distance and drops those without coordinates', () => {
    const stores = [
      { id: 'far', latitude: 51.6, longitude: -0.1 },
      { id: 'none', latitude: null, longitude: null },
      { id: 'near', latitude: 51.5005, longitude: -0.1 },
    ];
    const out = nearestStores({ lat: 51.5, lng: -0.1 }, stores);
    expect(out.map((r) => r.store.id)).toEqual(['near', 'far']);
    expect(out[0].distanceM).toBeLessThan(ARRIVED_M);
    expect(out[1].distanceM).toBeGreaterThan(ARRIVED_M);
  });

  it('keeps list order without a fix and honours the limit', () => {
    const stores = Array.from({ length: 9 }, (_, i) => ({ id: String(i), latitude: 51 + i / 100, longitude: 0 }));
    expect(nearestStores(null, stores, 3).map((r) => r.store.id)).toEqual(['0', '1', '2']);
    expect(nearestStores(null, stores)[0].distanceM).toBeNull();
  });
});

describe('burn-in drift', () => {
  it('stays within range and keeps moving', () => {
    const seen = new Set<string>();
    for (let m = 0; m < 600; m++) {
      const o = burnInOffset(m, 18);
      expect(Math.abs(o.x)).toBeLessThanOrEqual(18);
      expect(Math.abs(o.y)).toBeLessThanOrEqual(18);
      seen.add(`${o.x},${o.y}`);
    }
    expect(seen.size).toBeGreaterThan(20);
  });
});
