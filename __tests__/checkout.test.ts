import {
  CHECKOUT_LOOKAHEAD_DAYS,
  checkoutApplies,
  checkoutPhase,
  planCheckoutReminders,
  renderCheckoutMessage,
  whatsappLink,
} from '../src/lib/checkout';

const at = (h: number, m = 0, day = 14) => new Date(2026, 11, day, h, m); // Mon 14 Dec 2026
const weekdaysOnly = (d: Date) => d.getDay() >= 1 && d.getDay() <= 5;

describe('checkout', () => {
  it('only applies to OMs', () => {
    expect(checkoutApplies('OM')).toBe(true);
    expect(checkoutApplies('OTM')).toBe(false);
    expect(checkoutApplies(null)).toBe(false);
  });

  it('is quiet before 3pm, asks from 3pm, overdue from 4pm, done once ticked', () => {
    expect(checkoutPhase(at(14, 59), false)).toBe('early');
    expect(checkoutPhase(at(15, 0), false)).toBe('ask');
    expect(checkoutPhase(at(15, 45), false)).toBe('ask');
    expect(checkoutPhase(at(16, 0), false)).toBe('overdue');
    expect(checkoutPhase(at(15, 10), true)).toBe('done');
    expect(checkoutPhase(at(17, 0), true)).toBe('done');
  });

  it('schedules 3pm and 3:30pm today when it is still before 3pm', () => {
    const times = planCheckoutReminders(at(9), { doneToday: false, isWorkingDay: weekdaysOnly });
    expect(times.slice(0, 2).map((t) => `${t.getDate()} ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`)).toEqual(['14 15:00', '14 15:30']);
  });

  it('drops reminders already past and keeps the 3:30pm one at 3:10pm', () => {
    const times = planCheckoutReminders(at(15, 10), { doneToday: false, isWorkingDay: weekdaysOnly });
    expect(times[0].getDate()).toBe(14);
    expect(times[0].getHours()).toBe(15);
    expect(times[0].getMinutes()).toBe(30);
  });

  it('skips today once ticked and skips days off', () => {
    const times = planCheckoutReminders(at(9, 0, 18), { doneToday: true, isWorkingDay: weekdaysOnly }); // Fri
    expect(times.every((t) => t.getDate() !== 18)).toBe(true);
    expect(times.every((t) => weekdaysOnly(t))).toBe(true);
    expect(times.length).toBeLessThanOrEqual(CHECKOUT_LOOKAHEAD_DAYS * 2);
  });

  it('fills in {date} and builds a pre-filled WhatsApp link', () => {
    expect(renderCheckoutMessage('Check out {date}: all done', at(15))).toBe('Check out Monday 14 December: all done');
    expect(whatsappLink('a b&c')).toBe('https://wa.me/?text=a%20b%26c');
  });
});
