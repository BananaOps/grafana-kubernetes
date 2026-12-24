import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSearchParams } from 'react-router-dom';
import { createProvider, DataProvider } from '../api/provider';
import { filterSnapshot } from '../api/snapshot';
import { ResolvedSettings } from '../settings';
import { ClusterSnapshot, Selection } from '../types';

/**
 * Shared state for every page of the app: the selected cluster / namespaces,
 * the last snapshot and the selected object (detail drawer).
 * Filters live in the URL so that views can be shared and bookmarked.
 */
interface ClusterState {
  settings: ResolvedSettings;
  provider: DataProvider;
  clusters: string[];
  cluster?: string;
  setCluster: (c: string) => void;
  namespaces: string[];
  setNamespaces: (ns: string[]) => void;
  search: string;
  setSearch: (q: string) => void;
  refreshInterval: string;
  setRefreshInterval: (i: string) => void;
  /** Full snapshot (all namespaces) */
  snapshot?: ClusterSnapshot;
  /** Snapshot after namespace / search filtering */
  filtered?: ClusterSnapshot;
  loading: boolean;
  error?: string;
  refresh: () => void;
  /** Changes on every refresh, for data loaded outside of the snapshot */
  refreshTick: number;
  /** Raw URL state, see useUrlParam */
  params: URLSearchParams;
  /** Sets or removes (undefined) URL parameters in one navigation */
  updateParams: (patch: UrlPatch, options?: { push?: boolean }) => void;
  selection?: Selection;
  /** Opens an object, on one of the tabs of the drawer */
  select: (s?: Selection, tab?: string) => void;
}

type UrlPatch = Record<string, string | undefined>;

const Ctx = createContext<ClusterState | undefined>(undefined);

const INTERVALS: Record<string, number> = { '10s': 1e4, '30s': 3e4, '1m': 6e4, '5m': 3e5 };
export const REFRESH_INTERVALS = Object.keys(INTERVALS);

export function ClusterProvider({ settings, children }: { settings: ResolvedSettings; children: React.ReactNode }) {
  const provider = useMemo(() => createProvider(settings), [settings]);
  const [params, setParams] = useSearchParams();
  const [clusters, setClusters] = useState<string[]>([]);
  const [clustersLoaded, setClustersLoaded] = useState(false);
  const [snapshot, setSnapshot] = useState<ClusterSnapshot>();
  // Key of the last finished request: loading = a request is in flight for another key.
  const [doneKey, setDoneKey] = useState<string>();
  const [error, setError] = useState<string>();
  const [tick, setTick] = useState(0);
  const reqId = useRef(0);

  // setParams changes on every navigation: going through a ref keeps `update` stable,
  // and late calls (timers, promises) apply to the current URL rather than an old one.
  const latestSetParams = useRef(setParams);
  useLayoutEffect(() => {
    latestSetParams.current = setParams;
  }, [setParams]);

  const update = useCallback(
    (patch: UrlPatch, { push = false } = {}) =>
      latestSetParams.current(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(patch)) {
            if (value) {
              next.set(key, value);
            } else {
              next.delete(key);
            }
          }
          return next;
        },
        { replace: !push }
      ),
    []
  );

  const select = useCallback(
    // Opening an object adds a history entry, so that Back closes the drawer or
    // returns to the previous object. `tab` and `range` belong to the drawer.
    (s?: Selection, tab?: string) =>
      update({ sel: s ? `${s.type}:${s.id}` : undefined, tab, range: undefined }, { push: Boolean(s) }),
    [update]
  );
  const setSearch = useCallback((q: string) => update({ q }), [update]);

  const cluster = params.get('cluster') ?? undefined;
  const namespaces = useMemo(() => (params.get('ns') ?? '').split(',').filter(Boolean), [params]);
  const search = params.get('q') ?? '';
  const refreshInterval = params.get('refresh') ?? '';
  const selection = useMemo<Selection | undefined>(() => {
    const raw = params.get('sel');
    const idx = raw?.indexOf(':') ?? -1;
    return raw && idx > 0 ? { type: raw.slice(0, idx) as Selection['type'], id: raw.slice(idx + 1) } : undefined;
  }, [params]);

  // Cluster list, then default to the first one.
  useEffect(() => {
    provider
      .listClusters()
      .then((list) => {
        setClusters(list);
        if (!cluster && list.length) {
          update({ cluster: list[0] });
        }
      })
      .catch((e) => setError(e?.message ?? String(e)))
      .finally(() => setClustersLoaded(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);

  const needsCluster = Boolean(settings.clusterLabel?.trim()) && !settings.demoMode;
  // Wait for the cluster list so we don't load every cluster merged together.
  const ready = !(needsCluster && !cluster && (!clustersLoaded || clusters.length));
  const requestKey = `${cluster ?? ''}|${tick}`;
  const loading = ready && doneKey !== requestKey;
  useEffect(() => {
    if (!ready) {
      return;
    }
    const id = ++reqId.current;
    provider
      .getSnapshot(cluster)
      .then((s) => {
        if (id === reqId.current) {
          setSnapshot(s);
          setError(undefined);
        }
      })
      .catch((e) => id === reqId.current && setError(e?.message ?? String(e)))
      .finally(() => id === reqId.current && setDoneKey(requestKey));
  }, [provider, cluster, tick, ready, requestKey]);

  useEffect(() => {
    const ms = INTERVALS[refreshInterval];
    if (!ms) {
      return;
    }
    const t = setInterval(() => setTick((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [refreshInterval]);

  const filtered = useMemo(
    () => (snapshot ? filterSnapshot(snapshot, namespaces, search) : undefined),
    [snapshot, namespaces, search]
  );

  const value: ClusterState = {
    settings,
    provider,
    clusters,
    cluster,
    setCluster: (c) => update({ cluster: c }),
    namespaces,
    setNamespaces: (ns) => update({ ns: ns.join(',') }),
    search,
    setSearch,
    refreshInterval,
    setRefreshInterval: (i) => update({ refresh: i }),
    snapshot,
    filtered,
    loading,
    error,
    refresh: () => setTick((x) => x + 1),
    selection,
    refreshTick: tick,
    params,
    updateParams: update,
    select,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCluster(): ClusterState {
  const v = useContext(Ctx);
  if (!v) {
    throw new Error('useCluster must be used inside <ClusterProvider>');
  }
  return v;
}

/**
 * View option kept in the URL, so that a shared link opens the same view.
 * Unknown values fall back to the default, which is left out of the URL.
 */
export function useUrlParam<T extends string>(key: string, values: readonly T[], fallback: T): [T, (v: T) => void] {
  const { params, updateParams } = useCluster();
  const raw = params.get(key) as T | null;
  const value = raw !== null && values.includes(raw) ? raw : fallback;
  return [value, (v) => updateParams({ [key]: v === fallback ? undefined : v })];
}

/** Width of an element, kept in sync with ResizeObserver. */
export function useElementWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) {
      return;
    }
    const ro = new ResizeObserver((entries) => setWidth(Math.floor(entries[0].contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}
