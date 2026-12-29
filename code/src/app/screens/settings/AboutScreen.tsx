import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Text } from 'react-native';
import { Button } from '../../components/Button';
import { Row, RowGroup } from '../../components/RowGroup';
import { Intro, ScreenBody, Section } from '../../components/ScreenParts';
import type { SettingsStackParamList } from '../../navigation/routes';
import { useTheme } from '../../theme/ThemeProvider';

type Props = NativeStackScreenProps<SettingsStackParamList, 'About'>;

/** Prototype 3913. */
const PRINCIPLES = [
  { title: 'No bank connection', sub: 'Nothing leaves this device' },
  { title: 'No advice', sub: 'It reports what happened, it never tells you what to do' },
  { title: 'No judgement', sub: 'A high month is described, not scolded' },
  { title: 'Honest about gaps', sub: 'If the record is thin, comparisons stay hidden' },
];

/** NC7-9 (doc 16 §8, doc 20 §11). Onboarding step 1 shows the same sentence. */
export const BACKUP_ONLY_RECOVERY = 'If you lose this device, only a backup file kept somewhere else can recover your data.';
/** NC7-10 and NC7-11 (doc 20 §11). */
const FILES_ARE_READABLE = 'Backup files and CSV files are readable, so keep them somewhere private.';
const NO_SYNC = 'There is no sign-up and no sync.';

/** About (prototype 3909-3918, brief 5.9). Static: it reads nothing. */
export function AboutScreen({ navigation }: Props) {
  const { colors, type } = useTheme();
  return (
    <ScreenBody>
      <Intro>A manual, offline money tracker. You record what you spend; it reads the numbers back to you honestly.</Intro>
      <Section title="Principles">
        <RowGroup>
          {PRINCIPLES.map((p) => (
            <Row key={p.title} title={p.title} sub={p.sub} />
          ))}
        </RowGroup>
      </Section>
      <Button label="What this cannot do" variant="secondary" onPress={() => navigation.navigate('Limitations')} />
      <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
        {`${BACKUP_ONLY_RECOVERY} ${FILES_ARE_READABLE} ${NO_SYNC}`}
      </Text>
      <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
        Version 1.0 · Built for Android
      </Text>
    </ScreenBody>
  );
}
