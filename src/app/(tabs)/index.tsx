import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppShortcutBar } from '@/components/AppShortcutBar';
import { EventTypeBadge } from '@/components/badges';
import { Chip } from '@/components/controls';
import { BRLogo } from '@/components/BRLogo';
import { BudgetRings } from '@/components/BudgetRings';
import { CoverageCard } from '@/components/CoverageCard';
import { DailyIQCard } from '@/components/DailyIQCard';
import { GlassCard } from '@/components/GlassCard';
import { DataErrorBanner, EmptyState } from '@/components/misc';
import { IconButton, NeonButton } from '@/components/NeonButton';
import { MotivationCard } from '@/components/MotivationCard';
import { DashboardPlate } from '@/components/NumberPlate';
import { Odometer } from '@/components/Odometer';
import { CheckoutCard } from '@/components/CheckoutCard';
import { MorningBanner } from '@/components/MorningBanner';
import { WorkStatusCard } from '@/components/WorkStatusCard';
import { useSoundMute } from '@/hooks/useSoundMute';
import { Screen, SectionHeader } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { useLayout } from '@/hooks/useLayout';
import { usePromotions } from '@/hooks/usePromotions';
import { useShortcutSelection } from '@/hooks/useShortcutSelection';
import { useUnits } from '@/hooks/useUnits';
import { useNow } from '@/hooks/useNow';
import { patchCoverage } from '@/lib/coverage';
import { budgetsFor, summariseBudget, summariseMileage } from '@/lib/budget';
import { firstName, formatDateTime, relativeDay } from '@/lib/format';
import { recentMonths, talliesForMonth } from '@/lib/history';
import { monthTitle } from '@/lib/report';
import { odometerValue } from '@/lib/odometer';
import { computeDue, monthProgress } from '@/lib/route-engine';
import { BIG_HEADER_CHARS, GREETINGS, parseGreetingIndex, pickGreetingIndex, renderGreeting } from '@/lib/greetings';
import { prefsFor } from '@/lib/preferences';
import { promotionsSummary } from '@/lib/promotions';
import { getPref, setPref } from '@/lib/prefs';
import { vehicleFor } from '@/lib/vehicles';
import { isWorkingDate, workingDatesLeft } from '@/lib/workdays';
import { wasCheckinDismissed } from '@/lib/check-in';
import { checkoutApplies } from '@/lib/checkout';
import { useWorkStatus } from '@/lib/work-status';
import { useAuth } from '@/providers/AuthProvider';
import { useData } from '@/providers/DataProvider';
import { COCKPIT_INK } from '@/theme/palettes';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/typography';

function ActionTile({ icon, label, sub, onPress, index, tone = 'primary' }: { icon: keyof typeof Ionicons.glyphMap; label: string; sub?: string; onPress: () => void; index: number; tone?: 'primary' | 'gold' }) {
  const { palette } = useTheme();
  return (
    <GlassCard index={index} onPress={onPress} accessibilityLabel={label} style={{ minHeight: 128, padding: 16 }} glow={tone === 'gold' ? 'gold' : false} fill>
      <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth * 2, borderColor: palette.borderStrong, marginBottom: 12 }}>
        <Ionicons name={icon} size={18} color={palette.gold} />
      </View>
      {/* Whole words only: tiles are wide enough for the longest word at the capped font scale. */}
      <Txt variant="strong" numberOfLines={2} maxFontSizeMultiplier={1.15} textBreakStrategy="simple" android_hyphenationFrequency="none" style={{ flexShrink: 1, fontSize: 15, lineHeight: 20 }}>
        {label}
      </Txt>
      {sub ? (
        <Txt variant="caption" tone="faint" numberOfLines={2} maxFontSizeMultiplier={1.15} style={{ flexShrink: 1, marginTop: 4, fontSize: 12.5, lineHeight: 17 }}>
          {sub}
        </Txt>
      ) : null}
    </GlassCard>
  );
}

/**
 * Wrapping tile grid: two per row on phones, more on wide screens, one per row
 * when the screen is too narrow for two to fit without clipping.
 */
function TileGrid({ children }: { children: ReactNode[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
      {children.filter(Boolean).map((child, i) => (
        <View key={i} style={{ flexGrow: 1, flexBasis: 150, minWidth: 0 }}>
          {child}
        </View>
      ))}
    </View>
  );
}

const LAST_GREETING_PREF = 'home.greeting';
let launchGreeting: number | null = null;

/**
 * The header line for this launch. Picked the first time the Home screen is
 * built after the app starts and kept until it is closed, so it holds still
 * while you move around and changes on the next fresh open. The previous
 * launch's line is remembered so it never repeats back to back.
 */
function greetingForThisLaunch(): string {
  if (launchGreeting === null) {
    launchGreeting = pickGreetingIndex(parseGreetingIndex(getPref(LAST_GREETING_PREF)));
    setPref(LAST_GREETING_PREF, String(launchGreeting));
  }
  return GREETINGS[launchGreeting];
}

export default function Hub() {
  const { palette, phase } = useTheme();
  const { profile, isAdmin, userRole } = useAuth();
  const { muted, setSoundMuted } = useSoundMute();
  const { myStores, patchStores, tallies, targets, events, expenses, mileage, visits, today, refresh, weekLocked, logPastVisits, undoLastVisit } = useData();
  const workStatus = useWorkStatus();
  const { compact, expanded } = useLayout();
  const units = useUnits();
  const [refreshing, setRefreshing] = useState(false);
  const [greetingTemplate] = useState(greetingForThisLaunch);

  const nowMs = useNow();
  const now = new Date(nowMs);
  const promotions = usePromotions();
  const promoSummary = useMemo(() => promotionsSummary(promotions, nowMs), [promotions, nowMs]);
  const shortcutCount = useShortcutSelection().length;
  // The dashboard is always this month (it resets on the 1st); the chips look back at earlier ones.
  const currentMonth = today.slice(0, 7);
  const [picked, setPicked] = useState<string | null>(null);
  const month = picked && picked !== currentMonth ? picked : currentMonth;
  const viewingPast = month !== currentMonth;
  const months = useMemo(() => recentMonths(13, new Date(`${today}T12:00:00`)), [today]);
  const viewTallies = useMemo(() => (viewingPast ? talliesForMonth(visits, month) : tallies), [viewingPast, visits, month, tallies]);
  const progress = useMemo(() => monthProgress(myStores, tallies, targets), [myStores, tallies, targets]);
  const due = useMemo(() => computeDue(myStores, tallies, targets), [myStores, tallies, targets]);
  // Coverage counts the whole patch they are meant to cover, not just the stores they picked to route.
  const coverage = useMemo(() => patchCoverage(patchStores, viewTallies, targets), [patchStores, viewTallies, targets]);
  const budgets = useMemo(() => budgetsFor(profile), [profile]);
  const budget = useMemo(() => summariseBudget(expenses, month, budgets), [expenses, month, budgets]);
  const miles = useMemo(() => summariseMileage(mileage, month), [mileage, month]);
  const upcoming = useMemo(() => events.filter((e) => new Date(e.event_date).getTime() >= nowMs - 3_600_000).slice(0, 3), [events, nowMs]);
  const vehicle = vehicleFor(profile?.vehicle_model);
  const carPrefs = prefsFor(profile);
  // The shift calendar's exact dates; the weekly pattern only until it is saved.
  const shiftDates = profile?.shift_dates ?? null;
  const workingToday = isWorkingDate(now, shiftDates, profile?.working_days);
  const daysLeft = workingDatesLeft(now, shiftDates, profile?.working_days);
  const owed = due.reduce((a, d) => a + d.remaining, 0);
  // Morning check-in: stores still owed visits that an OM can still log this week, on a normal working day.
  const checkinDue = useMemo(() => due.filter((d) => !weekLocked.has(d.store.id)), [due, weekLocked]);
  const showCheckin = workStatus === 'working' && workingToday && checkinDue.length > 0 && !wasCheckinDismissed(today);

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh().catch(() => {});
    setRefreshing(false);
  };

  const greeting = renderGreeting(greetingTemplate, firstName(profile?.name, profile?.email));

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: compact ? 12 : 16, marginBottom: compact ? 16 : 22 }}>
      <BRLogo size={compact ? 40 : expanded ? 60 : 50} animated={phase === 'cockpit'} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="label" tone="primary" numberOfLines={1}>
          {now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
        </Txt>
        <Txt
          variant={compact || greeting.length > BIG_HEADER_CHARS ? 'title' : 'display'}
          numberOfLines={3}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
          maxFontSizeMultiplier={1.15}
          ellipsizeMode="tail"
          accessibilityRole="header"
        >
          {greeting}
        </Txt>
      </View>
      <IconButton
        icon={muted ? 'volume-mute' : 'volume-high'}
        label={muted ? 'Sounds are muted. Tap to unmute' : 'Mute all sounds'}
        tone={muted ? 'gold' : 'default'}
        onPress={() => setSoundMuted(!muted)}
      />
    </View>
  );

  // Other apps, one tap away for the moment you pull over (chosen in Me > Screensaver Apps).
  const quickApps =
    shortcutCount > 0 ? (
      <GlassCard animateIn={false} style={{ marginBottom: 14, paddingVertical: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <Txt variant="label" tone="dim">
            Quick apps
          </Txt>
          <Pressable onPress={() => router.push('/screensaver-apps')} hitSlop={8} accessibilityRole="link" accessibilityLabel="Choose your quick apps">
            <Txt variant="label" tone="primary">
              Edit
            </Txt>
          </Pressable>
        </View>
        <AppShortcutBar />
      </GlassCard>
    ) : null;

  const monthPicker = (
    <View style={{ marginBottom: 14 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
        {months.map((m) => (
          <Chip key={m} label={m === currentMonth ? `This month · ${monthTitle(m)}` : monthTitle(m)} active={month === m} tone="gold" onPress={() => setPicked(m === currentMonth ? null : m)} />
        ))}
      </ScrollView>
      {viewingPast ? (
        <Txt variant="caption" tone="gold" style={{ marginTop: 8 }} onPress={() => setPicked(null)} accessibilityRole="button">
          Viewing {monthTitle(month)} as it closed. Tap to go back to this month.
        </Txt>
      ) : null}
    </View>
  );

  // 1. Car and mileage
  const carCard = (
    <GlassCard glow="gold" padded={false} index={0} onPress={() => router.navigate('/finances')} accessibilityLabel="Vehicle and mileage">
      {vehicle && (
        <View style={{ aspectRatio: compact ? 2.1 : 2.3 }}>
          <Image source={vehicle.image} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
          <LinearGradient colors={['rgba(0,0,0,0.2)', 'rgba(0,0,0,0)', palette.surfaceStrong]} locations={[0, 0.35, 1]} style={StyleSheet.absoluteFill} />
          <View style={{ position: 'absolute', top: 14, left: 16, right: 16, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}>
            <View style={{ flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.55)' }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: workingToday ? palette.success : palette.textFaint }} />
              <Txt variant="label" numberOfLines={1} style={{ color: COCKPIT_INK.text, fontSize: 9.5 }}>
                {workingToday ? 'Working day' : 'Day off'}
              </Txt>
            </View>
          </View>
          <View style={{ position: 'absolute', left: 18, right: 18, bottom: 6 }}>
            <Txt variant="title" numberOfLines={1}>
              {carPrefs.car_make_model ?? 'BMW X1 M Sport Hybrid'}
            </Txt>
          </View>
        </View>
      )}
      <View style={{ padding: compact ? 16 : 20, paddingTop: vehicle ? 10 : undefined, gap: 14 }}>
        <DashboardPlate />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Odometer value={odometerValue(profile?.current_mileage)} size={compact ? 'sm' : 'md'} maxWidth={expanded ? 420 : undefined} />
          <Ionicons name="chevron-forward" size={18} color={palette.textFaint} />
        </View>
        <View style={{ flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border, paddingTop: 12 }}>
          <Metric label="Work" value={units.miles(miles.work, 0)} />
          <Metric label="Personal" value={units.miles(miles.personal, 0)} divider />
          <Metric label="Days left" value={String(daysLeft)} divider />
        </View>
      </View>
    </GlassCard>
  );

  // 2. Patch coverage
  const coverageCard = <CoverageCard coverage={coverage} index={1} onPress={() => router.navigate('/stores')} />;

  // Daily Samsung IQ, for whoever the admin has switched it on for.
  const iqCard = profile?.show_training ? <DailyIQCard now={nowMs} index={1} /> : null;

  // 3. Budgets
  const budgetCard = (
    <GlassCard index={1} onPress={() => router.navigate('/finances')} accessibilityLabel="Budgets">
      <Txt variant="label" tone="dim" numberOfLines={1} style={{ marginBottom: 14 }}>
        {viewingPast ? `Budgets · ${monthTitle(month)}` : 'Budgets this month'}
      </Txt>
      <BudgetRings budget={budget} />
    </GlassCard>
  );

  // 4. Upcoming events
  const eventsBlock = (
    <View>
      <SectionHeader
        title="Upcoming events"
        action={
          <Pressable onPress={() => router.navigate('/events')} hitSlop={8} accessibilityRole="link">
            <Txt variant="label" tone="primary" numberOfLines={1}>
              See all
            </Txt>
          </Pressable>
        }
      />
      {upcoming.length === 0 ? (
        <EmptyState icon="calendar-outline" title="Nothing scheduled" body="Log a Sales Day, OOH shift or meeting and reminders arrive automatically." action={<NeonButton size="sm" label="Log event" icon="add" onPress={() => router.push('/event-new')} />} />
      ) : (
        <View style={{ gap: 10 }}>
          {upcoming.map((e, i) => {
            const when = new Date(e.event_date);
            return (
              <GlassCard key={e.id} index={i + 2} glow={e.event_type === 'Sales Day' ? 'gold' : false} onPress={() => router.navigate('/events')} accessibilityLabel={e.title}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                  <View style={{ alignItems: 'center', width: 56, flexShrink: 0, paddingRight: 12, borderRightWidth: StyleSheet.hairlineWidth * 2, borderRightColor: palette.border }}>
                    <Txt variant="label" tone="primary" align="center" numberOfLines={2}>
                      {relativeDay(when)}
                    </Txt>
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Txt variant="strong" numberOfLines={1}>
                      {e.title}
                    </Txt>
                    <Txt variant="caption" tone="faint">
                      {formatDateTime(when)}
                    </Txt>
                  </View>
                  {e.event_type !== 'General' && (
                    <View style={{ flexShrink: 0 }}>
                      <EventTypeBadge type={e.event_type} />
                    </View>
                  )}
                </View>
              </GlassCard>
            );
          })}
        </View>
      )}
    </View>
  );

  // 5. Quick actions
  const actions = (
    <View>
      <SectionHeader title="Quick actions" />
      <TileGrid>
        {[
          <ActionTile key="route" index={5} icon="navigate" label="Today's route" sub={owed ? `${progress.done} of ${progress.target} visits · ${owed} owed` : 'Every store on target'} onPress={() => router.navigate('/route')} />,
          <ActionTile key="miles" index={6} icon="speedometer" label="Log a trip" sub="Work or personal" onPress={() => router.navigate('/finances')} />,
          <ActionTile key="event" index={7} icon="calendar" label="Log event" sub="Sales Day, OOH, meetings" onPress={() => router.push('/event-new')} />,
          <ActionTile key="export" index={8} icon="document-text" tone="gold" label="Export report" sub={`${monthTitle(month)} · PDF or HTML`} onPress={() => router.navigate({ pathname: '/finances', params: { month } })} />,
          <ActionTile key="ai" index={8} icon="sparkles" label="Draft a message" sub="Notes and emails" onPress={() => router.push('/ai-writer')} />,
          <ActionTile key="promos" index={9} icon="pricetags" tone="gold" label="Promotions" sub={promoSummary.sub} onPress={() => router.push('/promotions')} />,
          <ActionTile key="games" index={9} icon="game-controller" tone="gold" label="Game Hub" sub="Break-time games" onPress={() => router.push('/games')} />,
          isAdmin ? <ActionTile key="admin" index={9} icon="shield-checkmark" tone="gold" label="Store management" sub="Assign and move stores" onPress={() => router.push('/admin/stores')} /> : null,
          <ActionTile key="stores" index={10} icon="storefront" label="My stores" sub={`${myStores.length} on your patch`} onPress={() => router.push('/my-stores')} />,
        ].filter(Boolean) as ReactNode[]}
      </TileGrid>
    </View>
  );

  return (
    <Screen inTabs onRefresh={onRefresh} refreshing={refreshing}>
      {header}
      {quickApps}
      {monthPicker}
      <DataErrorBanner />
      <View style={{ marginBottom: 14 }}>
        <WorkStatusCard />
      </View>
      {showCheckin && (
        <View style={{ marginBottom: 14 }}>
          <MorningBanner dueStores={checkinDue} today={today} logPastVisit={(id) => logPastVisits(id, 1)} undoLastVisit={undoLastVisit} />
        </View>
      )}
      {checkoutApplies(userRole) && (
        <View style={{ marginBottom: 14 }}>
          <CheckoutCard />
        </View>
      )}
      {expanded ? (
        <View style={{ flexDirection: 'row', gap: 24, alignItems: 'flex-start' }}>
          <View style={{ flex: 1.1, gap: 14 }}>
            {carCard}
            {coverageCard}
            <MotivationCard now={nowMs} index={1} />
            {iqCard}
            {budgetCard}
          </View>
          <View style={{ flex: 1 }}>
            {eventsBlock}
            {actions}
          </View>
        </View>
      ) : (
        <View style={{ gap: 14 }}>
          {carCard}
          {coverageCard}
          <MotivationCard now={nowMs} index={1} />
          {iqCard}
          {budgetCard}
          {eventsBlock}
          {actions}
        </View>
      )}
    </Screen>
  );
}

function Metric({ label, value, divider }: { label: string; value: string; divider?: boolean }) {
  const { palette } = useTheme();
  return (
    <View style={{ flex: 1, minWidth: 0, alignItems: 'center', paddingHorizontal: 4, borderLeftWidth: divider ? StyleSheet.hairlineWidth * 2 : 0, borderLeftColor: palette.border }}>
      <Txt variant="label" tone="faint" numberOfLines={2} align="center" style={{ fontSize: 9, letterSpacing: 1.2 }}>
        {label}
      </Txt>
      <Txt variant="strong" numberOfLines={1} align="center" style={{ marginTop: 2, fontSize: value.length > 7 ? 13 : 15.5 }}>
        {value}
      </Txt>
    </View>
  );
}
