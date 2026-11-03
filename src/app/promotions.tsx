import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Chip } from '@/components/controls';
import { GlassCard } from '@/components/GlassCard';
import { EmptyState } from '@/components/misc';
import { NeonButton } from '@/components/NeonButton';
import { IconButton } from '@/components/PremiumButton';
import { PromotionCountdown } from '@/components/PromotionCountdown';
import { Screen, SectionHeader } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { deletePromotion, getAllPromotions, updateReminderIds, usePromotions } from '@/hooks/usePromotions';
import { useNow } from '@/hooks/useNow';
import { formatDateTime } from '@/lib/format';
import { brandOf, countdown, filterByBrand, promotionBrands, promotionsSummary, reminderTime, splitPromotions, type Promotion } from '@/lib/promotions';
import { syncPromotionReminders } from '@/services/promotion-reminders';
import { NoirScope, useTheme } from '@/theme/ThemeProvider';

/** Two letters for the badge: "EE" -> "EE", "Tesco Clubcard" -> "TC". */
function monogram(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '').slice(0, 2);
  return letters.toUpperCase();
}

function PromotionCard({ promo, now, index }: { promo: Promotion; now: number; index: number }) {
  const { palette } = useTheme();
  const c = countdown(promo.expiresAt, now);
  const brand = brandOf(promo);
  const hasReminder = !!promo.reminderId && reminderTime(promo.expiresAt, now) !== null;
  const confirmDelete = () =>
    Alert.alert('Delete this promotion?', promo.title, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
          deletePromotion(promo.id).catch(() => {});
        },
      },
    ]);
  return (
    <GlassCard
      index={index}
      animateIn={false}
      glow={c.tone === 'urgent' || c.tone === 'soon' ? 'gold' : false}
      onPress={() => router.push({ pathname: '/promotion-edit', params: { id: promo.id } })}
      onLongPress={confirmDelete}
      accessibilityLabel={`${promo.title}. ${c.text}. Tap to edit, hold to delete.`}
      style={c.expired ? { opacity: 0.7 } : undefined}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ width: 48, height: 48, borderRadius: 24, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: c.expired ? palette.border : palette.borderStrong, backgroundColor: 'rgba(205,169,96,0.08)' }}>
          <Txt variant="heading" style={{ color: c.expired ? palette.textFaint : palette.gold, letterSpacing: 1 }}>
            {monogram(brandOf(promo) ?? promo.title)}
          </Txt>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          {brand && !promo.title.toLowerCase().startsWith(brand.toLowerCase()) ? (
            <Txt variant="label" tone="gold" numberOfLines={1}>
              {brand}
            </Txt>
          ) : null}
          <Txt variant="strong" numberOfLines={1}>
            {promo.title}
          </Txt>
          {promo.description ? (
            <Txt variant="caption" tone="dim" numberOfLines={2}>
              {promo.description}
            </Txt>
          ) : null}
        </View>
        {c.expired ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${promo.title}`} hitSlop={10} onPress={confirmDelete} style={{ padding: 6 }}>
            <Ionicons name="trash-outline" size={19} color={palette.textFaint} />
          </Pressable>
        ) : (
          <Ionicons name="chevron-forward" size={18} color={palette.textFaint} style={{ flexShrink: 0 }} />
        )}
      </View>
      <View style={{ height: StyleSheet.hairlineWidth * 2, backgroundColor: palette.border, marginVertical: 14 }} />
      <View style={{ gap: 10 }}>
        <PromotionCountdown expiresAt={promo.expiresAt} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="calendar-outline" size={14} color={palette.textFaint} />
          <Txt variant="caption" tone="faint" numberOfLines={1} style={{ flex: 1 }}>
            {c.expired ? 'Ended' : 'Ends'} {formatDateTime(new Date(promo.expiresAt))}
          </Txt>
          {hasReminder ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 }} accessibilityLabel="Reminder set for 24 hours before">
              <Ionicons name="notifications" size={14} color={palette.gold} />
              <Txt variant="caption" tone="gold">
                24h reminder
              </Txt>
            </View>
          ) : null}
        </View>
      </View>
    </GlassCard>
  );
}

function Summary({ list, now }: { list: Promotion[]; now: number }) {
  const { palette } = useTheme();
  const { live, sub } = promotionsSummary(list, now);
  return (
    <GlassCard glow="gold" animateIn={false}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <View style={{ width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: palette.gold, backgroundColor: 'rgba(205,169,96,0.1)' }}>
          <Txt variant="metric" style={{ color: palette.gold, fontSize: 30, lineHeight: 36 }} glow>
            {live}
          </Txt>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Txt variant="label" tone="gold">
            Live deals
          </Txt>
          <Txt variant="body" tone="dim" numberOfLines={2}>
            {sub}
          </Txt>
        </View>
      </View>
    </GlassCard>
  );
}

function PromotionsBody() {
  const list = usePromotions();
  const now = useNow(60_000);
  // Brand filter: any number of deals can share a brand, so the list can be narrowed to one brand's deals.
  const [brandPick, setBrandPick] = useState<string | null>(null);
  const brands = useMemo(() => promotionBrands(list), [list]);
  const brandFilter = brandPick && brands.some((b) => b.key === brandPick) ? brandPick : null;
  const shown = useMemo(() => filterByBrand(list, brandFilter), [list, brandFilter]);
  const { active, expired } = useMemo(() => splitPromotions(shown, now), [shown, now]);
  const filterBrandName = brands.find((b) => b.key === brandFilter)?.brand;
  const addParams = filterBrandName ? { brand: filterBrandName } : undefined;
  const addDeal = () => router.push({ pathname: '/promotion-edit', params: addParams });

  // Make the phone's reminders match the list: it survives a cleared notification, an edit made elsewhere, or a permission granted since.
  useEffect(() => {
    let alive = true;
    syncPromotionReminders(getAllPromotions()).then((ids) => alive && updateReminderIds(ids));
    return () => {
      alive = false;
    };
  }, []);

  const addButton = <IconButton icon="add" tone="gold" label="Add a promotion" size={44} onPress={addDeal} />;

  return (
    <Screen back kicker="Deals tracker" title="Promotions" right={addButton}>
      <View style={{ gap: 12 }}>
        <Summary list={list} now={now} />
        {list.length === 0 ? (
          <EmptyState
            icon="pricetags-outline"
            title="No promotions yet"
            body="Note down an EE, O2 or Tesco deal with the day it ends. We count down for you and remind you 24 hours before it expires."
            action={<NeonButton label="Add a promotion" icon="add" variant="gold" onPress={addDeal} />}
          />
        ) : null}
        {brands.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityLabel="Filter by brand">
            <Chip label={`All · ${list.length}`} tone="gold" active={!brandFilter} onPress={() => setBrandPick(null)} />
            {brands.map((b) => (
              <Chip key={b.key} label={`${b.brand} · ${b.count}`} tone="gold" active={brandFilter === b.key} onPress={() => setBrandPick(brandFilter === b.key ? null : b.key)} />
            ))}
          </View>
        ) : null}
      </View>

      {active.length > 0 ? (
        <>
          <SectionHeader title="Live" />
          <View style={{ gap: 12 }}>
            {active.map((p, i) => (
              <PromotionCard key={p.id} promo={p} now={now} index={i} />
            ))}
          </View>
        </>
      ) : null}

      {expired.length > 0 ? (
        <>
          <SectionHeader
            title="Finished"
            action={
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() =>
                  Alert.alert('Clear finished promotions?', `${expired.length} will be removed.`, [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Clear', style: 'destructive', onPress: () => expired.forEach((p) => deletePromotion(p.id).catch(() => {})) },
                  ])
                }
              >
                <Txt variant="label" tone="gold">
                  Clear
                </Txt>
              </Pressable>
            }
          />
          <View style={{ gap: 12 }}>
            {expired.map((p, i) => (
              <PromotionCard key={p.id} promo={p} now={now} index={i} />
            ))}
          </View>
        </>
      ) : null}

      {list.length > 0 ? (
        <NeonButton label={filterBrandName ? `Add another ${filterBrandName} deal` : 'Add a promotion'} icon="add" variant="gold" size="lg" full style={{ marginTop: 22 }} onPress={addDeal} />
      ) : null}
    </Screen>
  );
}

/** Promotions: always black and gold, whatever ambiance the rest of the app is in. */
export default function Promotions() {
  return (
    <NoirScope>
      <PromotionsBody />
    </NoirScope>
  );
}
