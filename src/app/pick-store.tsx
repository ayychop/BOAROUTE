import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Field } from '@/components/controls';
import { GlassCard } from '@/components/GlassCard';
import { EmptyState } from '@/components/misc';
import { Screen } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { useHere } from '@/hooks/useHere';
import { NO_STORES_MESSAGE, formatDistance, pickableStores } from '@/lib/drive-mode';
import { useData } from '@/providers/DataProvider';
import { NoirScope, useTheme } from '@/theme/ThemeProvider';

/** Only show the search box when the list is long enough to need it. */
const SEARCH_FROM = 6;

function PickStoreBody() {
  const { palette } = useTheme();
  const { selected } = useLocalSearchParams<{ selected?: string }>();
  const { myStores, visitsLeftThisWeek } = useData();
  const here = useHere();
  const [query, setQuery] = useState('');
  const rows = useMemo(() => pickableStores(here, myStores, query), [here, myStores, query]);

  // Back to the Screen Saver with this store chosen (it pops to the screen already open, so nothing stacks up).
  const choose = (storeId: string) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    router.dismissTo({ pathname: '/drive-mode', params: { storeId } });
  };

  return (
    <Screen back kicker="Clock in" title="Choose your store">
      {myStores.length === 0 ? (
        <EmptyState icon="storefront-outline" title="No store assigned" body={NO_STORES_MESSAGE} />
      ) : (
        <View style={{ gap: 12 }}>
          {myStores.length >= SEARCH_FROM ? (
            <Field label="Find a store" icon="search" value={query} onChangeText={setQuery} placeholder="Store name or town" autoCorrect={false} returnKeyType="search" />
          ) : null}
          <GlassCard animateIn={false} padded={false}>
            {rows.length === 0 ? (
              <Txt variant="caption" tone="faint" style={{ padding: 16 }}>
                No store matches &quot;{query.trim()}&quot;.
              </Txt>
            ) : (
              rows.map(({ store, distanceM }, i) => {
                const on = store.id === selected;
                const capped = visitsLeftThisWeek(store.id) <= 0;
                return (
                  <Pressable
                    key={store.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`Clock in at ${store.name}${store.address ? `, ${store.address}` : ''}${capped ? ', weekly limit reached' : ''}`}
                    onPress={() => choose(store.id)}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      paddingVertical: 14,
                      paddingHorizontal: 16,
                      borderTopWidth: i === 0 ? 0 : 1,
                      borderTopColor: palette.border,
                      opacity: pressed ? 0.7 : 1,
                    })}
                  >
                    <View style={{ width: 40, height: 40, borderRadius: 20, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: on ? palette.gold : palette.borderStrong }}>
                      <Ionicons name={on ? 'checkmark' : 'storefront'} size={18} color={palette.gold} />
                    </View>
                    {/* The whole name and address wrap: nothing is cut off with dots. */}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Txt variant="strong">{store.name}</Txt>
                      {store.address ? (
                        <Txt variant="caption" tone="faint">
                          {store.address}
                        </Txt>
                      ) : null}
                      {capped ? (
                        <Txt variant="caption" tone="danger">
                          Weekly limit reached
                        </Txt>
                      ) : null}
                    </View>
                    {distanceM != null ? (
                      <Txt variant="label" tone="gold" style={{ flexShrink: 0 }}>
                        {formatDistance(distanceM)}
                      </Txt>
                    ) : null}
                  </Pressable>
                );
              })
            )}
          </GlassCard>
          <Txt variant="caption" tone="faint" align="center">
            {here ? 'Nearest first.' : 'Turn on location to see the nearest first.'}
          </Txt>
        </View>
      )}
    </Screen>
  );
}

/** Choose where you are clocking in: your stores, nearest first. Always black and gold, like the Screen Saver it returns to. */
export default function PickStore() {
  return (
    <NoirScope>
      <PickStoreBody />
    </NoirScope>
  );
}
