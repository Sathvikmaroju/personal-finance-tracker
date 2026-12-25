import { useCallback, useEffect, useRef, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { View } from 'react-native';
import type { Account } from '../../../domain/entities';
import { storageError } from '../../../domain/errors';
import { accountIconForSubtype } from '../../../domain/icons';
import { Button } from '../../components/Button';
import { InlineAlert } from '../../components/InlineAlert';
import { Row, RowGroup } from '../../components/RowGroup';
import type { SettingsStackParamList } from '../../navigation/routes';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { balanceText, SUBTYPE_LABEL } from '../../viewmodels/accountsModel';
import { useAddSheet } from '../add/AddSheetHost';
import { Intro, ScreenBody, Section } from '../../components/ScreenParts';

type Step = 1 | 2 | 3;

/**
 * `navigation` is the Settings stack's prop for the `Onboarding` route. `onFinish` is optional: it runs once the
 * onboarding flag is safe (written, or already true), just before Home opens. The first-launch gate uses it to
 * leave onboarding.
 */
type Props = Pick<NativeStackScreenProps<SettingsStackParamList, 'Onboarding'>, 'navigation'> & {
  onFinish?: () => void;
};

/** The height of an empty list's single blank row (the list of bills is empty until Phase 5). */
const EMPTY_LIST_HEIGHT = 56;

interface Listed {
  account: Account;
  sub: string;
  amountLabel: string;
}

/**
 * S-31 Onboarding (BD-37, D-06a): three steps, each with "Skip this". Step 1 lists the accounts as they stand and opens
 * the account editor. Step 2 is the intro and an empty list: bills arrive in Phase 5, so it has no "Add a bill".
 * Step 3 records one expense through the add sheet; "Skip this" becomes "Done" once the sheet reports a saved entry.
 * Finishing returns the Settings stack to its root, opens Home, and writes `onboardingDone` only when it is still
 * false, so a replay from Settings changes no data.
 */
export function OnboardingScreen({ navigation, onFinish }: Props) {
  const { accounts, preferences } = useServices();
  const addSheet = useAddSheet();
  const [step, setStep] = useState<Step>(1);
  const [listed, setListed] = useState<Listed[]>([]);
  const [recorded, setRecorded] = useState(false);
  const [notice, setNotice] = useState<string | undefined>();
  const finishing = useRef(false);

  const loadAccounts = useCallback(async () => {
    try {
      const [items, prefs] = await Promise.all([accounts.listWithBalances(false), preferences.get()]);
      setListed(
        items
          .filter((i) => !i.account.isSystem)
          .map(({ account, balance }) => {
            const shown = balanceText(account, balance, prefs.hideAll);
            return { account, sub: `${SUBTYPE_LABEL[account.subtype]} · ${shown.amount}`, amountLabel: shown.amountLabel ?? shown.amount };
          }),
      );
    } catch {
      // The list is a convenience here: a failed read leaves it as it was, and Skip still works (D-06a).
    }
  }, [accounts, preferences]);

  // Load on mount, and again when the account editor returns here with a change.
  useEffect(() => {
    void loadAccounts();
    return navigation.addListener('focus', () => void loadAccounts());
  }, [loadAccounts, navigation]);

  const finish = async () => {
    if (finishing.current) return;
    finishing.current = true;
    setNotice(undefined);
    try {
      if (!(await preferences.get()).onboardingDone) {
        const result = await preferences.setOnboardingDone();
        if (!result.ok) {
          setNotice(result.error.message);
          return;
        }
      }
      onFinish?.();
      // Back to the Settings root first, so reopening Settings later does not show onboarding again.
      navigation.popToTop();
      // The tab names are not routes of this stack, so the call goes up to the tab navigator.
      (navigation as unknown as { navigate: (name: string, params?: object) => void }).navigate('HomeTab', { screen: 'Home' });
    } catch {
      setNotice(storageError('write_failed').message);
    } finally {
      finishing.current = false;
    }
  };

  const skip = step === 3 ? () => void finish() : () => setStep((step + 1) as Step);

  return (
    <ScreenBody>
      <StepIndicator step={step} />
      {notice !== undefined ? <InlineAlert>{notice}</InlineAlert> : null}

      {step === 1 ? (
        <>
          <Intro>What do you have right now? Nothing here is guessed for you, and you can skip any of it.</Intro>
          {listed.length > 0 ? (
            <Section title="Your accounts">
              <RowGroup>
                {listed.map(({ account, sub, amountLabel }) => (
                  <Row
                    key={account.id}
                    title={account.name}
                    sub={sub}
                    accessibilityLabel={`${account.name}, ${SUBTYPE_LABEL[account.subtype]} · ${amountLabel}`}
                    iconName={accountIconForSubtype(account.subtype)}
                    chevron
                    onPress={() => navigation.navigate('AccountEditor', { accountId: account.id })}
                  />
                ))}
              </RowGroup>
            </Section>
          ) : null}
          <Button label="Add another account" variant="secondary" onPress={() => navigation.navigate('AccountEditor')} />
          <Button label="Next — what repeats" onPress={() => setStep(2)} />
        </>
      ) : null}

      {step === 2 ? (
        <>
          <Intro>
            What repeats every month? Rent, phone, anything you already know. The app never pays or assumes these — it only reminds you.
          </Intro>
          <RowGroup>
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ minHeight: EMPTY_LIST_HEIGHT }} />
          </RowGroup>
          <Button label="Next — record one thing" onPress={() => setStep(3)} />
        </>
      ) : null}

      {step === 3 ? (
        <>
          <Intro>Record the last thing you spent money on: type the amount, tap a category, then Save.</Intro>
          <Button label="Record something now" onPress={() => addSheet.open({ chip: 'Spent' }, { onSaved: () => setRecorded(true) })} />
          <Button label="Start again from step 1" variant="text" onPress={() => setStep(1)} />
        </>
      ) : null}

      {step === 3 && recorded ? (
        <Button label="Done" onPress={() => void finish()} />
      ) : (
        <Button label="Skip this" variant="text" onPress={skip} />
      )}
    </ScreenBody>
  );
}

/** The 3-step indicator (P1-38, ND-7): one label, "Step N of 3", so a screen reader gets one stop. */
function StepIndicator({ step }: { step: Step }) {
  const { colors, radius } = useTheme();
  return (
    <View accessible accessibilityLabel={`Step ${step} of 3`} style={{ flexDirection: 'row', gap: 6 }}>
      {([1, 2, 3] as const).map((n) => (
        <View
          key={n}
          style={{ flex: 1, height: 6, borderRadius: radius.sm, backgroundColor: n <= step ? colors.acc600 : colors.sunken }}
        />
      ))}
    </View>
  );
}
