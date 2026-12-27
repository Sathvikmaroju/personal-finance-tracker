import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import type { MergePreview } from '../../../application/categoryService';
import { storageError } from '../../../domain/errors';
import type { Money } from '../../../domain/money';
import { formatMoneyRow } from '../../format/money';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { InlineAlert } from '../../components/InlineAlert';
import { useToast } from '../../components/ToastHost';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { LOAD_FAILED } from '../../components/ScreenParts';

type Named = { id: string; name: string };

type Props = {
  visible: boolean;
  source: Named;
  /** The category chosen in the editor's Merge section. Null while no row has been chosen. */
  target: Named | null;
  onClose: () => void;
  /** Called after a merge is committed and its Undo toast shown. The source no longer exists. */
  onMerged: () => void;
};

const rupees = (amount: Money): string => formatMoneyRow(amount, 'none');

/**
 * Prototype 4136 (`limitLine`): the target's limit stays, or the source's moves over, or the source's is dropped. A
 * dropped limit with no target limit means the target repeats (PL5-20, NC5-100).
 */
function limitLine(p: MergePreview, source: string, target: string): string {
  const { sourceLimit, targetLimit } = p;
  if (targetLimit !== undefined) {
    const keeps = ` ${target} keeps its ${rupees(targetLimit)} limit`;
    return sourceLimit !== undefined ? `${keeps}; the ${rupees(sourceLimit)} ${source} limit is dropped.` : `${keeps}.`;
  }
  if (p.limit === 'dropped') {
    return sourceLimit !== undefined ? ` ${target} repeats, so the ${rupees(sourceLimit)} limit on ${source} is dropped.` : '';
  }
  return sourceLimit !== undefined ? ` ${target} takes over the ${rupees(sourceLimit)} limit from ${source}.` : '';
}

/** Prototype 2464: the confirm body. */
function mergeBody(p: MergePreview, source: string, target: string): string {
  const n = p.transactions;
  const bills = p.bills > 0 ? ` and ${p.bills} regular bill${p.bills === 1 ? '' : 's'}` : '';
  return (
    `Move ${n} transaction${n === 1 ? '' : 's'}${bills} to ${target}, then remove ${source}.` +
    `${limitLine(p, source, target)}
You can undo straight after.`
  );
}

/**
 * S-21 merge confirm (prototype sheet `merge`, 2458-2465; BD-10, Q-14, BD-53): "Merge A into B?", a body that counts
 * the entries that move and names the fate of any limit, the button "Merge into B" and "Keep it". A merge shows an
 * undoable toast "A merged into B" (C-21). The service owns the rules; its refusals and a failed write show inline.
 */
export function MergeCategorySheet({ visible, source, target, onClose, onMerged }: Props) {
  const { categories } = useServices();
  const toast = useToast();
  const { colors, type, space } = useTheme();
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [message, setMessage] = useState<string | undefined>();
  const busy = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);

  // Each opening reads the preview afresh with no old error.
  useEffect(() => {
    if (!visible || target === null) return;
    let active = true;
    setPreview(null);
    setMessage(undefined);
    setLoadFailed(false);
    categories
      .previewMerge(source.id, target.id)
      .then((result) => {
        if (!active) return;
        if (result.ok) setPreview(result.value);
        else setMessage(result.error.message);
      })
      .catch(() => {
        if (active) {
          setMessage(LOAD_FAILED);
          setLoadFailed(true);
        }
      });
    return () => {
      active = false;
    };
  }, [visible, categories, source.id, target, attempt]);

  const merge = async () => {
    if (target === null || preview === null || busy.current) return;
    busy.current = true;
    setMessage(undefined);
    try {
      const result = await categories.merge(source.id, target.id);
      if (!result.ok) {
        setMessage(result.error.message);
        return;
      }
      onClose();
      toast.show(`${source.name} merged into ${target.name}`, { undoable: true });
      onMerged();
    } catch {
      setMessage(storageError('write_failed').message);
    } finally {
      busy.current = false;
    }
  };

  const name = target?.name ?? '';
  return (
    <BottomSheet
      visible={visible && target !== null}
      title={`Merge ${source.name} into ${name}?`}
      onRequestClose={onClose}
      footer={
        <View style={{ gap: space[8] }}>
          <Button label={`Merge into ${name}`} disabled={preview === null} onPress={() => void merge()} />
          <Button label="Keep it" variant="secondary" onPress={onClose} />
        </View>
      }
    >
      <View style={{ gap: space[12] }}>
        {preview !== null ? (
          <Text style={{ color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>
            {mergeBody(preview, source.name, name)}
          </Text>
        ) : null}
        {message !== undefined ? <InlineAlert>{message}</InlineAlert> : null}
        {loadFailed && preview === null ? <Button label="Retry" variant="secondary" onPress={() => setAttempt((n) => n + 1)} /> : null}
      </View>
    </BottomSheet>
  );
}
