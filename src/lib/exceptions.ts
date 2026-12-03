import { Share } from 'react-native';
import { supabase } from './supabaseClient';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ExceptionReason =
  | 'annual_leave'
  | 'sick_day'
  | 'day_off'
  | 'management_meeting'
  | 'training'
  | 'travel_constraints'
  | 'vehicle_issue'
  | 'area_closure'
  | 'early_finish'
  | 'weather'
  | 'other';

export interface RouteException {
  id: string;
  user_id: string;
  date: string; // YYYY-MM-DD
  reason: ExceptionReason;
  notes: string;
  stores_planned: number;
  stores_visited: number;
  plan_type: string;
  created_at: string;
  updated_at: string;
}

export interface ExceptionReasonMeta {
  id: ExceptionReason;
  label: string;
  icon: string;
}

export const EXCEPTION_REASONS: ExceptionReasonMeta[] = [
  { id: 'annual_leave',       label: 'Annual leave',       icon: 'airplane' },
  { id: 'sick_day',           label: 'Sick day',           icon: 'medical' },
  { id: 'day_off',            label: 'Day off',            icon: 'moon-outline' },
  { id: 'management_meeting', label: 'Management meeting', icon: 'people' },
  { id: 'training',           label: 'Training',           icon: 'school' },
  { id: 'travel_constraints', label: 'Travel constraints', icon: 'car' },
  { id: 'vehicle_issue',      label: 'Vehicle issue',      icon: 'build' },
  { id: 'area_closure',       label: 'Area closure',       icon: 'close-circle-outline' },
  { id: 'early_finish',       label: 'Early finish',       icon: 'exit-outline' },
  { id: 'weather',            label: 'Severe weather',     icon: 'thunderstorm' },
  { id: 'other',              label: 'Other',              icon: 'ellipsis-horizontal' },
];

export function reasonLabel(r: ExceptionReason): string {
  return EXCEPTION_REASONS.find((x) => x.id === r)?.label ?? r;
}

// ---------------------------------------------------------------------------
// Supabase queries
// ---------------------------------------------------------------------------

/** Load all exceptions for the current user, newest first. */
export async function fetchExceptions(): Promise<RouteException[]> {
  const { data, error } = await supabase
    .from('route_exceptions')
    .select('*')
    .order('date', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as RouteException[];
}

/** Insert or update today's exception (one per day per user). */
export async function upsertException(
  payload: Omit<RouteException, 'id' | 'user_id' | 'created_at' | 'updated_at'>,
): Promise<RouteException> {
  const { data, error } = await supabase
    .from('route_exceptions')
    .upsert(
      { ...payload, updated_at: new Date().toISOString() },
      { onConflict: 'user_id,date', ignoreDuplicates: false },
    )
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as RouteException;
}

/** Remove an exception by id. */
export async function deleteException(id: string): Promise<void> {
  const { error } = await supabase.from('route_exceptions').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

function csvEscape(v: string | number): string {
  const s = String(v);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** Generates a CSV string from the given exceptions list. */
export function buildExceptionsCSV(rows: RouteException[]): string {
  const header = ['Date', 'Reason', 'Stores planned', 'Stores visited', 'Plan type', 'Notes'].map(csvEscape).join(',');
  const lines = rows.map((r) =>
    [
      r.date,
      reasonLabel(r.reason),
      r.stores_planned,
      r.stores_visited,
      r.plan_type,
      r.notes,
    ]
      .map(csvEscape)
      .join(','),
  );
  return [header, ...lines].join('\n');
}

/** Opens the native share sheet with the exceptions as a CSV. */
export async function shareExceptionsCSV(rows: RouteException[]): Promise<void> {
  const csv = buildExceptionsCSV(rows);
  await Share.share({
    title: 'Route exceptions',
    message: csv,
  });
}
