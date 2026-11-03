/**
 * Promotions and deals tracker: offers you note down by hand (EE, O2, Tesco...)
 * with a title, a description and when they end. Pure logic only; the list is
 * kept in device preferences (hooks/usePromotions) and reminders are scheduled
 * by services/promotion-reminders.
 */
export interface Promotion {
  id: string;
  title: string;
  description: string;
  /** When the deal ends (epoch ms). */
  expiresAt: number;
  createdAt: number;
  /** Id of the scheduled "ends tomorrow" notification, or null when none is set. */
  reminderId: string | null;
}

export const PROMOTIONS_PREF = 'promotions.list';
export const MAX_PROMOTIONS = 100;
export const TITLE_MAX = 80;
export const DESCRIPTION_MAX = 400;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The reminder fires this long before the deal ends. */
export const REMINDER_LEAD_MS = DAY;
/** A reminder this close to now would be missed or fire instantly: treat it as already past. */
const REMINDER_MIN_AHEAD_MS = 5 * SECOND;

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Reads the saved list. Damaged rows are dropped; never throws. */
export function parsePromotions(raw: string | null | undefined): Promotion[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const out: Promotion[] = [];
  for (const v of parsed as Record<string, unknown>[]) {
    if (!v || typeof v.id !== 'string' || !v.id || seen.has(v.id)) continue;
    if (typeof v.title !== 'string' || !v.title.trim() || !finite(v.expiresAt)) continue;
    seen.add(v.id);
    out.push({
      id: v.id,
      title: v.title.trim().slice(0, TITLE_MAX),
      description: typeof v.description === 'string' ? v.description.trim().slice(0, DESCRIPTION_MAX) : '',
      expiresAt: v.expiresAt,
      createdAt: finite(v.createdAt) ? v.createdAt : 0,
      reminderId: typeof v.reminderId === 'string' && v.reminderId ? v.reminderId : null,
    });
  }
  return out.slice(0, MAX_PROMOTIONS);
}

export function serialisePromotions(list: Promotion[]): string {
  return JSON.stringify(list.slice(0, MAX_PROMOTIONS));
}

/** A new id that is unique on this phone. `random` is injectable for tests. */
export function newPromotionId(now = Date.now(), random: () => number = Math.random): string {
  return `${now.toString(36)}-${Math.floor(random() * 36 ** 4).toString(36).padStart(4, '0')}`;
}

export interface PromotionInput {
  title: string;
  description: string;
  expiresAt: number;
}

/** What is wrong with a form, as a sentence for the screen, or null when it can be saved. */
export function validatePromotion(input: PromotionInput, now = Date.now()): string | null {
  if (!input.title.trim()) return 'Give the deal a title.';
  if (input.title.trim().length > TITLE_MAX) return `Keep the title under ${TITLE_MAX} characters.`;
  if (input.description.trim().length > DESCRIPTION_MAX) return `Keep the description under ${DESCRIPTION_MAX} characters.`;
  if (!finite(input.expiresAt)) return 'Pick when the deal ends.';
  if (input.expiresAt <= now) return 'Pick an end date in the future.';
  return null;
}

/** Adds the promotion, or replaces the one with the same id. New ones go first. */
export function upsertPromotion(list: Promotion[], promo: Promotion): Promotion[] {
  const exists = list.some((p) => p.id === promo.id);
  const next = exists ? list.map((p) => (p.id === promo.id ? promo : p)) : [promo, ...list];
  return next.slice(0, MAX_PROMOTIONS);
}

export function removePromotion(list: Promotion[], id: string): Promotion[] {
  return list.filter((p) => p.id !== id);
}

export function isExpired(p: Pick<Promotion, 'expiresAt'>, now: number): boolean {
  return p.expiresAt <= now;
}

/** Live deals soonest-to-end first, then finished ones, most recently ended first. */
export function splitPromotions(list: Promotion[], now: number): { active: Promotion[]; expired: Promotion[] } {
  const active = list.filter((p) => !isExpired(p, now)).sort((a, b) => a.expiresAt - b.expiresAt);
  const expired = list.filter((p) => isExpired(p, now)).sort((a, b) => b.expiresAt - a.expiresAt);
  return { active, expired };
}

/** When the "ends tomorrow" reminder should fire, or null when that moment has already passed. */
export function reminderTime(expiresAt: number, now: number): number | null {
  const at = expiresAt - REMINDER_LEAD_MS;
  return at > now + REMINDER_MIN_AHEAD_MS ? at : null;
}

export type CountdownTone = 'calm' | 'soon' | 'urgent' | 'expired';

export interface Countdown {
  expired: boolean;
  /** "Expires in 4 days", "Expires in 3h 12m 09s", "Expired 2 days ago". */
  text: string;
  tone: CountdownTone;
  remainingMs: number;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The countdown wording for a deal. Days while there are several, then days and
 * hours, then a ticking hours/minutes/seconds in the final 24 hours.
 * Tone: calm beyond 3 days, soon within 3 days, urgent in the last 24 hours.
 */
export function countdown(expiresAt: number, now: number): Countdown {
  const remainingMs = expiresAt - now;
  if (remainingMs <= 0) {
    const ago = now - expiresAt;
    const text =
      ago < MINUTE ? 'Expired just now' : ago < HOUR ? `Expired ${Math.floor(ago / MINUTE)} min ago` : ago < DAY ? `Expired ${plural(Math.floor(ago / HOUR), 'hour')} ago` : `Expired ${plural(Math.floor(ago / DAY), 'day')} ago`;
    return { expired: true, text, tone: 'expired', remainingMs };
  }
  const days = Math.floor(remainingMs / DAY);
  if (days >= 2) return { expired: false, text: `Expires in ${plural(days, 'day')}`, tone: days > 3 ? 'calm' : 'soon', remainingMs };
  if (days === 1) {
    const hours = Math.floor((remainingMs % DAY) / HOUR);
    return { expired: false, text: hours > 0 ? `Expires in 1 day ${hours}h` : 'Expires in 1 day', tone: 'soon', remainingMs };
  }
  const h = Math.floor(remainingMs / HOUR);
  const m = Math.floor((remainingMs % HOUR) / MINUTE);
  const s = Math.floor((remainingMs % MINUTE) / SECOND);
  const body = h > 0 ? `${h}h ${pad(m)}m ${pad(s)}s` : m > 0 ? `${m}m ${pad(s)}s` : `${s}s`;
  return { expired: false, text: `Expires in ${body}`, tone: 'urgent', remainingMs };
}

/** Home tile summary: how many are live and when the next one ends. */
export function promotionsSummary(list: Promotion[], now: number): { live: number; sub: string } {
  const { active } = splitPromotions(list, now);
  if (active.length === 0) return { live: 0, sub: list.length ? 'All finished. Add a new one' : 'Track EE, O2, Tesco and more' };
  const next = countdown(active[0].expiresAt, now);
  return { live: active.length, sub: `${active.length} live · ${next.text.replace('Expires in', 'next ends in')}` };
}
