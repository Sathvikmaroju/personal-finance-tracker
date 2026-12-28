import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { type HostInstance, Text, View } from 'react-native';
import { isMaskedBalance } from '../../domain/masking';
import { useServices } from '../ServicesContext';
import { useTheme } from '../theme/ThemeProvider';
import { buildLeftToSpendModel, buildPromisedModel, type SheetModel } from '../viewmodels/homeModel';
import { BottomSheet } from './BottomSheet';
import { EmptyState } from './EmptyState';
import { PanelBox, PanelLine, PanelLoading } from './ExplanationSheet';
import { LOAD_FAILED } from './ScreenParts';

/** Brief §5.2 and §5.12: the maths, and the itemised list it opens (PL5-14). BD-09's card sentence; no loan word. */
const COPY = {
  sheet: {
    title: 'Left to spend',
    definition:
      'A rough guide, not a rule. Bills, regular moves and card dues still to come are estimates, at the amounts you gave me, so this figure is never added to your actual spending anywhere. A bill paid by card is counted once, when the card is due.',
  },
  promised: {
    title: 'Bills and dues still to come',
    definition:
      'An estimate of what is still to pay before this period ends: bills, regular moves and card dues. Overdue ones are included, except earlier months\u2019 bills paid by card and regular payments into a card. A bill paid by card counts when the card is due.',
  },
} as const;
const STATE_LINE = 'An estimate, from your balances and bills.';

type SheetView = keyof typeof COPY;

type Props = {
  visible: boolean;
  onClose: () => void;
  /** The card that opened the sheet: focus goes back to it. */
  returnFocusTo?: RefObject<HostInstance | null>;
};

/**
 * The Left to spend sheet. It reads when it opens. Closing drops what it read, so the next opening never shows older
 * figures first. "Bills still to come" swaps its content for the itemised list, in the same sheet.
 */
export function LeftToSpendSheet({ visible, onClose, returnFocusTo }: Props) {
  const { plan, commitments, accounts, preferences, clock } = useServices();
  const { colors, type } = useTheme();
  const [view, setView] = useState<SheetView>('sheet');
  const [model, setModel] = useState<SheetModel | null>(null);
  const [failed, setFailed] = useState(false);
  /** A stale answer (an older view, or a closed sheet) is not put on screen. */
  const generation = useRef(0);

  const load = useCallback(
    async (next: SheetView) => {
      const mine = ++generation.current;
      setView(next);
      setModel(null);
      setFailed(false);
      try {
        const [panel, bills, listed, { hideAll }] = await Promise.all([
          plan.panel(next === 'sheet' ? 'leftToSpend' : 'promised'),
          commitments.list(),
          accounts.listUser(true),
          preferences.get(),
        ]);
        const input = {
          panel,
          names: new Map<string, string>([
            ...bills.map((b) => [b.commitment.id, b.commitment.name] as const),
            ...listed.map((a) => [a.id, a.name] as const),
          ]),
          masked: new Set<string>(listed.filter((a) => isMaskedBalance(a, hideAll)).map((a) => a.id)),
          today: clock.today(),
        };
        // The list's total is the Promised figure itself: the view adds nothing.
        const built =
          next === 'sheet'
            ? buildLeftToSpendModel(input)
            : buildPromisedModel({ ...input, total: (await plan.home()).promised.value! });
        if (mine === generation.current) setModel(built);
      } catch {
        // Plain words and Retry, never the cause (doc 20 §3).
        if (mine === generation.current) setFailed(true);
      }
    },
    [plan, commitments, accounts, preferences, clock],
  );

  useEffect(() => {
    if (visible) {
      void load('sheet');
      return;
    }
    generation.current += 1;
    setView('sheet');
    setModel(null);
    setFailed(false);
  }, [visible, load]);

  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;
  const body = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;

  return (
    <BottomSheet visible={visible} title={COPY[view].title} onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      <Text style={body}>{COPY[view].definition}</Text>
      {model !== null ? (
        <>
          {model.note !== null ? <Text style={body}>{model.note}</Text> : null}
          <PanelBox
            lines={model.lines.map((line) => ({
              id: line.key,
              label: line.label,
              sub: line.sub,
              value: line.value,
              valueLabel: line.valueLabel,
              valueColor: line.negative ? colors.att : undefined,
              strong: line.strong,
              onPress: line.opensPromised ? () => void load('promised') : undefined,
            }))}
          />
          <PanelLine label="Period" value={model.periodText} />
          <Text style={caption}>{STATE_LINE}</Text>
        </>
      ) : failed ? (
        <View accessibilityLiveRegion="assertive">
          <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void load(view)} />
        </View>
      ) : (
        <PanelLoading />
      )}
    </BottomSheet>
  );
}
