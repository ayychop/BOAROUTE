import {
  DESCRIPTION_MAX,
  MAX_PROMOTIONS,
  REMINDER_LEAD_MS,
  TITLE_MAX,
  countdown,
  newPromotionId,
  parsePromotions,
  promotionsSummary,
  reminderTime,
  removePromotion,
  serialisePromotions,
  splitPromotions,
  upsertPromotion,
  validatePromotion,
  type Promotion,
} from '../src/lib/promotions';

const S = 1000;
const M = 60 * S;
const H = 60 * M;
const D = 24 * H;
const NOW = new Date('2026-11-03T12:00:00Z').getTime();

const promo = (id: string, expiresAt: number, extra: Partial<Promotion> = {}): Promotion => ({ id, title: `Deal ${id}`, description: '', expiresAt, createdAt: NOW - D, reminderId: null, ...extra });

describe('promotion countdown wording', () => {
  it.each([
    [4 * D + 3 * H, 'Expires in 4 days', 'calm'],
    [3 * D + 1 * H, 'Expires in 3 days', 'soon'],
    [2 * D, 'Expires in 2 days', 'soon'],
    [1 * D + 6 * H, 'Expires in 1 day 6h', 'soon'],
    [1 * D, 'Expires in 1 day', 'soon'],
    [5 * H + 12 * M + 9 * S, 'Expires in 5h 12m 09s', 'urgent'],
    [12 * M + 5 * S, 'Expires in 12m 05s', 'urgent'],
    [42 * S, 'Expires in 42s', 'urgent'],
  ])('%d ms left reads "%s" (%s)', (remaining, text, tone) => {
    const c = countdown(NOW + remaining, NOW);
    expect(c.text).toBe(text);
    expect(c.tone).toBe(tone);
    expect(c.expired).toBe(false);
  });

  it('counts down second by second in the last day', () => {
    const end = NOW + 2 * H;
    expect(countdown(end, NOW).text).toBe('Expires in 2h 00m 00s');
    expect(countdown(end, NOW + 1 * S).text).toBe('Expires in 1h 59m 59s');
    expect(countdown(end, NOW + 61 * S).text).toBe('Expires in 1h 58m 59s');
  });

  it('says how long ago a deal ended', () => {
    expect(countdown(NOW - 5 * S, NOW)).toMatchObject({ expired: true, text: 'Expired just now', tone: 'expired' });
    expect(countdown(NOW - 7 * M, NOW).text).toBe('Expired 7 min ago');
    expect(countdown(NOW - 1 * H, NOW).text).toBe('Expired 1 hour ago');
    expect(countdown(NOW - 5 * H, NOW).text).toBe('Expired 5 hours ago');
    expect(countdown(NOW - 1 * D, NOW).text).toBe('Expired 1 day ago');
    expect(countdown(NOW - 9 * D, NOW).text).toBe('Expired 9 days ago');
    expect(countdown(NOW, NOW).expired).toBe(true);
  });
});

describe('24 hour reminder', () => {
  it('fires exactly 24 hours before the deal ends', () => {
    const end = NOW + 5 * D;
    expect(REMINDER_LEAD_MS).toBe(D);
    expect(reminderTime(end, NOW)).toBe(end - D);
  });

  it('is skipped when that moment has already passed or is about to', () => {
    expect(reminderTime(NOW + 23 * H, NOW)).toBeNull();
    expect(reminderTime(NOW + D, NOW)).toBeNull();
    expect(reminderTime(NOW + D + 3 * S, NOW)).toBeNull();
    expect(reminderTime(NOW + D + 10 * S, NOW)).toBe(NOW + 10 * S);
    expect(reminderTime(NOW - H, NOW)).toBeNull();
  });
});

describe('promotion form validation', () => {
  const ok = { title: 'EE upgrade', description: 'Free handset', expiresAt: NOW + D };
  it('accepts a good deal', () => expect(validatePromotion(ok, NOW)).toBeNull());
  it('needs a title', () => expect(validatePromotion({ ...ok, title: '   ' }, NOW)).toBe('Give the deal a title.'));
  it('keeps the title and description within their limits', () => {
    expect(validatePromotion({ ...ok, title: 'x'.repeat(TITLE_MAX + 1) }, NOW)).toContain('title');
    expect(validatePromotion({ ...ok, description: 'x'.repeat(DESCRIPTION_MAX + 1) }, NOW)).toContain('description');
  });
  it('needs an end in the future', () => {
    expect(validatePromotion({ ...ok, expiresAt: NOW - 1 }, NOW)).toBe('Pick an end date in the future.');
    expect(validatePromotion({ ...ok, expiresAt: NOW }, NOW)).toBe('Pick an end date in the future.');
    expect(validatePromotion({ ...ok, expiresAt: Number.NaN }, NOW)).toBe('Pick when the deal ends.');
  });
});

describe('promotion list', () => {
  it('lists live deals soonest-ending first, then finished ones newest first', () => {
    const list = [promo('late', NOW + 9 * D), promo('old', NOW - 5 * D), promo('soon', NOW + 1 * H), promo('recent', NOW - 1 * H)];
    const { active, expired } = splitPromotions(list, NOW);
    expect(active.map((p) => p.id)).toEqual(['soon', 'late']);
    expect(expired.map((p) => p.id)).toEqual(['recent', 'old']);
  });

  it('adds new deals first, replaces edited ones in place and removes deleted ones', () => {
    let list = upsertPromotion([], promo('a', NOW + D));
    list = upsertPromotion(list, promo('b', NOW + 2 * D));
    expect(list.map((p) => p.id)).toEqual(['b', 'a']);
    list = upsertPromotion(list, promo('a', NOW + 3 * D, { title: 'Renamed' }));
    expect(list.map((p) => p.title)).toEqual(['Deal b', 'Renamed']);
    expect(removePromotion(list, 'b').map((p) => p.id)).toEqual(['a']);
  });

  it('never grows past its cap', () => {
    let list: Promotion[] = [];
    for (let i = 0; i < MAX_PROMOTIONS + 5; i++) list = upsertPromotion(list, promo(`p${i}`, NOW + D));
    expect(list).toHaveLength(MAX_PROMOTIONS);
  });

  it('round-trips through storage and drops damaged rows and duplicates', () => {
    const list = [promo('a', NOW + D, { description: 'Code TESCO10', reminderId: 'n1' }), promo('b', NOW + 2 * D)];
    expect(parsePromotions(serialisePromotions(list))).toEqual(list);
    expect(parsePromotions(null)).toEqual([]);
    expect(parsePromotions('oops')).toEqual([]);
    const damaged = JSON.stringify([{ id: 'ok', title: 'Fine', expiresAt: NOW }, { id: 'ok', title: 'Dup', expiresAt: NOW }, { title: 'No id', expiresAt: NOW }, { id: 'x', title: '', expiresAt: NOW }, { id: 'y', title: 'No date' }]);
    expect(parsePromotions(damaged).map((p) => p.id)).toEqual(['ok']);
  });

  it('makes ids that differ', () => {
    expect(newPromotionId(1_000_000, () => 0.1)).not.toBe(newPromotionId(1_000_000, () => 0.9));
    expect(newPromotionId(1_000_000, () => 0.5)).toMatch(/^[0-9a-z]+-[0-9a-z]{4}$/);
  });

  it('summarises for the Home tile', () => {
    expect(promotionsSummary([], NOW)).toEqual({ live: 0, sub: 'Track EE, O2, Tesco and more' });
    expect(promotionsSummary([promo('x', NOW - H)], NOW)).toEqual({ live: 0, sub: 'All finished. Add a new one' });
    expect(promotionsSummary([promo('a', NOW + 4 * D), promo('b', NOW + 9 * D)], NOW)).toEqual({ live: 2, sub: '2 live · next ends in 4 days' });
  });
});
