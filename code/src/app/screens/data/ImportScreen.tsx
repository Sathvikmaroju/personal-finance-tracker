import { usePreventRemove } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import type { ImportCounts } from '../../../application/csvService';
import { storageError, type DomainError } from '../../../domain/errors';
import type { ImportPreview } from '../../../domain/portability/types';
import { Button } from '../../components/Button';
import { PanelBox } from '../../components/ExplanationSheet';
import { InlineAlert } from '../../components/InlineAlert';
import { Row } from '../../components/RowGroup';
import { Section } from '../../components/ScreenParts';
import { useToast } from '../../components/ToastHost';
import type { SettingsStackParamList } from '../../navigation/routes';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { addLabel, IMPORT_COPY, importItems, previewLines, refusalHint, resultLines, type ImportItem } from '../../viewmodels/importModel';

type Props = NativeStackScreenProps<SettingsStackParamList, 'ImportReview'>;

type Stage =
  | { kind: 'first' }
  | { kind: 'reading' }
  | { kind: 'preview'; preview: ImportPreview }
  | { kind: 'result'; counts: ImportCounts; problems: number }
  | { kind: 'refused'; error: DomainError };

/** Brief §2.4: content sits in a centred column of at most 560 dp on a tablet. */
const MAX_WIDTH = 560;
/** The list clears the floating add button (56 dp) and 16 dp of air (brief §2.3). */
const FAB_CLEARANCE = 56 + 16;
/** A screen or two of rows before the list virtualises the rest. */
const INITIAL_RENDER = 30;
const noop = () => {};

/**
 * "Import a spreadsheet" (brief §5.4, ND7-6; S-29, doc 16 §2): pick the files, see what would be added and which rows
 * would not be and why, then confirm. Nothing is written before the confirm. The result shows on the same screen.
 * While a write runs, every control is off and Back is ignored (ND7-1).
 */
export function ImportScreen({ navigation }: Props) {
  const { portability, recovery } = useServices();
  const csv = portability!.csv;
  const toast = useToast();
  const { colors, type, space, radius } = useTheme();
  const [stage, setStage] = useState<Stage>({ kind: 'first' });
  /** The write that is running. */
  const [writing, setWriting] = useState<'adding' | 'saving' | null>(null);
  const [saveRefusal, setSaveRefusal] = useState<string | null>(null);
  /** One action at a time: a second press does nothing. */
  const pending = useRef(false);
  const mounted = useRef(true);
  /** The token of the held files, to drop them when the screen closes. */
  const held = useRef<string | null>(null);
  const service = useRef(csv);
  service.current = csv;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (held.current !== null) service.current.discard(held.current);
    };
  }, []);

  usePreventRemove(writing !== null, noop);

  const refuse = (error: DomainError) => setStage({ kind: 'refused', error });

  async function choose() {
    if (pending.current) return;
    pending.current = true;
    try {
      const picked = await csv.pickFiles();
      if (!mounted.current) return;
      if (!picked.ok) return refuse(picked.error);
      // Cancelled: nothing changes (ND7-2).
      if (picked.value.length === 0) return;
      setSaveRefusal(null);
      setStage({ kind: 'reading' });
      const read = await csv.validate(picked.value);
      if (!mounted.current) {
        if (read.ok) csv.discard(read.value.token);
        return;
      }
      if (!read.ok) return refuse(read.error);
      held.current = read.value.token;
      setStage({ kind: 'preview', preview: read.value });
    } catch {
      // Plain words only, never the exception (doc 18 §5).
      if (mounted.current) refuse(storageError('file_read_failed'));
    } finally {
      pending.current = false;
    }
  }

  async function add(preview: ImportPreview) {
    if (pending.current) return;
    pending.current = true;
    setSaveRefusal(null);
    setWriting('adding');
    try {
      const written = await csv.importCsv(preview.token);
      if (!written.ok) return refuse(written.error);
      setStage({ kind: 'result', counts: written.value, problems: preview.invalid.length });
    } catch {
      refuse(storageError('write_failed'));
    } finally {
      pending.current = false;
      setWriting(null);
    }
  }

  async function save(token: string) {
    if (pending.current) return;
    pending.current = true;
    setSaveRefusal(null);
    try {
      const folder = await recovery!.pickFolder();
      if (!folder.ok) return setSaveRefusal(folder.error.message);
      if (folder.value === null) return;
      setWriting('saving');
      const written = await csv.failuresCsv(token, folder.value);
      if (!written.ok) return setSaveRefusal(written.error.message);
      toast.show(IMPORT_COPY.saved);
    } catch {
      setSaveRefusal(storageError('write_failed').message);
    } finally {
      pending.current = false;
      setWriting(null);
    }
  }

  const preview = stage.kind === 'preview' ? stage.preview : null;
  const items = useMemo(() => (preview === null ? [] : importItems(preview)), [preview]);
  const busy = writing !== null;
  const body = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;
  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;

  const progress = (text: string) => (
    <View style={[styles.progress, { gap: space[12] }]}>
      <ActivityIndicator color={colors.acc600} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      <Text style={body}>{text}</Text>
    </View>
  );

  /** What the files are doing and what came of them: the content of the header's one live region. */
  const status = () => {
    switch (stage.kind) {
      case 'reading':
        return progress(IMPORT_COPY.reading);
      case 'preview':
        return stage.preview.read === 0 ? (
          <Text style={body}>{IMPORT_COPY.empty}</Text>
        ) : (
          <View style={{ gap: space[12] }}>
            <PanelBox lines={previewLines(stage.preview)} />
            <Text style={caption}>{IMPORT_COPY.matched}</Text>
            {stage.preview.invalid.length > 0 ? <Text style={body}>{IMPORT_COPY.leftOut}</Text> : null}
          </View>
        );
      case 'result':
        return (
          <View style={{ gap: space[12] }}>
            <Text
              accessibilityRole="header"
              style={{ color: colors.n900, fontSize: type.title.size, lineHeight: type.title.lineHeight, fontWeight: '600' }}
            >
              {IMPORT_COPY.finished}
            </Text>
            <PanelBox lines={resultLines(stage.counts, stage.problems)} />
            <Text style={caption}>{IMPORT_COPY.matched}</Text>
          </View>
        );
      default:
        return null;
    }
  };

  const header = () => {
    const hint = stage.kind === 'refused' ? refusalHint(stage.error) : null;
    return (
      <View>
        {stage.kind === 'first' ? <Text style={body}>{IMPORT_COPY.firstUse}</Text> : null}
        {/* Always mounted: a screen reader announces only what changes in a region that was already there. */}
        <View accessibilityLiveRegion="polite">{status()}</View>
        {stage.kind === 'refused' ? (
          <View style={{ gap: space[8] }}>
            <InlineAlert>{stage.error.message}</InlineAlert>
            {hint !== null ? <Text style={caption}>{hint}</Text> : null}
          </View>
        ) : null}
      </View>
    );
  };

  const footer = () => {
    if (stage.kind === 'result') return <Button label={IMPORT_COPY.done} onPress={() => navigation.goBack()} />;
    const chooseButton = (secondary: boolean) => (
      <Button
        label={IMPORT_COPY.choose}
        variant={secondary ? 'secondary' : 'primary'}
        disabled={busy || stage.kind === 'reading'}
        onPress={() => void choose()}
      />
    );
    if (preview === null || preview.read === 0) return chooseButton(false);
    return (
      <View style={{ gap: space[12] }}>
        {preview.invalid.length > 0 ? (
          <View style={{ gap: space[8] }}>
            <Text style={caption}>{IMPORT_COPY.folderHint}</Text>
            <Button label={IMPORT_COPY.save} variant="secondary" disabled={busy} onPress={() => void save(preview.token)} />
            {saveRefusal !== null ? <InlineAlert>{saveRefusal}</InlineAlert> : null}
          </View>
        ) : null}
        {/* Mounted with the preview, so the line of a write is announced when it appears. */}
        <View accessibilityLiveRegion="polite">
          {writing !== null ? progress(writing === 'adding' ? IMPORT_COPY.adding : IMPORT_COPY.saving) : null}
        </View>
        <Button label={addLabel(preview.added)} disabled={busy || preview.added === 0} onPress={() => void add(preview)} />
        {chooseButton(true)}
      </View>
    );
  };

  const renderItem = ({ item }: { item: ImportItem }) => {
    if (item.type === 'heading') {
      return (
        <View style={{ paddingTop: space[24], paddingBottom: space[12] }}>
          <Section title={item.title}>{null}</Section>
        </View>
      );
    }
    if (item.type === 'hint') return <Text style={[caption, { paddingTop: space[8] }]}>{item.text}</Text>;
    return (
      <View
        style={{
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderLeftWidth: 1,
          borderRightWidth: 1,
          borderTopWidth: 1,
          borderTopColor: item.first ? colors.border : colors.divider,
          borderBottomWidth: item.last ? 1 : 0,
          borderTopLeftRadius: item.first ? radius.md : 0,
          borderTopRightRadius: item.first ? radius.md : 0,
          borderBottomLeftRadius: item.last ? radius.md : 0,
          borderBottomRightRadius: item.last ? radius.md : 0,
        }}
      >
        <Row title={item.title} sub={item.sub} accessibilityLabel={item.spoken} />
      </View>
    );
  };

  return (
    <FlatList
      style={[styles.fill, { backgroundColor: colors.bg }]}
      contentContainerStyle={[styles.column, { padding: space[16], paddingBottom: space[16] + FAB_CLEARANCE }]}
      keyboardShouldPersistTaps="handled"
      data={items}
      keyExtractor={(item) => item.key}
      renderItem={renderItem}
      ListHeaderComponent={header()}
      ListFooterComponent={<View style={{ paddingTop: space[24] }}>{footer()}</View>}
      initialNumToRender={INITIAL_RENDER}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  column: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' },
  progress: { flexDirection: 'row', alignItems: 'center' },
});
