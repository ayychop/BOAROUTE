import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Alert, TextInput, View } from 'react-native';
import { Chip } from '@/components/controls';
import { GlassCard } from '@/components/GlassCard';
import { EmptyState, LoadingBlock } from '@/components/misc';
import { NeonButton, IconButton } from '@/components/NeonButton';
import { Screen, SectionHeader } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { localDateString } from '@/lib/budget';
import {
  EXCEPTION_REASONS,
  deleteException,
  fetchExceptions,
  reasonLabel,
  shareExceptionsCSV,
  upsertException,
  type ExceptionReason,
  type RouteException,
} from '@/lib/exceptions';
import { fonts, radius } from '@/theme/typography';
import { useTheme } from '@/theme/ThemeProvider';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDate(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function monthKey(iso: string): string {
  return iso.slice(0, 7); // YYYY-MM
}

function monthLabel(key: string): string {
  const [y, m] = key.split('-');
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

// ---------------------------------------------------------------------------
// Log / edit form
// ---------------------------------------------------------------------------

interface FormProps {
  initial?: RouteException | null;
  defaultDate?: string;
  onSave: (ex: RouteException) => void;
  onCancel: () => void;
}

function ExceptionForm({ initial, defaultDate, onSave, onCancel }: FormProps) {
  const { palette } = useTheme();
  const today = localDateString(new Date());
  const [date, setDate] = useState(initial?.date ?? defaultDate ?? today);
  const [reason, setReason] = useState<ExceptionReason>(initial?.reason ?? 'annual_leave');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [planned, setPlanned] = useState(initial?.stores_planned ?? 0);
  const [visited, setVisited] = useState(initial?.stores_visited ?? 0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (reason === 'other' && !notes.trim()) {
      setError('Please add a note when reason is "Other".');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await upsertException({
        date,
        reason,
        notes: notes.trim(),
        stores_planned: planned,
        stores_visited: visited,
        plan_type: initial?.plan_type ?? 'targeted',
      });
      onSave(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <GlassCard>
      <Txt variant="title" style={{ marginBottom: 14 }}>
        {initial ? 'Edit exception' : 'Log an exception'}
      </Txt>

      {/* Date */}
      <Txt variant="label" tone="dim" style={{ marginBottom: 6 }}>
        Date (YYYY-MM-DD)
      </Txt>
      <TextInput
        value={date}
        onChangeText={setDate}
        placeholder={today}
        placeholderTextColor={palette.textFaint}
        maxLength={10}
        keyboardType="numbers-and-punctuation"
        style={{
          backgroundColor: palette.inputBg,
          borderRadius: radius.md,
          borderWidth: 1.5,
          borderColor: palette.border,
          color: palette.text,
          fontFamily: fonts.bodySemi,
          fontSize: 16,
          paddingHorizontal: 14,
          paddingVertical: 11,
          marginBottom: 14,
        }}
      />

      {/* Reason */}
      <Txt variant="label" tone="dim" style={{ marginBottom: 8 }}>
        Reason
      </Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
        {EXCEPTION_REASONS.map((r) => (
          <Chip
            key={r.id}
            label={r.label}
            icon={r.icon as never}
            active={reason === r.id}
            onPress={() => setReason(r.id)}
          />
        ))}
      </View>

      {/* Notes */}
      <Txt variant="label" tone="dim" style={{ marginBottom: 6 }}>
        Notes{reason === 'other' ? ' (required)' : ' (optional)'}
      </Txt>
      <TextInput
        value={notes}
        onChangeText={setNotes}
        placeholder="Anything useful for your records..."
        placeholderTextColor={palette.textFaint}
        multiline
        maxLength={500}
        style={{
          backgroundColor: palette.inputBg,
          borderRadius: radius.md,
          borderWidth: 1.5,
          borderColor: palette.border,
          color: palette.text,
          fontFamily: fonts.body ?? fonts.bodySemi,
          fontSize: 15,
          paddingHorizontal: 14,
          paddingVertical: 11,
          minHeight: 80,
          textAlignVertical: 'top',
          marginBottom: 14,
        }}
      />

      {/* Stores planned / visited */}
      <View style={{ flexDirection: 'row', gap: 16, marginBottom: 16 }}>
        <View style={{ flex: 1 }}>
          <Txt variant="label" tone="dim" style={{ marginBottom: 6 }}>
            Stores planned
          </Txt>
          <TextInput
            value={planned > 0 ? String(planned) : ''}
            onChangeText={(v) => setPlanned(Math.max(0, parseInt(v, 10) || 0))}
            placeholder="0"
            placeholderTextColor={palette.textFaint}
            keyboardType="number-pad"
            style={{
              backgroundColor: palette.inputBg,
              borderRadius: radius.md,
              borderWidth: 1.5,
              borderColor: palette.border,
              color: palette.text,
              fontFamily: fonts.bodySemi,
              fontSize: 16,
              paddingHorizontal: 14,
              paddingVertical: 11,
            }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Txt variant="label" tone="dim" style={{ marginBottom: 6 }}>
            Stores visited
          </Txt>
          <TextInput
            value={visited > 0 ? String(visited) : ''}
            onChangeText={(v) => setVisited(Math.max(0, parseInt(v, 10) || 0))}
            placeholder="0"
            placeholderTextColor={palette.textFaint}
            keyboardType="number-pad"
            style={{
              backgroundColor: palette.inputBg,
              borderRadius: radius.md,
              borderWidth: 1.5,
              borderColor: palette.border,
              color: palette.text,
              fontFamily: fonts.bodySemi,
              fontSize: 16,
              paddingHorizontal: 14,
              paddingVertical: 11,
            }}
          />
        </View>
      </View>

      {error ? (
        <Txt variant="caption" tone="danger" style={{ marginBottom: 10 }}>
          {error}
        </Txt>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <NeonButton label="Cancel" variant="ghost" size="sm" onPress={onCancel} style={{ flex: 1 }} />
        <NeonButton
          label={saving ? 'Saving...' : 'Save exception'}
          variant="gold"
          size="sm"
          onPress={save}
          disabled={saving}
          style={{ flex: 2 }}
        />
      </View>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Row
// ---------------------------------------------------------------------------

function ExceptionRow({
  ex,
  onEdit,
  onDelete,
}: {
  ex: RouteException;
  onEdit: (ex: RouteException) => void;
  onDelete: (id: string) => void;
}) {
  const { palette } = useTheme();
  const meta = EXCEPTION_REASONS.find((r) => r.id === ex.reason);

  return (
    <GlassCard animateIn={false}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: palette.goldGlow,
            borderWidth: 1,
            borderColor: palette.borderStrong,
          }}
        >
          <Ionicons name={(meta?.icon ?? 'alert-circle-outline') as never} size={18} color={palette.gold} />
        </View>

        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Txt variant="strong">{formatDate(ex.date)}</Txt>
            <View style={{ flexDirection: 'row', gap: 4 }}>
              <IconButton icon="pencil-outline" label="Edit exception" tone="default" onPress={() => onEdit(ex)} />
              <IconButton
                icon="trash-outline"
                label="Delete exception"
                tone="default"
                onPress={() =>
                  Alert.alert('Delete exception', 'Remove this exemption from your record?', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => onDelete(ex.id) },
                  ])
                }
              />
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View
              style={{
                paddingHorizontal: 8,
                paddingVertical: 2,
                borderRadius: radius.pill,
                backgroundColor: palette.goldGlow,
                borderWidth: 1,
                borderColor: palette.borderStrong,
              }}
            >
              <Txt variant="label" tone="gold" style={{ fontSize: 11 }}>
                {reasonLabel(ex.reason)}
              </Txt>
            </View>
            {(ex.stores_planned > 0 || ex.stores_visited > 0) && (
              <Txt variant="caption" tone="dim">
                {ex.stores_visited}/{ex.stores_planned} stores
              </Txt>
            )}
          </View>

          {ex.notes ? (
            <Txt variant="caption" tone="faint" numberOfLines={3}>
              {ex.notes}
            </Txt>
          ) : null}
        </View>
      </View>
    </GlassCard>
  );
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export default function ExceptionsScreen() {
  const { palette } = useTheme();
  const [exceptions, setExceptions] = useState<RouteException[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<RouteException | null>(null);

  // State starts as loading, so the effect only sets state once the fetch resolves.
  useEffect(() => {
    let alive = true;
    fetchExceptions()
      .then((rows) => {
        if (alive) setExceptions(rows);
      })
      .catch((e: Error) => {
        if (alive) setFetchError(e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const handleSave = (ex: RouteException) => {
    setExceptions((prev) => {
      const without = prev.filter((e) => e.id !== ex.id);
      return [ex, ...without].sort((a, b) => b.date.localeCompare(a.date));
    });
    setShowForm(false);
    setEditing(null);
  };

  const handleEdit = (ex: RouteException) => {
    setEditing(ex);
    setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteException(id);
      setExceptions((prev) => prev.filter((e) => e.id !== id));
    } catch (e) {
      Alert.alert('Could not delete', (e as Error).message);
    }
  };

  const handleExport = async () => {
    if (exceptions.length === 0) return;
    setExporting(true);
    try {
      await shareExceptionsCSV(exceptions);
    } catch (e) {
      Alert.alert('Export failed', (e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  // Group by month
  const grouped = useMemo(() => {
    const map = new Map<string, RouteException[]>();
    for (const ex of exceptions) {
      const key = monthKey(ex.date);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(ex);
    }
    return Array.from(map.entries());
  }, [exceptions]);

  const exportButton = exceptions.length > 0 ? (
    <NeonButton
      label={exporting ? 'Exporting...' : 'Export'}
      icon="share-outline"
      size="sm"
      variant="ghost"
      onPress={handleExport}
      disabled={exporting}
    />
  ) : undefined;

  return (
    <Screen
      inTabs
      title="Exceptions"
      kicker={exceptions.length > 0 ? `${exceptions.length} exemption${exceptions.length === 1 ? '' : 's'} on record` : 'Your audit trail'}
      right={exportButton}
    >
      <View style={{ gap: 12 }}>
        {/* Log button, hidden when the form is open */}
        {!showForm && (
          <NeonButton
            label="Log an exception"
            icon="add-circle-outline"
            variant="gold"
            size="lg"
            full
            onPress={() => { setEditing(null); setShowForm(true); }}
          />
        )}

        {/* Inline form */}
        {showForm && (
          <ExceptionForm
            initial={editing}
            onSave={handleSave}
            onCancel={() => { setShowForm(false); setEditing(null); }}
          />
        )}

        {/* What this tab is for */}
        {!showForm && exceptions.length === 0 && (
          <GlassCard animateIn={false}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
              <Ionicons name="shield-checkmark-outline" size={20} color={palette.gold} />
              <Txt variant="caption" tone="dim" style={{ flex: 1 }}>
                Log the reason any time you cannot hit your daily target. Annual leave, sick days, meetings, travel issues - everything is recorded here and exportable as a CSV so you always have proof if you are ever questioned.
              </Txt>
            </View>
          </GlassCard>
        )}

        {/* Loading / error */}
        {loading && <LoadingBlock label="Loading your exceptions" />}
        {fetchError && (
          <Txt variant="caption" tone="danger">
            {fetchError}
          </Txt>
        )}

        {/* Exception list grouped by month */}
        {!loading && grouped.map(([key, rows]) => (
          <View key={key}>
            <SectionHeader title={monthLabel(key)} />
            <View style={{ gap: 10 }}>
              {rows.map((ex) => (
                <ExceptionRow key={ex.id} ex={ex} onEdit={handleEdit} onDelete={handleDelete} />
              ))}
            </View>
          </View>
        ))}

        {!loading && !fetchError && exceptions.length === 0 && !showForm && (
          <EmptyState
            icon="shield-outline"
            title="No exceptions yet"
            body="Tap the button above to log your first exemption. It will be saved to your account and you can export the full list at any time."
          />
        )}
      </View>
    </Screen>
  );
}
