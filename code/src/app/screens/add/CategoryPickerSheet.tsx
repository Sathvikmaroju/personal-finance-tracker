import { useEffect, useMemo, useState, type RefObject } from 'react';
import { Pressable, Text, View, type HostInstance } from 'react-native';
import type { Category, CategoryId, CategoryKind } from '../../../domain/entities';
import { isPickableCategory } from '../../../domain/listing';
import { BottomSheet } from '../../components/BottomSheet';
import { EmptyState } from '../../components/EmptyState';
import { OptionList, type Option } from '../../components/OptionList';
import { TextField } from '../../components/TextField';
import { usePrewarm } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { LOAD_FAILED } from '../../components/ScreenParts';

/** G-32 and S-04 (PC-13): the search field shows only above this many categories. */
export const SEARCH_ABOVE = 12;

type Props = {
  visible: boolean;
  /** Which categories to list: the add sheet's chip decides (Spent is `out`, Received is `in`). */
  kind: CategoryKind;
  /** The chosen category, marked in the list. */
  selectedId: CategoryId | null;
  onPick: (categoryId: CategoryId) => void;
  /** Opens the create sheet. `typed` is what the search field holds, so the new name starts from it (prototype 2601). */
  onCreate: (typed: string) => void;
  onClose: () => void;
  /** The control that opened the sheet (the All tile): focus goes back to it on close (doc 25 §8). */
  returnFocusTo?: RefObject<HostInstance | null>;
};

const byName = (a: Category, b: Category) => a.name.toLowerCase().localeCompare(b.name.toLowerCase());

/**
 * S-04: the full category list of one kind, one A to Z list with default and user-made categories mixed (BD-47).
 * It reads the pre-warmed cache and makes no service call. `isPickableCategory` decides the rows (BD-31, BD-55).
 */
export function CategoryPickerSheet({ visible, kind, selectedId, onPick, onCreate, onClose, returnFocusTo }: Props) {
  const { colors, type, space } = useTheme();
  const prewarm = usePrewarm();
  const [query, setQuery] = useState('');

  // Each opening starts with an empty search.
  useEffect(() => {
    if (visible) setQuery('');
  }, [visible]);

  const ofKind = useMemo(
    () => prewarm.categories.filter((c) => isPickableCategory(c, kind)).sort(byName),
    [prewarm.categories, kind],
  );
  const showSearch = ofKind.length > SEARCH_ABOVE;
  const q = showSearch ? query.trim().toLowerCase() : '';
  const shown = q === '' ? ofKind : ofKind.filter((c) => c.name.toLowerCase().includes(q));
  const options: Option[] = shown.map((c) => ({
    key: c.id,
    label: c.name,
    // Prototype 1416: the sub line is the must-pay flag. Money in has no such flag, so it has no sub line.
    sub: kind === 'out' ? (c.essentialDefault ? 'Must-pay' : 'Flexible') : undefined,
  }));
  const loadFailed = prewarm.error && prewarm.categories.length === 0;

  return (
    <BottomSheet visible={visible} title="Category" onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      {loadFailed ? (
        <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={prewarm.retry} />
      ) : (
        <>
          {showSearch ? (
            <TextField label="Search categories" placeholder="Search categories" value={query} onChangeText={setQuery} />
          ) : null}
          {options.length > 0 ? (
            <OptionList options={options} selectedKey={selectedId ?? ''} label="Category" onSelect={(id) => onPick(id as CategoryId)} />
          ) : q !== '' ? (
            <Text
              style={{
                textAlign: 'center',
                paddingVertical: space[20],
                color: colors.n600,
                fontSize: type.caption.size,
                lineHeight: type.caption.lineHeight,
              }}
            >
              {`No categories match “${query.trim()}”.`}
            </Text>
          ) : null}
          <View>
            <Pressable accessibilityRole="button" onPress={() => onCreate(query.trim())} style={{ minHeight: 48, justifyContent: 'center' }}>
              <Text style={{ color: colors.acc600, fontSize: type.bodyStrong.size, lineHeight: type.bodyStrong.lineHeight, fontWeight: '600' }}>
                + Create a new category
              </Text>
            </Pressable>
          </View>
        </>
      )}
    </BottomSheet>
  );
}
