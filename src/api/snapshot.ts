import {
  ClusterSnapshot,
  ContainerInfo,
  CronInfo,
  Health,
  IngressInfo,
  NodeInfo,
  PodInfo,
  PodPhase,
  ResourceUsage,
  ServiceInfo,
  WorkloadInfo,
  WorkloadKind,
} from '../types';
import { InstantResult, InstantSample } from './ds';
import { buildGitOps } from './gitops';

/** Waiting reasons that mean the pod is broken, not just starting. */
export const CRITICAL_REASONS = new Set([
  'CrashLoopBackOff',
  'ImagePullBackOff',
  'ErrImagePull',
  'CreateContainerConfigError',
  'CreateContainerError',
  'InvalidImageName',
  'RunContainerError',
  'OOMKilled',
]);

const RESTART_WARNING = 5;

const podKey = (ns: string, pod: string) => `${ns}/${pod}`;
export const workloadKey = (kind: string, ns: string, name: string) => `${kind}/${ns}/${name}`;

function rows(data: InstantResult, key: string): InstantSample[] {
  return data[key] ?? [];
}

function addUsage(a: ResourceUsage, b: ResourceUsage): ResourceUsage {
  const sum = (x?: number, y?: number) => (x === undefined && y === undefined ? undefined : (x ?? 0) + (y ?? 0));
  return { cpu: sum(a.cpu, b.cpu), memory: sum(a.memory, b.memory) };
}

export function worstHealth(...h: Health[]): Health {
  const order: Health[] = ['critical', 'warning', 'unknown', 'ok'];
  for (const level of order) {
    if (h.includes(level)) {
      return level;
    }
  }
  return 'ok';
}

function podHealth(p: PodInfo): Health {
  if (p.phase === 'Failed' || (p.waitingReason && CRITICAL_REASONS.has(p.waitingReason))) {
    return 'critical';
  }
  if (p.phase === 'Succeeded') {
    return 'ok';
  }
  if (p.phase === 'Unknown') {
    return 'unknown';
  }
  const memPressure = p.limits.memory && p.usage.memory && p.usage.memory / p.limits.memory > 0.9;
  if (p.phase === 'Pending' || !p.ready || p.restarts >= RESTART_WARNING || memPressure || p.waitingReason) {
    return 'warning';
  }
  return 'ok';
}

/**
 * Turns raw kube-state-metrics / cAdvisor samples into a ClusterSnapshot.
 * Pure function: no I/O, easy to test, shared by the live and demo providers.
 */
export function buildSnapshot(data: InstantResult, cluster?: string, warnings: string[] = []): ClusterSnapshot {
  // ---------- Ownership: ReplicaSet -> Deployment, Job -> CronJob ----------
  const rsOwner = new Map<string, { kind: string; name: string }>();
  for (const { labels } of rows(data, 'rsOwner')) {
    if (labels.owner_kind && labels.owner_kind !== '<none>') {
      rsOwner.set(podKey(labels.namespace, labels.replicaset), { kind: labels.owner_kind, name: labels.owner_name });
    }
  }
  const jobOwner = new Map<string, { kind: string; name: string }>();
  for (const { labels } of rows(data, 'jobOwner')) {
    if (labels.owner_kind && labels.owner_kind !== '<none>') {
      jobOwner.set(podKey(labels.namespace, labels.job_name), { kind: labels.owner_kind, name: labels.owner_name });
    }
  }

  const resolveOwner = (ns: string, kind?: string, name?: string): { kind: WorkloadKind; name: string } | undefined => {
    if (!kind || !name || kind === '<none>') {
      return undefined;
    }
    if (kind === 'ReplicaSet') {
      const o = rsOwner.get(podKey(ns, name));
      if (o) {
        return { kind: o.kind as WorkloadKind, name: o.name };
      }
      // Fall back to stripping the pod-template-hash when kube_replicaset_owner is missing.
      return { kind: 'Deployment', name: name.replace(/-[a-z0-9]{8,10}$/, '') };
    }
    if (kind === 'Job') {
      const o = jobOwner.get(podKey(ns, name));
      return o ? { kind: o.kind as WorkloadKind, name: o.name } : { kind: 'Job', name };
    }
    return { kind: kind as WorkloadKind, name };
  };

  // ---------- Pods ----------
  const pods = new Map<string, PodInfo>();
  const ensurePod = (ns: string, name: string): PodInfo => {
    const id = podKey(ns, name);
    let p = pods.get(id);
    if (!p) {
      p = {
        id,
        name,
        namespace: ns,
        phase: 'Unknown',
        ready: false,
        containers: [],
        restarts: 0,
        requests: {},
        limits: {},
        usage: {},
        health: 'unknown',
      };
      pods.set(id, p);
    }
    return p;
  };

  for (const { labels } of rows(data, 'podInfo')) {
    const p = ensurePod(labels.namespace, labels.pod);
    p.node = labels.node || undefined;
    p.podIp = labels.pod_ip || undefined;
    p.hostIp = labels.host_ip || undefined;
    const owner = resolveOwner(labels.namespace, labels.created_by_kind, labels.created_by_name);
    p.ownerKind = owner?.kind;
    p.ownerName = owner?.name;
  }
  for (const { labels } of rows(data, 'podPhase')) {
    const p = pods.get(podKey(labels.namespace, labels.pod));
    if (p) {
      p.phase = labels.phase as PodPhase;
    }
  }
  for (const { labels, value } of rows(data, 'podReady')) {
    const p = pods.get(podKey(labels.namespace, labels.pod));
    if (p) {
      p.ready = value === 1;
    }
  }

  // ---------- Containers ----------
  const containerOf = (labels: Record<string, string>): ContainerInfo | undefined => {
    const p = pods.get(podKey(labels.namespace, labels.pod));
    if (!p || !labels.container) {
      return undefined;
    }
    let c = p.containers.find((x) => x.name === labels.container);
    if (!c) {
      c = { name: labels.container, restarts: 0, requests: {}, limits: {}, usage: {} };
      p.containers.push(c);
    }
    return c;
  };

  for (const { labels } of rows(data, 'ctrInfo')) {
    const c = containerOf(labels);
    if (c) {
      c.image = labels.image;
    }
  }
  for (const { labels, value } of rows(data, 'ctrReady')) {
    const c = containerOf(labels);
    if (c) {
      c.ready = value === 1;
    }
  }
  for (const { labels, value } of rows(data, 'ctrRestarts')) {
    const c = containerOf(labels);
    if (c) {
      c.restarts = value;
    }
  }
  for (const { labels } of rows(data, 'ctrWaiting')) {
    const c = containerOf(labels);
    if (c) {
      c.waitingReason = labels.reason;
    }
  }
  for (const [key, field] of [
    ['ctrRequests', 'requests'],
    ['ctrLimits', 'limits'],
  ] as const) {
    for (const { labels, value } of rows(data, key)) {
      const c = containerOf(labels);
      if (c && (labels.resource === 'cpu' || labels.resource === 'memory')) {
        c[field][labels.resource] = value;
      }
    }
  }
  for (const { labels, value } of rows(data, 'ctrCpu')) {
    const c = containerOf(labels);
    if (c) {
      c.usage.cpu = value;
    }
  }
  for (const { labels, value } of rows(data, 'ctrMem')) {
    const c = containerOf(labels);
    if (c) {
      c.usage.memory = value;
    }
  }

  for (const p of pods.values()) {
    p.containers.sort((a, b) => a.name.localeCompare(b.name));
    p.restarts = p.containers.reduce((acc, c) => acc + c.restarts, 0);
    p.waitingReason = p.containers.find((c) => c.waitingReason)?.waitingReason;
    p.requests = p.containers.reduce((acc, c) => addUsage(acc, c.requests), {} as ResourceUsage);
    p.limits = p.containers.reduce((acc, c) => addUsage(acc, c.limits), {} as ResourceUsage);
    p.usage = p.containers.reduce((acc, c) => addUsage(acc, c.usage), {} as ResourceUsage);
    p.health = podHealth(p);
  }

  // ---------- Nodes ----------
  const nodes = new Map<string, NodeInfo>();
  const ensureNode = (name: string): NodeInfo => {
    let n = nodes.get(name);
    if (!n) {
      n = {
        name,
        ready: false,
        unschedulable: false,
        pressures: [],
        allocatable: {},
        requests: {},
        usage: {},
        podCount: 0,
        health: 'unknown',
      };
      nodes.set(name, n);
    }
    return n;
  };
  for (const { labels } of rows(data, 'nodeInfo')) {
    const n = ensureNode(labels.node);
    n.internalIp = labels.internal_ip;
    n.kubeletVersion = labels.kubelet_version;
    n.osImage = labels.os_image;
    n.kernelVersion = labels.kernel_version;
    n.containerRuntime = labels.container_runtime_version;
  }
  for (const { labels } of rows(data, 'nodeLabels')) {
    const n = nodes.get(labels.node);
    if (!n) {
      continue;
    }
    n.zone = labels.label_topology_kubernetes_io_zone || labels.label_failure_domain_beta_kubernetes_io_zone || n.zone;
    n.instanceType =
      labels.label_node_kubernetes_io_instance_type || labels.label_beta_kubernetes_io_instance_type || n.instanceType;
    n.pool =
      labels.label_eks_amazonaws_com_nodegroup ||
      labels.label_karpenter_sh_nodepool ||
      labels.label_cloud_google_com_gke_nodepool ||
      labels.label_kubernetes_azure_com_agentpool ||
      n.pool;
  }
  for (const { labels } of rows(data, 'nodeCond')) {
    const n = nodes.get(labels.node);
    if (!n) {
      continue;
    }
    if (labels.condition === 'Ready') {
      n.ready = true;
    } else if (['MemoryPressure', 'DiskPressure', 'PIDPressure', 'NetworkUnavailable'].includes(labels.condition)) {
      n.pressures.push(labels.condition);
    }
  }
  for (const { labels } of rows(data, 'nodeUnsched')) {
    const n = nodes.get(labels.node);
    if (n) {
      n.unschedulable = true;
    }
  }
  for (const { labels, value } of rows(data, 'nodeAlloc')) {
    const n = nodes.get(labels.node);
    if (n && (labels.resource === 'cpu' || labels.resource === 'memory' || labels.resource === 'pods')) {
      n.allocatable[labels.resource] = value;
    }
  }
  for (const { labels, value } of rows(data, 'nodeCpuPrice')) {
    const n = nodes.get(labels.node);
    const memory = rows(data, 'nodeMemPrice').find((x) => x.labels.node === labels.node)?.value;
    if (n && memory !== undefined && value + memory > 0) {
      n.price = { cpu: value, memory };
    }
  }
  for (const p of pods.values()) {
    if (!p.node) {
      continue;
    }
    const n = ensureNode(p.node);
    if (p.phase === 'Running' || p.phase === 'Pending') {
      n.podCount++;
      n.requests = addUsage(n.requests, p.requests);
    }
    n.usage = addUsage(n.usage, p.usage);
  }
  for (const n of nodes.values()) {
    n.health = !n.ready ? 'critical' : n.pressures.length || n.unschedulable ? 'warning' : 'ok';
  }

  // ---------- Workloads ----------
  const workloads = new Map<string, WorkloadInfo>();
  const ensureWorkload = (kind: WorkloadKind, ns: string, name: string): WorkloadInfo => {
    const id = workloadKey(kind, ns, name);
    let w = workloads.get(id);
    if (!w) {
      w = {
        id,
        kind,
        name,
        namespace: ns,
        desired: 0,
        ready: 0,
        pods: [],
        usage: {},
        requests: {},
        restarts: 0,
        health: 'unknown',
      };
      workloads.set(id, w);
    }
    return w;
  };
  const specs: Array<[string, string, WorkloadKind, string]> = [
    ['deploySpec', 'deployReady', 'Deployment', 'deployment'],
    ['stsSpec', 'stsReady', 'StatefulSet', 'statefulset'],
    ['dsSpec', 'dsReady', 'DaemonSet', 'daemonset'],
  ];
  for (const [specKey, readyKey, kind, label] of specs) {
    for (const { labels, value } of rows(data, specKey)) {
      ensureWorkload(kind, labels.namespace, labels[label]).desired = value;
    }
    for (const { labels, value } of rows(data, readyKey)) {
      const w = workloads.get(workloadKey(kind, labels.namespace, labels[label]));
      if (w) {
        w.ready = value;
      }
    }
  }
  for (const [key, kind, label, field] of [
    ['deployUpdated', 'Deployment', 'deployment', 'updated'],
    ['stsUpdated', 'StatefulSet', 'statefulset', 'updated'],
    ['dsUpdated', 'DaemonSet', 'daemonset', 'updated'],
    ['dsMisscheduled', 'DaemonSet', 'daemonset', 'misscheduled'],
  ] as const) {
    for (const { labels, value } of rows(data, key)) {
      const w = workloads.get(workloadKey(kind, labels.namespace, labels[label]));
      if (w) {
        w[field] = value;
      }
    }
  }
  const hpaBound = (key: string, l: Record<string, string>) =>
    rows(data, key).find(
      (x) => x.labels.namespace === l.namespace && x.labels.horizontalpodautoscaler === l.horizontalpodautoscaler
    )?.value;
  for (const { labels: l } of rows(data, 'hpaInfo')) {
    const w = workloads.get(workloadKey(l.scaletargetref_kind, l.namespace, l.scaletargetref_name));
    if (w) {
      w.autoscaling = { min: hpaBound('hpaMin', l), max: hpaBound('hpaMax', l) };
    }
  }
  const hasSpec = new Set(workloads.keys());
  // CronJobs exist between two runs, when they have no pods.
  for (const { labels } of rows(data, 'cronInfo')) {
    ensureWorkload('CronJob', labels.namespace, labels.cronjob).cron = {
      schedule: labels.schedule || undefined,
      suspended: false,
      active: 0,
      lastFailed: false,
    };
  }
  const eachCron = (key: string, set: (c: CronInfo, value: number) => void) => {
    for (const { labels, value } of rows(data, key)) {
      const cron = workloads.get(workloadKey('CronJob', labels.namespace, labels.cronjob))?.cron;
      if (cron) {
        set(cron, value);
      }
    }
  };
  eachCron('cronSuspended', (c) => (c.suspended = true));
  eachCron('cronActive', (c, v) => (c.active = v));
  eachCron('cronLastRun', (c, v) => (c.lastRun = v * 1000));
  eachCron('cronLastSuccess', (c, v) => (c.lastSuccess = v * 1000));
  eachCron('cronInfo', (c) => {
    // Without the metric of the last success (older kube-state-metrics), nothing is claimed.
    c.lastFailed = !c.active && c.lastRun !== undefined && c.lastSuccess !== undefined && c.lastSuccess < c.lastRun;
  });
  for (const p of pods.values()) {
    const kind: WorkloadKind = p.ownerKind ?? 'Pod';
    const name = p.ownerName ?? p.name;
    const w = ensureWorkload(kind, p.namespace, name);
    w.pods.push(p.id);
    w.usage = addUsage(w.usage, p.usage);
    w.requests = addUsage(w.requests, p.requests);
    w.restarts += p.restarts;
    if (!hasSpec.has(w.id) && p.phase !== 'Succeeded') {
      w.desired++;
      if (p.ready) {
        w.ready++;
      }
    }
  }
  const eachJob = (key: string, set: (j: NonNullable<WorkloadInfo['job']>, value: number) => void) => {
    for (const { labels, value } of rows(data, key)) {
      const w = workloads.get(workloadKey('Job', labels.namespace, labels.job_name));
      if (w) {
        w.job ??= { failed: false };
        set(w.job, value);
      }
    }
  };
  eachJob('jobStart', (j, v) => (j.start = v * 1000));
  eachJob('jobEnd', (j, v) => (j.end = v * 1000));
  eachJob('jobFailed', (j) => (j.failed = true));
  for (const w of workloads.values()) {
    const podHealths = w.pods.map((id) => pods.get(id)!.health);
    let h: Health = 'ok';
    if (w.desired > 0 && w.ready === 0) {
      h = 'critical';
    } else if (w.ready < w.desired) {
      h = 'warning';
    }
    // A broken pod degrades its workload, but never below "warning" if others are serving.
    const podsWorst = worstHealth(...podHealths);
    w.health = worstHealth(h, podsWorst === 'critical' ? 'warning' : podsWorst === 'unknown' ? 'ok' : podsWorst);
    if (w.cron?.lastFailed || w.job?.failed) {
      w.health = worstHealth(w.health, 'warning');
    }
    w.pods.sort();
  }

  // ---------- Services ----------
  const ipToPod = new Map<string, PodInfo>();
  for (const p of pods.values()) {
    if (p.podIp && p.podIp !== p.hostIp) {
      ipToPod.set(p.podIp, p);
    }
  }
  const services = new Map<string, ServiceInfo>();
  for (const { labels } of rows(data, 'svcInfo')) {
    const id = podKey(labels.namespace, labels.service);
    services.set(id, {
      id,
      name: labels.service,
      namespace: labels.namespace,
      clusterIp: labels.cluster_ip,
      targets: [],
      inferred: false,
    });
  }
  for (const { labels } of rows(data, 'svcType')) {
    const s = services.get(podKey(labels.namespace, labels.service));
    if (s) {
      s.type = labels.type;
    }
  }
  const endpointRows = rows(data, 'endpoints');
  for (const { labels } of endpointRows) {
    const s = services.get(podKey(labels.namespace, labels.endpoint));
    const p = ipToPod.get(labels.ip);
    if (s && p && p.namespace === s.namespace) {
      const w = workloadKey(p.ownerKind ?? 'Pod', p.namespace, p.ownerName ?? p.name);
      if (!s.targets.includes(w)) {
        s.targets.push(w);
      }
    }
  }
  // Without kube_endpoint_address, infer Service -> workload links from names.
  const workloadsByNs = new Map<string, WorkloadInfo[]>();
  for (const w of workloads.values()) {
    workloadsByNs.set(w.namespace, [...(workloadsByNs.get(w.namespace) ?? []), w]);
  }
  for (const s of services.values()) {
    if (s.targets.length) {
      continue;
    }
    const candidates = (workloadsByNs.get(s.namespace) ?? []).filter((w) => w.kind !== 'Job' && w.kind !== 'CronJob');
    const base = s.name.replace(/-(headless|svc|service|internal|metrics|http|grpc|lb)$/, '');
    let match = candidates.filter((w) => w.name === s.name || w.name === base);
    if (!match.length) {
      match = candidates.filter((w) => w.name.startsWith(`${base}-`) || base.startsWith(`${w.name}-`));
    }
    if (match.length) {
      s.targets = match.map((w) => w.id);
      s.inferred = true;
    }
  }

  // ---------- Ingresses ----------
  const ingresses = new Map<string, IngressInfo>();
  for (const { labels } of rows(data, 'ingress')) {
    const id = podKey(labels.namespace, labels.ingress);
    let ing = ingresses.get(id);
    if (!ing) {
      ing = { id, name: labels.ingress, namespace: labels.namespace, rules: [] };
      ingresses.set(id, ing);
    }
    ing.rules.push({ host: labels.host, path: labels.path, service: labels.service_name, port: labels.service_port });
  }

  const namespaces = new Set<string>();
  for (const p of pods.values()) {
    namespaces.add(p.namespace);
  }
  for (const w of workloads.values()) {
    namespaces.add(w.namespace);
  }
  for (const s of services.values()) {
    namespaces.add(s.namespace);
  }

  if (!rows(data, 'podInfo').length) {
    warnings.push('No kube_pod_info series found: is kube-state-metrics scraped by this datasource?');
  }
  if (!rows(data, 'ctrCpu').length) {
    warnings.push(
      'No container_cpu_usage_seconds_total series found: CPU/memory usage needs cAdvisor (kubelet) metrics.'
    );
  }

  return {
    cluster,
    fetchedAt: Date.now(),
    nodes: [...nodes.values()].sort((a, b) => a.name.localeCompare(b.name)),
    pods: [...pods.values()].sort((a, b) => a.id.localeCompare(b.id)),
    workloads: [...workloads.values()].sort((a, b) => a.id.localeCompare(b.id)),
    services: [...services.values()].sort((a, b) => a.id.localeCompare(b.id)),
    ingresses: [...ingresses.values()].sort((a, b) => a.id.localeCompare(b.id)),
    gitops: buildGitOps(data),
    namespaces: [...namespaces].sort(),
    warnings,
  };
}

/** Keeps only the objects of the given namespaces (empty = all). */
export function filterSnapshot(s: ClusterSnapshot, namespaces: string[], search = ''): ClusterSnapshot {
  const q = search.trim().toLowerCase();
  if (!namespaces.length && !q) {
    return s;
  }
  const nsOk = (ns: string) => !namespaces.length || namespaces.includes(ns);
  const textOk = (...v: Array<string | undefined>) => !q || v.some((x) => x?.toLowerCase().includes(q));
  const pods = s.pods.filter((p) => nsOk(p.namespace) && textOk(p.name, p.ownerName, p.node));
  const podIds = new Set(pods.map((p) => p.id));
  const workloads = s.workloads.filter(
    (w) => nsOk(w.namespace) && (textOk(w.name) || w.pods.some((id) => podIds.has(id)))
  );
  const wIds = new Set(workloads.map((w) => w.id));
  const gitops = s.gitops.filter(
    (o) =>
      (nsOk(o.namespace) || (o.destination?.namespace !== undefined && nsOk(o.destination.namespace))) &&
      textOk(o.name, o.project, o.source, o.destination?.namespace)
  );
  // Sources stay with the applications that read from them.
  const gitopsIds = new Set(gitops.flatMap((o) => [o.id, o.sourceId]));
  return {
    ...s,
    pods,
    workloads,
    services: s.services.filter((x) => nsOk(x.namespace) && (textOk(x.name) || x.targets.some((t) => wIds.has(t)))),
    ingresses: s.ingresses.filter((x) => nsOk(x.namespace) && (textOk(x.name, ...x.rules.map((r) => r.host)) || !q)),
    gitops: s.gitops.filter((o) => gitopsIds.has(o.id)),
  };
}
