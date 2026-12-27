import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CategoryWithUsage } from '../../../application/categoryService';
import type { CategoryId } from '../../../domain/entities';
import { isNegative, paise, type Money } from '../../../domain/money';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Row, RowGroup } from '../../components/RowGroup';
import { formatMoneyRow } from '../../format/money';
import type { SettingsStackParamList } from '../../navigation/routes';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import { SKELETON_DELAY_MS } from '../../viewmodels/screenState';
import { Intro, LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';

type Props = NativeStackScreenProps<SettingsStackParamList, 'Categories'>;

/** BD-47: A to Z, whatever the case, default and user-made mixed. Display order only; no financial rule. */
export function sortAToZ<T extends { name: string }>(categories: readonly T[]): T[] {
  return [...categories].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

/** A category's month figure (brief 5.10). It keeps the minus of a negative value (MT4-3). */
export function monthFigure(amount: Money): string {
  return formatMoneyRow(amount, isNegative(amount) ? '−' : 'none');
}

const behaviour = (c: CategoryWithUsage): string => (c.essentialDefault ? 'Must-pay' : 'Flexible');

/** Prototype 3816: "Money in", or "Must-pay" / "Flexible", plus " · repeats". */
function subFor(c: CategoryWithUsage): string {
  if (c.kind === 'in') return 'Money in';
  return behaviour(c) + (c.repeatingDefault ? ' · repeats' : '');
}

/**
 * S-20 (prototype `scr_categories` 3813): the categories grouped by kind, A to Z. A spending row shows this month's
 * spent (3817); a money-in row shows no figure. System categories are not listed (prototype 3819-3820; the service hides them unless asked). Merge and delete
 * live on the editor (Task 34).
 */
export function CategoriesScreen({ navigation }: Props) {
  const { categories, reports } = useServices();
  const [data, setData] = useState<{ rows: CategoryWithUsage[]; totals: ReadonlyMap<CategoryId, Money> } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (isLatest: () => boolean) => {
    try {
      const [rows, totals] = await Promise.all([categories.list(), reports.categoryTotals('this')]);
      if (!isLatest()) return false;
      setData({ rows, totals });
      setFailed(false);
      return true;
    } catch {
      // A rejected read: a plain message and Retry, never the raw error (it could echo user data, doc 20 §3).
      if (!isLatest()) return false;
      setData(null);
      setFailed(true);
      return false;
    }
  }, [categories, reports]);

  // Loads on mount, on return here after a change, and after a write.
  const reload = useReloadOnFocus(navigation, load);
  useReloadOnWrite(navigation, () => void reload());

  const [showSkeleton, setShowSkeleton] = useState(false);
  const waiting = data === null && !failed;
  useEffect(() => {
    if (!waiting) {
      setShowSkeleton(false);
      return undefined;
    }
    const timer = setTimeout(() => setShowSkeleton(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  if (failed) {
    return (
      <ScreenBody>
        <View accessibilityLiveRegion="assertive">
          <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void reload()} />
        </View>
      </ScreenBody>
    );
  }
  if (data === null) return <ScreenBody>{showSkeleton ? <CategoriesSkeleton /> : null}</ScreenBody>;
  const { rows, totals } = data;

  const sections = [
    { title: 'Money out', items: sortAToZ(rows.filter((c) => c.kind === 'out')) },
    { title: 'Money in', items: sortAToZ(rows.filter((c) => c.kind === 'in')) },
  ];

  return (
    <ScreenBody>
      <Intro>Categories are yours to add, rename or merge. Renaming keeps all past transactions attached.</Intro>
      {sections.map((section) => (
        <Section key={section.title} title={section.title} aside={String(section.items.length)}>
          {section.items.length > 0 ? (
            <RowGroup>
              {section.items.map((c) => {
                // A category with nothing this month has no entry in the totals.
                const spent = c.kind === 'out' ? monthFigure(totals.get(c.id) ?? paise(0)) : undefined;
                return (
                  <Row
                    key={c.id}
                    title={c.name}
                    sub={subFor(c)}
                    amount={spent}
                    // NC4-32, with "repeats" spoken as it is shown.
                    accessibilityLabel={
                      spent === undefined
                        ? undefined
                        : `${c.name}, ${behaviour(c)}${c.repeatingDefault ? ', repeats' : ''}, ${spent} spent this month`
                    }
                    iconName={c.icon}
                    chevron
                    onPress={() => navigation.navigate('CategoryEditor', { categoryId: c.id })}
                  />
                );
              })}
            </RowGroup>
          ) : null}
        </Section>
      ))}
      <Button label="Create a category" onPress={() => navigation.navigate('CategoryEditor')} />
    </ScreenBody>
  );
}

/** The loading shape: the intro, a section heading and its card of rows. */
function CategoriesSkeleton() {
  const { colors, space, radius } = useTheme();
  const bar = (width: `${number}%`, height: number) => (
    <View style={{ width, height, borderRadius: radius.sm, backgroundColor: colors.sunken }} />
  );
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ gap: space[8] }}>
      {bar('90%', 44)}
      {bar('30%', 18)}
      {bar('100%', 320)}
    </View>
  );
}
