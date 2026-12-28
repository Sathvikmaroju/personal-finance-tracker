import { useCallback, useEffect, useRef, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Text, View } from 'react-native';
import type { CategoryWithUsage } from '../../../application/categoryService';
import type { CategoryId, CategoryKind } from '../../../domain/entities';
import { DEFAULT_CATEGORIES } from '../../../domain/defaultCategories';
import { storageError } from '../../../domain/errors';
import type { IconKey } from '../../../domain/icons';
import { paise, type Money } from '../../../domain/money';
import { monthKeyOf, periodRange } from '../../../domain/periods';
import type { MonthKey } from '../../../domain/reports';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { InlineAlert } from '../../components/InlineAlert';
import { IconGrid } from '../../components/IconGrid';
import { OptionList } from '../../components/OptionList';
import { Row, RowGroup } from '../../components/RowGroup';
import { SwitchRow } from '../../components/SwitchRow';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/ToastHost';
import type { SettingsStackParamList } from '../../navigation/routes';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import { SKELETON_DELAY_MS } from '../../viewmodels/screenState';
import { useTheme } from '../../theme/ThemeProvider';
import { categoryNameState, createButtonLabel, takenCategoryNames } from '../../viewmodels/categoryCreateModel';
import { Intro, LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import { monthFigure } from './CategoriesScreen';
import { MergeCategorySheet } from './MergeCategorySheet';
import { RenameCategorySheet } from './RenameCategorySheet';

type Props = NativeStackScreenProps<SettingsStackParamList, 'CategoryEditor'>;

/**
 * Accessible name of an icon tile: the name of the default category that uses the glyph (BD-20, `defaultCategories`).
 * The prototype gives every tile the same label, "Choose this icon" (534), which cannot tell tiles apart.
 */
const iconLabel = (key: IconKey): string => DEFAULT_CATEGORIES.find((c) => c.icon === key)?.name ?? key;

/** New copy: a category that only a bill or a limit uses (the service refuses the delete; NC-7 has no line for it). */
const BLOCKED_BY_OTHER = 'A bill or limit still uses this category. Merge it instead.';

const KIND_OPTIONS = [
  { key: 'out', label: 'Money out', sub: 'Something you spend on' },
  { key: 'in', label: 'Money in', sub: 'Something you receive' },
] as const;

/**
 * S-20 "Create a category" and S-21 editor, one route: `CategoryEditor` with no `categoryId` creates (prototype
 * `scr_newcategory` 3831), with one edits (`scr_editcategory` 4106). Merge and delete (Task 34) sit below the icon grid.
 */
export function CategoryEditorScreen({ navigation, route }: Props) {
  const categoryId = route.params?.categoryId;
  return categoryId === undefined ? (
    <NewCategory navigation={navigation} />
  ) : (
    <EditCategory categoryId={categoryId} navigation={navigation} />
  );
}

function NewCategory({ navigation }: Pick<Props, 'navigation'>) {
  const { categories } = useServices();
  const toast = useToast();
  const [kind, setKind] = useState<CategoryKind>('out');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<IconKey>('other');
  const [essential, setEssential] = useState(false);
  const [repeating, setRepeating] = useState(false);
  const [error, setError] = useState<string | undefined>();
  // Lower-cased names of every category, system rows included, for the "taken" button state (prototype 3859).
  // The service's `category_name_used` stays the backstop if the list is stale or missing.
  const [taken, setTaken] = useState<ReadonlySet<string>>(new Set());
  const busy = useRef(false);

  useEffect(() => {
    let active = true;
    categories
      .list({ includeSystem: true })
      .then((all) => {
        if (active) setTaken(takenCategoryNames(all));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [categories]);

  const trimmed = name.trim();
  const nameState = categoryNameState(name, taken);
  const ready = nameState === 'ready';

  const create = async () => {
    if (!ready || busy.current) return;
    busy.current = true;
    setError(undefined);
    try {
      // The flags exist for Money out only (BD-20): a Money in category never sends them.
      const result = await categories.create({
        name,
        icon,
        kind,
        essentialDefault: kind === 'out' && essential,
        repeatingDefault: kind === 'out' && repeating,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      // BD-53: a create shows no Undo.
      toast.show(`${trimmed} created — ready to use`);
      navigation.goBack();
    } catch {
      setError(storageError('write_failed').message);
    } finally {
      busy.current = false;
    }
  };

  return (
    <ScreenBody>
      <Intro>A new category is available everywhere the moment you make it. Nothing in your history changes.</Intro>
      <Section title="What kind">
        <OptionList options={KIND_OPTIONS} selectedKey={kind} label="What kind" onSelect={(k) => setKind(k as CategoryKind)} />
      </Section>
      <Section title="Name">
        <TextField
          label="Category name"
          placeholder="Name"
          value={name}
          onChangeText={(text) => {
            setName(text);
            setError(undefined);
          }}
          error={error}
          returnKeyType="done"
        />
      </Section>
      <Section title="Icon">
        <IconGrid value={icon} onPick={setIcon} labelFor={iconLabel} tileHeight={52} />
      </Section>
      {kind === 'out' ? (
        <Section title="How it behaves">
          <RowGroup>
            <SwitchRow
              title="Must-pay"
              sub="Counted as something you would struggle to skip"
              value={essential}
              onValueChange={setEssential}
            />
            <SwitchRow title="Repeats every month" sub="For rent, bills and subscriptions" value={repeating} onValueChange={setRepeating} />
          </RowGroup>
        </Section>
      ) : null}
      <Button
        label={createButtonLabel(nameState, name, 'Pick a name first')}
        disabled={!ready}
        onPress={() => void create()}
      />
    </ScreenBody>
  );
}

function EditCategory({ categoryId, navigation }: { categoryId: string } & Pick<Props, 'navigation'>) {
  const { categories, reports, preferences, clock } = useServices();
  const [category, setCategory] = useState<CategoryWithUsage | null | undefined>(undefined);
  /** This month's figure and the month it was read for: the Spent row opens that month, not a later "this". */
  const [figure, setFigure] = useState<{ month: MonthKey; spent: Money }>({ month: 'this', spent: paise(0) });
  const [renaming, setRenaming] = useState(false);
  const [failed, setFailed] = useState(false);
  const [targets, setTargets] = useState<readonly { id: string; name: string }[]>([]);
  const [mergeInto, setMergeInto] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Bills and limits also block a delete (FKs RESTRICT), so the count of transactions alone is not enough.
  const [usedElsewhere, setUsedElsewhere] = useState(false);
  const toast = useToast();
  const { colors, type } = useTheme();

  const load = useCallback(async (isLatest: () => boolean) => {
    // A system category is not editable (T-101) and not listed, so it is as good as missing here.
    try {
      const found = (await categories.list({ includeSystem: true })).find((c) => c.id === categoryId);
      const editable = found !== undefined && !found.isSystem ? found : null;
      // BD-10: every other category of the same kind, with no cap.
      const month: MonthKey =
        editable?.kind === 'out'
          ? { month: monthKeyOf(periodRange('this', clock.today(), (await preferences.get()).monthStartDay)) }
          : 'this';
      const [mergeable, use, totals] =
        editable === null
          ? [[], null, null]
          : await Promise.all([
              categories.mergeTargets(editable.id),
              categories.usage(editable.id),
              editable.kind === 'out' ? reports.categoryTotals(month) : null,
            ]);
      if (!isLatest()) return false;
      setCategory(editable);
      setTargets(mergeable);
      setUsedElsewhere(use !== null && use.commitments + use.spendingLimits > 0);
      setFigure({ month, spent: totals?.get(categoryId as CategoryId) ?? paise(0) });
      setFailed(false);
      if (editable !== null) navigation.setOptions({ title: editable.name });
      return true;
    } catch {
      // A rejected read: a plain message and Retry, never the raw error (doc 20 §3).
      if (!isLatest()) return false;
      setFailed(true);
      return false;
    }
  }, [categories, reports, preferences, clock, categoryId, navigation]);

  // On mount, on return from the category screen, and after a write.
  const reload = useReloadOnFocus(navigation, load);
  useReloadOnWrite(navigation, () => void reload());

  const [showSkeleton, setShowSkeleton] = useState(false);
  const waiting = category === undefined && !failed;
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
  if (category === undefined) return <ScreenBody>{showSkeleton ? <EditorSkeleton /> : null}</ScreenBody>;
  if (category === null) {
    return (
      <ScreenBody>
        <EmptyState variant="plain" message="That category could not be found" />
      </ScreenBody>
    );
  }

  // A defaults or icon change affects new entries only (T-102): it goes straight to the service. A saved change moves
  // the write tick, which re-reads the screen; a refused or failed one moves no tick, so it re-reads here.
  const change = async (patch: { essentialDefault?: boolean; repeatingDefault?: boolean; icon?: string }) => {
    try {
      const result = await categories.update(category.id, { expectedUpdatedAt: category.updatedAt, ...patch });
      if (result.ok) return;
      toast.show(result.error.message);
    } catch {
      toast.show(storageError('write_failed').message);
    }
    await reload();
  };

  const n = category.usageCount;
  const renameSub =
    n === 1
      ? '1 transaction keeps this category when you rename it'
      : `${n} transactions keep this category when you rename it`;

  return (
    <ScreenBody>
      <Section title="Category">
        <RowGroup>
          <Row title={category.name} sub={renameSub} chevron onPress={() => setRenaming(true)} />
          {category.kind === 'out' ? (
            <SwitchRow
              title="Must-pay by default"
              sub="New transactions here start as must-pay"
              value={category.essentialDefault}
              onValueChange={(v) => void change({ essentialDefault: v })}
            />
          ) : null}
          {category.kind === 'out' ? (
            <SwitchRow
              title="Repeats by default"
              sub="For rent, bills and subscriptions"
              value={category.repeatingDefault}
              onValueChange={(v) => void change({ repeatingDefault: v })}
            />
          ) : null}
        </RowGroup>
      </Section>
      <Section title="Icon">
        <IconGrid value={category.icon} onPick={(icon) => void change({ icon })} labelFor={iconLabel} tileHeight={52} />
      </Section>
      {category.kind === 'out' ? (
        <Section title="This month">
          <RowGroup>
            <Row
              title="Spent"
              amount={monthFigure(figure.spent)}
              chevron
              onPress={() => navigation.navigate('CategoryReport', { month: figure.month, categoryId: category.id })}
            />
          </RowGroup>
        </Section>
      ) : null}
      {targets.length > 0 ? (
        <Section title="Merge">
          <RowGroup>
            {targets.map((t) => (
              <Row
                key={t.id}
                title={`Merge into ${t.name}`}
                sub={n === 1 ? 'Moves the 1 transaction' : `Moves all ${n} transactions`}
                chevron
                onPress={() => setMergeInto({ id: t.id, name: t.name })}
              />
            ))}
          </RowGroup>
        </Section>
      ) : null}
      <Section title="Delete">
        {n > 0 || usedElsewhere ? (
          // T-100, NC-7: a used category cannot be deleted; the count and the way out (merge). New copy when only a
          // bill or limit uses it (no count to give).
          <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>
            {n === 0 ? BLOCKED_BY_OTHER : `${n === 1 ? '1 transaction uses' : `${n} transactions use`} this category. Merge it instead.`}
          </Text>
        ) : (
          <Button label={`Delete ${category.name}`} variant="secondary" onPress={() => setDeleting(true)} />
        )}
      </Section>
      <MergeCategorySheet
        visible={mergeInto !== null}
        source={{ id: category.id, name: category.name }}
        target={mergeInto}
        onClose={() => setMergeInto(null)}
        onMerged={() => navigation.goBack()}
      />
      <DeleteCategorySheet
        visible={deleting}
        category={category}
        onClose={() => setDeleting(false)}
        onDeleted={() => navigation.goBack()}
      />
      <RenameCategorySheet
        visible={renaming}
        category={category}
        onClose={() => setRenaming(false)}
        // Nothing to do here: the rename moves the write tick, which re-reads the screen.
        onRenamed={() => {}}
      />
    </ScreenBody>
  );
}

/**
 * S-21 delete confirm (NC-7, T-100, BD-53): "Delete {name}" and "Keep it". Only an unused category gets here; the
 * service still refuses one that a bill or limit names, and that refusal shows inline with the way out. A delete
 * shows a plain toast, never Undo (BD-53).
 */
function DeleteCategorySheet({
  visible,
  category,
  onClose,
  onDeleted,
}: {
  visible: boolean;
  category: { id: string; name: string };
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { categories } = useServices();
  const toast = useToast();
  const { colors, type, space } = useTheme();
  const [message, setMessage] = useState<string | undefined>();
  const busy = useRef(false);

  useEffect(() => {
    if (visible) setMessage(undefined);
  }, [visible]);

  const remove = async () => {
    if (busy.current) return;
    busy.current = true;
    setMessage(undefined);
    try {
      const result = await categories.delete(category.id);
      if (!result.ok) {
        setMessage(
          result.error.type === 'ReferenceInUse'
            ? BLOCKED_BY_OTHER
            : result.error.message,
        );
        return;
      }
      onClose();
      toast.show(`${category.name} deleted`);
      onDeleted();
    } catch {
      setMessage(storageError('write_failed').message);
    } finally {
      busy.current = false;
    }
  };

  return (
    <BottomSheet
      visible={visible}
      title={`Delete ${category.name}?`}
      onRequestClose={onClose}
      footer={
        <View style={{ gap: space[8] }}>
          <Button label={`Delete ${category.name}`} variant="destructive" onPress={() => void remove()} />
          <Button label="Keep it" variant="secondary" onPress={onClose} />
        </View>
      }
    >
      <View style={{ gap: space[12] }}>
        <Text style={{ color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>
          No transactions use it. Deleting cannot be undone.
        </Text>
        {message !== undefined ? <InlineAlert>{message}</InlineAlert> : null}
      </View>
    </BottomSheet>
  );
}

/** The loading shape of the editor: the name and switch card, then the icon grid. */
function EditorSkeleton() {
  const { colors, space, radius } = useTheme();
  const bar = (width: `${number}%`, height: number) => (
    <View style={{ width, height, borderRadius: radius.sm, backgroundColor: colors.sunken }} />
  );
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ gap: space[8] }}>
      {bar('30%', 18)}
      {bar('100%', 168)}
      {bar('20%', 18)}
      {bar('100%', 112)}
    </View>
  );
}
