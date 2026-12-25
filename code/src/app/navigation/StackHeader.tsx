import type { NativeStackHeaderProps } from '@react-navigation/native-stack';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../components/Icon';
import { useTheme } from '../theme/ThemeProvider';

/**
 * The header of every stack screen except Home (brief §5, prototype 86-99): the title at 20/600, wrapping to 2 lines (BD-15),
 * wrap to 2 lines (BD-15), a 48 dp "Back" button when the stack can go back, the `bg` fill and a bottom `divider` line.
 * A JS header, not the native one, because the native header cannot draw the divider or the 48 dp target.
 * A screen may set `headerRight` (for example the Hide all switch of S-11); it shows after the title.
 */
export function StackHeader({ navigation, route, options, back }: NativeStackHeaderProps) {
  const { colors, type, space } = useTheme();
  const insets = useSafeAreaInsets();
  // Not @react-navigation/elements: it is only a transitive dependency, not declared in package.json.
  const title = typeof options.title === 'string' ? options.title : route.name;

  return (
    <View
      style={[
        styles.header,
        {
          backgroundColor: colors.bg,
          borderBottomColor: colors.divider,
          paddingTop: insets.top + 6,
          paddingHorizontal: space[8],
          gap: space[4],
        },
      ]}
    >
      {back ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={navigation.goBack} style={styles.back}>
          <Icon name="chevron_back" size={24} color={colors.n800} strokeWidth={2} />
        </Pressable>
      ) : null}
      <Text
        accessibilityRole="header"
        numberOfLines={2}
        style={{
          flex: 1,
          minWidth: 0,
          paddingLeft: back ? 0 : space[8],
          fontSize: type.title.size,
          lineHeight: type.title.lineHeight,
          fontWeight: '600',
          color: colors.n900,
        }}
      >
        {title}
      </Text>
      {options.headerRight ? options.headerRight({ canGoBack: back !== undefined }) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingBottom: 6, borderBottomWidth: 1 },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
});
