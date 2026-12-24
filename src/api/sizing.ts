import { ClusterSnapshot, Health, ResourceUsage, WorkloadInfo, WorkloadKind } from '../types';
import { HEALTH_RANK } from '../utils/colors';
import { InstantResult } from './ds';

/**
 * Compares what containers request with what they used over a period, and
 * suggests requests and limits. Pure functions: the samples come from
 * sizingQueries (cAdvisor and kube-state-metrics).
 */

/** Kinds that run all the time. The usage of jobs is too short to be judged this way. */
export const SIZED_KINDS: WorkloadKind[] = ['Deployment', 'StatefulSet', 'DaemonSet', 'ReplicaSet'];

const MiB = 1024 ** 2;
const HOUR = 3600e3;

export const SIZING_RULES = {
  /** Margin over the 95th percentile of CPU */
  cpuMargin: 1.15,
  /** Margin over the highest memory seen: running out of memory kills the container, so it is larger */
  memoryMargin: 1.2,
  memoryLimitMargin: 1.5,
  /** Advise less only when it frees at least 30% of the request, and a useful amount */
  oversizedBelow: 0.7,
  minCpuGain: 0.05,
  minMemoryGain: 64 * MiB,
  /** Share of the memory limit from which the container is at risk */
  nearLimit: 0.9,
  /** Share of throttled CPU periods from which it is reported */
  throttled: 0.25,
  /** Never advise less than the current request on a shorter history */
  minHistoryMs: 20 * HOUR,
};

export type FindingId =
  'oom' | 'memoryLimit' | 'throttled' | 'under' | 'missing' | 'oversized' | 'noData' | 'shortHistory';

export interface Finding {
  id: FindingId;
  health: Health;
  text: string;
}

export interface ContainerSizing {
  /** workload id + container */
  id: string;
  workload: WorkloadInfo;
  container: string;
  replicas: number;
  requests: ResourceUsage;
  limits: ResourceUsage;
  /** 95th percentile of the busiest pod, in cores */
  cpuP95?: number;
  /** Highest working set of any pod, in bytes */
  memoryMax?: number;
  /** Share of CPU periods throttled, worst pod */
  throttled?: number;
  observedMs?: number;
  /** Too little history to advise lower requests */
  shortHistory: boolean;
  advised: { requests: ResourceUsage; limits: ResourceUsage };
  /** Most serious first, empty when the sizing is fine */
  findings: Finding[];
  /** What following the advice frees, over all replicas. Zero for autoscaled workloads. */
  reclaimable: { cpu: number; memory: number };
}

function roundUp(v: number, step: number): number {
  return Math.ceil(v / step - 1e-6) * step;
}

/** Readable quantities: 10m steps under one core, then 100m. */
export function roundCpu(cores: number): number {
  const m = Math.max(10, cores * 1000);
  return roundUp(m, m < 1000 ? 10 : 100) / 1000;
}

/** 16Mi steps under 1Gi, then 128Mi. */
export function roundMemory(bytes: number): number {
  const v = Math.max(32 * MiB, bytes);
  return roundUp(v, v < 1024 * MiB ? 16 * MiB : 128 * MiB);
}

const HASH = '[bcdfghjklmnpqrstvwxz2456789]';

/** Name of the pods a workload creates, to recognize those of previous rollouts. */
function podPattern(w: WorkloadInfo): RegExp | undefined {
  const name = w.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  switch (w.kind) {
    case 'Deployment':
      return new RegExp(`^${name}-${HASH}{6,10}-${HASH}{5}$`);
    case 'StatefulSet':
      return new RegExp(`^${name}-\\d+$`);
    case 'DaemonSet':
    case 'ReplicaSet':
      return new RegExp(`^${name}-${HASH}{5}$`);
  }
  return undefined;
}

/** namespace/pod -> workload id, for current pods and for pods that are gone. */
function podResolver(snap: ClusterSnapshot): (namespace: string, pod: string) => string | undefined {
  const known = new Map<string, string>();
  const patterns = new Map<string, Array<{ id: string; re: RegExp }>>();
  for (const w of snap.workloads) {
    w.pods.forEach((p) => known.set(p, w.id));
    const re = podPattern(w);
    if (re) {
      patterns.set(w.namespace, [...(patterns.get(w.namespace) ?? []), { id: w.id, re }]);
    }
  }
  return (namespace, pod) => {
    const key = `${namespace}/${pod}`;
    if (!known.has(key)) {
      const matches = (patterns.get(namespace) ?? []).filter((x) => x.re.test(pod));
      // Ambiguous names are left out rather than counted on the wrong workload.
      known.set(key, matches.length === 1 ? matches[0].id : '');
    }
    return known.get(key) || undefined;
  };
}

function advise(
  request: number | undefined,
  used: number | undefined,
  target: number | undefined,
  minGain: number,
  canLower: boolean
): { value?: number; oversized: boolean; under: boolean } {
  if (used === undefined || target === undefined) {
    return { value: request, oversized: false, under: false };
  }
  if (request === undefined) {
    return { value: target, oversized: false, under: false };
  }
  if (used > request) {
    return { value: target, oversized: false, under: true };
  }
  const oversized = canLower && target < request * SIZING_RULES.oversizedBelow && request - target >= minGain;
  return { value: oversized ? target : request, oversized, under: false };
}

export function buildSizing(snap: ClusterSnapshot, data: InstantResult, now = Date.now()): ContainerSizing[] {
  const workloadOf = podResolver(snap);
  /** Worst value among the pods of each workload, by container */
  const collect = (key: string, pick: (a: number, b: number) => number) => {
    const out = new Map<string, number>();
    for (const { labels, value } of data[key] ?? []) {
      const id = workloadOf(labels.namespace, labels.pod);
      if (id) {
        const k = `${id}|${labels.container}`;
        const prev = out.get(k);
        out.set(k, prev === undefined ? value : pick(prev, value));
      }
    }
    return out;
  };
  const cpuP95 = collect('cpuP95', Math.max);
  const memoryMax = collect('memoryMax', Math.max);
  const throttled = collect('throttled', Math.max);
  const oom = collect('oomKilled', Math.max);
  const since = collect('since', Math.min);

  const pods = new Map(snap.pods.map((p) => [p.id, p]));
  const R = SIZING_RULES;
  const out: ContainerSizing[] = [];

  for (const w of snap.workloads) {
    if (!SIZED_KINDS.includes(w.kind)) {
      continue;
    }
    const containers = new Map<string, { requests: ResourceUsage; limits: ResourceUsage }>();
    for (const c of w.pods.flatMap((id) => pods.get(id)?.containers ?? [])) {
      // Pods of two versions can run side by side during a rollout: keep the largest.
      const e = containers.get(c.name) ?? { requests: {}, limits: {} };
      const max = (a: ResourceUsage, b: ResourceUsage): ResourceUsage => ({
        cpu: a.cpu === undefined ? b.cpu : Math.max(a.cpu, b.cpu ?? 0),
        memory: a.memory === undefined ? b.memory : Math.max(a.memory, b.memory ?? 0),
      });
      containers.set(c.name, { requests: max(e.requests, c.requests), limits: max(e.limits, c.limits) });
    }

    for (const [name, { requests, limits }] of containers) {
      const k = `${w.id}|${name}`;
      const cpu = cpuP95.get(k);
      const mem = memoryMax.get(k);
      const throttle = throttled.get(k);
      const isThrottled = (throttle ?? 0) >= R.throttled;
      const isOom = (oom.get(k) ?? 0) > 0;
      const first = since.get(k);
      const observedMs = first === undefined ? undefined : Math.max(0, now - first * 1000);
      const shortHistory = observedMs === undefined || observedMs < R.minHistoryMs;

      // A throttled or killed container wanted more than what was measured: do not advise less.
      const cpuAdvice = advise(
        requests.cpu,
        cpu,
        cpu === undefined ? undefined : roundCpu(cpu * R.cpuMargin),
        R.minCpuGain,
        !shortHistory && !isThrottled
      );
      const memAdvice = advise(
        requests.memory,
        mem,
        mem === undefined ? undefined : roundMemory(mem * R.memoryMargin),
        R.minMemoryGain,
        !shortHistory && !isOom
      );
      const nearLimit = mem !== undefined && limits.memory !== undefined && mem >= limits.memory * R.nearLimit;

      let memoryLimit = limits.memory;
      if (mem !== undefined && (isOom || nearLimit || !memoryLimit || memoryLimit < (memAdvice.value ?? 0))) {
        memoryLimit = roundMemory(
          Math.max(mem * R.memoryLimitMargin, memAdvice.value ?? 0, isOom ? (limits.memory ?? 0) * 1.5 : 0)
        );
      }
      let cpuLimit = limits.cpu;
      if (cpuLimit !== undefined && (isThrottled || cpuLimit < (cpuAdvice.value ?? 0))) {
        cpuLimit = roundCpu(Math.max(isThrottled ? cpuLimit * 2 : 0, cpuAdvice.value ?? 0));
      }

      // An autoscaler may answer lower requests with more replicas: nothing is sure to be freed.
      const countable = !w.autoscaling;

      const findings: Finding[] = [];
      if (isOom) {
        findings.push({ id: 'oom', health: 'critical', text: 'Killed, out of memory' });
      }
      if (nearLimit) {
        const pct = Math.round((mem! / limits.memory!) * 100);
        findings.push({ id: 'memoryLimit', health: 'warning', text: `Memory reached ${pct}% of its limit` });
      }
      if (isThrottled) {
        findings.push({
          id: 'throttled',
          health: 'warning',
          text: `CPU throttled ${Math.round(throttle! * 100)}%`,
        });
      }
      if (cpuAdvice.under || memAdvice.under) {
        const what = [cpuAdvice.under && 'CPU', memAdvice.under && 'memory'].filter(Boolean).join(' and ');
        findings.push({ id: 'under', health: 'warning', text: `Uses more ${what} than requested` });
      }
      const missing = [
        requests.cpu === undefined && 'CPU request',
        requests.memory === undefined && 'memory request',
        limits.memory === undefined && 'memory limit',
      ].filter(Boolean);
      if (missing.length) {
        findings.push({ id: 'missing', health: 'warning', text: `No ${missing.join(', ')}` });
      }
      if (cpuAdvice.oversized || memAdvice.oversized) {
        const what = [cpuAdvice.oversized && 'CPU', memAdvice.oversized && 'memory'].filter(Boolean).join(', ');
        findings.push({ id: 'oversized', health: 'ok', text: `Oversized ${what}` });
      }
      if (cpu === undefined && mem === undefined) {
        findings.push({ id: 'noData', health: 'unknown', text: 'No usage recorded' });
      } else if (!findings.length && shortHistory) {
        findings.push({ id: 'shortHistory', health: 'unknown', text: 'Not enough history' });
      }

      out.push({
        id: k,
        workload: w,
        container: name,
        replicas: w.desired,
        requests,
        limits,
        cpuP95: cpu,
        memoryMax: mem,
        throttled: throttle,
        observedMs,
        shortHistory,
        advised: {
          requests: { cpu: cpuAdvice.value, memory: memAdvice.value },
          limits: { cpu: cpuLimit, memory: memoryLimit },
        },
        findings,
        reclaimable: {
          cpu: countable && cpuAdvice.oversized ? (requests.cpu! - cpuAdvice.value!) * w.desired : 0,
          memory: countable && memAdvice.oversized ? (requests.memory! - memAdvice.value!) * w.desired : 0,
        },
      });
    }
  }
  return out;
}

/** Sort key: problems first, then oversized containers, then the rest. */
export function sizingRank(c: ContainerSizing): number {
  const f = c.findings[0];
  return !f ? 9 : f.id === 'oversized' ? 3 : HEALTH_RANK[f.health] === 2 ? 4 : HEALTH_RANK[f.health];
}

export const isChanged = (c: ContainerSizing) =>
  c.advised.requests.cpu !== c.requests.cpu ||
  c.advised.requests.memory !== c.requests.memory ||
  c.advised.limits.cpu !== c.limits.cpu ||
  c.advised.limits.memory !== c.limits.memory;

const cpuQuantity = (v: number) => `${Math.round(v * 1000)}m`;
const memoryQuantity = (v: number) => `${Math.ceil(v / MiB - 1e-6)}Mi`;

/** `resources` of the containers, to paste in the pod template of a manifest. */
export function resourcesYaml(containers: ContainerSizing[]): string {
  const block = (title: string, r: ResourceUsage) => {
    const lines = [
      r.cpu !== undefined && `        cpu: ${cpuQuantity(r.cpu)}`,
      r.memory !== undefined && `        memory: ${memoryQuantity(r.memory)}`,
    ].filter(Boolean);
    return lines.length ? [`      ${title}:`, ...lines] : [];
  };
  return [
    'containers:',
    ...containers.flatMap((c) => {
      const body = [...block('requests', c.advised.requests), ...block('limits', c.advised.limits)];
      return [`  - name: ${c.container}`, ...(body.length ? ['    resources:', ...body] : [])];
    }),
  ].join('\n');
}
