import { getPref, setPref } from './prefs';

/** OMs send their end of day check-out to WhatsApp by this hour (4pm local time). */
export const CHECKOUT_DEADLINE_HOUR = 16;

/** The app asks "have you done it?" at 3pm and again at 3:30pm. */
export const CHECKOUT_REMINDER_TIMES: readonly { hour: number; minute: number }[] = [
  { hour: 15, minute: 0 },
  { hour: 15, minute: 30 },
];

/** How many days ahead reminders are scheduled; they are rebuilt every time the app opens. */
export const CHECKOUT_LOOKAHEAD_DAYS = 7;

const MESSAGE_KEY = 'checkout.message';
const DONE_KEY = 'checkout.doneOn';

/** Only OMs have a daily check-out message. */
export function checkoutApplies(role: string | null | undefined): boolean {
  return role === 'OM';
}

export function getCheckoutMessage(): string {
  return getPref(MESSAGE_KEY) ?? '';
}

export function saveCheckoutMessage(message: string): void {
  const trimmed = message.trim();
  setPref(MESSAGE_KEY, trimmed ? trimmed : null);
}

/** True once the check-out was ticked for this calendar date (YYYY-MM-DD). Resets itself the next day. */
export function isCheckoutDone(today: string): boolean {
  return getPref(DONE_KEY) === today;
}

export function setCheckoutDone(today: string, done: boolean): void {
  setPref(DONE_KEY, done ? today : null);
}

/** Fills in {date} so one saved message works every day. */
export function renderCheckoutMessage(template: string, now: Date): string {
  const date = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return template.replace(/\{date\}/gi, date).trim();
}

export type CheckoutPhase = 'early' | 'ask' | 'overdue' | 'done';

/**
 * Where the day stands: before 3pm nothing is asked, from 3pm the app asks if
 * it has been done, and past 4pm it is overdue. Ticking it ends the day's prompts.
 */
export function checkoutPhase(now: Date, done: boolean): CheckoutPhase {
  if (done) return 'done';
  const hour = now.getHours();
  if (hour >= CHECKOUT_DEADLINE_HOUR) return 'overdue';
  const first = CHECKOUT_REMINDER_TIMES[0];
  if (hour > first.hour || (hour === first.hour && now.getMinutes() >= first.minute)) return 'ask';
  return 'early';
}

/**
 * The reminder moments still to come: 3pm and 3:30pm on each upcoming working
 * day. Today is skipped once the check-out is ticked, and anything already past is dropped.
 */
export function planCheckoutReminders(now: Date, opts: { doneToday: boolean; isWorkingDay: (d: Date) => boolean }): Date[] {
  const out: Date[] = [];
  for (let i = 0; i < CHECKOUT_LOOKAHEAD_DAYS; i++) {
    if (i === 0 && opts.doneToday) continue;
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    if (!opts.isWorkingDay(day)) continue;
    for (const t of CHECKOUT_REMINDER_TIMES) {
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), t.hour, t.minute);
      if (at.getTime() > now.getTime()) out.push(at);
    }
  }
  return out;
}

/** WhatsApp link with the message pre-filled; the person picks the chat. */
export function whatsappLink(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
