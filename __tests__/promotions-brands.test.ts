/**
 * Many deals for one brand: three EE offers, two Tesco ones, even with the very same title.
 * Runs the real save path (hooks/usePromotions) with the phone's storage and notification
 * scheduling swapped for in-memory fakes.
 */
const mockPrefs = new Map<string, string>();
let mockReminderSeq = 0;
const mockCancelled: string[] = [];
const mockScheduledFor: string[] = [];

jest.mock('../src/lib/prefs', () => ({
  getPref: (k: string) => mockPrefs.get(k) ?? null,
  setPref: (k: string, v: string | null) => (v === null ? mockPrefs.delete(k) : mockPrefs.set(k, v)),
}));
jest.mock('../src/services/promotion-reminders', () => ({
  schedulePromotionReminder: async (p: { id: string }) => {
    mockScheduledFor.push(p.id);
    return `reminder-${++mockReminderSeq}`;
  },
  cancelPromotionReminder: async (id: string | null | undefined) => {
    if (id) mockCancelled.push(id);
  },
}));

import { MAX_PROMOTIONS, brandKey, brandOf, cleanBrand, filterByBrand, hasRoomForPromotion, promotionBrands, upsertPromotion, validatePromotion, parsePromotions, type Promotion } from '../src/lib/promotions';

const D = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-11-03T12:00:00Z').getTime();

type Hooks = typeof import('../src/hooks/usePromotions');
function load(): Hooks {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../src/hooks/usePromotions');
}

beforeEach(() => {
  mockPrefs.clear();
  mockCancelled.length = 0;
  mockScheduledFor.length = 0;
  mockReminderSeq = 0;
});

describe('saving several deals for the same brand', () => {
  it('keeps three EE deals and two Tesco deals, each its own deal', async () => {
    const h = load();
    const ee = ['Upgrade offer', 'SIM only', 'Broadband bundle'];
    const tesco = ['Clubcard price', 'Mobile top-up'];
    for (const title of ee) await h.savePromotion({ title, brand: 'EE', description: '', expiresAt: Date.now() + 5 * D });
    for (const title of tesco) await h.savePromotion({ title, brand: 'Tesco', description: '', expiresAt: Date.now() + 6 * D });

    const list = h.getAllPromotions();
    expect(list).toHaveLength(5);
    expect(new Set(list.map((p) => p.id)).size).toBe(5);
    expect(promotionBrands(list).map((b) => [b.brand, b.count])).toEqual([
      ['EE', 3],
      ['Tesco', 2],
    ]);
    expect(filterByBrand(list, brandKey('EE')).map((p) => p.title).sort()).toEqual([...ee].sort());
    expect(filterByBrand(list, brandKey('Tesco'))).toHaveLength(2);
    // Each one has its own 24-hour reminder.
    expect(new Set(list.map((p) => p.reminderId)).size).toBe(5);
    expect(mockScheduledFor).toHaveLength(5);
  });

  it('even allows two deals with the identical brand and title', async () => {
    const h = load();
    const same = { title: 'EE upgrade', brand: 'EE', description: '', expiresAt: Date.now() + 4 * D };
    const a = await h.savePromotion(same);
    const b = await h.savePromotion({ ...same, description: 'A second, different EE upgrade code' });
    expect(a.promotion.id).not.toBe(b.promotion.id);
    expect(h.getAllPromotions()).toHaveLength(2);
  });

  it('editing one deal leaves its brand-mates alone, and deleting one removes only that deal and its reminder', async () => {
    const h = load();
    const a = await h.savePromotion({ title: 'One', brand: 'EE', description: '', expiresAt: Date.now() + 5 * D });
    const b = await h.savePromotion({ title: 'Two', brand: 'EE', description: '', expiresAt: Date.now() + 6 * D });
    await h.savePromotion({ title: 'One (edited)', brand: 'EE', description: 'x', expiresAt: Date.now() + 7 * D }, a.promotion.id);
    expect(h.getAllPromotions().map((p) => p.title).sort()).toEqual(['One (edited)', 'Two']);
    expect(mockCancelled).toContain(a.promotion.reminderId);
    await h.deletePromotion(b.promotion.id);
    expect(h.getAllPromotions().map((p) => p.title)).toEqual(['One (edited)']);
    expect(mockCancelled).toContain(b.promotion.reminderId);
  });

  it('survives a restart: every deal and its brand come back', async () => {
    const h = load();
    for (const t of ['a', 'b', 'c']) await h.savePromotion({ title: t, brand: 'EE', description: '', expiresAt: Date.now() + 5 * D });
    const again = load();
    expect(again.getAllPromotions().map((p) => p.brand)).toEqual(['EE', 'EE', 'EE']);
  });

  it('stores no brand as no brand, and tidies a typed one', async () => {
    const h = load();
    const none = await h.savePromotion({ title: 'Mystery deal', description: '', expiresAt: Date.now() + 5 * D });
    const typed = await h.savePromotion({ title: 'Currys offer', brand: '  Currys   PC World ', description: '', expiresAt: Date.now() + 5 * D });
    expect(none.promotion.brand).toBeNull();
    expect(typed.promotion.brand).toBe('Currys PC World');
  });
});

describe('brands', () => {
  const p = (id: string, title: string, brand: string | null, expiresAt = NOW + D): Promotion => ({ id, title, brand, description: '', expiresAt, createdAt: 0, reminderId: null });

  it('groups by brand without caring about case or spacing', () => {
    const list = [p('1', 'x', 'EE'), p('2', 'y', 'ee'), p('3', 'z', ' EE ')];
    expect(promotionBrands(list)).toEqual([{ brand: 'EE', key: 'ee', count: 3 }]);
    expect(brandKey('  Tesco  Extra ')).toBe('tesco extra');
  });

  it('recognises the brand in the title of deals saved before brands existed', () => {
    expect(brandOf(p('1', 'EE upgrade offer', null))).toBe('EE');
    expect(brandOf(p('2', 'Free handset at Tesco', null))).toBe('Tesco');
    expect(brandOf(p('3', 'Three-month trial', null))).toBe('Three');
    expect(brandOf(p('4', 'FREE SIM', null))).toBeNull();
    // A word that merely contains a brand is not that brand ("Employee" holds "ee").
    expect(brandOf(p('5', 'Employee discount', null))).toBeNull();
    expect(brandOf(p('6', 'Employee discount', 'Argos'))).toBe('Argos');
  });

  it('lists the busiest brand first and skips deals with none', () => {
    const list = [p('1', 'a', 'Tesco'), p('2', 'b', 'EE'), p('3', 'c', 'EE'), p('4', 'Mystery', null)];
    expect(promotionBrands(list).map((b) => [b.brand, b.count])).toEqual([
      ['EE', 2],
      ['Tesco', 1],
    ]);
  });

  it('filters to every deal of one brand, or shows all', () => {
    const list = [p('1', 'a', 'EE'), p('2', 'b', 'EE'), p('3', 'c', 'EE'), p('4', 'd', 'Tesco')];
    expect(filterByBrand(list, 'ee').map((x) => x.id)).toEqual(['1', '2', '3']);
    expect(filterByBrand(list, null)).toHaveLength(4);
    expect(filterByBrand(list, 'nobody')).toEqual([]);
  });

  it('reads old saved lists (no brand) and new ones', () => {
    const old = JSON.stringify([{ id: 'a', title: 'EE deal', expiresAt: NOW }]);
    expect(parsePromotions(old)[0].brand).toBeNull();
    const fresh = JSON.stringify([{ id: 'a', title: 't', brand: '  EE  ', expiresAt: NOW }, { id: 'b', title: 't', brand: 5, expiresAt: NOW }]);
    expect(parsePromotions(fresh).map((x) => x.brand)).toEqual(['EE', null]);
  });

  it('limits the brand length and cleans it', () => {
    const ok = { title: 'T', description: '', expiresAt: NOW + D };
    expect(validatePromotion({ ...ok, brand: 'x'.repeat(31) }, NOW)).toContain('brand');
    expect(validatePromotion({ ...ok, brand: 'EE' }, NOW)).toBeNull();
    expect(validatePromotion(ok, NOW)).toBeNull();
    expect(cleanBrand('   ')).toBeNull();
    expect(cleanBrand(undefined)).toBeNull();
  });
});

describe('the list ceiling never touches a live deal', () => {
  const deal = (i: number, expiresAt: number): Promotion => ({ id: `p${i}`, title: `Deal ${i}`, brand: 'EE', description: '', expiresAt, createdAt: i, reminderId: null });

  it('is far above real use, and brand is not part of it', () => {
    expect(MAX_PROMOTIONS).toBeGreaterThanOrEqual(1000);
    let list: Promotion[] = [];
    for (let i = 0; i < 300; i++) list = upsertPromotion(list, deal(i, NOW + D), NOW);
    expect(list).toHaveLength(300);
    expect(promotionBrands(list)).toEqual([{ brand: 'EE', key: 'ee', count: 300 }]);
  });

  it('makes room with the oldest finished deals first, and keeps every live one', () => {
    const live = Array.from({ length: MAX_PROMOTIONS - 2 }, (_, i) => deal(i, NOW + D));
    const finished = [deal(9001, NOW - 9 * D), deal(9002, NOW - 1 * D)];
    const full = [...live, ...finished];
    expect(hasRoomForPromotion(full, NOW)).toBe(true);
    const next = upsertPromotion(full, deal(9100, NOW + D), NOW);
    expect(next).toHaveLength(MAX_PROMOTIONS);
    // One place was needed: the deal that ended longest ago goes; the other finished one and every live one stay.
    expect(next.some((x) => x.id === 'p9001')).toBe(false);
    expect(next.some((x) => x.id === 'p9002')).toBe(true);
    expect(next.some((x) => x.id === 'p0')).toBe(true);
    expect(next.filter((x) => x.expiresAt > NOW)).toHaveLength(MAX_PROMOTIONS - 2 + 1);
  });

  it('refuses a new deal rather than deleting a live one when the list is full of live deals', async () => {
    const full = Array.from({ length: MAX_PROMOTIONS }, (_, i) => deal(i, Date.now() + D));
    expect(hasRoomForPromotion(full, Date.now())).toBe(false);
    mockPrefs.set('promotions.list', JSON.stringify(full));
    const h = load();
    await expect(h.savePromotion({ title: 'One too many', description: '', expiresAt: Date.now() + 3 * D })).rejects.toThrow(/full/);
    expect(h.getAllPromotions()).toHaveLength(MAX_PROMOTIONS);
    // Editing an existing deal is still allowed.
    await expect(h.savePromotion({ title: 'Renamed', description: '', expiresAt: Date.now() + 3 * D }, 'p0')).resolves.toBeDefined();
  });
});
