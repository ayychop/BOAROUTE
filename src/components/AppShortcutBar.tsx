import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { AppIcon } from '@/components/AppIcon';
import { Txt } from '@/components/Txt';
import { useShortcutSelection } from '@/hooks/useShortcutSelection';
import { MAX_SHORTCUTS, SHORTCUT_GAP, shortcutLayout, type ShortcutApp } from '@/lib/app-shortcuts';
import type { LatLng } from '@/lib/types';
import { openShortcut } from '@/services/app-shortcuts';
import { useTheme } from '@/theme/ThemeProvider';

const DARK_INK = 'rgba(245,240,230,0.92)';
const DARK_RIM = 'rgba(232,207,148,0.32)';

function Tile({ app, dark, tile, circle, wazeTo }: { app: ShortcutApp; dark: boolean; tile: number; circle: number; wazeTo?: LatLng }) {
  const { palette } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${app.label}`}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        openShortcut(app, { wazeTo }).catch(() => {});
      }}
      style={({ pressed }) => ({ width: tile, alignItems: 'center', gap: 6, opacity: pressed ? 0.7 : 1 })}
    >
      <View
        style={{
          width: circle,
          height: circle,
          borderRadius: circle / 2,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1.5,
          borderColor: dark ? DARK_RIM : palette.borderStrong,
          backgroundColor: dark ? 'rgba(255,255,255,0.04)' : palette.surface,
        }}
      >
        <AppIcon app={app} size={Math.round(circle * (app.custom ? 0.6 : 0.46))} />
      </View>
      {/* Two lines, shrinking a touch before a name is cut ("YouTube Music", a long work app). */}
      <Txt
        variant="caption"
        align="center"
        numberOfLines={2}
        adjustsFontSizeToFit
        minimumFontScale={0.85}
        maxFontSizeMultiplier={1.15}
        style={{ color: dark ? DARK_INK : palette.textDim, fontSize: 12, lineHeight: 15, width: tile }}
      >
        {app.label}
      </Txt>
    </Pressable>
  );
}

/**
 * The apps chosen in Me > Screensaver Apps (up to six), as one-tap launchers. `dark` is for the
 * Screen Saver (always black); `max` limits how many are shown; `centered` centres the rows.
 * It measures the room it has: six tiles share one row when they fit comfortably, and
 * otherwise fold into a tidy 3 by 2 grid, never a cramped or scrolling strip.
 * Renders nothing when no app is selected.
 */
export function AppShortcutBar({ dark = false, max, centered = false, size = 54, wazeTo }: { dark?: boolean; max?: number; centered?: boolean; size?: number; wazeTo?: LatLng }) {
  const apps = useShortcutSelection().slice(0, max ?? MAX_SHORTCUTS);
  const { width: screenWidth } = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  if (apps.length === 0) return null;
  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.floor(e.nativeEvent.layout.width);
    setMeasured((prev) => (Math.abs(prev - w) > 1 ? w : prev));
  };
  // Until the first measurement, assume the screen minus its margins so nothing jumps.
  const { columns, tile, circle } = shortcutLayout(apps.length, measured || screenWidth - 40, size);
  return (
    // The outer box only measures the room on offer; it never depends on what is drawn inside it.
    // Hidden for the one frame before it knows its width, so a row never flashes in the wrong shape.
    <View onLayout={onLayout} style={{ width: '100%', alignItems: centered ? 'center' : 'flex-start', opacity: measured ? 1 : 0 }}>
      {/* Exactly as wide as its columns, so the rows wrap into a tidy grid. */}
      <View style={{ width: columns * tile + (columns - 1) * SHORTCUT_GAP, flexDirection: 'row', flexWrap: 'wrap', justifyContent: centered ? 'center' : 'flex-start', columnGap: SHORTCUT_GAP, rowGap: 12 }}>
        {apps.map((app) => (
          <Tile key={app.id} app={app} dark={dark} tile={tile} circle={circle} wazeTo={wazeTo} />
        ))}
      </View>
    </View>
  );
}
