import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Button } from './Button';

type Props = {
  message: string;
  /** With `onAction`, shows the one `acc600` button. An empty screen is an invitation to act. */
  actionLabel?: string;
  onAction?: () => void;
  /** `card`: the bordered block inside a screen (Home, prototype 163-168). `plain`: a whole list's empty body (211-217). */
  variant?: 'card' | 'plain';
};

/** C-22: centred text and at most one button. */
export function EmptyState({ message, actionLabel, onAction, variant = 'card' }: Props) {
  const { colors, type, space, radius } = useTheme();
  const card = variant === 'card';
  return (
    <View
      style={[
        styles.box,
        { gap: space[16] },
        card
          ? {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: radius.md,
              paddingVertical: space[24],
              paddingHorizontal: space[16],
            }
          : { paddingVertical: 56, paddingHorizontal: space[32] },
      ]}
    >
      <Text
        style={{
          color: colors.n600,
          fontSize: type.body.size,
          lineHeight: type.body.lineHeight,
          textAlign: 'center',
        }}
      >
        {message}
      </Text>
      {actionLabel !== undefined && onAction !== undefined ? (
        <Button label={actionLabel} onPress={onAction} fullWidth={false} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center' },
});
