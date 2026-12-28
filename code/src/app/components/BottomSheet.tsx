import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  type HostInstance,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useServices } from '../ServicesContext';
import { useTheme } from '../theme/ThemeProvider';
import { radiusFull } from '../theme/tokens';
import { Icon } from './Icon';
import { PressOverlay } from './PressOverlay';
import { useOverlay } from './ToastHost';

/** Doc 13 §10, prototype 34: 250 ms, `cubic-bezier(.2,.8,.2,1)`. */
const SLIDE_MS = 250;
/** Prototype keyframe `sheetUp`: the sheet starts 16 dp low at 40 % opacity. */
const SLIDE_FROM = 16;
const SLIDE_OPACITY_FROM = 0.4;
/** Prototype 36: the backdrop fades. The snap-back after a short drag is quicker. */
const SNAP_BACK_MS = 150;
/** A swipe closes the sheet from this far, or this fast (dp, dp per ms). */
const SWIPE_CLOSE_DY = 80;
const SWIPE_CLOSE_VY = 0.6;
/** Brief §2.4: sheets sit in a centred column on a tablet. Prototype 567: at most 94 % of the height. */
const MAX_WIDTH = 560;
const MAX_HEIGHT_RATIO = 0.94;
/** FX-16 scroll cue: a fade 24 dp tall built from 6 stacked bands with rising opacity (brief §2.4, ND-9). No gradient package. */
const CUE_BANDS = 6;
const CUE_BAND_HEIGHT = 4;
/** The body counts as scrolled to its end within this many dp (fractional layout sizes). */
const SCROLL_END_SLACK = 2;

type Props = {
  visible: boolean;
  /** Shown as the heading with a "Close" button. Without it the sheet has no title row (prototype 569). */
  title?: string;
  /**
   * Backdrop tap, the close button, a swipe down on the handle and Android back all call this. The owner decides
   * whether to ask "Discard this entry?" before it sets `visible` to false.
   */
  onRequestClose: () => void;
  children: ReactNode;
  /** Pinned below the scrolling body (the add sheet's keypad and Save, prototype 926-937). */
  footer?: ReactNode;
  /** The control that opened the sheet. Focus goes back to it on dismiss (doc 19 §6, doc 25 §8). */
  returnFocusTo?: RefObject<HostInstance | null>;
};

/**
 * C-19: a modal bottom sheet built on React Native `Modal` (no new package).
 *
 * Opening it tells the app the next action has started: it clears the undo slot and hides an Undo toast (FX-03),
 * and the add button hides while it is open (C-02). Motion is a 250 ms slide and fade, instant when the system
 * asks to reduce motion (doc 19 §7). Screen-reader focus moves to the title on open and back to the opener on dismiss.
 */
export function BottomSheet({ visible, title, onRequestClose, children, footer, returnFocusTo }: Props) {
  const { colors, type, space, radius, mode } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { undo } = useServices();
  const { registerSheet, hideUndoable } = useOverlay();

  const progress = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const reduceMotion = useRef(false);
  const titleRef = useRef<HostInstance>(null);
  const closeRef = useRef(onRequestClose);
  closeRef.current = onRequestClose;
  // FX-16: the body's visible height, its content height and its scroll offset tell whether content lies below the fold.
  const [scroll, setScroll] = useState({ viewport: 0, content: 0, offset: 0 });
  const moreBelow = scroll.viewport > 0 && scroll.content - scroll.viewport - scroll.offset > SCROLL_END_SLACK;

  useEffect(() => {
    if (!visible) return;
    undo.clear();
    hideUndoable();
    const unregister = registerSheet();
    progress.setValue(0);
    drag.setValue(0);
    let active = true;
    let slide: Animated.CompositeAnimation | null = null;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!active) return;
      reduceMotion.current = reduce;
      if (reduce) {
        progress.setValue(1);
      } else {
        slide = Animated.timing(progress, {
          toValue: 1,
          duration: SLIDE_MS,
          easing: Easing.bezier(0.2, 0.8, 0.2, 1),
          useNativeDriver: true,
        });
        slide.start();
      }
    });
    const focus = setTimeout(() => {
      if (titleRef.current) AccessibilityInfo.sendAccessibilityEvent(titleRef.current, 'focus');
    }, 0);
    return () => {
      active = false;
      slide?.stop();
      clearTimeout(focus);
      unregister();
    };
  }, [visible, undo, hideUndoable, registerSheet, progress, drag]);

  // A sheet that moves to another step changes its title while open: screen-reader focus follows it (doc 19 §6).
  const shownTitle = useRef<string | undefined>(undefined);
  useEffect(() => {
    const before = shownTitle.current;
    shownTitle.current = visible ? title : undefined;
    if (!visible || before === undefined || before === title) return;
    const focus = setTimeout(() => {
      if (titleRef.current) AccessibilityInfo.sendAccessibilityEvent(titleRef.current, 'focus');
    }, 0);
    return () => clearTimeout(focus);
  }, [visible, title]);

  // Focus returns to the opener once the sheet has closed (doc 25 §8).
  const wasVisible = useRef(false);
  useEffect(() => {
    if (visible) {
      wasVisible.current = true;
      return;
    }
    if (!wasVisible.current) return;
    wasVisible.current = false;
    const back = setTimeout(() => {
      const opener = returnFocusTo?.current;
      if (opener) AccessibilityInfo.sendAccessibilityEvent(opener, 'focus');
    }, 0);
    return () => clearTimeout(back);
  }, [visible, returnFocusTo]);

  const pan = useMemo(() => {
    const snapBack = () => {
      if (reduceMotion.current) {
        drag.setValue(0);
      } else {
        Animated.timing(drag, { toValue: 0, duration: SNAP_BACK_MS, useNativeDriver: true }).start();
      }
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > SWIPE_CLOSE_DY || g.vy > SWIPE_CLOSE_VY) closeRef.current();
        snapBack();
      },
      onPanResponderTerminate: snapBack,
    });
  }, [drag]);

  // The prototype scrim (rgba 23,27,33 at 42 %) is dark in both themes. `n900` is dark in light mode and `n0` in dark.
  const scrim = mode === 'light' ? colors.n900 : colors.n0;
  const slideY = Animated.add(
    progress.interpolate({ inputRange: [0, 1], outputRange: [SLIDE_FROM, 0] }),
    drag,
  );
  // Progress is 0 until the reduce-motion setting is known, so the sheet is invisible then. Otherwise a reduce-motion
  // user would see the 40 % start frame for one frame before the sheet jumps to its final place.
  const sheetOpacity = progress.interpolate({
    inputRange: [0, 0.001, 1],
    outputRange: [0, SLIDE_OPACITY_FROM, 1],
  });

  return (
    <Modal testID="sheet-modal" visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={onRequestClose}>
      <View style={styles.root}>
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: scrim, opacity: Animated.multiply(progress, 0.42) }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onRequestClose}
          style={StyleSheet.absoluteFill}
        />
        <Animated.View
          testID="sheet"
          style={[
            styles.sheet,
            {
              maxHeight: windowHeight * MAX_HEIGHT_RATIO,
              backgroundColor: colors.surface,
              borderTopLeftRadius: radius.lg,
              borderTopRightRadius: radius.lg,
              opacity: sheetOpacity,
              transform: [{ translateY: slideY }],
            },
          ]}
        >
          <View style={{ height: space[20] }} />
          {/* The handle's touch area is 48 dp tall (FX-48); the 36 x 4 bar sits at its top. Screen readers use the close button. */}
          <View
            testID="sheet-handle"
            {...pan.panHandlers}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={styles.handleZone}
          >
            <View
              style={{
                width: 36,
                height: 4,
                borderRadius: radiusFull,
                backgroundColor: colors.n200,
                marginTop: space[12],
              }}
            />
          </View>
          {title !== undefined ? (
            <View style={[styles.titleRow, { paddingHorizontal: space[16], paddingBottom: space[12], gap: space[8] }]}>
              <Text
                ref={titleRef}
                accessibilityRole="header"
                style={{
                  flex: 1,
                  color: colors.n900,
                  fontSize: type.title.size,
                  lineHeight: type.title.lineHeight,
                  fontWeight: '600',
                }}
              >
                {title}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={onRequestClose}
                style={[styles.close, { marginVertical: -space[12], marginRight: -space[12] }]}
              >
                {({ pressed }) => (
                  <>
                    <PressOverlay pressed={pressed} radius={24} />
                    <Icon name="close" size={20} color={colors.n600} strokeWidth={1.8} />
                  </>
                )}
              </Pressable>
            </View>
          ) : null}
          <View style={styles.bodyWrap}>
            <ScrollView
              testID="sheet-body"
              style={styles.body}
              keyboardShouldPersistTaps="handled"
              scrollEventThrottle={16}
              onLayout={(e) => setScroll((s) => ({ ...s, viewport: e.nativeEvent.layout.height }))}
              onContentSizeChange={(_, h) => setScroll((s) => ({ ...s, content: h }))}
              onScroll={(e) => setScroll((s) => ({ ...s, offset: e.nativeEvent.contentOffset.y }))}
              contentContainerStyle={{
                padding: space[16],
                paddingBottom: footer === undefined ? space[16] + insets.bottom : space[16],
                gap: space[16],
              }}
            >
              {children}
            </ScrollView>
            {moreBelow ? (
              <View
                testID="sheet-scroll-cue"
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={styles.cue}
              >
                {Array.from({ length: CUE_BANDS }, (_, i) => (
                  <View
                    key={i}
                    style={{ height: CUE_BAND_HEIGHT, backgroundColor: colors.surface, opacity: (i + 1) / CUE_BANDS }}
                  />
                ))}
              </View>
            ) : null}
          </View>
          {footer !== undefined ? (
            <View style={{ paddingHorizontal: space[16], paddingBottom: space[12] + insets.bottom }}>{footer}</View>
          ) : null}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', elevation: 16 },
  handleZone: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
    width: 96,
    height: 48,
    alignItems: 'center',
    zIndex: 1,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  close: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  bodyWrap: { flexGrow: 0, flexShrink: 1 },
  body: { flexGrow: 0 },
  cue: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
