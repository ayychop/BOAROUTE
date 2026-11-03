import { useSyncExternalStore } from 'react';
import { getPref, setPref } from '@/lib/prefs';
import { PROMOTIONS_PREF, cleanBrand, hasRoomForPromotion, newPromotionId, parsePromotions, removePromotion, serialisePromotions, upsertPromotion, type Promotion, type PromotionInput } from '@/lib/promotions';
import { cancelPromotionReminder, schedulePromotionReminder } from '@/services/promotion-reminders';

let current: Promotion[] | null = null;
const listeners = new Set<() => void>();

function read(): Promotion[] {
  current ??= parsePromotions(getPref(PROMOTIONS_PREF));
  return current;
}

function write(next: Promotion[]) {
  current = next;
  setPref(PROMOTIONS_PREF, serialisePromotions(next));
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Every saved promotion (unsorted), kept on the device. */
export function usePromotions(): Promotion[] {
  return useSyncExternalStore(subscribe, read, read);
}

/** The saved list right now, for code that runs outside a component. */
export function getAllPromotions(): Promotion[] {
  return read();
}

export function getPromotion(id: string | undefined): Promotion | null {
  return id ? read().find((p) => p.id === id) ?? null : null;
}

/**
 * Saves a new deal, or changes an existing one (`id`). The 24-hour reminder is
 * rescheduled to match; the deal is saved even if reminders are not allowed.
 * Returns whether a reminder is set.
 */
export async function savePromotion(input: PromotionInput, id?: string): Promise<{ promotion: Promotion; reminderSet: boolean }> {
  const existing = id ? read().find((p) => p.id === id) ?? null : null;
  if (!existing && !hasRoomForPromotion(read())) throw new Error('The promotions list is full. Delete some finished deals to add more.');
  if (existing?.reminderId) await cancelPromotionReminder(existing.reminderId);
  const base: Promotion = {
    id: existing?.id ?? newPromotionId(),
    title: input.title.trim(),
    // Not unique: any number of deals can share a brand.
    brand: cleanBrand(input.brand),
    description: input.description.trim(),
    expiresAt: input.expiresAt,
    createdAt: existing?.createdAt ?? Date.now(),
    reminderId: null,
  };
  const reminderId = await schedulePromotionReminder(base);
  const promotion = { ...base, reminderId };
  write(upsertPromotion(read(), promotion));
  return { promotion, reminderSet: reminderId !== null };
}

export async function deletePromotion(id: string): Promise<void> {
  const existing = read().find((p) => p.id === id);
  if (existing?.reminderId) await cancelPromotionReminder(existing.reminderId);
  write(removePromotion(read(), id));
}

/** Stores the reminder ids found after a resync, without touching anything else. */
export function updateReminderIds(ids: Record<string, string | null>) {
  const before = read();
  const next = before.map((p) => (p.id in ids ? { ...p, reminderId: ids[p.id] } : p));
  if (next.some((p, i) => p.reminderId !== before[i].reminderId)) write(next);
}
