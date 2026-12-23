/**
 * Chronology of a workload or a pod, rebuilt from kube-state-metrics history
 * (rollouts, restarts, stuck containers, ready replicas) and, when configured,
 * Kubernetes events stored in Loki.
 *
 * buildTimeline is a pure function: the live and demo providers only differ by
 * how they collect its input.
 */
import { LogLine } from '../types';
import { CRITICAL_REASONS } from './snapshot';

export interface SeriesData {
  labels: Record<string, string>;
  /** [timestamp ms, value], sorted by time */
  points: Array<[number, number]>;
}

export interface TimelineInput {
  from: number;
  to: number;
  stepMs: number;
  /** Deployment, StatefulSet, DaemonSet, Job, CronJob or Pod */
  kind: string;
  name: string;
  /** ReplicaSets of a Deployment with their creation time (ms) */
  replicaSets?: Array<{ name: string; created: number }>;
  /** Images run by the pods of each ReplicaSet */
  images?: Array<{ replicaset: string; container: string; image: string }>;
  /** metadata.generation of the workload */
  generation?: SeriesData[];
  /** Ready replicas (or pod readiness) and desired replicas */
  ready?: SeriesData[];
  desired?: SeriesData[];
  /** Container restart counters, labels pod and container */
  restarts?: SeriesData[];
  /** Waiting reasons (value 1 while waiting), labels pod, container, reason */
  waiting?: SeriesData[];
  podsCreated?: Array<{ pod: string; created: number }>;
  lastTerminated?: Array<{ pod: string; container: string; reason: string }>;
  /** Kubernetes events from Loki */
  events?: LogLine[];
}

export type TimelineSeverity = 'critical' | 'warning' | 'ok' | 'info';
export type TimelineCategory = 'rollout' | 'spec' | 'replicas' | 'restart' | 'state' | 'pod' | 'event';

export interface TimelineEvent {
  id: string;
  t: number;
  /** End of a period (restart burst, waiting state) when it is over */
  until?: number;
  /** The state is still going on at the end of the range */
  ongoing?: boolean;
  severity: TimelineSeverity;
  category: TimelineCategory;
  title: string;
  detail?: string;
  pod?: string;
  count?: number;
  source: 'metrics' | 'events';
}

export interface TimelineSummary {
  /** Last rollout or spec change, possibly before the range */
  lastChange?: { t: number; title: string; detail?: string };
  /** Since lastChange (or over the range when there is none) */
  restarts: number;
  problems: number;
}

export interface Timeline {
  events: TimelineEvent[];
  summary: TimelineSummary;
}

/** Waiting reasons that are part of a normal start. */
const TRANSIENT_REASONS = new Set(['ContainerCreating', 'PodInitializing']);

export function buildTimeline(input: TimelineInput): Timeline {
  const events: TimelineEvent[] = [];
  const inRange = (t: number) => t >= input.from && t <= input.to;
  const gapMs = Math.max(input.stepMs * 1.5, 60e3);

  // Rollouts: every ReplicaSet of a Deployment is a version of its pod template.
  const rsSorted = [...(input.replicaSets ?? [])].sort((a, b) => a.created - b.created);
  const imagesOf = (rs: string) =>
    [...new Set((input.images ?? []).filter((i) => i.replicaset === rs).map((i) => shortImage(i.image)))].sort();
  let lastChange: TimelineSummary['lastChange'];
  rsSorted.forEach((rs, i) => {
    const images = imagesOf(rs.name);
    const prev = i > 0 ? imagesOf(rsSorted[i - 1].name) : [];
    const title = images.length ? `Rollout ${images.join(', ')}` : 'Rollout';
    const from = prev.length && prev.join() !== images.join() ? ` · previous ${prev.join(', ')}` : '';
    const detail = `ReplicaSet ${rs.name}${from}`;
    lastChange = { t: rs.created, title, detail };
    if (inRange(rs.created)) {
      events.push({
        id: `rollout:${rs.name}`,
        t: rs.created,
        severity: 'info',
        category: 'rollout',
        title,
        detail,
        source: 'metrics',
      });
    }
  });

  // Spec changes (scale, configuration, rollout of StatefulSets / DaemonSets).
  for (const s of input.generation ?? []) {
    let prev: number | undefined;
    for (const [t, v] of s.points) {
      if (prev !== undefined && v > prev) {
        const nearRollout = rsSorted.some((rs) => Math.abs(rs.created - t) <= 2 * gapMs);
        if (!nearRollout) {
          const isRollout = input.kind === 'StatefulSet' || input.kind === 'DaemonSet';
          const title = isRollout ? 'Rollout' : 'Spec updated';
          const detail = `Generation ${prev} → ${v}${isRollout ? '' : ' (scaling or configuration change)'}`;
          events.push({
            id: `gen:${t}`,
            t,
            severity: 'info',
            category: isRollout ? 'rollout' : 'spec',
            title,
            detail,
            source: 'metrics',
          });
          if (isRollout && (!lastChange || t > lastChange.t)) {
            lastChange = { t, title, detail };
          }
        }
      }
      prev = v;
    }
  }

  // Desired and ready replicas.
  const desired = input.desired?.[0]?.points ?? [];
  const desiredAt = (t: number) => {
    let d: number | undefined;
    for (const [pt, v] of desired) {
      if (pt > t) {
        break;
      }
      d = v;
    }
    return d ?? desired[0]?.[1];
  };
  {
    let prev: number | undefined;
    for (const [t, v] of desired) {
      if (prev !== undefined && v !== prev) {
        events.push({
          id: `scale:${t}`,
          t,
          severity: 'info',
          category: 'replicas',
          title: `Scaled ${prev} → ${v} replicas`,
          source: 'metrics',
        });
      }
      prev = v;
    }
  }
  const isPod = input.kind === 'Pod';
  for (const s of input.ready ?? []) {
    let prev: number | undefined;
    for (const [t, v] of s.points) {
      if (prev !== undefined && v !== prev) {
        const want = isPod ? 1 : desiredAt(t);
        let severity: TimelineSeverity = 'info';
        let title: string;
        if (isPod) {
          severity = v >= 1 ? 'ok' : 'warning';
          title = v >= 1 ? 'Pod ready' : 'Pod not ready';
        } else if (want !== undefined && v >= want && prev < want) {
          severity = 'ok';
          title = `All replicas ready (${v}/${want})`;
        } else {
          severity = v < prev ? (v === 0 && (want ?? 1) > 0 ? 'critical' : 'warning') : 'info';
          title = `Ready replicas ${prev} → ${v}${want !== undefined ? ` of ${want}` : ''}`;
        }
        events.push({ id: `ready:${t}`, t, severity, category: 'replicas', title, source: 'metrics' });
      }
      prev = v;
    }
  }

  // Restarts, merged in bursts (a crash loop restarts every few minutes).
  const burstGap = Math.max(30 * 60e3, 3 * input.stepMs);
  for (const s of input.restarts ?? []) {
    const { pod = '', container = '' } = s.labels;
    const bursts: Array<{ t: number; until: number; count: number }> = [];
    let prev: number | undefined;
    for (const [t, v] of s.points) {
      if (prev !== undefined && v > prev) {
        const last = bursts[bursts.length - 1];
        if (last && t - last.until <= burstGap) {
          last.until = t;
          last.count += v - prev;
        } else {
          bursts.push({ t, until: t, count: v - prev });
        }
      }
      prev = v;
    }
    const reason = input.lastTerminated?.find((r) => r.pod === pod && r.container === container)?.reason;
    bursts.forEach((b, i) => {
      const isLast = i === bursts.length - 1;
      const exit = isLast && reason ? ` · last exit: ${reason}` : '';
      events.push({
        id: `restart:${pod}/${container}:${b.t}`,
        t: b.t,
        until: b.count > 1 ? b.until : undefined,
        severity: isLast && reason === 'OOMKilled' ? 'critical' : 'warning',
        category: 'restart',
        title: b.count > 1 ? `Container ${container} restarted ${b.count} times` : `Container ${container} restarted`,
        detail: `Pod ${pod}${exit}`,
        pod,
        count: b.count,
        source: 'metrics',
      });
    });
  }

  // Containers stuck in a waiting state.
  for (const s of input.waiting ?? []) {
    const { pod = '', container = '', reason = 'Waiting' } = s.labels;
    for (const seg of segments(s.points, gapMs)) {
      const ongoing = seg.end >= input.to - 2 * gapMs;
      if (TRANSIENT_REASONS.has(reason) && seg.end - seg.start < 5 * 60e3 && !ongoing) {
        continue;
      }
      events.push({
        id: `wait:${pod}/${container}/${reason}:${seg.start}`,
        t: seg.start,
        until: ongoing ? undefined : seg.end,
        ongoing,
        severity: CRITICAL_REASONS.has(reason) ? 'critical' : 'warning',
        category: 'state',
        title: TRANSIENT_REASONS.has(reason) ? `Stuck in ${reason}` : reason,
        detail: `Container ${container} · pod ${pod}`,
        pod,
        source: 'metrics',
      });
    }
  }

  // Pod creations, grouped when they happen together (rollout, scale up).
  const created = (input.podsCreated ?? []).filter((p) => inRange(p.created)).sort((a, b) => a.created - b.created);
  const groups: Array<typeof created> = [];
  for (const p of created) {
    const g = groups[groups.length - 1];
    if (g && p.created - g[g.length - 1].created <= 2 * 60e3) {
      g.push(p);
    } else {
      groups.push([p]);
    }
  }
  for (const g of groups) {
    const names = g.map((p) => p.pod);
    events.push({
      id: `created:${g[0].created}:${names[0]}`,
      t: g[0].created,
      severity: 'info',
      category: 'pod',
      title: g.length === 1 ? `Pod ${names[0]} created` : `${g.length} pods created`,
      detail: g.length === 1 ? undefined : names.slice(0, 3).join(', ') + (names.length > 3 ? '…' : ''),
      pod: g.length === 1 ? names[0] : undefined,
      source: 'metrics',
    });
    if (input.kind === 'Pod' && (!lastChange || g[0].created > lastChange.t)) {
      lastChange = { t: g[0].created, title: 'Pod created' };
    }
  }
  // The pod may have been created before the range.
  if (input.kind === 'Pod' && !lastChange && input.podsCreated?.[0]) {
    lastChange = { t: input.podsCreated[0].created, title: 'Pod created' };
  }

  // Kubernetes events, repeated ones merged.
  const k8s = [...(input.events ?? [])].sort((a, b) => a.t - b.t);
  const open = new Map<string, TimelineEvent>();
  for (const line of k8s) {
    const e = parseK8sEvent(line.line);
    const object = e.kind && e.name ? `${e.kind}/${e.name}` : e.name;
    const key = `${e.reason}|${object}|${e.msg}`;
    const prev = open.get(key);
    if (prev && line.t - (prev.until ?? prev.t) <= 15 * 60e3) {
      prev.until = line.t;
      prev.count = (prev.count ?? 1) + 1;
      continue;
    }
    const ev: TimelineEvent = {
      id: `k8s:${line.t}:${key}`,
      t: line.t,
      severity: e.type === 'Warning' ? 'warning' : 'info',
      category: 'event',
      title: e.reason ?? 'Event',
      detail: [object, e.msg].filter(Boolean).join(' · '),
      pod: e.kind === 'Pod' ? e.name : undefined,
      count: 1,
      source: 'events',
    };
    open.set(key, ev);
    events.push(ev);
  }
  for (const ev of events) {
    if (ev.source === 'events' && ev.count === 1) {
      ev.count = undefined;
    }
  }

  events.sort((a, b) => b.t - a.t || severityRank(a.severity) - severityRank(b.severity));

  const since = lastChange?.t ?? input.from;
  const after = events.filter((e) => e.t >= since && e.source === 'metrics');
  return {
    events,
    summary: {
      lastChange,
      restarts: after.filter((e) => e.category === 'restart').reduce((a, e) => a + (e.count ?? 1), 0),
      problems: after.filter(
        (e) =>
          e.category !== 'restart' &&
          (e.severity === 'critical' || e.severity === 'warning') &&
          // A drop of ready replicas that has recovered since is not a problem anymore.
          !(e.category === 'replicas' && recovered(events, e.t)) &&
          // Neither is a waiting state that is over.
          !(e.category === 'state' && !e.ongoing)
      ).length,
    },
  };
}

function recovered(events: TimelineEvent[], t: number) {
  return events.some((e) => e.category === 'replicas' && e.severity === 'ok' && e.t > t);
}

export function severityRank(s: TimelineSeverity): number {
  return { critical: 0, warning: 1, ok: 2, info: 3 }[s];
}

/** registry.example.com/team/payment:1.2.7 → payment:1.2.7 (digests shortened). */
export function shortImage(image: string): string {
  const last = image.split('/').pop() ?? image;
  const [name, digest] = last.split('@');
  return digest ? `${name}@${digest.replace(/^sha256:/, '').slice(0, 12)}` : name;
}

function segments(points: Array<[number, number]>, gapMs: number) {
  const out: Array<{ start: number; end: number }> = [];
  for (const [t, v] of points) {
    if (!v) {
      continue;
    }
    const last = out[out.length - 1];
    if (last && t - last.end <= gapMs) {
      last.end = t;
    } else {
      out.push({ start: t, end: t });
    }
  }
  return out;
}

export interface K8sEvent {
  type?: string;
  reason?: string;
  kind?: string;
  name?: string;
  msg?: string;
}

/**
 * Parses a Kubernetes event stored in Loki: JSON (Alloy
 * loki.source.kubernetes_events with log_format = "json"), logfmt (its default,
 * or the Grafana Agent eventhandler), or "Type Reason kind/name message".
 */
export function parseK8sEvent(line: string): K8sEvent {
  const text = line.trim();
  if (text.startsWith('{')) {
    try {
      const o = JSON.parse(text);
      return {
        type: str(o.type),
        reason: str(o.reason),
        kind: str(o.kind ?? o.involvedObject?.kind),
        name: str(o.name ?? o.involvedObject?.name),
        msg: str(o.msg ?? o.message ?? o.note),
      };
    } catch {
      // not JSON, try the other formats
    }
  }
  const plain = /^(Normal|Warning)\s+(\S+)\s+(?:(\w+)\/(\S+)\s+)?(.*)$/.exec(text);
  if (plain) {
    return { type: plain[1], reason: plain[2], kind: capitalize(plain[3]), name: plain[4], msg: plain[5] };
  }
  const kv: Record<string, string> = {};
  for (const m of text.matchAll(/(\w+)=("(?:[^"\\]|\\.)*"|\S+)/g)) {
    kv[m[1]] = m[2].startsWith('"') ? m[2].slice(1, -1).replace(/\\"/g, '"') : m[2];
  }
  if (kv.reason || kv.type) {
    const ref = kv.objectRef ? /^(\w+)\/(?:[^/]+\/)?(.+)$/.exec(kv.objectRef) : null;
    return {
      type: kv.type,
      reason: kv.reason,
      kind: kv.kind ?? (ref ? capitalize(ref[1]) : undefined),
      name: kv.name ?? ref?.[2],
      msg: kv.msg ?? kv.message ?? kv.note,
    };
  }
  return { type: /warn/i.test(text) ? 'Warning' : 'Normal', msg: text };
}

function str(v: unknown): string | undefined {
  return v === undefined || v === null ? undefined : String(v);
}

function capitalize(s?: string) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
