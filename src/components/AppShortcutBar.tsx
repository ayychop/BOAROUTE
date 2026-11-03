import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Txt } from '@/components/Txt';
import { useShortcutSelection } from '@/hooks/useShortcutSelection';
import { selectedShortcuts, type ShortcutApp } from '@/lib/app-shortcuts';
import type { LatLng } from '@/lib/types';
import { openShortcut } from '@/services/app-shortcuts';
import { useTheme } from '@/theme/ThemeProvider';

const DARK_INK = 'rgba(245,240,230,0.92)';
const DARK_RIM = 'rgba(232,207,148,0.32)';

function Tile({ app, dark, size, wazeTo }: { app: ShortcutApp; dark: boolean; size: number; wazeTo?: LatLng }) {
  const { palette } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${app.label}`}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        openShortcut(app, { wazeTo }).catch(() => {});
      }}
      style={({ pressed }) => ({ width: size + 16, alignItems: 'center', gap: 7, opacity: pressed ? 0.7 : 1 })}
    >
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1.5,
          borderColor: dark ? DARK_RIM : palette.borderStrong,
          backgroundColor: dark ? 'rgba(255,255,255,0.04)' : palette.surface,
        }}
      >
        <Ionicons name={app.icon} size={size * 0.46} color={app.color} />
      </View>
      <Txt variant="caption" align="center" numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ color: dark ? DARK_INK : palette.textDim, fontSize: 12, lineHeight: 16, width: size + 16 }}>
        {app.label}
      </Txt>
    </Pressable>
  );
}

/**
 * The apps chosen in Me > Home shortcuts, as one-tap launchers. `dark` is for the
 * Screen Saver (always black); `max` limits how many fit; `centered` centres a short row.
 * Renders nothing when no app is selected.
 */
export function AppShortcutBar({ dark = false, max, centered = false, size = 54, wazeTo }: { dark?: boolean; max?: number; centered?: boolean; size?: number; wazeTo?: LatLng }) {
  const selected = useShortcutSelection();
  const apps = selectedShortcuts(selected).slice(0, max ?? selected.length);
  if (apps.length === 0) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[{ gap: 10, paddingHorizontal: 4 }, centered && { flexGrow: 1, justifyContent: 'center' }]}
      style={styles.row}
    >
      {apps.map((app) => (
        <Tile key={app.id} app={app} dark={dark} size={size} wazeTo={wazeTo} />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ row: { flexGrow: 0 } });
