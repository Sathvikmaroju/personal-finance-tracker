/**
 * Developer harness (phase-1 Task 14): one button that records a test expense through the
 * services and shows it read back. Not a product screen. It does no arithmetic, and it shows
 * every amount through `formatMoney`.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { AppServices } from '../../application/createServices';
import { storageError, validationError } from '../../domain/errors';
import { paise } from '../../domain/money';
import { formatMoney } from '../format/money';

const ACCOUNT_NAME = 'Harness bank';

interface Shown {
  readBack: string;
  balance: string;
}

/** Records the test expense. Returns what to show, or the message of the first failure. */
async function recordTestExpense(services: AppServices): Promise<{ shown: Shown } | { message: string }> {
  let account = (await services.accounts.listActive()).find((a) => a.name === ACCOUNT_NAME);
  if (account === undefined) {
    const created = await services.accounts.create({ name: ACCOUNT_NAME, subtype: 'bank', openingBalance: paise(100000) });
    if (!created.ok) return { message: created.error.message };
    account = (await services.accounts.listActive()).find((a) => a.id === created.value);
  }
  const category = (await services.categories.list({ kind: 'out' }))[0];
  if (account === undefined || category === undefined) return { message: validationError('categoryId', 'category_required').message };

  const recorded = await services.transactions.record({
    chip: 'Spent',
    amount: paise(34000),
    date: services.clock.today(),
    accountId: account.id,
    categoryId: category.id,
  });
  if (!recorded.ok) return { message: recorded.error.message };
  const row = await services.transactions.get(recorded.value);
  if (!row.ok) return { message: row.error.message };
  const balance = await services.accounts.balance(account.id);
  if (!balance.ok) return { message: balance.error.message };
  return {
    shown: {
      readBack: `Read back: ${row.value.kind} ${formatMoney(row.value.amount)} on ${row.value.date}`,
      balance: `${ACCOUNT_NAME} balance: ${formatMoney(balance.value)}`,
    },
  };
}

export function HarnessScreen({ services }: { services: AppServices }): React.JSX.Element {
  const [shown, setShown] = useState<Shown | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onPress() {
    setBusy(true);
    try {
      const outcome = await recordTestExpense(services);
      if ('shown' in outcome) {
        setShown(outcome.shown);
        setMessage(null);
      } else {
        setShown(null);
        setMessage(outcome.message);
      }
    } catch {
      // A rejected service call: show the plain message, never the raw error (it could echo user data).
      setShown(null);
      setMessage(storageError('write_failed').message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.container}>
      <Pressable accessibilityRole="button" disabled={busy} onPress={onPress} style={styles.button}>
        <Text>Record a test expense</Text>
      </Pressable>
      {shown !== null && (
        <>
          <Text>{shown.readBack}</Text>
          <Text>{shown.balance}</Text>
        </>
      )}
      {message !== null && <Text accessibilityRole="alert">{message}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', gap: 12 },
  button: { padding: 12, borderWidth: 1, borderRadius: 8 },
});
