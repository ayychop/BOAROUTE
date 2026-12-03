import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { GlassCard } from '@/components/GlassCard';
import { NeonButton } from '@/components/NeonButton';
import { Txt } from '@/components/Txt';
import { useNow } from '@/hooks/useNow';
import { localDateString } from '@/lib/budget';
import {
  checkoutPhase,
  getCheckoutMessage,
  isCheckoutDone,
  renderCheckoutMessage,
  saveCheckoutMessage,
  setCheckoutDone,
  whatsappLink,
} from '@/lib/checkout';
import { copyText, openExternal } from '@/lib/external';
import { useSoundMuted } from '@/lib/sound-mute';
import { isWorkingDate } from '@/lib/workdays';
import { useWorkStatus } from '@/lib/work-status';
import { useAuth } from '@/providers/AuthProvider';
import { syncCheckoutReminders } from '@/services/checkout-reminders';
import { useTheme } from '@/theme/ThemeProvider';
import { fonts, radius } from '@/theme/typography';

/**
 * OM end of day check-out. The message is saved on the device; from 3pm the app
 * asks if the day is done, and ticking it copies the message ready to paste
 * into WhatsApp. It is due by 4pm.
 */
export function CheckoutCard() {
  const { palette } = useTheme();
  const { profile } = useAuth();
  const nowMs = useNow();
  const now = new Date(nowMs);
  const today = localDateString(now);

  const [message, setMessage] = useState(getCheckoutMessage);
  const [draft, setDraft] = useState(message);
  const [editing, setEditing] = useState(() => getCheckoutMessage() === '');
  const [done, setDone] = useState(() => isCheckoutDone(today));
  const [copied, setCopied] = useState(false);
  const muted = useSoundMuted();
  const status = useWorkStatus();

  const shift = profile?.shift_dates ?? null;
  const weekdays = profile?.working_days;

  // Keep the 3pm and 3:30pm reminders in step with whether today is ticked.
  useEffect(() => {
    syncCheckoutReminders({ doneToday: done, isWorkingDay: (d) => isWorkingDate(d, shift, weekdays) }).catch(() => {});
    // Rebuilt when the mute switch flips so the queued reminders pick up the new sound setting.
  }, [done, today, shift, weekdays, muted, status]);

  const phase = checkoutPhase(now, done);

  const save = useCallback(() => {
    saveCheckoutMessage(draft);
    setMessage(draft.trim());
    setEditing(false);
  }, [draft]);

  const tick = async () => {
    const text = renderCheckoutMessage(message, new Date());
    const ok = text ? await copyText(text) : false;
    setCheckoutDone(today, true);
    setDone(true);
    setCopied(ok);
  };

  const untick = () => {
    setCheckoutDone(today, false);
    setDone(false);
    setCopied(false);
  };

  const copyAgain = async () => setCopied(await copyText(renderCheckoutMessage(message, new Date())));
  const openWhatsApp = () => openExternal(whatsappLink(renderCheckoutMessage(message, new Date())), 'Could not open WhatsApp', 'Paste your copied message into WhatsApp instead.');

  // Nothing to send on a day off or a day that is not a working day.
  if (status === 'dayoff' || !isWorkingDate(now, shift, weekdays)) return null;

  const urgent = phase === 'ask' || phase === 'overdue';
  const title = phase === 'done' ? 'Check-out done' : phase === 'overdue' ? 'Check-out overdue' : phase === 'ask' ? 'Have you done your check-out?' : 'End of day check-out';
  const sub =
    phase === 'done'
      ? copied
        ? 'Message copied. Paste it into WhatsApp.'
        : 'Ticked off for today.'
      : phase === 'overdue'
        ? 'It was due by 4pm. Send it as soon as you can.'
        : phase === 'ask'
          ? 'Due by 4pm. Tick it and your message is copied, ready for WhatsApp.'
          : 'Send your WhatsApp check-out by 4pm. You will be asked at 3pm and 3:30pm.';

  return (
    <GlassCard glow={urgent ? 'gold' : false} animateIn={false}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: done, disabled: !message }}
          accessibilityLabel="Tick when your end of day check-out is done"
          disabled={!message || editing}
          onPress={done ? untick : tick}
          hitSlop={8}
          style={{
            width: 34,
            height: 34,
            borderRadius: 17,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 2,
            borderColor: done ? palette.gold : palette.border,
            backgroundColor: done ? palette.goldGlow : 'transparent',
            opacity: !message || editing ? 0.4 : 1,
          }}
        >
          {done ? <Ionicons name="checkmark" size={20} color={palette.gold} /> : null}
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="strong">{title}</Txt>
          <Txt variant="caption" tone={phase === 'overdue' ? 'danger' : 'dim'}>
            {sub}
          </Txt>
        </View>
        {!editing && (
          <Pressable accessibilityRole="button" accessibilityLabel="Edit check-out message" onPress={() => { setDraft(message); setEditing(true); }} hitSlop={8}>
            <Ionicons name="create-outline" size={20} color={palette.textDim} />
          </Pressable>
        )}
      </View>

      {editing ? (
        <View style={{ marginTop: 12 }}>
          <Txt variant="label" tone="dim" style={{ marginBottom: 6 }}>
            Your check-out message
          </Txt>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Type the message you send to WhatsApp each day. Use {date} for today's date."
            placeholderTextColor={palette.textFaint}
            multiline
            maxLength={1000}
            style={{
              backgroundColor: palette.inputBg,
              borderRadius: radius.md,
              borderWidth: 1.5,
              borderColor: palette.border,
              color: palette.text,
              fontFamily: fonts.bodySemi,
              fontSize: 15,
              paddingHorizontal: 14,
              paddingVertical: 11,
              minHeight: 110,
              textAlignVertical: 'top',
            }}
          />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            {message ? <NeonButton label="Cancel" variant="ghost" size="sm" onPress={() => setEditing(false)} style={{ flex: 1 }} /> : null}
            <NeonButton label="Save message" variant="gold" size="sm" onPress={save} disabled={!draft.trim()} style={{ flex: 2 }} />
          </View>
        </View>
      ) : (
        <>
          <View style={{ marginTop: 12, padding: 12, borderRadius: radius.md, backgroundColor: palette.inputBg, borderWidth: 1, borderColor: palette.border }}>
            <Txt variant="caption" tone="dim" numberOfLines={4}>
              {renderCheckoutMessage(message, now)}
            </Txt>
          </View>
          {phase === 'done' ? (
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
              <NeonButton label={copied ? 'Copied' : 'Copy again'} icon="copy-outline" variant="ghost" size="sm" onPress={copyAgain} style={{ flex: 1 }} />
              <NeonButton label="Open WhatsApp" icon="logo-whatsapp" variant="gold" size="sm" onPress={openWhatsApp} style={{ flex: 1 }} />
            </View>
          ) : urgent ? (
            <NeonButton label="Done: copy my message" icon="checkmark-circle-outline" variant="gold" size="md" full onPress={tick} style={{ marginTop: 10 }} />
          ) : null}
        </>
      )}
    </GlassCard>
  );
}
