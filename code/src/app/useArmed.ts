import { useEffect, useState } from 'react';

/** ND7-11: long enough that a second tap of "Choose a file" does not land on the button that replaced it. */
export const ARM_DELAY_MS = 600;

/**
 * False until `target` has been on screen for `ARM_DELAY_MS`, and false with no target. It is for a button that cannot
 * be undone and appears where another button was. A new `target` starts the delay again.
 */
export function useArmed(target: object | null): boolean {
  const [armedFor, setArmedFor] = useState<object | null>(null);
  useEffect(() => {
    if (target === null) return;
    const timer = setTimeout(() => setArmedFor(target), ARM_DELAY_MS);
    return () => clearTimeout(timer);
  }, [target]);
  return target !== null && armedFor === target;
}
