import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import type { AppServices } from '../../application/createServices';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { ServicesProvider } from '../ServicesContext';
import { useReloadOnFocus } from '../useReloadOnFocus';

type Load = (isLatest: () => boolean) => Promise<boolean>;

/** Partial services: the hook reads only the clock and the data version, and nothing is pre-warmed. */
async function mount(load: jest.Mock<Promise<boolean>, [() => boolean]>) {
  const clock = testClock(ANCHOR_TIMESTAMP);
  const data = { version: 1 };
  const dataVersion = jest.fn(async () => data.version);
  const services = { clock, transactionQuery: { dataVersion } } as unknown as AppServices;
  const listeners: (() => void)[] = [];
  const navigation = {
    addListener: (_event: 'focus', callback: () => void) => {
      listeners.push(callback);
      return () => listeners.splice(listeners.indexOf(callback), 1);
    },
  };
  const wrapper = ({ children }: { children: ReactNode }) => <ServicesProvider services={services}>{children}</ServicesProvider>;
  const { result } = await renderHook(() => useReloadOnFocus(navigation, load as Load), { wrapper });
  const focus = () => act(async () => listeners.forEach((callback) => callback()));
  return { clock, data, dataVersion, focus, reload: () => act(async () => result.current()) };
}

const succeeds = () => jest.fn<Promise<boolean>, [() => boolean]>(async () => true);

describe('useReloadOnFocus', () => {
  it('loads once at mount and not again on a focus with nothing changed', async () => {
    const load = succeeds();
    const { focus } = await mount(load);
    expect(load).toHaveBeenCalledTimes(1);
    await focus();
    await focus();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('does not start a second load on a focus while one is in flight', async () => {
    const load = jest.fn<Promise<boolean>, [() => boolean]>(() => new Promise<boolean>(() => {}));
    const { data, focus } = await mount(load);
    data.version = 2;
    await focus();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('loads again after a write made while away', async () => {
    const load = succeeds();
    const { data, focus } = await mount(load);
    data.version = 2;
    await focus();
    expect(load).toHaveBeenCalledTimes(2);
    await focus();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('loads again after the date changes', async () => {
    const load = succeeds();
    const { clock, focus } = await mount(load);
    clock.set('2026-08-17T00:05:00+05:30');
    await focus();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('loads again after a failed load', async () => {
    const load = succeeds().mockResolvedValueOnce(false);
    const { focus } = await mount(load);
    await focus();
    expect(load).toHaveBeenCalledTimes(2);
    await focus();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('tells an older load it is stale, and keeps the newer result', async () => {
    let finishOlder!: (ok: boolean) => void;
    let olderIsLatest!: () => boolean;
    const load = succeeds().mockImplementationOnce((isLatest) => {
      olderIsLatest = isLatest;
      return new Promise<boolean>((resolve) => (finishOlder = resolve));
    });
    const { focus, reload } = await mount(load);
    await reload();
    expect(olderIsLatest()).toBe(false);
    await act(async () => finishOlder(false));
    await focus();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps what is on screen when the version cannot be read on focus', async () => {
    const load = succeeds();
    const { dataVersion, focus } = await mount(load);
    dataVersion.mockRejectedValue(new Error('closed'));
    await focus();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
