import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { EmptyState } from '../../components/EmptyState';
import { Row, RowGroup } from '../../components/RowGroup';
import { Intro, LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import type { SettingsStackParamList } from '../../navigation/routes';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { SKELETON_DELAY_MS } from '../../viewmodels/screenState';

type Props = NativeStackScreenProps<SettingsStackParamList, 'Limitations'>;

/** Seasons and year-on-year need this many complete months (doc 11 S-19). */
const SEASON_MONTHS = 24;

/**
 * "What this cannot do" (prototype 4269-4280, doc 11 S-19, brief 5.9). Seven rows; the loan-interest row is deferred
 * with loans (D-03c). Rows are plain text (P2-08).
 */
export function LimitationsScreen({ navigation }: Props) {
  const { reports } = useServices();
  const [months, setMonths] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  const [showSkeleton, setShowSkeleton] = useState(false);
  /** A newer load makes every older answer stale. */
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    try {
      const count = await reports.completeMonths();
      if (mine !== generation.current) return;
      setMonths(count);
      setFailed(false);
    } catch {
      // A rejected read: a plain message and Retry, never the raw error (doc 20 §3).
      if (mine === generation.current) setFailed(true);
    }
  }, [reports]);

  // Load on mount, and again on return.
  useEffect(() => {
    void load();
    return navigation.addListener('focus', () => void load());
  }, [load, navigation]);

  // A back-dated save from the add button changes the month count and fires no focus event.
  useReloadOnWrite(navigation, () => void load());

  const waiting = months === null && !failed;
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
          <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void load()} />
        </View>
      </ScreenBody>
    );
  }
  if (months === null) return <ScreenBody>{showSkeleton ? <LimitationsSkeleton /> : null}</ScreenBody>;

  return (
    <ScreenBody>
      <Intro>What this app cannot do. Stated here rather than discovered later.</Intro>
      <Section title="Known limits">
        <RowGroup>
          <Row title="One currency" sub="Rupees only" />
          <Row
            title="Money sent somewhere untracked is never valued"
            sub="It is recorded at what you put in, not what it is worth now"
          />
          <Row title="Comparisons need three good months" sub="Before that you get facts, not comparisons" />
          {months < SEASON_MONTHS ? (
            <Row
              title="No seasons or year-on-year yet"
              sub={`That needs ${SEASON_MONTHS} complete months — ${SEASON_MONTHS - months} to go.`}
            />
          ) : null}
          <Row
            title="App lock is not encryption"
            sub="It keeps people out of the app, not out of the file. The app cannot recover access."
          />
          <Row
            title="A private balance is hidden on screen only"
            sub="It still counts in every total. Turn the account's private switch, or Hide all, off to see the value again. Backups and CSV files hold the exact values."
          />
          <Row title="Completeness depends on you" sub="Which is exactly what the balance check is for" />
        </RowGroup>
      </Section>
    </ScreenBody>
  );
}

/** The loading shape of the screen: the intro, the section heading and the card of rows. */
function LimitationsSkeleton() {
  const { colors, space, radius } = useTheme();
  const bar = (width: `${number}%`, height: number) => (
    <View style={{ width, height, borderRadius: radius.sm, backgroundColor: colors.sunken }} />
  );
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ gap: space[8] }}>
      {bar('85%', 22)}
      {bar('30%', 18)}
      {bar('100%', 320)}
    </View>
  );
}
