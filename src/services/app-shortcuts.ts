import { Alert, Linking, Platform } from 'react-native';
import { BoaRouteDrive } from '../../modules/boaroute-drive';
import type { ShortcutApp } from '@/lib/app-shortcuts';
import type { LatLng } from '@/lib/types';
import { openEmail, openSpotify, openWaze } from '@/services/drive';

const playStoreUrl = (pkg: string) => `market://details?id=${pkg}`;
const playStoreWebUrl = (pkg: string) => `https://play.google.com/store/apps/details?id=${pkg}`;

/**
 * Whether the app is on this phone: true or false when Android can tell us, null
 * when it cannot (no native helper in Expo Go or on iOS, or a link-only entry).
 */
export function isShortcutInstalled(app: ShortcutApp): boolean | null {
  if (app.special === 'email') return true;
  if (!app.pkg || !BoaRouteDrive || Platform.OS !== 'android') return null;
  return BoaRouteDrive.isAppInstalled(app.pkg);
}

async function openStore(app: ShortcutApp): Promise<void> {
  if (!app.pkg) return;
  await Linking.openURL(playStoreUrl(app.pkg)).catch(() => Linking.openURL(playStoreWebUrl(app.pkg!))).catch(() => {});
}

/**
 * Opens the app. Waze and Spotify keep their own hand-offs (Waze can start a
 * route). Others: the installed package, then its link, and if neither opens it
 * the person is offered the Play Store page rather than nothing happening.
 */
export async function openShortcut(app: ShortcutApp, opts: { wazeTo?: LatLng } = {}): Promise<void> {
  if (app.special === 'email') return openEmail();
  if (app.id === 'waze') return openWaze(opts.wazeTo);
  if (app.id === 'spotify') return openSpotify();

  if (app.pkg && BoaRouteDrive && Platform.OS === 'android' && BoaRouteDrive.launchApp(app.pkg)) return;
  // A direct link works even where Android hides the package from us (starting an intent needs no visibility).
  if (app.url) {
    try {
      await Linking.openURL(app.url);
      return;
    } catch {
      // Not installed: fall through to the store offer.
    }
  }
  if (!app.pkg) {
    Alert.alert(`Could not open ${app.label}`, 'Try again, or open it from your apps.');
    return;
  }
  Alert.alert(`${app.label} is not installed`, 'Open the Play Store to get it?', [
    { text: 'Not now', style: 'cancel' },
    { text: 'Play Store', onPress: () => openStore(app) },
  ]);
}
