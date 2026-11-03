import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, View } from 'react-native';
import { Txt } from '@/components/Txt';
import { useTheme } from '@/theme/ThemeProvider';

interface Props {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  /** Small right-hand tag, such as "Stadium". */
  tag?: string;
  onPress: () => void;
  /** Shows a small cross that forgets the row (recent destinations). */
  onRemove?: () => void;
  removeLabel?: string;
}

/** One tappable place in a list: icon disc, name over address, optional tag and remove cross. */
export function PlaceRow({ icon, title, subtitle, tag, onPress, onRemove, removeLabel }: Props) {
  const { palette } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: palette.border }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
        onPress={() => {
          Haptics.selectionAsync().catch(() => {});
          onPress();
        }}
        style={({ pressed }) => ({ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, opacity: pressed ? 0.7 : 1 })}
      >
        <View style={{ width: 36, height: 36, borderRadius: 18, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth * 2, borderColor: palette.borderStrong }}>
          <Ionicons name={icon} size={17} color={palette.gold} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="strong" numberOfLines={1}>
            {title}
          </Txt>
          {subtitle ? (
            <Txt variant="caption" tone="faint" numberOfLines={1}>
              {subtitle}
            </Txt>
          ) : null}
        </View>
        {tag ? (
          <Txt variant="label" tone="gold" numberOfLines={1} style={{ flexShrink: 0, maxWidth: 96 }}>
            {tag}
          </Txt>
        ) : null}
      </Pressable>
      {onRemove ? (
        <Pressable accessibilityRole="button" accessibilityLabel={removeLabel ?? `Remove ${title}`} hitSlop={8} onPress={onRemove} style={{ padding: 10, marginRight: -6 }}>
          <Ionicons name="close" size={18} color={palette.textFaint} />
        </Pressable>
      ) : null}
    </View>
  );
}
