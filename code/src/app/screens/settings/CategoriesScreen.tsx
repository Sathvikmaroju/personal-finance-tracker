import { useCallback, useEffect, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CategoryWithUsage } from '../../../application/categoryService';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Row, RowGroup } from '../../components/RowGroup';
import type { SettingsStackParamList } from '../../navigation/routes';
import { useServices } from '../../ServicesContext';
import { Intro, LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';

type Props = NativeStackScreenProps<SettingsStackParamList, 'Categories'>;

/** BD-47: A to Z, whatever the case, default and user-made mixed. Display order only; no financial rule. */
export function sortAToZ<T extends { name: string }>(categories: readonly T[]): T[] {
  return [...categories].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

/** NC-6 (BD-51): "N transactions" / "1 transaction". */
export function transactionCount(n: number): string {
  return n === 1 ? '1 transaction' : `${n} transactions`;
}

/** Prototype 3816: "Money in", or "Must-pay" / "Flexible", plus " · repeats". */
function subFor(c: CategoryWithUsage): string {
  if (c.kind === 'in') return 'Money in';
  return (c.essentialDefault ? 'Must-pay' : 'Flexible') + (c.repeatingDefault ? ' · repeats' : '');
}

/**
 * S-20 (prototype `scr_categories` 3813): the categories grouped by kind, A to Z, each with its usage count.
 * System categories are not listed (prototype 3819-3820; the service hides them unless asked). Merge and delete
 * live on the editor (Task 34).
 */
export function CategoriesScreen({ navigation }: Props) {
  const { categories } = useServices();
  const [rows, setRows] = useState<CategoryWithUsage[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await categories.list());
      setFailed(false);
    } catch {
      // A rejected read: a plain message and Retry, never the raw error (it could echo user data, doc 20 §3).
      setFailed(true);
    }
  }, [categories]);

  // Load on mount, and again whenever the editor returns here with a change.
  useEffect(() => {
    void load();
    return navigation.addListener('focus', () => void load());
  }, [load, navigation]);

  if (failed) {
    return (
      <ScreenBody>
        <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void load()} />
      </ScreenBody>
    );
  }
  if (rows === null) return <ScreenBody>{null}</ScreenBody>;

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
              {section.items.map((c) => (
                <Row
                  key={c.id}
                  title={c.name}
                  sub={subFor(c)}
                  amount={transactionCount(c.usageCount)}
                  iconName={c.icon}
                  chevron
                  onPress={() => navigation.navigate('CategoryEditor', { categoryId: c.id })}
                />
              ))}
            </RowGroup>
          ) : null}
        </Section>
      ))}
      <Button label="Create a category" onPress={() => navigation.navigate('CategoryEditor')} />
    </ScreenBody>
  );
}
