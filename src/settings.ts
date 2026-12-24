/** Non-sensitive app settings, stored in the plugin jsonData. */
export interface AppSettings {
  /** UID of the Prometheus-compatible datasource (Prometheus, Mimir, VictoriaMetrics, Thanos) */
  prometheusUid?: string;
  /** UID of the Loki datasource used for pod logs (optional) */
  lokiUid?: string;
  /** Label carrying the cluster name on every series (empty = single cluster) */
  clusterLabel?: string;
  /**
   * LogQL stream selector for a pod. Placeholders: $namespace, $pod, $container, $cluster.
   */
  lokiPodSelector?: string;
  /**
   * LogQL query returning Kubernetes events (optional). Placeholders: $namespace, $name, $cluster.
   */
  lokiEventsQuery?: string;
  /** Extra PromQL matchers appended to every query, e.g. job="kube-state-metrics" */
  extraMatchers?: string;
  /** Price of one CPU core for one hour, used when OpenCost metrics are missing */
  cpuHourPrice?: number;
  /** Price of one GiB of memory for one hour */
  memoryHourPrice?: number;
  /** ISO 4217 code used to display costs */
  currency?: string;
  /** Serve generated data instead of querying datasources (for demos and development) */
  demoMode?: boolean;
}

export const DEFAULT_SETTINGS: Required<
  Omit<AppSettings, 'prometheusUid' | 'lokiUid' | 'cpuHourPrice' | 'memoryHourPrice'>
> = {
  clusterLabel: 'cluster',
  lokiPodSelector: '{namespace="$namespace", pod="$pod"}',
  lokiEventsQuery: '',
  extraMatchers: '',
  currency: 'USD',
  demoMode: false,
};

export type ResolvedSettings = AppSettings & typeof DEFAULT_SETTINGS;

export function resolveSettings(jsonData?: AppSettings): ResolvedSettings {
  const s = jsonData ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined && v !== null)),
  } as ResolvedSettings;
}
