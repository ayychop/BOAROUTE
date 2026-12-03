import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { FadeIn, FadeOut, FadeInDown, FadeOutUp, LinearTransition, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { GradeBadge } from './badges';
import { GlassCard } from './GlassCard';
import { NeonButton } from './NeonButton';
import { Txt } from './Txt';
import { dismissCheckin } from '@/lib/check-in';
import type { DueStore } from '@/lib/route-engine';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, springs } from '@/theme/typography';

/** How many due stores to show before showing "+N more". */
const MAX_ROWS = 8;
/** Milliseconds the Undo chip stays visible after a tick. */
const UNDO_MS = 5_000;

export interface MorningBannerProps {
  dueStores: DueStore[];
  today: string;
  logPastVisit: (storeId: string) => Promise<void>;
  undoLastVisit: (storeId: string) => Promise<void>;
}

// ---------------------------------------------------------------------------
// Individual store row
// ---------------------------------------------------------------------------
interface RowProps {
  row: DueStore;
  disabled: boolean;
  onTick: () => void;
}

function StoreRow({ row, disabled, onTick }: RowProps) {
  const { palette } = useTheme();
  const scale = useSharedValue(1);
  const scaleStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Animated.View
      layout={LinearTransition.springify().damping(18).stiffness(200)}
      exiting={FadeOut.duration(220)}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Mark ${row.store.name} as visited today`}
        disabled={disabled}
        onPressIn={() => scale.set(withSpring(0.97, springs.press))}
        onPressOut={() => scale.set(withSpring(1, springs.release))}
        onPress={onTick}
        style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 9, gap: 10 }}
      >
        {/* Tick circle */}
        <Animated.View style={scaleStyle}>
          <View
            style={{
              width: 32, height: 32, borderRadius: 16,
              borderWidth: 1.5, borderColor: disabled ? palette.textFaint : palette.gold,
              alignItems: 'center', justifyContent: 'center',
              backgroundColor: disabled ? 'transparent' : 'rgba(205,169,96,0.08)',
            }}
          >
            <Ionicons name="checkmark" size={18} color={disabled ? palette.textFaint : palette.gold} />
          </View>
        </Animated.View>

        {/* Store details */}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="strong" numberOfLines={1}>{row.store.name}</Txt>
          <Txt variant="caption" tone="dim">
            {row.remaining === 1 ? '1 visit needed this month' : `${row.remaining} visits needed this month`}
          </Txt>
        </View>

        <GradeBadge grade={row.store.grade} size={28} />
      </Pressable>
    </Animated.View>
  );
}

// ---------------------------------------------------------------------------
// Banner
// ---------------------------------------------------------------------------
export function MorningBanner({ dueStores, today, logPastVisit, undoLastVisit }: MorningBannerProps) {
  const { palette } = useTheme();

  /**
   * Local set of store IDs ticked this session. We remove them from the
   * visible list immediately (instant feedback), independent of the
   * DataProvider update that follows.
   */
  const [tickedIds, setTickedIds] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ storeId: string; name: string } | null>(null);
  const [selfDismissed, setSelfDismissed] = useState(false);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const visibleStores = dueStores.filter((r) => !tickedIds.has(r.store.id)).slice(0, MAX_ROWS);
  const hiddenCount = Math.max(0, dueStores.filter((r) => !tickedIds.has(r.store.id)).length - MAX_ROWS);

  // Auto-dismiss with a brief delay once the user has ticked everything visible
  useEffect(() => {
    if (dueStores.length > 0 && visibleStores.length === 0 && !selfDismissed) {
      const t = setTimeout(() => {
        dismissCheckin(today);
        setSelfDismissed(true);
      }, 700);
      return () => clearTimeout(t);
    }
  }, [dueStores.length, visibleStores.length, today, selfDismissed]);

  const handleTick = useCallback(
    async (storeId: string, storeName: string) => {
      if (busy) return;
      setBusy(storeId);
      // Instant visual removal
      setTickedIds((prev) => new Set([...prev, storeId]));
      if (undoTimer.current) clearTimeout(undoTimer.current);

      try {
        await logPastVisit(storeId);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setUndo({ storeId, name: storeName });
        undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
      } catch {
        // Restore the row if the write failed
        setTickedIds((prev) => {
          const next = new Set(prev);
          next.delete(storeId);
          return next;
        });
      } finally {
        setBusy(null);
      }
    },
    [busy, logPastVisit],
  );

  const handleUndo = useCallback(async () => {
    if (!undo) return;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    const { storeId } = undo;
    setUndo(null);
    // Restore the row immediately
    setTickedIds((prev) => {
      const next = new Set(prev);
      next.delete(storeId);
      return next;
    });
    try {
      await undoLastVisit(storeId);
      Haptics.selectionAsync().catch(() => {});
    } catch {
      // Best-effort; the row is already restored in state
    }
  }, [undo, undoLastVisit]);

  const handleDismiss = useCallback(() => {
    dismissCheckin(today);
    setSelfDismissed(true);
  }, [today]);

  if (selfDismissed) return null;

  return (
    <Animated.View entering={FadeInDown.springify().damping(18).stiffness(180)} exiting={FadeOutUp.duration(300)}>
      <GlassCard glow="gold" index={0}>
        {/* ── Header ── */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 }}>
          <View
            style={{
              width: 30, height: 30, borderRadius: 15,
              backgroundColor: 'rgba(205,169,96,0.15)',
              alignItems: 'center', justifyContent: 'center',
            }}
          >
            <Ionicons name="flash" size={16} color={palette.gold} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt variant="label" tone="primary">Quick check-in</Txt>
            <Txt variant="strong">Which stores have you visited today?</Txt>
          </View>
        </View>

        {/* ── Divider ── */}
        <View style={{ height: 1, backgroundColor: 'rgba(205,169,96,0.18)', marginBottom: 4 }} />

        {/* ── Store rows ── */}
        <Animated.View layout={LinearTransition.springify().damping(18).stiffness(200)}>
          {visibleStores.map((row) => (
            <StoreRow
              key={row.store.id}
              row={row}
              disabled={busy === row.store.id}
              onTick={() => handleTick(row.store.id, row.store.name)}
            />
          ))}
          {hiddenCount > 0 && (
            <Txt variant="caption" tone="faint" style={{ marginTop: 2, paddingLeft: 4 }}>
              +{hiddenCount} more on your patch
            </Txt>
          )}
        </Animated.View>

        {/* ── Undo chip ── */}
        {undo ? (
          <Animated.View
            entering={FadeIn.duration(180)}
            exiting={FadeOut.duration(150)}
            style={{
              flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
              marginTop: 10, paddingHorizontal: 12, paddingVertical: 8,
              borderRadius: radius.md, backgroundColor: 'rgba(205,169,96,0.12)',
            }}
          >
            <Txt variant="caption" style={{ color: palette.gold }}>
              ✓ {undo.name} logged
            </Txt>
            <Pressable
              onPress={handleUndo}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Undo last visit log"
            >
              <Txt variant="caption" style={{ color: palette.gold, fontWeight: '700', letterSpacing: 0.3 }}>
                Undo
              </Txt>
            </Pressable>
          </Animated.View>
        ) : null}

        {/* ── Footer ── */}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
          <NeonButton
            label="Done for now"
            variant="outline"
            size="sm"
            style={{ flex: 1 }}
            onPress={handleDismiss}
          />
          <NeonButton
            label="Plan my day"
            icon="navigate"
            size="sm"
            style={{ flex: 1 }}
            onPress={() => {
              handleDismiss();
              router.navigate('/(tabs)/route');
            }}
          />
        </View>
      </GlassCard>
    </Animated.View>
  );
}
