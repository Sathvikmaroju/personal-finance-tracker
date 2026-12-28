import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Text, View } from 'react-native';
import type { Account, AccountSubtype, CommitmentId } from '../../../domain/entities';
import { constraintViolation, storageError, validationError, type DomainError } from '../../../domain/errors';
import { accountIconForSubtype } from '../../../domain/icons';
import { isMaskedBalance } from '../../../domain/masking';
import { ZERO_MONEY, absMoney, isNegative, isZero, negateMoney, type Money } from '../../../domain/money';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { DueDayPicker } from '../../components/DueDayPicker';
import { EmptyState } from '../../components/EmptyState';
import { LoadingSkeleton } from '../../components/LoadingSkeleton';
import { OptionList } from '../../components/OptionList';
import { Row, RowGroup } from '../../components/RowGroup';
import { SwitchRow } from '../../components/SwitchRow';
import { useToast } from '../../components/ToastHost';
import { formatBalance, formatMoneyRow, MASKED, MASKED_LABEL } from '../../format/money';
import type { HomeStackParamList, SettingsStackParamList } from '../../navigation/routes';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { SUBTYPE_LABEL } from '../../viewmodels/accountsModel';
import { typedFromMoney } from '../../viewmodels/addSheetModel';
import { useAddSheet } from '../add/AddSheetHost';
import { Intro, LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import {
  BalanceField,
  NameField,
  Notice,
  SUBTYPES,
  nameProblem,
  parseBalance,
  placeError,
  typeOptions,
  useTakenNames,
  type Class,
  type FormErrors,
} from './accountFormParts';
import { BalanceCheckSheet } from './BalanceCheckSheet';

/** `AccountEditor` is registered in both the Home and Settings stacks (OQ-8); the params are the same. */
type Props =
  | NativeStackScreenProps<SettingsStackParamList, 'AccountEditor'>
  | NativeStackScreenProps<HomeStackParamList, 'AccountEditor'>;
/** `Bill` is reached from the Home, Reports and Settings stacks (Task 27 registers it on all of them). */
type Nav = Pick<Props['navigation'], 'goBack' | 'setOptions' | 'addListener'> &
  Pick<NativeStackScreenProps<SettingsStackParamList, 'AccountEditor'>['navigation'], 'navigate'>;

const KIND_OPTIONS = [
  { key: 'asset', label: 'Money you have', sub: 'Bank, cash, wallet, savings' },
  { key: 'owed', label: 'Money you owe', sub: 'Credit card' },
] as const;

/** Shown when no name or balance is ready yet (prototype 4054). */
const NAME_AND_BALANCE = 'Name it and set a balance';
const PRIVACY_NOTE_TAIL = 'still counts in every total. Only its own balance and amounts are hidden on screen.';
/** Prototype 4081: the note names the account once it is private. */
const privacyNote = (privateName?: string) => `${privateName ?? 'A private balance'} ${PRIVACY_NOTE_TAIL}`;


function PrivacySection({
  value,
  onValueChange,
  accountName,
}: {
  value: boolean;
  onValueChange: (on: boolean) => void;
  /** Set on the edit screen: a private account's note starts with its name. */
  accountName?: string;
}) {
  const { colors, type } = useTheme();
  return (
    <Section title="Privacy">
      <RowGroup>
        <SwitchRow
          title="Keep this balance private"
          sub={value ? 'Counted in totals, hidden on screen' : 'Shown everywhere, like the others'}
          value={value}
          onValueChange={onValueChange}
        />
      </RowGroup>
      <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{privacyNote(value ? accountName : undefined)}</Text>
    </Section>
  );
}

/**
 * S-13 "Add an account" and the account editor, one route: `AccountEditor` with no `accountId` creates (prototype
 * `scr_newaccount` 4035), with one edits (`scr_editaccount` 4076). Every rule is the service's: the screen shows its
 * messages inline and never throws.
 */
export function AccountEditorScreen({ navigation, route }: Props) {
  const accountId = route.params?.accountId;
  return accountId === undefined ? (
    <NewAccount navigation={navigation} />
  ) : (
    <EditAccount accountId={accountId} navigation={navigation} />
  );
}

function NewAccount({ navigation }: { navigation: Nav }) {
  const { accounts } = useServices();
  const toast = useToast();
  const [cls, setCls] = useState<Class>('asset');
  const [subtype, setSubtype] = useState<AccountSubtype>('bank');
  const [name, setName] = useState('');
  const [balanceText, setBalanceText] = useState('');
  const [confirmedZero, setConfirmedZero] = useState(false);
  const [dueDay, setDueDay] = useState<number | null>(null);
  const [counts, setCounts] = useState(false); // BD-23: Savings starts out of Money available
  const [isPrivate, setIsPrivate] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const taken = useTakenNames();
  const busy = useRef(false);

  const trimmed = name.trim();
  const balance = parseBalance(balanceText);
  const zero = balance.kind === 'empty' || (balance.kind === 'ok' && isZero(balance.amount));
  const nameError = nameProblem(trimmed, taken);
  const owed = cls === 'owed';

  // The first reason Save is not ready, which is also the button's label (FX-26).
  let reason: string | undefined;
  if (trimmed === '') reason = NAME_AND_BALANCE;
  else if (nameError !== undefined) reason = nameError;
  else if (balance.kind === 'bad') reason = validationError('openingBalance', 'amount_positive').message;
  else if (zero && !confirmedZero) reason = NAME_AND_BALANCE;
  else if (owed && dueDay === null) reason = validationError('dueDay', 'due_day_required').message;

  const chooseKind = (key: string) => {
    const next = key as Class;
    if (next === cls) return;
    setCls(next);
    setSubtype(SUBTYPES[next][0]);
    setCounts(false);
    setDueDay(null);
    setErrors({});
  };

  const create = async () => {
    if (reason !== undefined || busy.current || balance.kind === 'bad') return;
    busy.current = true;
    setErrors({});
    try {
      const result = await accounts.create({
        name,
        subtype,
        icon: accountIconForSubtype(subtype),
        openingBalance: balance.kind === 'ok' ? balance.amount : ZERO_MONEY,
        ...(owed && dueDay !== null ? { dueDay } : {}),
        ...(subtype === 'savings' ? { countsAsAvailable: counts } : {}),
        isPrivate,
      });
      if (!result.ok) {
        setErrors(placeError(result.error));
        if (placeError(result.error).general !== undefined) toast.show(result.error.message);
        return;
      }
      toast.show(`${trimmed} added`);
      navigation.goBack();
    } catch {
      setErrors({ general: storageError('write_failed').message });
    } finally {
      busy.current = false;
    }
  };

  return (
    <ScreenBody>
      <Intro>A starting balance is required. It is recorded as its own dated entry and never counts as income.</Intro>
      <Section title="Kind">
        <OptionList options={KIND_OPTIONS} selectedKey={cls} label="Kind" onSelect={chooseKind} />
      </Section>
      <Section title="Type">
        <OptionList
          options={typeOptions(cls)}
          selectedKey={subtype}
          label="Type"
          onSelect={(key) => {
            setSubtype(key as AccountSubtype);
            setCounts(false);
          }}
        />
      </Section>
      <Section title="Details">
        <NameField
          value={name}
          onChange={(text) => {
            setName(text);
            setErrors((e) => ({ ...e, name: undefined, general: undefined }));
          }}
          error={nameError ?? errors.name}
        />
        <BalanceField
          cls={cls}
          value={balanceText}
          onChange={(text) => {
            setBalanceText(text);
            setErrors((e) => ({ ...e, balance: undefined, general: undefined }));
          }}
          error={balance.kind === 'bad' ? validationError('openingBalance', 'amount_positive').message : errors.balance}
        />
        {zero ? (
          <RowGroup>
            <Row
              title="Confirm it really is zero"
              sub="Zero is never assumed for you"
              role="switch"
              checked={confirmedZero}
              amount={confirmedZero ? 'Confirmed' : 'Confirm'}
              onPress={() => setConfirmedZero((v) => !v)}
            />
          </RowGroup>
        ) : null}
        {subtype === 'savings' ? (
          <RowGroup>
            <SwitchRow title="Counts in Money available" value={counts} onValueChange={setCounts} />
          </RowGroup>
        ) : null}
      </Section>
      {owed ? (
        <Section title="Payment due day">
          <DueDayPicker
            value={dueDay}
            onChange={(day) => {
              setDueDay(day);
              setErrors((e) => ({ ...e, dueDay: undefined }));
            }}
          />
          {errors.dueDay !== undefined ? <Notice>{errors.dueDay}</Notice> : null}
        </Section>
      ) : null}
      <PrivacySection value={isPrivate} onValueChange={setIsPrivate} />
      {errors.general !== undefined ? <Notice>{errors.general}</Notice> : null}
      <Button label={reason ?? `Add ${trimmed}`} disabled={reason !== undefined} onPress={() => void create()} />
    </ScreenBody>
  );
}

interface Loaded {
  account: Account;
  balance: Money;
  /** The entries the user made: the starting entry is not counted. */
  count: number;
  /** The Hide all switch (D-05e). */
  hideAll: boolean;
  /** The other side of "Move it somewhere": the first other active asset in display order (BD-41 fallback). */
  counterId: Account['id'] | undefined;
  /** The first active bill that uses the account: it cannot be archived at any balance (P5-11, PL5-21). */
  billId: CommitmentId | undefined;
}

function EditAccount({ accountId, navigation }: { accountId: string; navigation: Nav }) {
  const { accounts, transactionQuery, preferences, commitments } = useServices();
  const [loaded, setLoaded] = useState<Loaded | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      // The accounts table gives the account; only its own rows give its balance (no other account's rows are read).
      const all = await accounts.listUser(true);
      const found = all.find((a) => a.id === accountId);
      if (found === undefined) {
        setLoaded(null);
      } else {
        const [{ count }, prefs, balance, bills] = await Promise.all([
          transactionQuery.summary({ accountId, period: 'all', includeArchived: true }),
          preferences.get(),
          accounts.balance(accountId),
          commitments.list(),
        ]);
        if (!balance.ok) {
          setLoaded(null); // deleted between the two reads
        } else {
          const counterId = all.find((a) => a.id !== accountId && !a.isArchived && a.class === 'asset')?.id;
          const billId = bills.find(
            ({ commitment: c }) => c.isActive && (c.accountId === accountId || c.toAccountId === accountId),
          )?.commitment.id;
          setLoaded({ account: found, balance: balance.value, count, hideAll: prefs.hideAll, counterId, billId });
          navigation.setOptions({ title: found.name });
        }
      }
      setFailed(false);
    } catch {
      // A rejected read: a plain message and Retry, never the raw error (doc 20 §3).
      setFailed(true);
    }
  }, [accounts, transactionQuery, preferences, commitments, accountId, navigation]);

  // Again on return: "See the bill" may have moved or turned off the bill.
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
  if (loaded === undefined) return <LoadingSkeleton bars={[['30%', 18], ['100%', 56], ['30%', 18], ['100%', 56], ['100%', 48]]} />;
  if (loaded === null) {
    return (
      <ScreenBody>
        <EmptyState variant="plain" message="That account could not be found" />
      </ScreenBody>
    );
  }
  return <EditForm loaded={loaded} navigation={navigation} reload={load} />;
}

/** The Move-it banner (prototype 4090): attention fill, a title, the reason and one action. */
function MoveBanner({ title, titleLabel, onMove }: { title: string; titleLabel?: string; onMove: () => void }) {
  const { colors, type, radius, space } = useTheme();
  return (
    <View style={{ backgroundColor: colors.attBg, borderRadius: radius.md, padding: space[16], gap: space[12] }}>
      <View style={{ gap: space[4] }}>
        <Text style={{ color: colors.att, fontSize: type.body.size, lineHeight: type.body.lineHeight, fontWeight: '600' }} accessibilityLabel={titleLabel}>
          {title}
        </Text>
        <Text style={{ color: colors.att, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
          An account can only be archived at zero. Otherwise that money would disappear from your totals with nothing to explain it.
        </Text>
      </View>
      <Button label="Move it somewhere" variant="secondary" onPress={onMove} />
    </View>
  );
}

function EditForm({ loaded, navigation, reload }: { loaded: Loaded; navigation: Nav; reload: () => Promise<void> }) {
  const { accounts } = useServices();
  const toast = useToast();
  const addSheet = useAddSheet();
  const { colors, type } = useTheme();
  const { account, balance, count, hideAll, counterId, billId } = loaded;
  const masked = isMaskedBalance(account, hideAll);
  const cls = account.class as Class;
  const archived = account.isArchived;
  const startEditable = !archived && count === 0;
  const owed = cls === 'owed';

  // What the starting balance reads as now: the amount owed, or the signed balance (it is the only entry, EX-08).
  const opening = owed ? negateMoney(balance) : balance;
  const openingText = (isNegative(opening) ? '-' : '') + typedFromMoney(absMoney(opening));

  const [name, setName] = useState(account.name);
  const [balanceText, setBalanceText] = useState(openingText);
  const [dueDay, setDueDay] = useState<number | null>(account.dueDay);
  const [counts, setCounts] = useState(account.countsAsAvailable);
  const [errors, setErrors] = useState<FormErrors>({});
  const [deleting, setDeleting] = useState(false);
  // `opening` keys the check sheet, so each opening starts empty; 0 means it was never opened.
  const [check, setCheck] = useState({ visible: false, opening: 0 });
  const taken = useTakenNames(account.name);
  const busy = useRef(false);

  const trimmed = name.trim();
  const parsed = parseBalance(balanceText);
  const nameError = nameProblem(trimmed, taken);
  const savings = account.subtype === 'savings';

  const nameChanged = trimmed !== account.name;
  const dueChanged = owed && dueDay !== account.dueDay;
  const countsChanged = savings && counts !== account.countsAsAvailable;
  const balanceChanged = startEditable && parsed.kind === 'ok' && parsed.amount !== opening;
  const dirty = !archived && (nameChanged || dueChanged || countsChanged || balanceChanged);

  // An emptied name keeps the "Save changes" label: the create label does not fit an edit. Pressing it shows the
  // service message (BD-15) instead of writing.
  const emptyName = trimmed === '';
  let reason: string | undefined;
  if (nameError !== undefined) reason = nameError;
  else if (startEditable && parsed.kind !== 'ok') reason = validationError('openingBalance', 'amount_positive').message;
  else if (owed && dueDay === null) reason = validationError('dueDay', 'due_day_required').message;

  /** Runs one write. A refusal shows inline and as a toast when it belongs to no field; a rejection says the write failed. */
  const write = async (run: () => Promise<{ ok: true } | { ok: false; error: DomainError }>): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    setErrors({});
    try {
      const result = await run();
      if (!result.ok) {
        const placed = placeError(result.error);
        // A bill refusal shows as its own notice after the reload, so it is not repeated as the general line.
        setErrors(result.error.rule === 'account_has_active_bills' ? {} : placed);
        if (placed.general !== undefined) toast.show(result.error.message);
        return false;
      }
      return true;
    } catch {
      const message = storageError('write_failed').message;
      setErrors({ general: message });
      toast.show(message);
      return false;
    } finally {
      busy.current = false;
    }
  };

  const save = async () => {
    if (!dirty || reason !== undefined) return;
    const ok = await write(() =>
      accounts.update(account.id, {
        expectedUpdatedAt: account.updatedAt,
        ...(nameChanged ? { name } : {}),
        ...(dueChanged && dueDay !== null ? { dueDay } : {}),
        ...(countsChanged ? { countsAsAvailable: counts } : {}),
        ...(balanceChanged && parsed.kind === 'ok' ? { openingBalance: parsed.amount } : {}),
      }),
    );
    if (ok) navigation.goBack();
  };

  const togglePrivate = async (on: boolean) => {
    const ok = await write(() => accounts.update(account.id, { expectedUpdatedAt: account.updatedAt, isPrivate: on }));
    if (ok) toast.show(on ? `${account.name} is now private` : `${account.name} is shown everywhere again`);
    await reload();
  };

  const archive = async () => {
    let remaining = false;
    const ok = await write(async () => {
      const result = await accounts.archive(account.id);
      if (result.ok && result.value.kind === 'requiresBalanceMove') remaining = true;
      return result.ok ? { ok: true as const } : result;
    });
    if (ok && !remaining) {
      toast.show(`${account.name} archived`);
      navigation.goBack();
      return;
    }
    await reload();
  };

  const bringBack = async () => {
    if (await write(() => accounts.unarchive(account.id))) toast.show(`${account.name} brought back`);
    await reload();
  };

  const remove = async () => {
    setDeleting(false);
    if (await write(() => accounts.delete(account.id))) {
      toast.show(`${account.name} deleted`);
      navigation.goBack();
    } else {
      await reload();
    }
  };

  const zeroBalance = isZero(balance);
  const shownBalance = masked ? MASKED : owed ? formatMoneyRow(absMoney(balance), 'none') : formatBalance(cls, balance).text;
  const balanceLabel = masked ? MASKED_LABEL : undefined;
  // To reach zero the sign of the balance decides (brief §5.9): out of a positive one, into a negative one.
  // With no other asset only this account's side is preset. The app never archives by itself.
  const moveIt = () => {
    const [fromId, toId] = isNegative(balance) ? [counterId, account.id] : [account.id, counterId];
    addSheet.open({ chip: 'Moved', fromId, toId, amount: absMoney(balance) }, { onSaved: () => void reload() });
  };

  const sections: ReactNode = (
    <>
      <PrivacySection value={account.isPrivate} onValueChange={(on) => void togglePrivate(on)} accountName={account.name} />
      <Section title="Account">
        {archived ? (
          <RowGroup>
            <Row title={account.name} sub={SUBTYPE_LABEL[account.subtype]} iconName={accountIconForSubtype(account.subtype)} />
            <Row title={owed ? 'Owed right now' : 'Balance right now'} amount={shownBalance} amountLabel={balanceLabel} />
            <Row title="Transactions" amount={String(count)} />
            {owed ? <Row title="Payment due day" amount={account.dueDay === null ? undefined : `Day ${account.dueDay}`} /> : null}
          </RowGroup>
        ) : (
          <>
            <NameField
              value={name}
              onChange={(text) => {
                setName(text);
                setErrors((e) => ({ ...e, name: undefined, general: undefined }));
              }}
              error={nameError ?? errors.name}
            />
            <RowGroup>
              <Row title="Type" amount={SUBTYPE_LABEL[account.subtype]} />
              {startEditable ? null : <Row title={owed ? 'Owed right now' : 'Balance right now'} amount={shownBalance} amountLabel={balanceLabel} />}
              <Row title="Transactions" amount={String(count)} />
            </RowGroup>
            {startEditable ? (
              <BalanceField
                cls={cls}
                value={balanceText}
                onChange={(text) => {
                  setBalanceText(text);
                  setErrors((e) => ({ ...e, balance: undefined, general: undefined }));
                }}
                error={parsed.kind === 'bad' ? validationError('openingBalance', 'amount_positive').message : errors.balance}
              />
            ) : (
              <Notice>{constraintViolation('start_locked').message}</Notice>
            )}
            {/* The way out of a locked start (S-13): under the notice, or under the field when a save is refused. */}
            {!startEditable || errors.balance === constraintViolation('start_locked').message ? (
              <Button label="Check this balance" variant="secondary" onPress={() => setCheck((c) => ({ visible: true, opening: c.opening + 1 }))} />
            ) : null}
            {savings ? (
              <RowGroup>
                <SwitchRow title="Counts in Money available" value={counts} onValueChange={setCounts} />
              </RowGroup>
            ) : null}
          </>
        )}
      </Section>
      {owed && !archived ? (
        <Section title="Payment due day">
          <DueDayPicker
            value={dueDay}
            onChange={(day) => {
              setDueDay(day);
              setErrors((e) => ({ ...e, dueDay: undefined }));
            }}
          />
          {errors.dueDay !== undefined ? <Notice>{errors.dueDay}</Notice> : null}
        </Section>
      ) : null}
    </>
  );

  return (
    <ScreenBody>
      <Intro>
        {archived
          ? 'This account is archived. Its history is intact, but it cannot be chosen for new entries.'
          : 'Archiving keeps every past transaction and removes the account from new entries.'}
      </Intro>
      {sections}
      {errors.general !== undefined ? <Notice>{errors.general}</Notice> : null}
      {!archived && billId !== undefined ? (
        <>
          <Notice>{constraintViolation('account_has_active_bills').message}</Notice>
          <Button label="See the bill" variant="text" onPress={() => navigation.navigate('Bill', { commitmentId: billId })} />
        </>
      ) : null}
      {dirty ? (
        <Button
          label={reason ?? 'Save changes'}
          disabled={reason !== undefined}
          softDisabled={emptyName && reason === undefined}
          onPress={() => (emptyName ? setErrors({ name: validationError('name', 'name_length').message }) : void save())}
        />
      ) : null}
      {!zeroBalance && !archived && billId === undefined ? (
        <MoveBanner
          title={`Move the remaining ${masked ? MASKED : formatMoneyRow(absMoney(balance), 'none')} first`}
          titleLabel={masked ? `Move the remaining ${MASKED_LABEL} first` : undefined}
          onMove={moveIt}
        />
      ) : null}
      {archived ? (
        <Button label="Bring this account back" variant="secondary" onPress={() => void bringBack()} />
      ) : billId !== undefined ? null : (
        <Button
          label={zeroBalance ? 'Archive this account' : 'Archiving needs a zero balance'}
          variant="secondary"
          disabled={!zeroBalance}
          onPress={() => void archive()}
        />
      )}
      {count === 0 && !archived ? (
        <Button label="Delete this account" variant="secondary" onPress={() => setDeleting(true)} />
      ) : null}
      <BottomSheet
        visible={deleting}
        title={`Delete ${account.name}?`}
        onRequestClose={() => setDeleting(false)}
        footer={<Button label="Delete" variant="destructive" onPress={() => void remove()} />}
      >
        <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>
          This account has nothing but its starting entry, so nothing is lost. Accounts with history can only be archived.
        </Text>
      </BottomSheet>
      {check.opening > 0 ? (
        <BalanceCheckSheet
          key={check.opening}
          visible={check.visible}
          accountId={account.id}
          onClose={() => setCheck((c) => ({ ...c, visible: false }))}
          onDone={() => void reload()}
        />
      ) : null}
    </ScreenBody>
  );
}
