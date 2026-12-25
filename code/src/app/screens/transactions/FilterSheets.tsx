import { useEffect, useMemo, useState, type RefObject } from 'react';
import { Text, View, type HostInstance } from 'react-native';
import type { Account, AccountId, CategoryId } from '../../../domain/entities';
import type { Payee } from '../../../domain/payees';
import { BottomSheet } from '../../components/BottomSheet';
import { EmptyState } from '../../components/EmptyState';
import { OptionList, type Option } from '../../components/OptionList';
import { TextField } from '../../components/TextField';
import { useServices, usePrewarm } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { categoryGroups, monthChoices, paymentsLabel } from '../../viewmodels/filterModel';
import { SEARCH_ABOVE } from '../add/CategoryPickerSheet';
import { LOAD_FAILED } from '../../components/ScreenParts';

/**
 * The sheets of the filter bar (S-10): Choose month, Filter by category, Filter by account and Filter by payee. All use
 * the option-list pattern of the prototype (721-743); each pick calls `onPick` and the bar closes the sheet.
 */

type Opener = { returnFocusTo?: RefObject<HostInstance | null> };

/** The payee sheet shows this many payees (prototype 2742: the first 12). */
const PAYEE_LIMIT = 12;

/** ND-4: "Choose month" has no prototype layout. One single-select list of months, newest first. */
export function MonthSheet({
  visible,
  today,
  selected,
  onPick,
  onClose,
  returnFocusTo,
}: Opener & { visible: boolean; today: string; selected: string | null; onPick: (month: string) => void; onClose: () => void }) {
  const choices = useMemo(() => monthChoices(today, selected), [today, selected]);
  return (
    <BottomSheet visible={visible} title="Choose a month" onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      <OptionList
        options={choices.map((c) => ({ key: c.key, label: c.label }))}
        selectedKey={selected ?? ''}
        label="Month"
        onSelect={onPick}
      />
    </BottomSheet>
  );
}

function GroupHeading({ children }: { children: string }) {
  const { colors, type, space } = useTheme();
  return (
    <Text
      accessibilityRole="header"
      style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight, fontWeight: '600', paddingHorizontal: space[2] }}
    >
      {children}
    </Text>
  );
}

const ALL_KEY = '__all__';

/**
 * S-10: the filter variant of the category picker (prototype `filtercat`, 2735-2740): "Every category", then the
 * spending list, then the money-in list, each A to Z (BD-47). It reads the pre-warmed cache. No "create" row.
 */
export function CategoryFilterSheet({
  visible,
  selectedId,
  onPick,
  onClose,
  returnFocusTo,
}: Opener & { visible: boolean; selectedId: CategoryId | null; onPick: (id: CategoryId | null) => void; onClose: () => void }) {
  const { colors, type, space } = useTheme();
  const prewarm = usePrewarm();
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (visible) setQuery('');
  }, [visible]);

  const all = useMemo(() => categoryGroups(prewarm.categories, ''), [prewarm.categories]);
  const showSearch = all.spending.length + all.moneyIn.length > SEARCH_ABOVE;
  const q = showSearch ? query : '';
  const { spending, moneyIn } = useMemo(() => categoryGroups(prewarm.categories, q), [prewarm.categories, q]);
  const options = (list: typeof spending, withSub: boolean): Option[] =>
    list.map((c) => ({ key: c.id, label: c.name, sub: withSub ? (c.essentialDefault ? 'Must-pay' : 'Flexible') : undefined }));
  const loadFailed = prewarm.error && prewarm.categories.length === 0;
  const none = spending.length === 0 && moneyIn.length === 0;

  return (
    <BottomSheet visible={visible} title="Filter by category" onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      {loadFailed ? (
        <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={prewarm.retry} />
      ) : (
        <>
          {showSearch ? <TextField label="Search categories" placeholder="Search categories" value={query} onChangeText={setQuery} /> : null}
          <OptionList
            options={[{ key: ALL_KEY, label: 'Every category' }]}
            selectedKey={selectedId === null ? ALL_KEY : ''}
            label="Category scope"
            onSelect={() => onPick(null)}
          />
          {spending.length > 0 ? (
            <View style={{ gap: space[8] }}>
              <GroupHeading>Spending</GroupHeading>
              <OptionList options={options(spending, true)} selectedKey={selectedId ?? ''} label="Spending categories" onSelect={(id) => onPick(id as CategoryId)} />
            </View>
          ) : null}
          {moneyIn.length > 0 ? (
            <View style={{ gap: space[8] }}>
              <GroupHeading>Money in</GroupHeading>
              <OptionList options={options(moneyIn, false)} selectedKey={selectedId ?? ''} label="Money in categories" onSelect={(id) => onPick(id as CategoryId)} />
            </View>
          ) : null}
          {none && q.trim() !== '' ? (
            <Text
              style={{ textAlign: 'center', paddingVertical: space[20], color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}
            >
              {`No categories match “${query.trim()}”.`}
            </Text>
          ) : null}
        </>
      )}
    </BottomSheet>
  );
}

/** G-65: the account filter. "Every account", then the accounts in display order. */
export function AccountFilterSheet({
  visible,
  accounts,
  selectedId,
  onPick,
  onClose,
  returnFocusTo,
}: Opener & { visible: boolean; accounts: readonly Account[]; selectedId: AccountId | null; onPick: (id: AccountId | null) => void; onClose: () => void }) {
  const options: Option[] = [{ key: ALL_KEY, label: 'Every account' }, ...accounts.map((a) => ({ key: a.id, label: a.name }))];
  return (
    <BottomSheet visible={visible} title="Filter by account" onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      <OptionList options={options} selectedKey={selectedId ?? ALL_KEY} label="Account" onSelect={(key) => onPick(key === ALL_KEY ? null : (key as AccountId))} />
    </BottomSheet>
  );
}

/** Prototype `filterpayee` (2741-2744): "Everyone", then the payees with "{n} payments". */
export function PayeeFilterSheet({
  visible,
  selectedId,
  onPick,
  onClose,
  returnFocusTo,
}: Opener & { visible: boolean; selectedId: string | null; onPick: (payee: { id: string; name: string } | null) => void; onClose: () => void }) {
  const { payees } = useServices();
  const [list, setList] = useState<readonly Payee[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Read when the sheet opens: the pre-warm cache holds only the six used last.
  useEffect(() => {
    if (!visible) return undefined;
    let active = true;
    setFailed(false);
    payees.recent(PAYEE_LIMIT).then(
      (rows) => {
        if (active) setList(rows);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [visible, payees, attempt]);

  const options: Option[] = [
    { key: ALL_KEY, label: 'Everyone' },
    ...(list ?? []).map((p) => ({ key: p.id, label: p.name, sub: paymentsLabel(p.timesUsed) })),
  ];
  return (
    <BottomSheet visible={visible} title="Filter by payee" onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      {failed && list === null ? (
        <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => setAttempt((n) => n + 1)} />
      ) : (
        <OptionList
          options={options}
          selectedKey={selectedId ?? ALL_KEY}
          label="Payee"
          onSelect={(key) => {
            const hit = list?.find((p) => p.id === key);
            onPick(key === ALL_KEY || hit === undefined ? null : { id: hit.id, name: hit.name });
          }}
        />
      )}
    </BottomSheet>
  );
}
