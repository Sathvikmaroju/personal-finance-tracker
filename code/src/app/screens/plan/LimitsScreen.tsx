import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Text, View, type HostInstance } from 'react-native';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { LoadingSkeleton, type SkeletonBar } from '../../components/LoadingSkeleton';
import { Row, RowGroup } from '../../components/RowGroup';
import { Intro, LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import type { SharedRoutes } from '../../navigation/routes';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import {
  buildLimitsModel,
  LIMITS_EMPTY,
  LIMITS_INTRO,
  REGULAR_BILLS,
  SET_ACTION,
  WITHOUT_LIMIT,
  YOUR_LIMITS,
  type LimitsModel,
} from '../../viewmodels/limitsModel';
import { LimitSheet, type LimitTarget } from './LimitSheet';

/** Route `Limits` (S-25, title "Spending limits"), on the Plan, Settings and Reports stacks. */
type Props = {
  navigation: Pick<NativeStackNavigationProp<SharedRoutes<'Limits'>, 'Limits'>, 'navigate' | 'addListener' | 'isFocused'>;
};

/** The loading shape: the intro, the section label and three rows. */
const SKELETON: readonly SkeletonBar[] = [['100%', 44], ['40%', 18], ['100%', 56], ['100%', 56], ['100%', 56]];

/**
 * S-25: the limits that are on and every category that can have one. A row opens the limit sheet. It reads again on
 * focus and after a write. Nothing here throws.
 */
export function LimitsScreen({ navigation }: Props) {
  const { limits, categories } = useServices();
  const { colors, type } = useTheme();
  const [model, setModel] = useState<LimitsModel | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [target, setTarget] = useState<LimitTarget | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  /** The row of the sheet's category, wherever it now is. */
  const opener = useRef<HostInstance>(null);
  /** Set by a write: the row may move, so focus waits for the read that puts it in place (doc 25 §8). */
  const focusAfterRead = useRef(false);

  const load = useCallback(async (isLatest: () => boolean) => {
    try {
      const [overview, categoryList] = await Promise.all([limits.overview(), categories.list({ includeSystem: true })]);
      if (!isLatest()) return false;
      setModel(buildLimitsModel(overview, categoryList));
      setLoadFailed(false);
      return true;
    } catch {
      // A storage failure: plain words and Retry, never the cause (doc 20 §3).
      if (!isLatest()) return false;
      setModel(null);
      setLoadFailed(true);
      return false;
    }
  }, [limits, categories]);

  const reload = useReloadOnFocus(navigation, load);
  useReloadOnWrite(navigation, () => void reload());

  useEffect(() => {
    if (!focusAfterRead.current) return;
    focusAfterRead.current = false;
    const back = setTimeout(() => {
      if (opener.current) AccessibilityInfo.sendAccessibilityEvent(opener.current, 'focus');
    }, 0);
    return () => clearTimeout(back);
  }, [model]);

  const openSheet = ({ categoryId, name }: LimitTarget) => {
    focusAfterRead.current = false;
    setTarget({ categoryId, name });
    setSheetOpen(true);
  };
  const openerFor = (categoryId: string) => (target?.categoryId === categoryId ? opener : undefined);

  if (loadFailed) {
    return (
      <ScreenBody>
        <View accessibilityLiveRegion="assertive">
          <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void reload()} />
        </View>
      </ScreenBody>
    );
  }
  if (model === null) return <LoadingSkeleton bars={SKELETON} />;

  return (
    <>
      <ScreenBody>
        <Intro>{LIMITS_INTRO}</Intro>
        {model.note === null ? null : (
          <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
            {model.note}
          </Text>
        )}
        {model.limits.length === 0 ? (
          <EmptyState variant="plain" message={LIMITS_EMPTY} />
        ) : (
          <Section title={YOUR_LIMITS}>
            <RowGroup>
              {model.limits.map((row) => (
                <Row
                  key={row.categoryId}
                  title={row.name}
                  sub={row.sub}
                  subColor={row.over ? colors.att : undefined}
                  amount={row.amount}
                  chevron
                  rowRef={openerFor(row.categoryId)}
                  onPress={() => openSheet(row)}
                />
              ))}
            </RowGroup>
          </Section>
        )}
        {model.without.length === 0 ? null : (
          <Section title={WITHOUT_LIMIT}>
            <RowGroup>
              {model.without.map((row) => (
                <Row
                  key={row.categoryId}
                  title={row.name}
                  sub={row.sub}
                  iconName={row.iconName}
                  amount={SET_ACTION}
                  amountColor={colors.acc600}
                  rowRef={openerFor(row.categoryId)}
                  onPress={() => openSheet(row)}
                />
              ))}
            </RowGroup>
          </Section>
        )}
        <Button label={REGULAR_BILLS} variant="secondary" onPress={() => navigation.navigate('Commitments')} />
      </ScreenBody>
      <LimitSheet
        visible={sheetOpen}
        target={target}
        onClose={() => setSheetOpen(false)}
        onSaved={() => {
          focusAfterRead.current = true;
          setSheetOpen(false);
        }}
        returnFocusTo={focusAfterRead.current ? undefined : opener}
      />
    </>
  );
}
