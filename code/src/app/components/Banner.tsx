import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { PressOverlay } from './PressOverlay';

type Props = {
  tone: 'info' | 'attention';
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
};

/** The report banner (prototype 519-529): title, body and at most one underlined action. */
export function Banner({ tone, title, body, actionLabel, onAction }: Props) {
  const { colors, type, space, radius } = useTheme();
  const ink = tone === 'attention' ? colors.att : colors.info;
  return (
    <View
      style={{
        backgroundColor: tone === 'attention' ? colors.attBg : colors.infoBg,
        borderRadius: radius.md,
        paddingVertical: space[12],
        paddingHorizontal: space[16],
        gap: space[8],
      }}
    >
      <Text style={{ color: ink, fontSize: type.body.size, lineHeight: type.body.lineHeight, fontWeight: '500' }}>{title}</Text>
      <Text style={{ color: ink, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{body}</Text>
      {actionLabel !== undefined && onAction !== undefined ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={{ alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center' }}
        >
          {({ pressed }) => (
            <>
              <PressOverlay pressed={pressed} />
              <Text
                style={{
                  color: ink,
                  fontSize: type.body.size,
                  lineHeight: type.body.lineHeight,
                  fontWeight: '600',
                  textDecorationLine: 'underline',
                }}
              >
                {actionLabel}
              </Text>
            </>
          )}
        </Pressable>
      ) : null}
    </View>
  );
}
