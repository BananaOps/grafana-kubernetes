import { DataFrame } from '@grafana/data';
import { ResolvedSettings } from '../settings';
import { ClusterSnapshot, LogLine, PodInfo, WorkloadInfo } from '../types';
import { framesToLogLines, framesToSeries, InstantResult, lokiQuery, promInstant, promRange, RangeOptions } from './ds';
import { DEMO_CLUSTERS, demoInstantData, demoLogs, demoSeries, demoSizing, demoTimelineInput } from './demo';
import {
  clusterListQuery,
  escapeLabelValue,
  fillTemplate,
  nodeSeriesQueries,
  podSeriesQueries,
  QueryScope,
  sizingQueries,
  SizingTarget,
  SizingWindow,
  SeriesQuery,
  snapshotQueries,
  timelineQueries,
  workloadSeriesQueries,
} from './queries';
import { buildSnapshot } from './snapshot';
import { buildTimeline, Timeline } from './timeline';

/** A chart = a title, a unit and the frames to draw. */
export interface ChartData {
  title: string;
  unit: string;
  frames: DataFrame[];
  /** PromQL behind the chart, used to build "open in Explore" links */
  queries: SeriesQuery[];
  error?: string;
}

export type SeriesTarget =
  { type: 'pod'; pod: PodInfo } | { type: 'node'; node: string } | { type: 'workload'; workload: WorkloadInfo };

/** Object whose history is shown in the timeline. */
export type TimelineSubject = { type: 'pod'; pod: PodInfo } | { type: 'workload'; workload: WorkloadInfo };

export type TimelineResult = Timeline & { warnings: string[] };

function subjectOf(subject: TimelineSubject) {
  return subject.type === 'pod'
    ? { kind: 'Pod', namespace: subject.pod.namespace, name: subject.pod.name, pods: [subject.pod.name] }
    : {
        kind: subject.workload.kind,
        namespace: subject.workload.namespace,
        name: subject.workload.name,
        pods: subject.workload.pods.map((p) => p.split('/')[1]),
      };
}

export interface SizingData {
  data: InstantResult;
  warnings: string[];
  fetchedAt: number;
}

export interface DataProvider {
  readonly demo: boolean;
  readonly hasLogs: boolean;
  readonly hasEvents: boolean;
  listClusters(): Promise<string[]>;
  getSnapshot(cluster?: string): Promise<ClusterSnapshot>;
  getCharts(target: SeriesTarget, cluster: string | undefined, range: RangeOptions): Promise<ChartData[]>;
  getLogs(
    pod: PodInfo,
    container: string | undefined,
    cluster: string | undefined,
    range: RangeOptions,
    filter?: string
  ): Promise<LogLine[]>;
  getEvents(namespace: string, name: string, cluster: string | undefined, range: RangeOptions): Promise<LogLine[]>;
  /** Rollouts, restarts, stuck containers, ready replicas and Kubernetes events */
  getTimeline(subject: TimelineSubject, cluster: string | undefined, range: RangeOptions): Promise<TimelineResult>;
  /** Usage over a period, see api/sizing.ts. Heavy queries: call it on demand. */
  getSizing(target: SizingTarget, cluster: string | undefined, window: SizingWindow): Promise<SizingData>;
  /** LogQL that getLogs would run, for "open in Explore" links */
  logsQuery(pod: PodInfo, container: string | undefined, cluster: string | undefined, filter?: string): string;
}

const CHART_META: Record<string, { title: string; unit: string }> = {
  cpu: { title: 'CPU (cores)', unit: 'short' },
  memory: { title: 'Memory (working set)', unit: 'bytes' },
  network: { title: 'Network (bytes/s, transmit below zero)', unit: 'Bps' },
};

class LiveProvider implements DataProvider {
  readonly demo = false;
  constructor(private settings: ResolvedSettings) {}

  get hasLogs() {
    return Boolean(this.settings.lokiUid);
  }
  get hasEvents() {
    return Boolean(this.settings.lokiUid && this.settings.lokiEventsQuery?.trim());
  }

  private scope(cluster?: string): QueryScope {
    return { clusterLabel: this.settings.clusterLabel, cluster, ksmMatchers: this.settings.extraMatchers };
  }

  private get promUid(): string {
    if (!this.settings.prometheusUid) {
      throw new Error('No Prometheus datasource configured. Open the app configuration page to select one.');
    }
    return this.settings.prometheusUid;
  }

  async listClusters(): Promise<string[]> {
    const label = this.settings.clusterLabel?.trim();
    if (!label) {
      return [];
    }
    const { data } = await promInstant(this.promUid, { c: clusterListQuery(label, this.settings.extraMatchers) });
    return data.c
      .map((s) => s.labels[label])
      .filter(Boolean)
      .sort();
  }

  async getSnapshot(cluster?: string): Promise<ClusterSnapshot> {
    const { data, errors } = await promInstant(this.promUid, snapshotQueries(this.scope(cluster)));
    const warnings = Object.entries(errors).map(([k, e]) => `Query "${k}" failed: ${e}`);
    return buildSnapshot(data, cluster, warnings);
  }

  async getCharts(target: SeriesTarget, cluster: string | undefined, range: RangeOptions): Promise<ChartData[]> {
    const scope = this.scope(cluster);
    const groups =
      target.type === 'pod'
        ? podSeriesQueries(scope, target.pod.namespace, target.pod.name)
        : target.type === 'node'
          ? nodeSeriesQueries(scope, target.node)
          : workloadSeriesQueries(
              scope,
              target.workload.namespace,
              target.workload.pods.map((p) => p.split('/')[1])
            );

    return Promise.all(
      Object.entries(groups).map(async ([group, queries]) => {
        const meta = CHART_META[group];
        const list = Object.values(queries) as SeriesQuery[];
        try {
          const { frames, errors } = await promRange(this.promUid, queries as Record<string, SeriesQuery>, range);
          const error = Object.values(errors)[0];
          return { ...meta, frames, queries: list, error };
        } catch (e: any) {
          return { ...meta, frames: [], queries: list, error: e?.message ?? String(e) };
        }
      })
    );
  }

  logsQuery(pod: PodInfo, container: string | undefined, cluster: string | undefined, filter?: string): string {
    let selector = fillTemplate(this.settings.lokiPodSelector, {
      namespace: pod.namespace,
      pod: pod.name,
      cluster,
      container,
    });
    if (container && !this.settings.lokiPodSelector.includes('$container')) {
      selector = selector.replace(/}\s*$/, `, container="${escapeLabelValue(container)}"}`);
    }
    const f = filter?.trim() ? ` |~ \`(?i)${filter.trim().replace(/`/g, '')}\`` : '';
    return `${selector}${f}`;
  }

  async getLogs(
    pod: PodInfo,
    container: string | undefined,
    cluster: string | undefined,
    range: RangeOptions,
    filter?: string
  ) {
    if (!this.settings.lokiUid) {
      return [];
    }
    const { frames, errors } = await lokiQuery(
      this.settings.lokiUid,
      this.logsQuery(pod, container, cluster, filter),
      range
    );
    const err = Object.values(errors)[0];
    if (err) {
      throw new Error(err);
    }
    return framesToLogLines(frames);
  }

  async getEvents(namespace: string, name: string, cluster: string | undefined, range: RangeOptions) {
    if (!this.hasEvents) {
      return [];
    }
    const expr = fillTemplate(this.settings.lokiEventsQuery, { namespace, name, cluster });
    const { frames, errors } = await lokiQuery(this.settings.lokiUid!, expr, range, 200);
    const err = Object.values(errors)[0];
    if (err) {
      throw new Error(err);
    }
    return framesToLogLines(frames);
  }

  async getTimeline(subject: TimelineSubject, cluster: string | undefined, range: RangeOptions) {
    const target = subjectOf(subject);
    const q = timelineQueries(this.scope(cluster), target);
    const warnings: string[] = [];
    const [inst, rng, events] = await Promise.all([
      promInstant(this.promUid, q.instant),
      promRange(this.promUid, q.range, range),
      this.hasEvents
        ? this.getEvents(target.namespace, target.name, cluster, range).catch((e) => {
            warnings.push(`Kubernetes events: ${e?.message ?? e}`);
            return [];
          })
        : Promise.resolve([]),
    ]);
    for (const [k, e] of [...Object.entries(inst.errors), ...Object.entries(rng.errors)]) {
      warnings.push(`Query "${k}" failed: ${e}`);
    }
    const series = framesToSeries(rng.frames);
    const d = inst.data;
    const timeline = buildTimeline({
      ...range,
      kind: target.kind,
      name: target.name,
      replicaSets: d.replicaSets?.map((x) => ({ name: x.labels.replicaset, created: x.value * 1000 })),
      images: d.images?.map((x) => ({
        replicaset: x.labels.owner_name,
        container: x.labels.container,
        image: x.labels.image,
      })),
      podsCreated: d.podCreated?.map((x) => ({ pod: x.labels.pod, created: x.value * 1000 })),
      lastTerminated: d.lastTerminated?.map((x) => ({
        pod: x.labels.pod,
        container: x.labels.container,
        reason: x.labels.reason,
      })),
      generation: series.generation,
      ready: series.ready,
      desired: series.desired,
      restarts: series.restarts,
      waiting: series.waiting,
      events,
    });
    return { ...timeline, warnings };
  }

  async getSizing(target: SizingTarget, cluster: string | undefined, window: SizingWindow): Promise<SizingData> {
    const { data, errors } = await promInstant(this.promUid, sizingQueries(this.scope(cluster), target, window));
    // Without usage there is nothing to show: report the failure rather than an empty page.
    if (errors.cpuP95 && errors.memoryMax) {
      throw new Error(errors.cpuP95);
    }
    const warnings = Object.entries(errors).map(([k, e]) => `Query "${k}" failed: ${e}`);
    return { data, warnings, fetchedAt: Date.now() };
  }
}

class DemoProvider implements DataProvider {
  readonly demo = true;
  readonly hasLogs = true;
  readonly hasEvents = true;
  private cache = new Map<string, ClusterSnapshot>();

  async listClusters() {
    return DEMO_CLUSTERS;
  }

  async getSnapshot(cluster = DEMO_CLUSTERS[0]) {
    await new Promise((r) => setTimeout(r, 250));
    if (!this.cache.has(cluster)) {
      this.cache.set(cluster, buildSnapshot(demoInstantData(cluster), cluster));
    }
    return { ...this.cache.get(cluster)!, fetchedAt: Date.now() };
  }

  async getCharts(target: SeriesTarget, _cluster: string | undefined, range: RangeOptions): Promise<ChartData[]> {
    const { from, to, stepMs } = range;
    const res = (v?: number) => v ?? 0;
    if (target.type === 'pod') {
      const p = target.pod;
      return [
        {
          ...CHART_META.cpu,
          queries: [],
          frames: [
            ...demoSeries(
              p.containers.map((c) => ({ name: c.name, base: res(c.usage.cpu) || 0.01 })),
              from,
              to,
              stepMs
            ),
            ...demoSeries([{ name: 'request', base: res(p.requests.cpu), flat: true }], from, to, stepMs),
            ...(p.limits.cpu ? demoSeries([{ name: 'limit', base: p.limits.cpu, flat: true }], from, to, stepMs) : []),
          ],
        },
        {
          ...CHART_META.memory,
          queries: [],
          frames: [
            ...demoSeries(
              p.containers.map((c) => ({ name: c.name, base: res(c.usage.memory) || 1e6 })),
              from,
              to,
              stepMs
            ),
            ...demoSeries([{ name: 'request', base: res(p.requests.memory), flat: true }], from, to, stepMs),
            ...demoSeries([{ name: 'limit', base: res(p.limits.memory), flat: true }], from, to, stepMs),
          ],
        },
      ];
    }
    if (target.type === 'workload') {
      const snap = [...this.cache.values()].find((s) => s.workloads.some((w) => w.id === target.workload.id));
      const pods = (snap?.pods ?? []).filter((p) => target.workload.pods.includes(p.id));
      return [
        {
          ...CHART_META.cpu,
          queries: [],
          frames: demoSeries(
            pods.map((p) => ({ name: p.name, base: res(p.usage.cpu) || 0.01 })),
            from,
            to,
            stepMs
          ),
        },
        {
          ...CHART_META.memory,
          queries: [],
          frames: demoSeries(
            pods.map((p) => ({ name: p.name, base: res(p.usage.memory) || 1e6 })),
            from,
            to,
            stepMs
          ),
        },
      ];
    }
    const snap = [...this.cache.values()].find((s) => s.nodes.some((n) => n.name === target.node));
    const n = snap?.nodes.find((x) => x.name === target.node);
    return [
      {
        ...CHART_META.cpu,
        queries: [],
        frames: demoSeries(
          [
            { name: 'used', base: res(n?.usage.cpu) },
            { name: 'requested', base: res(n?.requests.cpu), flat: true },
            { name: 'allocatable', base: res(n?.allocatable.cpu), flat: true },
          ],
          from,
          to,
          stepMs
        ),
      },
      {
        ...CHART_META.memory,
        queries: [],
        frames: demoSeries(
          [
            { name: 'used', base: res(n?.usage.memory) },
            { name: 'requested', base: res(n?.requests.memory), flat: true },
            { name: 'allocatable', base: res(n?.allocatable.memory), flat: true },
          ],
          from,
          to,
          stepMs
        ),
      },
    ];
  }

  async getTimeline(subject: TimelineSubject, _cluster: string | undefined, range: RangeOptions) {
    const snap = [...this.cache.values()][0];
    const target = subjectOf(subject);
    const pods = (snap?.pods ?? []).filter((p) => p.namespace === target.namespace && target.pods.includes(p.name));
    const w = subject.type === 'workload' ? subject.workload : undefined;
    const input = demoTimelineInput(
      { kind: target.kind, name: target.name, desired: w?.desired ?? 1, ready: w?.ready ?? (pods[0]?.ready ? 1 : 0) },
      pods,
      range
    );
    return { ...buildTimeline(input), warnings: [] };
  }

  async getSizing(target: SizingTarget, cluster = DEMO_CLUSTERS[0]): Promise<SizingData> {
    const snap = this.cache.get(cluster) ?? (await this.getSnapshot(cluster));
    const pods = snap.pods.filter((p) => !target.namespaces.length || target.namespaces.includes(p.namespace));
    return { data: demoSizing(pods), warnings: [], fetchedAt: Date.now() };
  }

  logsQuery(pod: PodInfo) {
    return `{namespace="${pod.namespace}", pod="${pod.name}"}`;
  }

  async getLogs(pod: PodInfo, _c: string | undefined, _cl: string | undefined, range: RangeOptions, filter?: string) {
    const lines = demoLogs(pod.name, range.from, range.to, pod.health === 'critical');
    const f = filter?.trim().toLowerCase();
    return f ? lines.filter((l) => l.line.toLowerCase().includes(f)) : lines;
  }

  async getEvents(namespace: string, name: string, _c: string | undefined, range: RangeOptions) {
    const snap = [...this.cache.values()][0];
    const pod = snap?.pods.find((p) => p.namespace === namespace && p.name === name);
    const t = range.to;
    if (!pod) {
      return [];
    }
    const events: LogLine[] = [
      {
        t: t - 3.3e6,
        line: `Normal Scheduled pod/${name} Successfully assigned ${namespace}/${name} to ${pod.node ?? '?'}`,
      },
      { t: t - 3.29e6, line: `Normal Pulled pod/${name} Container image already present on machine` },
      { t: t - 3.28e6, line: `Normal Started pod/${name} Started container ${pod.containers[0]?.name}` },
    ];
    if (pod.waitingReason === 'CrashLoopBackOff') {
      events.push({
        t: t - 6e4,
        line: `Warning BackOff pod/${name} Back-off restarting failed container ${pod.containers[0]?.name}`,
      });
    } else if (pod.waitingReason === 'ImagePullBackOff') {
      events.push({
        t: t - 6e4,
        line: `Warning Failed pod/${name} Failed to pull image "${pod.containers[0]?.image}": not found`,
      });
    } else if (pod.phase === 'Pending') {
      events.splice(0, events.length, {
        t: t - 9e4,
        line: `Warning FailedScheduling pod/${name} 0/7 nodes are available: 1 node(s) were not ready, 6 Insufficient memory.`,
      });
    }
    return events.sort((a, b) => b.t - a.t);
  }
}

export function createProvider(settings: ResolvedSettings): DataProvider {
  return settings.demoMode ? new DemoProvider() : new LiveProvider(settings);
}
