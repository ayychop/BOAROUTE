import type { Grade, GradeTargets, LegacyOwner, Manager, Profile, Store, StoreOwner, TeamSeat, UserRole } from './types';

export const GRADES: Grade[] = ['A', 'B', 'C', 'D'];
/** Store owners Jo can assign a store to (Admin > Store Management). */
export const MANAGERS: Manager[] = ['Joseph', 'Pete', 'Marcia', 'Jermaine', 'Kishan', 'Raphael'];
/** Owners from before the team split. Their stores stay visible until Jo reassigns them. */
export const LEGACY_OWNERS: LegacyOwner[] = ['David', 'Sarah'];
export const STORE_OWNERS: StoreOwner[] = [...MANAGERS, ...LEGACY_OWNERS];

export function isLegacyOwner(owner: string): owner is LegacyOwner {
  return LEGACY_OWNERS.includes(owner as LegacyOwner);
}

/** What Jo can approve a sign-up as (Admin > Team Management). */
export const TEAM_SEATS: TeamSeat[] = ['Sarah', 'David', 'Pete'];

/** Default required monthly visits per grade (Jo's standard). */
export const DEFAULT_FREQUENCIES: Readonly<GradeTargets> = Object.freeze({ A: 4, B: 3, C: 2, D: 1 });

/** OTM monthly standard: A and B four visits, C two, D one. */
export const OTM_FREQUENCIES: Readonly<GradeTargets> = Object.freeze({ A: 4, B: 4, C: 2, D: 1 });

/** OM monthly standard: one visit per store, two for D grade. */
export const OM_FREQUENCIES: Readonly<GradeTargets> = Object.freeze({ A: 1, B: 1, C: 1, D: 2 });

/** The standard monthly targets for a field role; anyone without a role keeps Jo's default. */
export function defaultTargetsFor(role: UserRole | null | undefined): GradeTargets {
  if (role === 'OTM') return { ...OTM_FREQUENCIES };
  if (role === 'OM') return { ...OM_FREQUENCIES };
  return { ...DEFAULT_FREQUENCIES };
}

export const MAX_MONTHLY_TARGET = 12;

/**
 * Everyone starts on the standard for their role (OTM A4 B4 C2 D1, OM A1 B1 C1 D2,
 * otherwise A4 B3 C2 D1). Any user, including the admin, can override a grade from
 * Route Settings; NULL means "default".
 */
export function targetsFor(profile: Pick<Profile, 'freq_a' | 'freq_b' | 'freq_c' | 'freq_d'> & Partial<Pick<Profile, 'user_role'>> | null): GradeTargets {
  const base = defaultTargetsFor(profile?.user_role);
  if (!profile) return base;
  const pick = (v: number | null | undefined, g: Grade) =>
    v === null || v === undefined || !Number.isFinite(v) ? base[g] : Math.max(0, Math.min(MAX_MONTHLY_TARGET, Math.round(v)));
  return {
    A: pick(profile.freq_a, 'A'),
    B: pick(profile.freq_b, 'B'),
    C: pick(profile.freq_c, 'C'),
    D: pick(profile.freq_d, 'D'),
  };
}

/**
 * Monthly visits needed for one store: its own frequency when someone set it
 * on the store, otherwise this person's target for the store's grade.
 */
export function storeTarget(store: Pick<Store, 'grade'> & Partial<Pick<Store, 'required_frequency' | 'frequency_custom'>>, targets: GradeTargets): number {
  if (store.frequency_custom && Number.isFinite(store.required_frequency)) {
    return Math.max(0, Math.min(MAX_MONTHLY_TARGET, Math.round(store.required_frequency as number)));
  }
  return targets[store.grade] ?? 0;
}

/** Visits still to do this month, never negative. */
export function visitsRemaining(done: number, target: number): number {
  return Math.max(0, target - done);
}

/** Encouragement after logging a visit: "2 more to go!", "Last one to go!", "Target hit!". */
export function remainingMessage(done: number, target: number): string {
  const left = visitsRemaining(done, target);
  if (target <= 0) return 'Visit logged. No target this month.';
  if (left === 0) return done > target ? `Target hit! ${done} of ${target}, above and beyond.` : 'Target hit! Store complete this month.';
  if (left === 1) return 'Last one to go!';
  return `${left} more to go!`;
}

export function usesDefaultTargets(profile: Pick<Profile, 'freq_a' | 'freq_b' | 'freq_c' | 'freq_d'> | null): boolean {
  return !profile || [profile.freq_a, profile.freq_b, profile.freq_c, profile.freq_d].every((v) => v === null || v === undefined);
}

/**
 * Each seat's stores, mirroring public.team_patch in the database. Sarah and
 * David also keep any stores still under their own name until Jo reassigns them.
 */
export const TEAM_PATCHES: Readonly<Record<TeamSeat, readonly StoreOwner[]>> = Object.freeze({
  Sarah: ['Joseph', 'Pete', 'Marcia', 'Sarah'],
  David: ['Jermaine', 'Kishan', 'Raphael', 'David'],
  Pete: ['Pete'],
});

/** Approved team members only; pending and denied accounts never get in. */
export function isMember(profile: Pick<Profile, 'role'> | null | undefined): boolean {
  return profile?.role === 'admin' || profile?.role === 'user';
}

/** Default patch for a seat; any other owner name works just their own stores. */
export function defaultPatchFor(manager: string | null | undefined): StoreOwner[] {
  if (manager && Object.hasOwn(TEAM_PATCHES, manager)) return [...TEAM_PATCHES[manager as TeamSeat]];
  return STORE_OWNERS.includes(manager as StoreOwner) ? [manager as StoreOwner] : [];
}

/** Store owners in a patch, without the legacy names (for labels like "Jo, Pete and Marcia"). */
export function patchOwners(patch: readonly StoreOwner[]): Manager[] {
  return patch.filter((m): m is Manager => MANAGERS.includes(m as Manager));
}

/**
 * Whose stores appear on this person's Home, Route and Stores tabs. Everything
 * comes from the database (team_members, by email), never from the name typed
 * at signup. The admin's daily patch is strictly Jo's stores; Jo sees the rest
 * only in Admin > Store Management. Pending or denied accounts get nothing.
 */
export function managersFor(profile: (Pick<Profile, 'role' | 'route_managers'> & Partial<Pick<Profile, 'manager_name'>>) | null): StoreOwner[] {
  if (!profile || !isMember(profile)) return [];
  if (profile.role === 'admin') return ['Joseph'];
  const valid = (profile.route_managers ?? []).filter((m): m is StoreOwner => STORE_OWNERS.includes(m as StoreOwner));
  return valid.length ? valid : defaultPatchFor(profile.manager_name);
}

export function managerLabel(manager: StoreOwner): string {
  return manager === 'Joseph' ? "Jo's Store" : `${manager}'s Store`;
}

export function managerShort(manager: StoreOwner): string {
  return manager === 'Joseph' ? 'Jo' : manager;
}

/**
 * Distinct store owners from the stores table, in the usual order (Jo first),
 * so whoever owns stores today can be picked, whether or not they are a seat.
 */
export function distinctOwners(rows: { assigned_manager: string | null }[]): { owner: StoreOwner; stores: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const o = r.assigned_manager?.trim();
    if (o) counts.set(o, (counts.get(o) ?? 0) + 1);
  }
  const rank = (o: string) => (STORE_OWNERS.includes(o as StoreOwner) ? STORE_OWNERS.indexOf(o as StoreOwner) : STORE_OWNERS.length);
  return [...counts.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([owner, stores]) => ({ owner: owner as StoreOwner, stores }));
}
