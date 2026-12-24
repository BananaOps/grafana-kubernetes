import { useEffect, useRef, useState } from 'react';
import { useCluster } from './useCluster';

export interface Refreshable<T> {
  data?: T;
  /** Last failure. `data` may still hold the previous successful result. */
  error?: string;
}

/**
 * Loads data for `key`, and again on every refresh of the page (manual or
 * automatic). The previous result stays visible while refreshing or when a
 * refresh fails; it is dropped when the key changes.
 */
export function useRefreshable<T>(
  key: string,
  load: () => Promise<T>,
  /** A refresh is skipped while the last successful result is younger (ms): for costly queries */
  maxAge = 0
): Refreshable<T> | undefined {
  const { provider, refreshTick } = useCluster();
  const [result, setResult] = useState<Refreshable<T> & { key: string }>();
  const started = useRef(0);
  const landed = useRef(0);
  const fresh = useRef<{ key: string; provider: unknown; at: number }>(undefined);

  useEffect(() => {
    const f = fresh.current;
    if (maxAge && f?.key === key && f.provider === provider && Date.now() - f.at < maxAge) {
      return;
    }
    const id = ++started.current;
    // Drop answers older than the one displayed, rather than cancelling on every
    // refresh: queries slower than the refresh interval would never show up.
    const land = (apply: () => void) => {
      if (id > landed.current) {
        landed.current = id;
        apply();
      }
    };
    load()
      .then((data) =>
        land(() => {
          fresh.current = { key, provider, at: Date.now() };
          setResult({ key, data });
        })
      )
      .catch((e) =>
        land(() =>
          setResult((prev) => ({
            key,
            data: prev?.key === key ? prev.data : undefined,
            error: e?.message ?? String(e),
          }))
        )
      );
    // `load` closes over objects rebuilt on every snapshot: the key identifies the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, key, refreshTick]);

  return result?.key === key ? result : undefined;
}
