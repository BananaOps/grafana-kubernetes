import { act, renderHook } from '@testing-library/react';
import { useCluster } from './useCluster';
import { useRefreshable } from './useRefreshable';

jest.mock('./useCluster', () => ({ useCluster: jest.fn() }));

const provider = {};
const setTick = (refreshTick: number) => jest.mocked(useCluster).mockReturnValue({ provider, refreshTick } as any);

/** Hook whose requests are settled by hand, in any order. */
function setup() {
  const calls: Array<{ resolve: (v: string) => void; reject: (e: Error) => void }> = [];
  const load = () => new Promise<string>((resolve, reject) => calls.push({ resolve, reject }));
  setTick(0);
  const hook = renderHook(({ k }) => useRefreshable(k, load), { initialProps: { k: 'a' } });
  return { ...hook, calls };
}

describe('useRefreshable', () => {
  it('keeps the previous data while refreshing and when the refresh fails', async () => {
    const { result, rerender, calls } = setup();
    expect(result.current).toBeUndefined();
    await act(async () => calls[0].resolve('v1'));
    expect(result.current).toMatchObject({ data: 'v1' });

    setTick(1);
    rerender({ k: 'a' });
    expect(calls).toHaveLength(2);
    expect(result.current?.data).toBe('v1');
    await act(async () => calls[1].reject(new Error('boom')));
    expect(result.current).toMatchObject({ data: 'v1', error: 'boom' });

    setTick(2);
    rerender({ k: 'a' });
    await act(async () => calls[2].resolve('v3'));
    expect(result.current?.data).toBe('v3');
    expect(result.current?.error).toBeUndefined();
  });

  it('shows answers slower than the refresh interval, but never an older one after a newer one', async () => {
    const { result, rerender, calls } = setup();
    setTick(1);
    rerender({ k: 'a' });
    setTick(2);
    rerender({ k: 'a' });
    await act(async () => calls[1].resolve('second'));
    expect(result.current?.data).toBe('second');
    await act(async () => calls[0].resolve('first'));
    expect(result.current?.data).toBe('second');
  });

  it('drops the data of another key', async () => {
    const { result, rerender, calls } = setup();
    await act(async () => calls[0].resolve('a1'));
    rerender({ k: 'b' });
    expect(result.current).toBeUndefined();
    await act(async () => calls[1].reject(new Error('boom')));
    expect(result.current).toMatchObject({ data: undefined, error: 'boom' });
  });
});
