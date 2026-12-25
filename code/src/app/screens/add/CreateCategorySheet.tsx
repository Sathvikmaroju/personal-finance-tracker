import { useEffect, useRef, useState, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, View, type HostInstance } from 'react-native';
import type { CategoryId, CategoryKind } from '../../../domain/entities';
import { storageError } from '../../../domain/errors';
import { ICON_KEYS, type IconKey } from '../../../domain/icons';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { PressOverlay } from '../../components/PressOverlay';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/ToastHost';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { categoryNameState, createButtonLabel, takenCategoryNames } from '../../viewmodels/categoryCreateModel';

/** The prototype's 12 pickable icons (2437 `icons`): the first 12 keys, `food` to `other`. */
const PICKABLE_ICONS: readonly IconKey[] = ICON_KEYS.slice(0, 12);
const ICON_COLUMNS = 6;
/** BD-15: a name is 1 to 40 characters. The service checks it too. */
const NAME_MAX = 40;

const CLASH = 'You already have a category with that name — pick another.';
const KIND_LINE: Record<CategoryKind, string> = {
  in: 'For money you receive. Your entry is kept and this category is chosen for it.',
  out: 'For money you spend, counted as flexible. Your entry is kept and this category is chosen for it.',
};

type Props = {
  visible: boolean;
  /** Set by the add sheet's chip: Spent makes a money-out category, Received a money-in one. */
  kind: CategoryKind;
  /** The name to start from (what was typed in the picker's search). */
  initialName: string;
  /** "Back to all categories", the close button and a swipe: back to the picker, nothing created. */
  onBack: () => void;
  /** Called once the category exists, before the toast. The add sheet chooses it. */
  onCreated: (id: CategoryId) => void;
  /** The control that opened the flow (the All tile): focus goes back to it when this sheet closes (doc 25 §8). */
  returnFocusTo?: RefObject<HostInstance | null>;
};

/**
 * S-04 inline create (prototype 899-917, 2429-2456): a name and an icon; the kind comes from the add sheet's chip
 * (G-32). The create button states are the Settings screen's (`categoryCreateModel`). A create shows no Undo (BD-53).
 */
export function CreateCategorySheet({ visible, kind, initialName, onBack, onCreated, returnFocusTo }: Props) {
  const { colors, type, space, radius } = useTheme();
  const { categories } = useServices();
  const toast = useToast();
  const [name, setName] = useState(initialName);
  const [icon, setIcon] = useState<IconKey>('other');
  const [error, setError] = useState<string | undefined>();
  const [taken, setTaken] = useState<ReadonlySet<string>>(new Set());
  const busy = useRef(false);

  // Each opening starts from the typed name, the default icon and no old error; the used names are read again.
  useEffect(() => {
    if (!visible) return;
    setName(initialName);
    setIcon('other');
    setError(undefined);
    let active = true;
    categories
      .list({ includeSystem: true })
      .then((all) => {
        if (active) setTaken(takenCategoryNames(all));
      })
      .catch(() => {}); // the service's `category_name_used` is the backstop
    return () => {
      active = false;
    };
    // `initialName` is read when the sheet opens, not on each later change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, categories]);

  const trimmed = name.trim();
  const nameState = categoryNameState(name, taken);
  const ready = nameState === 'ready';

  const create = async () => {
    if (!ready || busy.current) return;
    busy.current = true;
    setError(undefined);
    try {
      // A money-out category starts flexible, as the kind line says; money in has no flags (BD-20).
      const result = await categories.create({ name, icon, kind, essentialDefault: false, repeatingDefault: false });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      onCreated(result.value);
      toast.show(`${trimmed} created and chosen`); // BD-53: no Undo
    } catch {
      // The cause is dropped on purpose: an error message could echo user data (doc 20 §3).
      setError(storageError('write_failed').message);
    } finally {
      busy.current = false;
    }
  };

  const rows: IconKey[][] = [];
  for (let i = 0; i < PICKABLE_ICONS.length; i += ICON_COLUMNS) rows.push(PICKABLE_ICONS.slice(i, i + ICON_COLUMNS));

  return (
    <BottomSheet visible={visible} title="New category" onRequestClose={onBack} returnFocusTo={returnFocusTo}>
      <TextField
        label="Category name"
        placeholder="Name it, e.g. Pets"
        value={name}
        onChangeText={(text) => {
          setName(text);
          setError(undefined);
        }}
        error={error ?? (nameState === 'taken' ? CLASH : undefined)}
        maxLength={NAME_MAX}
        returnKeyType="done"
        onSubmitEditing={() => void create()}
      />
      <View accessibilityRole="radiogroup" accessibilityLabel="Icon" style={{ gap: space[8] }}>
        <Text
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight, fontWeight: '600' }}
        >
          Icon
        </Text>
        {rows.map((cells, r) => (
          <View key={r} style={[styles.iconRow, { gap: space[8] }]}>
            {cells.map((key) => {
              const selected = key === icon;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="radio"
                  accessibilityLabel={`Icon: ${key.replace(/_/g, ' ')}`}
                  accessibilityState={{ checked: selected }}
                  onPress={() => setIcon(key)}
                  style={[
                    styles.iconTile,
                    {
                      borderRadius: radius.md,
                      borderColor: selected ? colors.acc600 : colors.border,
                      backgroundColor: selected ? colors.acc100 : colors.surface,
                    },
                  ]}
                >
                  {({ pressed }) => (
                    <>
                      <PressOverlay pressed={pressed} radius={radius.md} />
                      <Icon name={key} size={20} color={selected ? colors.acc600 : colors.n600} />
                    </>
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{KIND_LINE[kind]}</Text>
      <View style={{ gap: space[8] }}>
        <Button label={createButtonLabel(nameState, name, 'Type a name first')} disabled={!ready} onPress={() => void create()} />
        <Button label="Back to all categories" variant="secondary" onPress={onBack} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  iconRow: { flexDirection: 'row' },
  iconTile: { flex: 1, minWidth: 0, minHeight: 48, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
