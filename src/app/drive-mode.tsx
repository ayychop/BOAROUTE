import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, FadeIn, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { AppShortcutBar } from '@/components/AppShortcutBar';
import { BRLogo } from '@/components/BRLogo';
import { Txt } from '@/components/Txt';
import { VisitLimitModal } from '@/components/VisitLimitModal';
import { useHere } from '@/hooks/useHere';
import { useNow } from '@/hooks/useNow';
import { MAX_SHORTCUTS } from '@/lib/app-shortcuts';
import { ARRIVED_M, NO_STORES_MESSAGE, NO_STORES_TITLE, burnInOffset, clockButtonState, clockTapAction, crestLogoSize, formatDistance, nearestStores } from '@/lib/drive-mode';
import { isVisitLimitError } from '@/lib/visit-limits';
import { formatCountdown, formatDuration } from '@/lib/visit-timer';
import { useData } from '@/providers/DataProvider';
import { hasBackgroundAlertsPermission, isHazardWatchRunning, startHazardWatch } from '@/services/hazard-watch';

const GOLD = '#E8CF94';
const GOLD_DEEP = '#CDA960';
const GOLD_LIGHT = '#F3DFA8';
const INK = 'rgba(245,240,230,0.92)';
const DIM = 'rgba(245,240,230,0.55)';
/** Text on the solid gold Clock button. */
const ON_GOLD = '#1A1407';
const ON_GOLD_DIM = 'rgba(26,20,7,0.68)';

/**
 * Screen Saver: what's left on screen after handing the drive to Waze. Pure
 * black (OLED pixels off) with the BR crest as the centrepiece, breathing in
 * gold inside a soft halo and slow ripples; the time beneath it; and a dock at
 * the bottom with a Clock In / Clock Out capsule tied to the same visit as the
 * store page, plus your chosen apps (Me > Screensaver Apps). Everything is centred
 * on one axis. Voice alerts keep running from the hazard service.
 */
export default function DriveMode() {
  useKeepAwake('drive-mode');
  const params = useLocalSearchParams<{ storeId?: string }>();
  const { stores, myStores, activeVisit, startVisit, completeVisit, visitsLeftThisWeek } = useData();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const now = useNow(1000);
  const here = useHere();
  // Height of the space the crest block lives in (what the dock leaves), so the logo is sized to fit it.
  const [crestCellH, setCrestCellH] = useState(0);
  const [busy, setBusy] = useState(false);
  const [limitOpen, setLimitOpen] = useState(false);
  const [alertsOn, setAlertsOn] = useState(isHazardWatchRunning());

  useEffect(() => {
    const id = setInterval(() => setAlertsOn(isHazardWatchRunning()), 5000);
    return () => clearInterval(id);
  }, []);

  // Only the stores on this person's profile: the picker and the chips offer the same list.
  const nearby = useMemo(() => nearestStores(here, myStores, 6), [here, myStores]);
  // The store chosen on the chips or in the picker lives in the route params, so both write to one place.
  // Arriving at a store picks it, unless the person chose one themselves.
  const autoStore = nearby[0]?.distanceM != null && nearby[0].distanceM <= ARRIVED_M ? nearby[0].store.id : null;
  const storeId = activeVisit?.storeId ?? (params.storeId || null) ?? autoStore;
  const store = storeId ? stores.find((s) => s.id === storeId) ?? null : null;
  const activeStore = activeVisit ? stores.find((s) => s.id === activeVisit.storeId) ?? null : null;

  const state = clockButtonState({
    activeVisit,
    storeId,
    storeName: store?.name ?? null,
    activeStoreName: activeStore?.name ?? null,
    visitsLeft: storeId ? visitsLeftThisWeek(storeId) : Infinity,
    now,
  });

  const onClock = async () => {
    if (busy) return;
    const tap = clockTapAction(state, myStores.length);
    switch (tap.action) {
      case 'no-stores':
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        Alert.alert(NO_STORES_TITLE, NO_STORES_MESSAGE);
        return;
      case 'pick-store':
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        router.push({ pathname: '/pick-store', params: { selected: storeId ?? '' } });
        return;
      case 'limit':
        setLimitOpen(true);
        return;
      case 'locked':
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        Alert.alert('Clock Out is not ready yet', `It unlocks in ${formatCountdown(tap.remainingMs)}.`);
        return;
    }
    setBusy(true);
    try {
      if (tap.action === 'start' && storeId) {
        await startVisit(storeId);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } else if (tap.action === 'complete') {
        const { minutes } = await completeVisit();
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        router.setParams({ storeId: '' });
        Alert.alert('Clocked out', `${formatDuration(minutes)} on site. Visit saved.`);
      }
    } catch (e) {
      if (isVisitLimitError(e)) setLimitOpen(true);
      else Alert.alert(tap.action === 'start' ? 'Could not clock in' : 'Could not clock out', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const turnOnAlerts = async () => {
    Haptics.selectionAsync().catch(() => {});
    const ok = await startHazardWatch({ prompt: true });
    setAlertsOn(ok);
    if (!ok && !(await hasBackgroundAlertsPermission())) {
      Alert.alert('Allow location', 'Speed camera alerts need location allowed for BOAROUTE ("While using the app" is enough), so they keep playing while Waze is open.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => Linking.openSettings().catch(() => {}) },
      ]);
    }
  };

  const minute = Math.floor(now / 60_000);
  const drift = burnInOffset(minute);
  const clock = new Date(now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const dateLine = new Date(now).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  // The biggest logo wanted; crestLogoSize shrinks it until the logo, time and date all fit with a clear gap above the dock.
  const logoCap = Math.round(landscape ? Math.min(height * 0.5, width * 0.28, 250) : Math.min(width * 0.6, 300));
  const logoSize = crestLogoSize(crestCellH, logoCap);
  const dockWidth = Math.min(landscape ? width * 0.42 : width - 40, 460);
  const chipWidth = Math.min(Math.round(dockWidth * 0.6), 220);

  const crest = (
    <View style={[styles.crestZone, { transform: [{ translateX: drift.x }, { translateY: drift.y }] }]}>
      <Crest size={logoSize} />
      <LinearGradient colors={['rgba(232,207,148,0)', 'rgba(232,207,148,0.75)', 'rgba(232,207,148,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.divider} />
      <Txt style={styles.clock} align="center" accessibilityRole="header" maxFontSizeMultiplier={1}>
        {clock}
      </Txt>
      <Txt variant="label" align="center" style={styles.date} maxFontSizeMultiplier={1}>
        {dateLine}
      </Txt>
    </View>
  );

  const dock = (
    <View style={[styles.dock, { width: dockWidth }]}>
      {!activeVisit && myStores.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} style={{ flexGrow: 0 }}>
          {nearby.map(({ store: s, distanceM }) => {
            const on = s.id === storeId;
            return (
              <Pressable
                key={s.id}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  router.setParams({ storeId: s.id });
                }}
                accessibilityRole="button"
                accessibilityLabel={s.name}
                accessibilityState={{ selected: on }}
                style={[styles.storeChip, { width: chipWidth }, on && { borderColor: GOLD, backgroundColor: 'rgba(232,207,148,0.12)' }]}
              >
                {/* The full name: wraps to three lines and shrinks a little before it is ever cut. */}
                <Txt variant="strong" align="center" numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: on ? GOLD : INK, fontSize: 15, lineHeight: 19 }}>
                  {s.name}
                </Txt>
                {distanceM != null && (
                  <Txt variant="caption" align="center" style={{ color: DIM }}>
                    {formatDistance(distanceM)}
                  </Txt>
                )}
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => router.push({ pathname: '/pick-store', params: { selected: storeId ?? '' } })}
            accessibilityRole="button"
            accessibilityLabel="All my stores"
            style={[styles.storeChip, styles.allChip]}
          >
            <Ionicons name="list" size={18} color={GOLD} />
            <Txt variant="caption" align="center" style={{ color: GOLD }}>
              All stores
            </Txt>
          </Pressable>
        </ScrollView>
      )}
      <ClockCapsule state={state} busy={busy} onPress={onClock} />
      <AppShortcutBar dark centered max={MAX_SHORTCUTS} size={landscape ? 48 : 54} wazeTo={store?.latitude != null && store.longitude != null ? { lat: store.latitude, lng: store.longitude } : undefined} />
    </View>
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 14, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}>
      <StatusBar style="light" hidden />
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Leave drive mode" style={styles.exit}>
          <Ionicons name="chevron-down" size={22} color={DIM} />
        </Pressable>
        {alertsOn ? (
          <View style={styles.alertPill} accessibilityLabel="Voice alerts on">
            <View style={[styles.dot, { backgroundColor: '#4CD07D' }]} />
            <Txt variant="caption" style={{ color: DIM }}>
              Camera & police alerts on
            </Txt>
          </View>
        ) : (
          <Pressable onPress={turnOnAlerts} accessibilityRole="button" style={[styles.alertPill, { borderColor: 'rgba(229,54,59,0.6)' }]}>
            <View style={[styles.dot, { backgroundColor: '#E5363B' }]} />
            <Txt variant="caption" style={{ color: INK }}>
              Voice alerts off while Waze is open · Turn on
            </Txt>
          </Pressable>
        )}
      </View>
      <View style={[styles.body, landscape && { flexDirection: 'row' }]}>
        <View
          style={[styles.bodyCell, { opacity: crestCellH > 0 ? 1 : 0 }]}
          onLayout={(e) => {
            const h = Math.round(e.nativeEvent.layout.height);
            setCrestCellH((prev) => (Math.abs(prev - h) > 1 ? h : prev));
          }}
        >
          {crest}
        </View>
        <View style={[styles.bodyCell, landscape ? { justifyContent: 'center' } : { flex: 0, justifyContent: 'flex-end' }]}>{dock}</View>
      </View>
      <VisitLimitModal open={limitOpen} onClose={() => setLimitOpen(false)} footnote="Your visits here unlock again on Monday." />
    </View>
  );
}

/** One ripple: grows from behind the crest and fades. `clock` runs 0 to 1 forever; `offset` staggers the rings evenly. */
function Ripple({ clock, offset, size }: { clock: SharedValue<number>; offset: number; size: number }) {
  const style = useAnimatedStyle(() => {
    const p = (clock.get() + offset) % 1;
    return { opacity: (1 - p) ** 1.8 * 0.42, transform: [{ scale: 0.85 + p * 0.95 }] };
  });
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 1.5, borderColor: GOLD_DEEP }, style]} />;
}

/**
 * The centrepiece: the BR crest breathing inside a soft radial gold halo, with
 * slow ripples spreading out behind it. Smooth by design (sine easing, one shared
 * clock for the ripples). With Reduce Motion it is perfectly still.
 */
function Crest({ size }: { size: number }) {
  const reduced = useReducedMotion();
  const breath = useSharedValue(0);
  const clock = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    breath.set(withRepeat(withTiming(1, { duration: 3200, easing: Easing.inOut(Easing.sin) }), -1, true));
    clock.set(withRepeat(withTiming(1, { duration: 7200, easing: Easing.linear }), -1, false));
    return () => {
      cancelAnimation(breath);
      cancelAnimation(clock);
    };
  }, [reduced, breath, clock]);

  const logo = useAnimatedStyle(() => ({ transform: [{ scale: 1 + breath.get() * 0.04 }] }));
  const halo = useAnimatedStyle(() => ({ opacity: 0.55 + breath.get() * 0.45, transform: [{ scale: 1 + breath.get() * 0.07 }] }));
  const haloSize = size * 2.1;
  const box = Math.round(size * 1.2);

  return (
    <View style={{ width: box * 1.6, height: box, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: haloSize, height: haloSize }, halo]}>
        <Svg width={haloSize} height={haloSize}>
          <Defs>
            <RadialGradient id="crestHalo" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={GOLD_DEEP} stopOpacity="0.34" />
              <Stop offset="0.45" stopColor={GOLD_DEEP} stopOpacity="0.12" />
              <Stop offset="1" stopColor={GOLD_DEEP} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Circle cx={haloSize / 2} cy={haloSize / 2} r={haloSize / 2} fill="url(#crestHalo)" />
        </Svg>
      </Animated.View>
      {!reduced && [0, 1 / 3, 2 / 3].map((offset) => <Ripple key={offset} clock={clock} offset={offset} size={size * 0.95} />)}
      <Animated.View style={logo}>
        <BRLogo size={size} animated glow />
      </Animated.View>
    </View>
  );
}

/**
 * Clock In / Clock Out as a wide gold capsule: label over detail, both centred.
 * Solid gold when it will act; a quiet gold outline while locked or waiting; red when the weekly limit is used up.
 */
function ClockCapsule({ state, busy, onPress }: { state: ReturnType<typeof clockButtonState>; busy: boolean; onPress: () => void }) {
  const scale = useSharedValue(1);
  const press = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const out = state.kind === 'locked' || state.kind === 'complete';
  const ready = state.kind === 'start' || state.kind === 'complete';
  const limit = state.kind === 'limit';
  const label = busy ? 'Please wait' : state.label;
  const labelColor = ready ? ON_GOLD : limit ? '#FF8A80' : INK;
  const subColor = ready ? ON_GOLD_DIM : DIM;
  const content = (
    <View style={styles.capsuleInner}>
      <View style={styles.capsuleTitleRow}>
        <Ionicons name={out ? 'log-out-outline' : 'log-in-outline'} size={26} color={labelColor} />
        <Txt align="center" style={[styles.capsuleLabel, { color: labelColor }]}>
          {label}
        </Txt>
      </View>
      <Txt variant="caption" align="center" numberOfLines={2} style={{ color: subColor, marginTop: 2 }}>
        {state.sub}
      </Txt>
    </View>
  );
  return (
    <Animated.View entering={FadeIn.duration(400)} style={[{ width: '100%' }, press]}>
      <Pressable
        onPress={onPress}
        onPressIn={() => scale.set(withSpring(0.97, { damping: 16, stiffness: 320 }))}
        onPressOut={() => scale.set(withSpring(1, { damping: 12, stiffness: 260 }))}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={`${state.label}. ${state.sub}`}
        accessibilityState={{ disabled: busy || state.kind === 'locked' || state.kind === 'pick', busy }}
        style={[styles.capsule, ready ? styles.capsuleReady : { borderColor: limit ? 'rgba(229,54,59,0.7)' : 'rgba(232,207,148,0.38)', backgroundColor: 'rgba(255,255,255,0.03)' }]}
      >
        {ready ? (
          <LinearGradient colors={[GOLD_LIGHT, GOLD, GOLD_DEEP]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 40 }]} />
        ) : null}
        {content}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  exit: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  alertPill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  // Two cells on one centre line: the crest takes the free space, the dock sits at the bottom (or beside it in landscape).
  body: { flex: 1, alignItems: 'stretch' },
  bodyCell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  crestZone: { alignItems: 'center', justifyContent: 'center' },
  divider: { width: 150, height: 1, marginTop: 6, marginBottom: 14 },
  clock: { color: INK, fontFamily: 'Manrope_300Light', fontSize: 58, lineHeight: 66, letterSpacing: 2, fontVariant: ['tabular-nums'] },
  date: { color: GOLD, opacity: 0.82, marginTop: 4, lineHeight: 14, letterSpacing: 3.5 },
  dock: { alignItems: 'center', gap: 16, marginTop: 12 },
  chipRow: { gap: 8, paddingHorizontal: 12, flexGrow: 1, justifyContent: 'center' },
  allChip: { width: 84, justifyContent: 'center', gap: 4 },
  storeChip: { alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(255,255,255,0.03)' },
  capsule: { minHeight: 84, borderRadius: 40, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 12, overflow: 'hidden' },
  capsuleReady: { borderColor: GOLD_LIGHT, shadowColor: GOLD_DEEP, shadowOpacity: 0.8, shadowRadius: 24, shadowOffset: { width: 0, height: 0 }, elevation: 10 },
  capsuleInner: { alignItems: 'center', justifyContent: 'center' },
  capsuleTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  capsuleLabel: { fontFamily: 'Manrope_700Bold', fontSize: 22, lineHeight: 28, letterSpacing: 2, textTransform: 'uppercase' },
});
