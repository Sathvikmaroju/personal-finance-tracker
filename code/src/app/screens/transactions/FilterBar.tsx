import { useRef, useState, type RefObject } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type HostInstance } from 'react-native';
import type { Account, Category, CategoryId } from '../../../domain/entities';
import type { IsoDate } from '../../../domain/time';
import { Icon } from '../../components/Icon';
import { PressOverlay } from '../../components/PressOverlay';
import { useTheme } from '../../theme/ThemeProvider';
import { radiusFull } from '../../theme/tokens';
import {
  CHOOSE_MONTH,
  KIND_CHIPS,
  PERIOD_CHIPS,
  categoryRowA11y,
  categoryRowLabel,
  chosenMonth,
  hasNarrowing,
  monthLabel,
  type FilterPatch,
  type FilterState,
} from '../../viewmodels/filterModel';
import { AccountFilterSheet, CategoryFilterSheet, MonthSheet, PayeeFilterSheet } from './FilterSheets';

type Sheet = 'month' | 'category' | 'account' | 'payee';

type Props = {
  filter: FilterState;
  searchText: string;
  onSearchText: (text: string) => void;
  onClearSearch: () => void;
  onPatch: (change: FilterPatch) => void;
  onClearAll: () => void;
  today: IsoDate;
  /** Every category by id, system ones too: the category row names the chosen one. */
  categories: ReadonlyMap<string, Category>;
  /** Every user account, archived ones included, in display order. */
  accounts: readonly Account[];
  payeeName: string | null;
  onPayeeName: (name: string | null) => void;
};

/**
 * S-07 and S-10: the search field with the category row, the chips, and the active filters with "Clear all".
 * Prototype 174-187 and `txListVals` 4362-4385. It is the list's header; the summary line stays the sticky element.
 * There is no amount-range control (G-65).
 */
export function FilterBar({ filter, searchText, onSearchText, onClearSearch, onPatch, onClearAll, today, categories, accounts, payeeName, onPayeeName }: Props) {
  const { space } = useTheme();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const close = () => setSheet(null);
  const monthRef = useRef<HostInstance>(null);
  const categoryRef = useRef<HostInstance>(null);
  const accountRef = useRef<HostInstance>(null);
  const payeeRef = useRef<HostInstance>(null);

  const month = chosenMonth(filter.period);
  const categoryName = filter.categoryId === undefined ? undefined : categories.get(filter.categoryId)?.name;
  const accountName = filter.accountId === undefined ? undefined : accounts.find((a) => a.id === filter.accountId)?.name;
  const hasArchived = accounts.some((a) => a.isArchived);
  const pickable = accounts.filter((a) => !a.isArchived || filter.includeArchived === true || a.id === filter.accountId);
  const removable = filter.accountId !== undefined || filter.payeeId !== undefined;

  return (
    <View style={{ paddingHorizontal: space[16], paddingTop: space[8], paddingBottom: space[4], gap: space[8] }}>
      <View style={[styles.searchRow, { gap: space[8] }]}>
        <SearchField value={searchText} onChange={onSearchText} onClear={onClearSearch} />
        <CategoryRow
          label={categoryRowLabel(categoryName)}
          a11y={categoryRowA11y(categoryName)}
          chosen={categoryName !== undefined}
          onPress={() => setSheet('category')}
          buttonRef={categoryRef}
        />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space[8], paddingBottom: space[2] }}>
        {PERIOD_CHIPS.map((p) => (
          <Chip
            key={p.period}
            label={p.label}
            selected={filter.period === p.period}
            onPress={() => {
              if (filter.period !== p.period) onPatch({ period: p.period });
            }}
          />
        ))}
        <Chip
          label={month === null ? CHOOSE_MONTH : monthLabel(month)}
          hint="Opens the month chooser"
          selected={month !== null}
          onPress={() => setSheet('month')}
          buttonRef={monthRef}
        />
        {KIND_CHIPS.map((k) => (
          <Chip key={k.kind} label={k.label} selected={filter.kind === k.kind} onPress={() => onPatch({ kind: filter.kind === k.kind ? null : k.kind })} />
        ))}
        <Chip label="Filter by account" selected={false} onPress={() => setSheet('account')} buttonRef={accountRef} />
        <Chip label="Filter by payee" selected={false} onPress={() => setSheet('payee')} buttonRef={payeeRef} />
        {hasArchived ? (
          <Chip
            label="Include archived"
            role="switch"
            selected={filter.includeArchived === true}
            onPress={() => onPatch({ includeArchived: filter.includeArchived === true ? null : true })}
          />
        ) : null}
      </ScrollView>

      {removable || hasNarrowing(filter) ? (
        <View style={[styles.active, { gap: space[8] }]}>
          {filter.accountId !== undefined ? (
            <Chip
              label={`${accountName ?? 'Account'} ×`}
              a11yLabel={`Remove filter, ${accountName ?? 'Account'}`}
              selected
              onPress={() => onPatch({ accountId: null })}
            />
          ) : null}
          {filter.payeeId !== undefined ? (
            <Chip
              label={`${payeeName ?? 'Payee'} ×`}
              a11yLabel={`Remove filter, ${payeeName ?? 'Payee'}`}
              selected
              onPress={() => {
                onPatch({ payeeId: null });
                onPayeeName(null);
              }}
            />
          ) : null}
          {hasNarrowing(filter) ? <Chip label="Clear all" selected={false} onPress={onClearAll} /> : null}
        </View>
      ) : null}

      <MonthSheet
        visible={sheet === 'month'}
        today={today}
        selected={month}
        returnFocusTo={monthRef}
        onClose={close}
        onPick={(key) => {
          onPatch({ period: { month: key } });
          close();
        }}
      />
      <CategoryFilterSheet
        visible={sheet === 'category'}
        selectedId={(filter.categoryId as CategoryId | undefined) ?? null}
        returnFocusTo={categoryRef}
        onClose={close}
        onPick={(id) => {
          onPatch({ categoryId: id });
          close();
        }}
      />
      <AccountFilterSheet
        visible={sheet === 'account'}
        accounts={pickable}
        selectedId={filter.accountId ?? null}
        returnFocusTo={accountRef}
        onClose={close}
        onPick={(id) => {
          onPatch({ accountId: id });
          close();
        }}
      />
      <PayeeFilterSheet
        visible={sheet === 'payee'}
        selectedId={filter.payeeId ?? null}
        returnFocusTo={payeeRef}
        onClose={close}
        onPick={(payee) => {
          onPatch({ payeeId: payee === null ? null : payee.id });
          onPayeeName(payee === null ? null : payee.name);
          close();
        }}
      />
    </View>
  );
}

/** Prototype 176: 48 dp, `surface` fill, 1 dp border; a clear button shows once there is text (C-26). Focus draws the 2 dp ring. */
function SearchField({ value, onChange, onClear }: { value: string; onChange: (text: string) => void; onClear: () => void }) {
  const { colors, type, radius, space } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.search}>
      <View style={{ margin: -2, borderWidth: 2, borderColor: focused ? colors.acc600 : 'transparent', borderRadius: radius.md + 2 }}>
        <TextInput
          accessibilityLabel="Search transactions"
          placeholder="Search payee, note or amount"
          placeholderTextColor={colors.n500}
          value={value}
          onChangeText={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          style={{
            minHeight: 48,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface,
            borderRadius: radius.md,
            paddingLeft: space[16],
            paddingRight: value === '' ? space[16] : 48,
            color: colors.n800,
            fontSize: type.body.size,
          }}
        />
      </View>
      {value === '' ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          onPress={onClear}
          style={[styles.clear, { right: space[2] }]}
        >
          {({ pressed }) => (
            <>
              <PressOverlay pressed={pressed} radius={24} />
              <Icon name="close" size={18} color={colors.n600} strokeWidth={1.8} />
            </>
          )}
        </Pressable>
      )}
    </View>
  );
}

/** Prototype 177-180: the category row, up to 140 dp wide, name cut with an ellipsis. */
function CategoryRow({
  label,
  a11y,
  chosen,
  onPress,
  buttonRef,
}: {
  label: string;
  a11y: string;
  chosen: boolean;
  onPress: () => void;
  buttonRef: RefObject<HostInstance | null>;
}) {
  const { colors, type, radius, space } = useTheme();
  return (
    <Pressable
      ref={buttonRef}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      style={[styles.category, { gap: space[8], paddingHorizontal: space[12], borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md }]}
    >
      {({ pressed }) => (
        <>
          <PressOverlay pressed={pressed} radius={radius.md} />
          <Text style={{ flexShrink: 1, fontSize: type.body.size, lineHeight: type.body.lineHeight, color: chosen ? colors.n800 : colors.n600 }}>
            {label}
          </Text>
          <Icon name="chevron_right" size={14} color={colors.n400} strokeWidth={2} />
        </>
      )}
    </Pressable>
  );
}

/** Prototype 4364-4367: a 48 dp pill. Selected is `acc100` fill, `acc600` border and ink, and bolder (never colour alone). */
function Chip({
  label,
  a11yLabel,
  hint,
  selected,
  onPress,
  role = 'button',
  buttonRef,
}: {
  /** What the chip shows. */
  label: string;
  /** What a screen reader says when it differs from the visible text. */
  a11yLabel?: string;
  hint?: string;
  selected: boolean;
  onPress: () => void;
  role?: 'button' | 'switch';
  buttonRef?: RefObject<HostInstance | null>;
}) {
  const { colors, type, space } = useTheme();
  return (
    <Pressable
      ref={buttonRef}
      accessibilityRole={role}
      accessibilityLabel={a11yLabel ?? label}
      accessibilityHint={hint}
      accessibilityState={role === 'switch' ? { checked: selected } : { selected }}
      onPress={onPress}
      style={[
        styles.chip,
        {
          paddingHorizontal: space[16], borderColor: selected ? colors.acc600 : colors.border, backgroundColor: selected ? colors.acc100 : colors.surface, borderRadius: radiusFull },
      ]}
    >
      {({ pressed }) => (
        <>
          <PressOverlay pressed={pressed} radius={radiusFull} />
          <Text
            style={{
              fontSize: type.caption.size,
              fontWeight: selected ? '700' : '500',
              color: selected ? colors.acc600 : colors.n600,
            }}
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  searchRow: { flexDirection: 'row', flexWrap: 'wrap' },
  search: { flex: 1, minWidth: 160 },
  clear: { position: 'absolute', top: 0, bottom: 0, width: 48, alignItems: 'center', justifyContent: 'center' },
  category: {
    flex: 0,
    flexShrink: 0,
    minHeight: 48,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  active: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { minHeight: 48, borderWidth: 1, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' },
});
