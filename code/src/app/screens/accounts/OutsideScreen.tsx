import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SYSTEM_IDS } from '../../../domain/entities';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { LoadingSkeleton } from '../../components/LoadingSkeleton';
import { Row, RowGroup } from '../../components/RowGroup';
import { LOAD_FAILED, Section } from '../../components/ScreenParts';
import type { HomeStackParamList } from '../../navigation/routes';
import { useBottomClearance } from '../../navigation/TabBarHeight';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { buildOutsideModel, type OutsideSectionModel } from '../../viewmodels/outsideModel';
import { useAddSheet } from '../add/AddSheetHost';

/** Route `Outside` of the Home stack (header "Somewhere else", no params). */
type Props = {
  navigation: Pick<NativeStackNavigationProp<HomeStackParamList, 'Outside'>, 'navigate' | 'addListener' | 'isFocused'>;
};

/**
 * "Somewhere else" (brief §5.4, EX-06): one section per label, never a total across labels (MT-5). Reloads on focus and
 * after a write made while it is open. A failed read shows an inline error with Retry; nothing here throws.
 */
export function OutsideScreen({ navigation }: Props) {
  const { accounts, transactionQuery, clock } = useServices();
  const { open } = useAddSheet();
  const { colors, type, space } = useTheme();
  const bottomClearance = useBottomClearance();
  const [sections, setSections] = useState<OutsideSectionModel[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  /** A newer load makes every older answer stale. */
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    try {
      // Archived accounts too: their moves stay in the history and still need a name.
      const [summaries, list] = await Promise.all([transactionQuery.outsideLabels(), accounts.listUser(true)]);
      if (mine !== generation.current) return;
      setSections(buildOutsideModel(summaries, new Map(list.map((a) => [a.id, a] as const)), clock.today()));
      setLoadFailed(false);
    } catch {
      // The cause is a storage failure; the user gets plain words and Retry (doc 18 §5), never an exception.
      if (mine === generation.current) setLoadFailed(true);
    }
  }, [accounts, transactionQuery, clock]);

  useEffect(() => {
    void load();
    return navigation.addListener('focus', () => void load());
  }, [load, navigation]);

  useReloadOnWrite(navigation, () => void load());

  if (loadFailed) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }} accessibilityLiveRegion="assertive">
        <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void load()} />
      </View>
    );
  }
  if (sections === null) return <LoadingSkeleton bars={[['55%', 18], ['100%', 112], ['100%', 48]]} />;

  const note = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: space[16], paddingBottom: bottomClearance + space[16], gap: space[24] }}
    >
      <View style={{ gap: space[4] }}>
        <Text accessibilityRole="header" style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
          Put in, somewhere untracked
        </Text>
        <Text style={note}>What you put in, not what it is worth now. This app never values anything.</Text>
      </View>

      {sections.length === 0 ? <Text style={note}>Nothing has been put somewhere untracked yet.</Text> : null}
      {sections.map((section) => (
        <Section key={section.key} title={section.title} aside={section.aside}>
          <RowGroup>
            {section.rows.map((row) => (
              <Row
                key={row.id}
                iconName="move"
                title={row.title}
                sub={row.sub}
                amount={row.amount}
                accessibilityLabel={row.label}
                chevron
                onPress={() => navigation.navigate('TransactionDetail', { id: row.id })}
              />
            ))}
          </RowGroup>
        </Section>
      ))}

      <Button label="Put money somewhere untracked" onPress={() => open({ chip: 'Moved', toId: SYSTEM_IDS.outside })} />
      <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
        Money sent here is never spending and never income. Taking it back out is not income either.
      </Text>
    </ScrollView>
  );
}
