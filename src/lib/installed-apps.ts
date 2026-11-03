import { isPackageName } from './app-shortcuts';

/** One launchable app on the phone, as the native helper reports it. */
export interface InstalledApp {
  packageName: string;
  label: string;
}

/** How many rows the picker draws at once; the search box narrows the rest. */
export const INSTALLED_LIST_LIMIT = 40;

/** Cleans the native list: valid packages only, one per package, A to Z by name. */
export function parseInstalledApps(raw: unknown): InstalledApp[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: InstalledApp[] = [];
  for (const item of raw) {
    const { packageName, label } = (item ?? {}) as { packageName?: unknown; label?: unknown };
    if (typeof packageName !== 'string' || !isPackageName(packageName) || seen.has(packageName)) continue;
    seen.add(packageName);
    const name = typeof label === 'string' ? label.replace(/\s+/g, ' ').trim() : '';
    out.push({ packageName, label: name || packageName });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }));
}

/** Apps whose name or package contains every word typed. Nothing typed keeps them all. */
export function filterInstalledApps(apps: readonly InstalledApp[], query: string, exclude?: ReadonlySet<string>): InstalledApp[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return apps.filter((a) => {
    if (exclude?.has(a.packageName)) return false;
    const hay = `${a.label} ${a.packageName}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
