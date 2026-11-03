import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Switch, View } from 'react-native';
import { AppShortcutBar } from '@/components/AppShortcutBar';
import { GlassCard } from '@/components/GlassCard';
import { Screen, SectionHeader } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { toggleShortcutApp, useShortcutSelection } from '@/hooks/useShortcutSelection';
import { SHORTCUT_APPS, type ShortcutApp } from '@/lib/app-shortcuts';
import { isShortcutInstalled } from '@/services/app-shortcuts';
import { useTheme } from '@/theme/ThemeProvider';

function installedHint(app: ShortcutApp): string {
  const installed = isShortcutInstalled(app);
  if (app.special === 'email') return 'Your default mail app';
  if (installed === true) return 'Installed';
  if (installed === false) return 'Not installed. Tapping it offers the Play Store';
  return 'Opens the app';
}

/** Me > Home shortcuts: choose which other apps sit on the Home screen (and the Screen Saver). */
export default function AppShortcuts() {
  const { palette } = useTheme();
  const selected = useShortcutSelection();

  return (
    <Screen back kicker="Settings" title="Home shortcuts">
      <GlassCard glow="gold" animateIn={false}>
        <Txt variant="label" tone="dim" style={{ marginBottom: 12 }}>
          Your row
        </Txt>
        {selected.length > 0 ? (
          <AppShortcutBar />
        ) : (
          <Txt variant="caption" tone="faint">
            Nothing selected. Switch on the apps you want within one tap when you pull over.
          </Txt>
        )}
        <Txt variant="caption" tone="faint" style={{ marginTop: 12 }}>
          Shown at the top of Home and on the Screen Saver (the first four there).
        </Txt>
      </GlassCard>

      <SectionHeader title="Apps" />
      <GlassCard animateIn={false} padded={false}>
        {SHORTCUT_APPS.map((app, i) => {
          const on = selected.includes(app.id);
          return (
            <View
              key={app.id}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: palette.border }}
            >
              <View style={{ width: 40, height: 40, borderRadius: 20, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: on ? palette.borderStrong : palette.border }}>
                <Ionicons name={app.icon} size={19} color={app.color} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt variant="strong" numberOfLines={1}>
                  {app.label}
                </Txt>
                <Txt variant="caption" tone="faint" numberOfLines={2}>
                  {installedHint(app)}
                </Txt>
              </View>
              <Switch
                accessibilityLabel={`Show ${app.label} on Home`}
                value={on}
                onValueChange={() => {
                  Haptics.selectionAsync().catch(() => {});
                  toggleShortcutApp(app.id);
                }}
                trackColor={{ false: palette.border, true: palette.primary }}
                thumbColor={on ? palette.gold : palette.textFaint}
              />
            </View>
          );
        })}
      </GlassCard>
      <Txt variant="caption" tone="faint" style={{ marginTop: 12 }}>
        Missing an app you use for work? Tell us and it can be added in the next update.
      </Txt>
    </Screen>
  );
}
