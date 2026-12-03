import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { GradeBadge } from '@/components/badges';
import { ProgressBar } from '@/components/controls';
import { GlassCard } from '@/components/GlassCard';
import { SectionHeader } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { buildMonthStatusList, monthSummary, type MonthStatus } from '@/lib/month-plan';
import type { RoutableStore, VisitTally } from '@/lib/route-engine';
import type { GradeTargets } from '@/lib/types';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/typography';

const LABEL: Record<MonthStatus, string> = {
  done: 'Done',
  'on-track': 'On track',
  behind: 'Behind',
  'at-risk': 'At risk',
};

/** Every store in the patch against its monthly target, most urgent first. */
export function MonthView({ stores, tallies, targets }: { stores: readonly RoutableStore[]; tallies: Record<string, VisitTally | undefined>; targets: GradeTargets }) {
  const { palette } = useTheme();
  const list = useMemo(() => buildMonthStatusList(stores, tallies, targets, new Date()), [stores, tallies, targets]);
  const summary = useMemo(() => monthSummary(list), [list]);
  const tone: Record<MonthStatus, string> = { done: palette.success, 'on-track': palette.primary, behind: palette.warning, 'at-risk': palette.danger };

  const chips: { status: MonthStatus; count: number }[] = [
    { status: 'at-risk', count: summary.atRisk },
    { status: 'behind', count: summary.behind },
    { status: 'on-track', count: summary.onTrack },
    { status: 'done', count: summary.done },
  ];

  if (list.length === 0) {
    return (
      <GlassCard animateIn={false}>
        <Txt variant="caption" tone="dim">
          No stores on your patch yet. Choose your stores and the month view tracks every one against its target.
        </Txt>
      </GlassCard>
    );
  }

  return (
    <View style={{ gap: 12 }}>
      <GlassCard glow="gold" animateIn={false}>
        <Txt variant="label" tone="dim">
          Stores complete this month
        </Txt>
        <Txt variant="metric" tone="gold" glow>
          {summary.done} of {summary.total}
        </Txt>
        <View style={{ marginTop: 8, marginBottom: 12 }}>
          <ProgressBar value={summary.completionRatio} color={palette.gold} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {chips.map((c) => (
            <View
              key={c.status}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, borderWidth: 1, borderColor: tone[c.status] }}
            >
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tone[c.status] }} />
              <Txt variant="caption" tone="dim">
                {c.count} {LABEL[c.status].toLowerCase()}
              </Txt>
            </View>
          ))}
        </View>
      </GlassCard>

      <SectionHeader title="Most urgent first" />
      <View style={{ gap: 10 }}>
        {list.map((row) => (
          <GlassCard
            key={row.store.id}
            animateIn={false}
            onPress={() => router.push({ pathname: '/store/[id]', params: { id: row.store.id } })}
            accessibilityLabel={`${row.store.name}, ${row.done} of ${row.target} visits, ${LABEL[row.status]}`}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <GradeBadge grade={row.store.grade} size={32} />
              <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                <Txt variant="strong" numberOfLines={1}>
                  {row.store.name}
                </Txt>
                <ProgressBar value={row.target > 0 ? row.done / row.target : 1} color={tone[row.status]} />
                <Txt variant="caption" tone="dim">
                  {row.done} of {row.target} visits{row.remaining > 0 ? `, ${row.remaining} to go` : ''}
                </Txt>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Txt variant="label" style={{ color: tone[row.status] }}>
                  {LABEL[row.status]}
                </Txt>
                <Ionicons name="chevron-forward" size={16} color={palette.textFaint} />
              </View>
            </View>
          </GlassCard>
        ))}
      </View>
    </View>
  );
}
