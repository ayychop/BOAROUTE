import { Platform } from 'react-native';
import { BoaRouteDrive } from '../../modules/boaroute-drive';
import { parseInstalledApps, type InstalledApp } from '@/lib/installed-apps';

/** Icons are drawn this many pixels square, enough for the biggest tile on a dense screen. */
const ICON_PX = 128;

/** True when this build can list the phone's apps (Android, and a build made after the picker was added). */
export function canListInstalledApps(): boolean {
  return Platform.OS === 'android' && typeof BoaRouteDrive?.getInstalledApps === 'function';
}

/** Every launchable app, A to Z; null when this build cannot tell (iOS, Expo Go, an older build) or Android refused. */
export async function loadInstalledApps(): Promise<InstalledApp[] | null> {
  if (!canListInstalledApps()) return null;
  try {
    return parseInstalledApps(await BoaRouteDrive!.getInstalledApps!());
  } catch (e) {
    console.log('[installed-apps] could not list apps:', e instanceof Error ? e.message : e);
    return null;
  }
}

const icons = new Map<string, Promise<string | null>>();

/** An app's launcher icon as a base64 PNG, remembered for the session; null when unavailable. */
export function loadAppIcon(packageName: string): Promise<string | null> {
  if (Platform.OS !== 'android' || typeof BoaRouteDrive?.getAppIcon !== 'function') return Promise.resolve(null);
  let hit = icons.get(packageName);
  if (!hit) {
    hit = BoaRouteDrive.getAppIcon(packageName, ICON_PX).catch(() => null);
    icons.set(packageName, hit);
  }
  return hit;
}
