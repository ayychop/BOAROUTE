import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, View } from 'react-native';
import { Chip, Field } from '@/components/controls';
import { GlassCard } from '@/components/GlassCard';
import { NeonButton } from '@/components/NeonButton';
import { PromotionCountdown } from '@/components/PromotionCountdown';
import { Screen } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { useNow } from '@/hooks/useNow';
import { deletePromotion, getPromotion, savePromotion } from '@/hooks/usePromotions';
import { formatDateTime } from '@/lib/format';
import { BRAND_MAX, DESCRIPTION_MAX, PROMOTION_BRANDS, TITLE_MAX, brandOf, reminderTime, validatePromotion } from '@/lib/promotions';
import { NoirScope, useTheme } from '@/theme/ThemeProvider';

/** A week from now at 18:00: a sensible end for most offers, and a reminder that lands in the evening. */
function defaultExpiry(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  d.setHours(18, 0, 0, 0);
  return d;
}

function EditForm({ id, brand: startBrand }: { id?: string; brand?: string }) {
  const { palette } = useTheme();
  const existing = getPromotion(id);
  const [title, setTitle] = useState(existing?.title ?? '');
  // The brand is only a label for grouping: the same one can be used on as many deals as you like.
  const [brand, setBrand] = useState(existing ? (brandOf(existing) ?? '') : (startBrand ?? ''));
  const [description, setDescription] = useState(existing?.description ?? '');
  const [expires, setExpires] = useState<Date>(() => (existing ? new Date(existing.expiresAt) : defaultExpiry()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [iosPicker, setIosPicker] = useState(false);

  const pickAndroid = () => {
    DateTimePickerAndroid.open({
      value: expires,
      mode: 'date',
      minimumDate: new Date(),
      onChange: (e: DateTimePickerEvent, d?: Date) => {
        if (e.type !== 'set' || !d) return;
        const picked = new Date(d);
        picked.setHours(expires.getHours(), expires.getMinutes(), 0, 0);
        DateTimePickerAndroid.open({
          value: picked,
          mode: 'time',
          is24Hour: true,
          onChange: (e2: DateTimePickerEvent, t?: Date) => {
            if (e2.type !== 'set' || !t) {
              setExpires(picked);
              return;
            }
            const final = new Date(picked);
            final.setHours(t.getHours(), t.getMinutes(), 0, 0);
            setExpires(final);
          },
        });
      },
    });
  };

  const nowMs = useNow(30_000);
  const remindAt = reminderTime(expires.getTime(), nowMs);

  const save = async () => {
    const input = { title, brand, description, expiresAt: expires.getTime() };
    const problem = validatePromotion(input);
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      const { reminderSet } = await savePromotion(input, id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.back();
      if (!reminderSet && remindAt !== null) {
        Alert.alert('Saved without a reminder', 'Notifications are switched off for BOAROUTE, so there will be no reminder. Turn them on in your phone settings and open Promotions again to add it.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the promotion.');
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    Alert.alert('Delete this promotion?', existing?.title, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (id) await deletePromotion(id).catch(() => {});
          router.back();
        },
      },
    ]);

  return (
    <Screen back kicker="Deals tracker" title={existing ? 'Edit promotion' : 'Add a promotion'}>
      <GlassCard glow="gold" animateIn={false}>
        {!existing ? (
          <View style={{ marginBottom: 16 }}>
            <Txt variant="label" tone="dim" style={{ marginBottom: 8 }}>
              Quick start
            </Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {PROMOTION_BRANDS.map((b) => (
                <Chip
                  key={b}
                  label={b}
                  tone="gold"
                  active={brand.trim().toLowerCase() === b.toLowerCase()}
                  onPress={() => {
                    setBrand(b);
                    // Start the title with the brand, but never overwrite one already being typed.
                    setTitle((t) => (t.trim() === '' || PROMOTION_BRANDS.some((x) => x === t.trim()) ? `${b} ` : t));
                  }}
                />
              ))}
            </View>
            <Txt variant="caption" tone="faint" style={{ marginTop: 8 }}>
              Add as many deals for one brand as you like.
            </Txt>
          </View>
        ) : null}

        <Field label="Brand" hint="Optional. Groups your deals, and any number can share one" icon="storefront-outline" value={brand} onChangeText={setBrand} placeholder="e.g. EE, Tesco, Currys" maxLength={BRAND_MAX} autoCapitalize="words" returnKeyType="next" />
        <Field label="Title" icon="pricetag-outline" value={title} onChangeText={setTitle} placeholder="e.g. EE upgrade offer" maxLength={TITLE_MAX} autoCapitalize="sentences" returnKeyType="next" />
        <Field label="Description" value={description} onChangeText={setDescription} multiline placeholder="What the deal is, any code or store it applies to" maxLength={DESCRIPTION_MAX} autoCapitalize="sentences" />

        <Txt variant="label" tone="dim" style={{ marginBottom: 6 }}>
          Ends
        </Txt>
        <NeonButton variant="outline" icon="time-outline" label={formatDateTime(expires)} onPress={() => (Platform.OS === 'android' ? pickAndroid() : setIosPicker((v) => !v))} full />
        {Platform.OS === 'ios' && iosPicker && (
          <DateTimePicker value={expires} mode="datetime" display="inline" minimumDate={new Date()} onChange={(_, d) => d && setExpires(d)} themeVariant="dark" accentColor={palette.gold} />
        )}

        <View style={{ marginTop: 16, gap: 10 }}>
          <PromotionCountdown expiresAt={expires.getTime()} />
          <Txt variant="caption" tone="faint">
            {remindAt !== null ? `Reminder: ${formatDateTime(new Date(remindAt))}, 24 hours before it ends.` : 'Less than 24 hours left, so there is no time for a 24-hour reminder.'}
          </Txt>
        </View>

        {error ? (
          <Txt variant="caption" tone="danger" style={{ marginTop: 12 }}>
            {error}
          </Txt>
        ) : null}
        <NeonButton label={existing ? 'Save changes' : 'Save promotion'} icon="checkmark" variant="gold" size="lg" onPress={save} loading={busy} full style={{ marginTop: 16 }} />
        {existing ? <NeonButton label="Delete promotion" icon="trash-outline" variant="danger" onPress={remove} full style={{ marginTop: 10 }} /> : null}
      </GlassCard>
    </Screen>
  );
}

/** Add or edit a promotion (`?id=` edits; `?brand=` starts a new one for that brand). Always black and gold. */
export default function PromotionEdit() {
  const { id, brand } = useLocalSearchParams<{ id?: string; brand?: string }>();
  return (
    <NoirScope>
      <EditForm id={id} brand={brand} />
    </NoirScope>
  );
}
