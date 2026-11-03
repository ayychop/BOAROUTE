import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Switch, View } from 'react-native';
import { AppIcon } from '@/components/AppIcon';
import { Field } from '@/components/controls';
import { GlassCard } from '@/components/GlassCard';
import { Screen, SectionHeader } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { toggleShortcutApp, useShortcutSelection } from '@/hooks/useShortcutSelection';
import {
  MAX_SHORTCUTS,
  SHORTCUT_APPS,
  isPackageName,
  isShortcutSelected,
  shortcutForPackage,
  shortcutsFull,
  type ShortcutApp,
} from '@/lib/app-shortcuts';
import { INSTALLED_LIST_LIMIT, filterInstalledApps, type InstalledApp } from '@/lib/installed-apps';
import { isShortcutInstalled } from '@/services/app-shortcuts';
import { canListInstalledApps, loadInstalledApps } from '@/services/installed-apps';
import { useTheme } from '@/theme/ThemeProvider';

const CATALOGUE_PACKAGES: ReadonlySet<string> = new Set(SHORTCUT_APPS.flatMap((a) => (a.pkg ? [a.pkg] : [])));

function catalogueHint(app: ShortcutApp): string {
  if (app.special === 'email') return 'Your default mail app';
  const installed = isShortcutInstalled(app);
  if (installed === true) return 'Installed';
  if (installed === false) return 'Not installed. Tapping it offers the Play Store';
  return 'Opens the app';
}

/** One place on the Screen Saver: the chosen app (tap to remove it) or an empty slot. */
function Slot({ app, onRemove }: { app?: ShortcutApp; onRemove: (app: ShortcutApp) => void }) {
  const { palette } = useTheme();
  // Six share the card's width, so the circles are a little smaller than they were for four.
  const size = 44;
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 7, minWidth: 0 }}>
      {app ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${app.label} from the Screen Saver`} onPress={() => onRemove(app)} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
          <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: palette.borderStrong, backgroundColor: palette.surface }}>
            <AppIcon app={app} size={Math.round(size * (app.custom ? 0.6 : 0.46))} />
          </View>
          <View style={{ position: 'absolute', top: -4, right: -4, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.borderStrong }}>
            <Ionicons name="close" size={11} color={palette.textDim} />
          </View>
        </Pressable>
      ) : (
        <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: palette.border, borderStyle: 'dashed' }}>
          <Ionicons name="add" size={20} color={palette.textFaint} />
        </View>
      )}
      <Txt variant="caption" tone={app ? 'default' : 'faint'} align="center" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.85} style={{ fontSize: 11, lineHeight: 14 }}>
        {app ? app.label : 'Empty'}
      </Txt>
    </View>
  );
}

function AppRow({ app, hint, on, disabled, first, onToggle }: { app: ShortcutApp; hint: string; on: boolean; disabled: boolean; first: boolean; onToggle: () => void }) {
  const { palette } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderTopWidth: first ? 0 : 1, borderTopColor: palette.border, opacity: disabled ? 0.45 : 1 }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: on ? palette.borderStrong : palette.border }}>
        <AppIcon app={app} size={app.custom ? 26 : 19} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="strong" numberOfLines={2}>
          {app.label}
        </Txt>
        <Txt variant="caption" tone="faint" numberOfLines={2}>
          {hint}
        </Txt>
      </View>
      <Switch
        accessibilityLabel={`Show ${app.label} on the Screen Saver`}
        value={on}
        disabled={disabled}
        onValueChange={onToggle}
        trackColor={{ false: palette.border, true: palette.primary }}
        thumbColor={on ? palette.gold : palette.textFaint}
      />
    </View>
  );
}

/**
 * Me > Screensaver Apps: choose the (up to) six apps on the Screen Saver and Home.
 * Pick from the common work apps, or from everything installed on the phone, which
 * is how an app we have never heard of (MCS) gets on the list.
 */
export default function ScreensaverApps() {
  const { palette } = useTheme();
  const selected = useShortcutSelection();
  const full = shortcutsFull(selected);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  // undefined while loading; null when this build or phone cannot list apps.
  const [installed, setInstalled] = useState<InstalledApp[] | null | undefined>(() => (canListInstalledApps() ? undefined : null));

  useEffect(() => {
    if (!canListInstalledApps()) return;
    let alive = true;
    loadInstalledApps().then((list) => {
      if (alive) setInstalled(list);
    });
    return () => {
      alive = false;
    };
  }, []);

  const toggle = (app: ShortcutApp) => {
    const result = toggleShortcutApp(app);
    if (result === 'full') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      setNotice(`The Screen Saver has room for ${MAX_SHORTCUTS} apps. Remove one first.`);
      return;
    }
    Haptics.selectionAsync().catch(() => {});
    setNotice(null);
  };

  const q = query.trim().toLowerCase();
  const builtIn = useMemo(() => (q ? SHORTCUT_APPS.filter((a) => a.label.toLowerCase().includes(q)) : SHORTCUT_APPS), [q]);
  const installedMatches = useMemo(() => (installed ? filterInstalledApps(installed, query, CATALOGUE_PACKAGES) : []), [installed, query]);
  const installedShown = installedMatches.slice(0, INSTALLED_LIST_LIMIT);
  const typedPackage = isPackageName(query) ? query.trim() : null;
  const offerPackage = typedPackage != null && !installed?.some((a) => a.packageName === typedPackage) && !CATALOGUE_PACKAGES.has(typedPackage);

  return (
    <Screen back kicker="Settings" title="Screensaver Apps">
      <GlassCard glow="gold" animateIn={false}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 14 }}>
          <Txt variant="label" tone="dim">
            Your apps
          </Txt>
          <Txt variant="caption" tone={full ? 'gold' : 'faint'}>
            {selected.length} of {MAX_SHORTCUTS}
          </Txt>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {Array.from({ length: MAX_SHORTCUTS }, (_, i) => (
            <Slot key={selected[i]?.id ?? `empty-${i}`} app={selected[i]} onRemove={toggle} />
          ))}
        </View>
        <Txt variant="caption" tone={notice ? 'gold' : 'faint'} style={{ marginTop: 14 }}>
          {notice ?? 'These sit under the Clock In button on the Screen Saver, and at the top of Home. Tap one above to remove it.'}
        </Txt>
      </GlassCard>

      <View style={{ marginTop: 16 }}>
        <Field label="Find an app" icon="search" value={query} onChangeText={setQuery} placeholder="e.g. MCS, Outlook, Teams" autoCorrect={false} autoCapitalize="none" returnKeyType="search" />
      </View>

      {builtIn.length > 0 ? (
        <>
          <SectionHeader title="Common apps" />
          <GlassCard animateIn={false} padded={false}>
            {builtIn.map((app, i) => {
              const on = isShortcutSelected(selected, app);
              return <AppRow key={app.id} app={app} hint={catalogueHint(app)} on={on} disabled={!on && full} first={i === 0} onToggle={() => toggle(app)} />;
            })}
          </GlassCard>
        </>
      ) : null}

      <SectionHeader title={installed ? `Installed on this phone (${installed.length})` : 'Installed on this phone'} />
      {installed === undefined ? (
        <GlassCard animateIn={false}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <ActivityIndicator size="small" color={palette.gold} />
            <Txt variant="caption" tone="dim">
              Looking at your apps
            </Txt>
          </View>
        </GlassCard>
      ) : installed === null ? (
        <GlassCard animateIn={false}>
          <Txt variant="body" tone="dim">
            The list of installed apps needs the latest BOAROUTE build on an Android phone. Until then, pick from the common apps above
            {typedPackage ? ', or add the package below.' : ', or type an app package name (like com.company.app) in the box to add it.'}
          </Txt>
        </GlassCard>
      ) : installedShown.length > 0 ? (
        <GlassCard animateIn={false} padded={false}>
          {installedShown.map((a, i) => {
            const app = shortcutForPackage(a.packageName, a.label);
            const on = isShortcutSelected(selected, app);
            return <AppRow key={a.packageName} app={app} hint={a.packageName} on={on} disabled={!on && full} first={i === 0} onToggle={() => toggle(app)} />;
          })}
          {installedMatches.length > installedShown.length ? (
            <Txt variant="caption" tone="faint" style={{ padding: 16, paddingTop: 12 }}>
              Showing {installedShown.length} of {installedMatches.length}. Type part of the name to find the rest.
            </Txt>
          ) : null}
        </GlassCard>
      ) : (
        <GlassCard animateIn={false}>
          <Txt variant="caption" tone="faint">
            {q ? `No installed app matches "${query.trim()}".` : 'No other apps found.'}
          </Txt>
        </GlassCard>
      )}

      {offerPackage && typedPackage ? (
        <GlassCard animateIn={false} style={{ marginTop: 12 }}>
          <Txt variant="label" tone="dim" style={{ marginBottom: 8 }}>
            Not in the list?
          </Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Add package ${typedPackage}`}
            disabled={full}
            onPress={() => toggle(shortcutForPackage(typedPackage))}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, opacity: full ? 0.45 : pressed ? 0.7 : 1 })}
          >
            <Ionicons name="add-circle" size={22} color={palette.gold} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt variant="strong">Add {typedPackage}</Txt>
              <Txt variant="caption" tone="faint">
                Opens by package name. If it is not installed, tapping it offers the Play Store.
              </Txt>
            </View>
          </Pressable>
        </GlassCard>
      ) : null}
    </Screen>
  );
}
