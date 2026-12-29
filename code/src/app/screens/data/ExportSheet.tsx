import { useEffect, useRef, useState, type RefObject } from 'react';
import { Text, View, type HostInstance } from 'react-native';
import type { ExportScope } from '../../../application/csvService';
import { storageError, type DomainError } from '../../../domain/errors';
import type { IsoDate } from '../../../domain/time';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { DueDateSheet } from '../../components/DueDateSheet';
import { InlineAlert } from '../../components/InlineAlert';
import { OptionList } from '../../components/OptionList';
import { Progress } from '../../components/Progress';
import { Row, RowGroup } from '../../components/RowGroup';
import { formatDate } from '../../format/dates';
import { useServices } from '../../ServicesContext';
import { currentTransactionFilter } from '../../state/currentTransactionFilter';
import { useTheme } from '../../theme/ThemeProvider';

type Kind = ExportScope['kind'];
type Field = 'from' | 'to';

/** The copy of brief §5.3 (NC7-22 to NC7-36, NC7-138, NC7-139, NC7-5). */
const TITLE = 'Export a spreadsheet';
const OPTIONS = [
  { key: 'all', label: 'Everything' },
  { key: 'filter', label: 'Current filter' },
  { key: 'period', label: 'A period' },
];
const WHAT: Readonly<Record<Kind, string>> = {
  all: 'Five CSV files: transactions, accounts, categories, payees and regular bills. They hold exact amounts, names and notes, private accounts included. Keep them somewhere private.',
  filter:
    'Transactions that match the filter on the Transactions screen. With no filter, that is all of them. The other four files are complete.',
  period:
    'Transactions from these dates only. The other four files are complete. Money that came back may not import without its purchase.',
};
const NOT_HERE = 'Spending limits, balance checks, bill history and settings are only in a backup file.';
const FOLDER_HINT = 'Choose or create a folder. Android may not allow some folders.';
const PARTIAL_HINT = 'Some files may already be in the folder.';
const FIELD_LABEL: Readonly<Record<Field, string>> = { from: 'From', to: 'To' };
/** A write can fail after some of the five files were written. */
const WRITE_RULES: ReadonlySet<string> = new Set(['file_write_failed', 'storage_full', 'folder_refused']);
/** Earlier than any entry: a period has no lower limit of its own. */
const EARLIEST: IsoDate = '1900-01-01';

const saved = (rows: number) => `Saved five files with ${rows} transaction${rows === 1 ? '' : 's'}.`;
const noop = () => {};

type Props = {
  visible: boolean;
  onClose: () => void;
  /** The row that opened the sheet: focus goes back to it on close (doc 25 §8). */
  returnFocusTo?: RefObject<HostInstance | null>;
};

interface Failure {
  message: string;
  /** True when files may have been written before the refusal. */
  partial: boolean;
}

/**
 * "Export a spreadsheet" (brief §5.3, ND7-5, S-28, P1-37): a scope, the lines that say what the files hold, the folder
 * picker, then the count of what was written. While the write runs, nothing on the sheet acts (ND7-1).
 */
export function ExportSheet({ visible, onClose, returnFocusTo }: Props) {
  const { portability, recovery, clock } = useServices();
  const { colors, type, space } = useTheme();
  const [kind, setKind] = useState<Kind>('all');
  const [dates, setDates] = useState<Record<Field, IsoDate | null>>({ from: null, to: null });
  const [picking, setPicking] = useState<Field | null>(null);
  /** The field picked last. It outlives `picking`, so focus can go back to it as the date sheet closes (doc 25 §8). */
  const [lastPicked, setLastPicked] = useState<Field>('from');
  const [busy, setBusy] = useState(false);
  /** True while the folder picker is open: the sheet must not close before the picker covers it (ND7-1). */
  const [choosing, setChoosing] = useState(false);
  const [rows, setRows] = useState<number | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  /** True from the press to the end of the export, the picker included: a second press does nothing. */
  const running = useRef(false);
  const fields: Record<Field, RefObject<HostInstance | null>> = { from: useRef(null), to: useRef(null) };
  const today = clock.today();
  const { from, to } = dates;

  // However the sheet was hidden, the next opening starts afresh.
  useEffect(() => {
    if (visible) return;
    setKind('all');
    setDates({ from: null, to: null });
    setPicking(null);
    setRows(null);
    setFailure(null);
  }, [visible]);

  const blocked =
    kind !== 'period'
      ? null
      : from === null || to === null
        ? 'Choose both dates'
        : from > to
          ? 'The first date must be on or before the last date'
          : null;

  const scope = (): ExportScope =>
    kind === 'all'
      ? { kind }
      : kind === 'filter'
        ? { kind, filter: currentTransactionFilter() }
        : { kind, from: from!, to: to! };

  const refuse = (error: DomainError, written: boolean) =>
    setFailure({ message: error.message, partial: written && WRITE_RULES.has('rule' in error ? error.rule : '') });

  async function run() {
    if (running.current) return;
    running.current = true;
    setFailure(null);
    setChoosing(true);
    try {
      const folder = await recovery!.pickFolder();
      if (!folder.ok) return refuse(folder.error, false);
      // Cancelled: nothing changes (ND7-2).
      if (folder.value === null) return;
      setBusy(true);
      const written = await portability!.csv.exportCsv(scope(), folder.value);
      if (!written.ok) return refuse(written.error, true);
      setRows(written.value.rows);
    } catch {
      // Plain words only, never the exception (doc 18 §5).
      refuse(storageError('write_failed'), false);
    } finally {
      running.current = false;
      setChoosing(false);
      setBusy(false);
    }
  }

  const note = (text: string) => (
    <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{text}</Text>
  );

  const dateRow = (field: Field) => {
    const value = dates[field];
    const shown = value === null ? null : formatDate(value, today, { relative: false });
    return (
      <Row
        title={FIELD_LABEL[field]}
        amount={shown ?? 'Choose'}
        textValue
        chevron
        accessibilityLabel={`${FIELD_LABEL[field]}, ${shown ?? 'not chosen'}`}
        rowRef={fields[field]}
        onPress={() => {
          if (busy) return;
          setLastPicked(field);
          setPicking(field);
        }}
      />
    );
  };

  return (
    <>
      <BottomSheet
        visible={visible && picking === null}
        title={TITLE}
        onRequestClose={choosing || busy ? noop : onClose}
        returnFocusTo={returnFocusTo}
        footer={
          rows === null ? (
            <Button label={blocked ?? 'Export'} disabled={busy || blocked !== null} onPress={() => void run()} />
          ) : (
            <Button label="Done" onPress={onClose} />
          )
        }
      >
        <View style={{ gap: space[12] }}>
          {rows === null ? (
            <>
              <OptionList
                label={TITLE}
                options={OPTIONS}
                selectedKey={kind}
                onSelect={(key) => {
                  if (busy) return;
                  setKind(key as Kind);
                  setFailure(null);
                }}
              />
              {kind === 'period' ? (
                <RowGroup>
                  {dateRow('from')}
                  {dateRow('to')}
                </RowGroup>
              ) : null}
              <Text style={{ color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{WHAT[kind]}</Text>
              {note(NOT_HERE)}
              {note(FOLDER_HINT)}
            </>
          ) : null}
          {/* Outside the branches, so one live region holds the running line and then the result. */}
          <Progress line={busy ? 'Exporting…' : null}>
            {rows !== null ? (
              <Text style={{ color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{saved(rows)}</Text>
            ) : null}
          </Progress>
          {rows === null && failure !== null ? (
            <View style={{ gap: space[8] }}>
              <InlineAlert>{failure.message}</InlineAlert>
              {failure.partial ? note(PARTIAL_HINT) : null}
            </View>
          ) : null}
        </View>
      </BottomSheet>
      <DueDateSheet
        visible={visible && picking !== null}
        title={picking === null ? undefined : FIELD_LABEL[picking]}
        anyDay
        value={picking === null ? null : dates[picking]}
        min={EARLIEST}
        max={today}
        onPick={(date) => {
          setDates((d) => ({ ...d, [picking!]: date }));
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
        returnFocusTo={fields[lastPicked]}
      />
    </>
  );
}
