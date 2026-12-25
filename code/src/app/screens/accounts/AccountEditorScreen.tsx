import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Text, View } from 'react-native';
import type { AccountWithBalance } from '../../../application/accountService';
import type { Account, AccountSubtype } from '../../../domain/entities';
import { constraintViolation, storageError, validationError, type DomainError } from '../../../domain/errors';
import { accountIconForSubtype } from '../../../domain/icons';
import { isMaskedBalance } from '../../../domain/masking';
import { ZERO_MONEY, absMoney, isNegative, isZero, negateMoney, type Money } from '../../../domain/money';
import { parseAmountInput } from '../../../domain/calculator';
import { ACCOUNT_NAME_MAX, charLength, classForSubtype } from '../../../domain/validation/accountRules';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { DueDayPicker } from '../../components/DueDayPicker';
import { EmptyState } from '../../components/EmptyState';
import { OptionList } from '../../components/OptionList';
import { Row, RowGroup } from '../../components/RowGroup';
import { SwitchRow } from '../../components/SwitchRow';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/ToastHost';
import { formatBalance, formatMoneyRow, MASKED, MASKED_LABEL } from '../../format/money';
import type { HomeStackParamList, SettingsStackParamList } from '../../navigation/routes';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { SUBTYPE_LABEL } from '../../viewmodels/accountsModel';
import { typedFromMoney } from '../../viewmodels/addSheetModel';
import { useAddSheet } from '../add/AddSheetHost';
import { Intro, LOAD_FAILED, ScreenBody, Section } from '../settings/settingsParts';

/** `AccountEditor` is registered in both the Home and Settings stacks (OQ-8); the params are the same. */
type Props =
  | NativeStackScreenProps<SettingsStackParamList, 'AccountEditor'>
  | NativeStackScreenProps<HomeStackParamList, 'AccountEditor'>;
type Nav = Pick<Props['navigation'], 'goBack' | 'setOptions'>;

type Class = 'asset' | 'owed';

const KIND_OPTIONS = [
  { key: 'asset', label: 'Money you have', sub: 'Bank, cash, wallet, savings' },
  { key: 'owed', label: 'Money you owe', sub: 'Credit card' },
] as const;

/** G-35: the subtypes of each class. Loan is hidden while loans are deferred (D-03c, EX-07). */
const SUBTYPES: Record<Class, readonly AccountSubtype[]> = {
  asset: ['bank', 'cash', 'upi_wallet', 'savings'],
  owed: ['card'],
};

const typeOptions = (cls: Class) =>
  SUBTYPES[cls].map((s) => ({ key: s, label: SUBTYPE_LABEL[s], iconName: accountIconForSubtype(s) }));

const balanceTitle = (cls: Class) => (cls === 'owed' ? 'Amount currently owed' : 'Balance right now');
const balanceSub = (cls: Class) => (cls === 'owed' ? 'Your latest statement figure' : 'Count it or read it off the app');

/** Shown when no name or balance is ready yet (prototype 4054). */
const NAME_AND_BALANCE = 'Name it and set a balance';
const PRIVACY_NOTE_TAIL = 'still counts in every total. Only its own balance and amounts are hidden on screen.';
/** Prototype 4081: the note names the account once it is private. */
const privacyNote = (privateName?: string) => `${privateName ?? 'A private balance'} ${PRIVACY_NOTE_TAIL}`;

type Balance = { kind: 'empty' } | { kind: 'bad' } | { kind: 'ok'; amount: Money };

/**
 * What the balance field holds. Digits, one dot and two decimals go through the domain parser; grouping commas and
 * spaces are ignored; a leading minus makes an overdrawn asset (BD-30: the service refuses it for a card).
 */
function parseBalance(text: string): Balance {
  const clean = text.replace(/[\s,]/g, '');
  if (clean === '') return { kind: 'empty' };
  const negative = /^[-−]/.test(clean);
  const parsed = parseAmountInput(negative ? clean.slice(1) : clean);
  if (parsed === null) return { kind: 'bad' };
  return { kind: 'ok', amount: negative && !isZero(parsed) ? negateMoney(parsed) : parsed };
}

/** The message for a name that cannot be used, or undefined. `taken` holds lower-cased names of the other active accounts. */
function nameProblem(trimmed: string, taken: ReadonlySet<string>): string | undefined {
  if (charLength(trimmed) > ACCOUNT_NAME_MAX) return validationError('name', 'name_length').message;
  if (trimmed !== '' && taken.has(trimmed.toLowerCase())) return validationError('name', 'name_taken').message;
  return undefined;
}

/** Where a service refusal shows: under the field it is about, else as a general line and a toast. */
type FormErrors = { name?: string; balance?: string; dueDay?: string; general?: string };
function placeError(error: DomainError): FormErrors {
  const { rule, message } = error;
  if (rule === 'name_taken' || rule === 'name_length') return { name: message };
  if (rule === 'start_shape' || rule === 'start_locked' || rule === 'start_duplicate') return { balance: message };
  if (rule === 'due_day_required' || rule === 'due_day_range') return { dueDay: message };
  return { general: message };
}

/** The names of the other active accounts, lower-cased, for the "taken" state (T-96). The service stays the backstop. */
function useTakenNames(exceptName?: string): ReadonlySet<string> {
  const { accounts } = useServices();
  const [taken, setTaken] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    let active = true;
    accounts
      .listActive()
      .then((all) => {
        if (!active) return;
        const own = exceptName?.trim().toLowerCase();
        setTaken(new Set(all.map((a) => a.name.trim().toLowerCase()).filter((n) => n !== own)));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [accounts, exceptName]);
  return taken;
}

/** A field heading: the title and its sub line (prototype 4051), above a `TextField` that carries the accessible name. */
function FieldLabel({ title, sub }: { title: string; sub?: string }) {
  const { colors, type } = useTheme();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={{ color: colors.n900, fontSize: type.body.size, lineHeight: type.body.lineHeight, fontWeight: '500' }}>{title}</Text>
      {sub !== undefined ? (
        <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{sub}</Text>
      ) : null}
    </View>
  );
}

function BalanceField({
  cls,
  value,
  onChange,
  error,
}: {
  cls: Class;
  value: string;
  onChange: (text: string) => void;
  error?: string;
}) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space[8] }}>
      <FieldLabel title={balanceTitle(cls)} sub={balanceSub(cls)} />
      <TextField
        label={balanceTitle(cls)}
        accessibilityHint={balanceSub(cls)}
        placeholder="0"
        // An asset may open overdrawn, so it needs a minus sign; a card takes an amount owed of zero or more.
        keyboardType={cls === 'owed' ? 'decimal-pad' : 'numeric'}
        value={value}
        onChangeText={onChange}
        error={error}
      />
    </View>
  );
}

function NameField({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (text: string) => void;
  error?: string;
}) {
  return (
    <TextField
      label="Account name"
      placeholder="Name it, e.g. Salary bank"
      value={value}
      onChangeText={onChange}
      error={error}
      returnKeyType="done"
    />
  );
}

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

function Notice({ children }: { children: string }) {
  const { colors, type } = useTheme();
  return (
    <Text accessibilityRole="alert" style={{ color: colors.att, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
      {children}
    </Text>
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
}

function EditAccount({ accountId, navigation }: { accountId: string; navigation: Nav }) {
  const { accounts, transactionQuery, preferences } = useServices();
  const [loaded, setLoaded] = useState<Loaded | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const found: AccountWithBalance | undefined = (await accounts.listWithBalances(true)).find((a) => a.account.id === accountId);
      if (found === undefined) {
        setLoaded(null);
      } else {
        const [{ count }, prefs] = await Promise.all([
          transactionQuery.summary({ accountId, period: 'all', includeArchived: true }),
          preferences.get(),
        ]);
        setLoaded({ account: found.account, balance: found.balance, count, hideAll: prefs.hideAll });
        navigation.setOptions({ title: found.account.name });
      }
      setFailed(false);
    } catch {
      // A rejected read: a plain message and Retry, never the raw error (doc 20 §3).
      setFailed(true);
    }
  }, [accounts, transactionQuery, preferences, accountId, navigation]);

  useEffect(() => {
    void load();
  }, [load]);

  if (failed) {
    return (
      <ScreenBody>
        <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void load()} />
      </ScreenBody>
    );
  }
  if (loaded === undefined) return <ScreenBody>{null}</ScreenBody>;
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
  const { account, balance, count, hideAll } = loaded;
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
        setErrors(placed);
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
  // Money in or out to reach zero: out of a positive balance, into an overdrawn or owed one.
  const moveIt = () =>
    addSheet.open({
      chip: 'Moved',
      ...(isNegative(balance) ? { toId: account.id } : { fromId: account.id }),
      amount: absMoney(balance),
    });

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
      {dirty ? (
        <Button
          label={reason ?? 'Save changes'}
          disabled={reason !== undefined}
          softDisabled={emptyName && reason === undefined}
          onPress={() => (emptyName ? setErrors({ name: validationError('name', 'name_length').message }) : void save())}
        />
      ) : null}
      {!zeroBalance && !archived ? (
        <MoveBanner
          title={`Move the remaining ${masked ? MASKED : formatMoneyRow(absMoney(balance), 'none')} first`}
          titleLabel={masked ? `Move the remaining ${MASKED_LABEL} first` : undefined}
          onMove={moveIt}
        />
      ) : null}
      {archived ? (
        <Button label="Bring this account back" variant="secondary" onPress={() => void bringBack()} />
      ) : (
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
    </ScreenBody>
  );
}
