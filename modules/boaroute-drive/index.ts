import { requireOptionalNativeModule } from 'expo';

interface BoaRouteDriveModule {
  isAppInstalled(packageName: string): boolean;
  launchApp(packageName: string): boolean;
  launchEmail(): boolean;
  /**
   * Every app with a launcher icon, A to Z. Missing in builds made before the Screensaver Apps
   * picker was added: check before calling.
   */
  getInstalledApps?(): Promise<{ packageName: string; label: string }[]>;
  /** One app's launcher icon as a base64 PNG (no data: prefix), or null. Missing in older builds. */
  getAppIcon?(packageName: string, sizePx: number): Promise<string | null>;
  launchWaze(lat: number, lng: number): boolean;
  /** Plays a local file as navigation guidance, ducking other audio. Resolves false if replaced or interrupted. */
  playVoiceNote(uri: string, volume: number): Promise<boolean>;
  /**
   * Plays several local files one after another inside a single audio focus session (chime, then voice note),
   * so other apps stay ducked throughout. Resolves true when the last one finished.
   * Missing in builds made before it was added: check before calling.
   */
  playVoiceSequence?(uris: string[], volume: number): Promise<boolean>;
  /**
   * Waits up to `maxMs` until no other app is speaking a navigation prompt (Waze mid-sentence).
   * Resolves true when quiet, false when the wait ran out. Missing in older builds: check before calling.
   */
  waitForQuiet?(maxMs: number): Promise<boolean>;
  stopVoiceNote(): Promise<void>;
  /** Lowers every other app's audio (Waze, Maps, Spotify) until restoreOthers(). Used around spoken alerts. */
  duckOthers(): Promise<boolean>;
  /** Gives the volume back to the other apps. Safe to call when nothing is ducked. */
  restoreOthers(): Promise<void>;
}

/** Android only; null on iOS, web, in Expo Go and in tests, where callers fall back to JS. */
export const BoaRouteDrive = requireOptionalNativeModule<BoaRouteDriveModule>('BoaRouteDrive');
