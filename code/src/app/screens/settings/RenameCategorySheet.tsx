import { useEffect, useRef, useState } from 'react';
import { storageError } from '../../../domain/errors';
import type { IsoTimestamp } from '../../../domain/time';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/ToastHost';
import { useServices } from '../../ServicesContext';

type Props = {
  visible: boolean;
  /** The category as the editor read it. `updatedAt` goes back as `expectedUpdatedAt` (stale-write guard). */
  category: { id: string; name: string; updatedAt: IsoTimestamp };
  onClose: () => void;
  /** Called after the rename is saved, with the stored (trimmed) name. */
  onRenamed: (name: string) => void;
};

/**
 * S-47 (NC-5): a bottom sheet with the current name in a text input and a Save button. The service owns every rule
 * (length, a name already used in any case); its message shows as an alert and Save stays disabled until the text
 * changes. A rename keeps the ID, so history, limits and bill links stay attached.
 */
export function RenameCategorySheet({ visible, category, onClose, onRenamed }: Props) {
  const { categories } = useServices();
  const toast = useToast();
  const [name, setName] = useState(category.name);
  const [refused, setRefused] = useState<{ forName: string; message: string } | null>(null);
  // A rejected write: its message shows, but the name is not at fault, so Save stays usable for a retry.
  const [failure, setFailure] = useState<string | undefined>();
  const busy = useRef(false);

  // Each opening starts from the stored name with no old error.
  useEffect(() => {
    if (!visible) return;
    setName(category.name);
    setRefused(null);
    setFailure(undefined);
  }, [visible, category.name]);

  const blank = name.trim() === '';
  const blockedMessage = refused !== null && refused.forName === name ? refused.message : undefined;
  const reason = blank ? 'enter a name' : blockedMessage;
  const disabled = reason !== undefined;

  const save = async () => {
    if (disabled || busy.current) return;
    busy.current = true;
    setFailure(undefined);
    try {
      const result = await categories.update(category.id, { expectedUpdatedAt: category.updatedAt, name });
      if (!result.ok) {
        setRefused({ forName: name, message: result.error.message });
        return;
      }
      const stored = name.trim();
      toast.show(`Renamed to ${stored} — history kept`);
      onRenamed(stored);
      onClose();
    } catch {
      setFailure(storageError('write_failed').message);
    } finally {
      busy.current = false;
    }
  };

  return (
    <BottomSheet
      visible={visible}
      title="Rename category"
      onRequestClose={onClose}
      footer={
        <Button
          label="Save"
          accessibilityLabel={disabled ? `Save, ${reason.charAt(0).toLowerCase()}${reason.slice(1)}` : 'Save'}
          disabled={disabled}
          onPress={() => void save()}
        />
      }
    >
      <TextField
        label="Rename category"
        value={name}
        onChangeText={(text) => {
          setName(text);
          setFailure(undefined);
        }}
        error={blockedMessage ?? failure}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={() => void save()}
      />
    </BottomSheet>
  );
}
