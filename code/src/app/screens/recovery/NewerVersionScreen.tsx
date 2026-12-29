import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { storageError } from '../../../domain/errors';
import { ScreenBody } from '../../components/ScreenParts';
import { useTheme } from '../../theme/ThemeProvider';

/**
 * The newer-version screen (Phase 7 brief §5.6, ND7-8; doc 27 §1): the data was made by a later build, so this one
 * only says so. It takes nothing and offers nothing, so nothing here can write. No link: there is no network.
 */
export function NewerVersionScreen() {
  const { colors, type } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <ScreenBody>
        <Text
          accessibilityRole="header"
          style={{ color: colors.n900, fontSize: type.title.size, lineHeight: type.title.lineHeight, fontWeight: '600' }}
        >
          {storageError('newer_schema').message}
        </Text>
        <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>
          Install the newest version of the app to open it. Nothing has been changed.
        </Text>
      </ScreenBody>
    </View>
  );
}
