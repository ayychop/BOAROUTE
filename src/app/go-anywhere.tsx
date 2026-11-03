import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Chip, Field } from '@/components/controls';
import { GlassCard } from '@/components/GlassCard';
import { NeonButton } from '@/components/NeonButton';
import { PlaceRow } from '@/components/PlaceRow';
import { Screen } from '@/components/Screen';
import { StartPointPicker } from '@/components/StartPointPicker';
import { Txt } from '@/components/Txt';
import { useHomePoint } from '@/hooks/useHomePoint';
import { useNearPoint } from '@/hooks/useNearPoint';
import { removeRecentDestination, saveRecentDestination, useRecentDestinations } from '@/hooks/useRecentDestinations';
import { setStartPoint, useStartPoint } from '@/hooks/useStartPoint';
import { geocode, isUkPostcode, normalisePostcode } from '@/lib/geo';
import { encodeNavRequest, type NavDestination } from '@/lib/nav-request';
import { cleanPlaceQuery, isSearchableQuery, type PlaceSuggestion } from '../../supabase/functions/_shared/places';
import { hasCoords, toLatLng } from '@/lib/route-engine';
import { startPointLabel, type StartPoint } from '@/lib/start-point';
import { useAuth } from '@/providers/AuthProvider';
import { useData } from '@/providers/DataProvider';
import { searchPlaces, type PlaceSearchResult } from '@/services/places';

type StartTab = StartPoint['kind'];

/** Wait this long after the last keystroke before searching, so one search is sent per word, not per letter. */
const SEARCH_DEBOUNCE_MS = 650;

export default function GoAnywhere() {
  const { profile } = useAuth();
  const { myStores } = useData();
  const { point: home } = useHomePoint(profile?.starting_location);
  const near = useNearPoint(home);
  const recents = useRecentDestinations();
  const start = useStartPoint();
  const [tab, setTab] = useState<StartTab>(start.kind);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState<(PlaceSearchResult & { query: string }) | null>(null);
  const [startQuery, setStartQuery] = useState(start.kind === 'custom' ? start.label : '');
  const [startBusy, setStartBusy] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const startStore = useMemo(() => (start.kind === 'store' ? myStores.find((s) => s.id === start.storeId && hasCoords(s)) ?? null : null), [start, myStores]);
  const label = startPointLabel(start, { homeLabel: profile?.starting_location, storeName: startStore?.name });

  const choose = (p: StartPoint) => {
    Haptics.selectionAsync().catch(() => {});
    setStartPoint(p);
  };

  const saveCustomStart = async () => {
    const q = startQuery.trim();
    setStartError(null);
    if (q.length < 3) return setStartError('Enter a postcode or address.');
    setStartBusy(true);
    try {
      const p = await geocode(q);
      if (!p) return setStartError('We could not find that place. Try a full UK postcode.');
      choose({ kind: 'custom', label: isUkPostcode(q) ? normalisePostcode(q) : q, lat: p.lat, lng: p.lng });
    } catch {
      setStartError('Could not look that up. Check your connection and try again.');
    } finally {
      setStartBusy(false);
    }
  };

  /** Where this trip starts. "here" lets the navigator use the live fix. */
  const from = (): 'here' | NavDestination => {
    if (start.kind === 'custom') return { lat: start.lat, lng: start.lng, label: start.label };
    if (start.kind === 'store' && startStore) return { ...toLatLng(startStore), label: startStore.name };
    if (start.kind === 'home' && home && profile?.starting_location) return { ...home, label: profile.starting_location };
    return 'here';
  };

  // Suggestions follow the typing, after a pause. A newer keystroke cancels the older search.
  useEffect(() => {
    const q = cleanPlaceQuery(query);
    if (!isSearchableQuery(q)) return;
    let stale = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      const result = await searchPlaces(q, near);
      if (stale) return;
      setFound({ ...result, query: q });
      setSearching(false);
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, near]);

  const typed = cleanPlaceQuery(query);
  const searchable = isSearchableQuery(typed);
  const suggestions = searchable && found ? found.places : [];

  /** Remembers the place, then opens the navigator on it. */
  const driveTo = (place: { label: string; subtitle?: string; lat: number; lng: number }) => {
    saveRecentDestination({ label: place.label, subtitle: place.subtitle, lat: place.lat, lng: place.lng });
    router.replace({
      pathname: '/navigate',
      params: { req: encodeNavRequest({ from: from(), to: [{ lat: place.lat, lng: place.lng, label: place.label }], prefer: 'recommended', title: place.label }) },
    });
  };

  const pickSuggestion = (s: PlaceSuggestion) => driveTo({ label: s.name, subtitle: s.address || undefined, lat: s.lat, lng: s.lng });

  /** "Plan route": the best match for what was typed, searching now if the pause has not elapsed yet. */
  const go = async () => {
    setError(null);
    if (!searchable) return setError('Type a place, landmark, postcode or address.');
    setBusy(true);
    try {
      const result = found?.query === typed ? found : await searchPlaces(typed, near);
      const best = result.places[0];
      if (best) return pickSuggestion(best);
      // Last resort: the older single-result lookup (handles odd postcode formats).
      const point = await geocode(typed);
      if (point) return driveTo({ label: isUkPostcode(typed) ? normalisePostcode(typed) : typed, lat: point.lat, lng: point.lng });
      setError(result.note ? `We could not find that place. ${result.note}` : 'We could not find that place. Try adding the town, like "Kilburn Station London".');
    } catch {
      setError('Could not look that up. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back kicker="Premium routing" title="Go Anywhere">
      <View style={{ gap: 12 }}>
        <GlassCard glow="gold">
          <Txt variant="body" tone="dim" style={{ marginBottom: 16 }}>
            Up to four live-traffic routes. Main roads first; country lanes only when there is no other way through.
          </Txt>
          <Field
            label="Where to?"
            hint="A landmark, station, shop, postcode or address"
            icon="search"
            value={query}
            onChangeText={(t) => {
              setQuery(t);
              setError(null);
            }}
            placeholder="e.g. Wembley Stadium, Kilburn Station, RG1 1AA"
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={go}
            autoFocus
            error={error ?? undefined}
          />
          <View style={{ marginTop: 4 }}>
            <NeonButton label="Plan route" icon="navigate" variant="gold" size="lg" onPress={go} loading={busy} full />
          </View>
        </GlassCard>

        {searchable ? (
          <GlassCard index={1} animateIn={false}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <Txt variant="label" tone="dim" style={{ flex: 1 }}>
                {searching ? 'Searching' : suggestions.length ? 'Matches' : 'No matches yet'}
              </Txt>
              {searching ? <ActivityIndicator size="small" color="#CDA960" /> : null}
            </View>
            {suggestions.map((s) => (
              <PlaceRow key={s.id} icon={s.source === 'postcode' ? 'mail-outline' : 'location'} title={s.name} subtitle={s.address} tag={s.kind} onPress={() => pickSuggestion(s)} />
            ))}
            {!searching && found?.query === typed && suggestions.length === 0 ? (
              <Txt variant="caption" tone="faint" style={{ marginTop: 6 }}>
                {found.note ? `${found.note} ` : ''}Try adding the town, like &quot;Kilburn Station London&quot;.
              </Txt>
            ) : null}
          </GlassCard>
        ) : recents.length > 0 ? (
          <GlassCard index={1} animateIn={false}>
            <Txt variant="label" tone="dim" style={{ marginBottom: 4 }}>
              Recent destinations
            </Txt>
            {recents.map((r) => (
              <PlaceRow
                key={`${r.label}|${r.lat.toFixed(4)}|${r.lng.toFixed(4)}`}
                icon="time-outline"
                title={r.label}
                subtitle={r.subtitle}
                onPress={() => driveTo(r)}
                onRemove={() => removeRecentDestination(r)}
                removeLabel={`Forget ${r.label}`}
              />
            ))}
          </GlassCard>
        ) : null}

        <GlassCard index={1}>
          <Txt variant="label" tone="dim">
            Starting point
          </Txt>
          <Txt variant="strong" numberOfLines={1} style={{ marginTop: 4, marginBottom: 12 }}>
            {label}
          </Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip
              icon="locate"
              label="Current location"
              active={tab === 'here'}
              onPress={() => {
                setTab('here');
                choose({ kind: 'here' });
              }}
            />
            <Chip
              icon="home"
              label="Home"
              active={tab === 'home'}
              onPress={() => {
                setTab('home');
                choose({ kind: 'home' });
              }}
            />
            <Chip icon="storefront" label="A store" active={tab === 'store'} onPress={() => setTab('store')} />
            <Chip icon="create-outline" label="Address" active={tab === 'custom'} onPress={() => setTab('custom')} />
          </View>
          <Txt variant="caption" tone="faint" style={{ marginTop: 10 }}>
            Used here and for Today&apos;s route.
          </Txt>
        </GlassCard>

        {tab === 'store' && (
          <StartPointPicker
            stores={myStores}
            selectedId={startStore?.id ?? null}
            homeLabel={profile?.starting_location ?? 'not set'}
            onChange={(id) => {
              if (id) choose({ kind: 'store', storeId: id });
              else {
                setTab('home');
                choose({ kind: 'home' });
              }
            }}
          />
        )}

        {tab === 'custom' && (
          <GlassCard animateIn={false}>
            <Field
              label="Start from this address"
              icon="flag-outline"
              value={startQuery}
              onChangeText={setStartQuery}
              placeholder="e.g. HP13 6BU"
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={saveCustomStart}
              error={startError ?? undefined}
            />
            <NeonButton label="Set starting point" icon="checkmark" variant="outline" onPress={saveCustomStart} loading={startBusy} full />
          </GlassCard>
        )}
      </View>
    </Screen>
  );
}
