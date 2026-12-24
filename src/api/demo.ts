import { DataFrame, FieldType, createDataFrame } from '@grafana/data';
import { InstantResult, InstantSample } from './ds';
import { PodInfo } from '../types';
import { SeriesData, TimelineInput } from './timeline';

/**
 * Deterministic fake cluster, emitted as raw kube-state-metrics / cAdvisor
 * samples so it goes through the exact same parsing code as real data.
 */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

interface DemoApp {
  ns: string;
  name: string;
  kind: 'Deployment' | 'StatefulSet' | 'DaemonSet' | 'CronJob';
  replicas: number;
  containers: string[];
  image: string;
  cpu: number;
  mem: number;
  service?: boolean;
  ingress?: string;
  broken?: 'CrashLoopBackOff' | 'ImagePullBackOff' | 'Pending';
}

const APPS: DemoApp[] = [
  {
    ns: 'shop',
    name: 'frontend',
    kind: 'Deployment',
    replicas: 4,
    containers: ['web'],
    image: 'shop/frontend:2.4.1',
    cpu: 0.25,
    mem: 256 * MiB,
    service: true,
    ingress: 'shop.example.com',
  },
  {
    ns: 'shop',
    name: 'cart',
    kind: 'Deployment',
    replicas: 3,
    containers: ['api'],
    image: 'shop/cart:1.9.0',
    cpu: 0.3,
    mem: 384 * MiB,
    service: true,
  },
  {
    ns: 'shop',
    name: 'checkout',
    kind: 'Deployment',
    replicas: 3,
    containers: ['api', 'envoy'],
    image: 'shop/checkout:3.1.0',
    cpu: 0.4,
    mem: 512 * MiB,
    service: true,
  },
  {
    ns: 'shop',
    name: 'payment',
    kind: 'Deployment',
    replicas: 2,
    containers: ['api'],
    image: 'shop/payment:1.2.7',
    cpu: 0.2,
    mem: 256 * MiB,
    service: true,
    broken: 'CrashLoopBackOff',
  },
  {
    ns: 'shop',
    name: 'redis',
    kind: 'StatefulSet',
    replicas: 3,
    containers: ['redis'],
    image: 'redis:7.4',
    cpu: 0.15,
    mem: 1 * GiB,
    service: true,
  },
  {
    ns: 'shop',
    name: 'email-digest',
    kind: 'CronJob',
    replicas: 1,
    containers: ['job'],
    image: 'shop/digest:0.4.0',
    cpu: 0.1,
    mem: 128 * MiB,
  },
  {
    ns: 'catalog',
    name: 'catalog-api',
    kind: 'Deployment',
    replicas: 3,
    containers: ['api'],
    image: 'catalog/api:5.0.2',
    cpu: 0.5,
    mem: 768 * MiB,
    service: true,
    ingress: 'api.example.com',
  },
  {
    ns: 'catalog',
    name: 'search',
    kind: 'Deployment',
    replicas: 2,
    containers: ['search'],
    image: 'catalog/search:1.0.0',
    cpu: 0.6,
    mem: 1.5 * GiB,
    service: true,
  },
  {
    ns: 'catalog',
    name: 'postgres',
    kind: 'StatefulSet',
    replicas: 2,
    containers: ['postgres', 'exporter'],
    image: 'postgres:17',
    cpu: 0.7,
    mem: 2 * GiB,
    service: true,
  },
  {
    ns: 'catalog',
    name: 'image-resizer',
    kind: 'Deployment',
    replicas: 2,
    containers: ['worker'],
    image: 'catalog/resizer:9.9.9-typo',
    cpu: 0.2,
    mem: 256 * MiB,
    broken: 'ImagePullBackOff',
  },
  {
    ns: 'data',
    name: 'kafka',
    kind: 'StatefulSet',
    replicas: 3,
    containers: ['kafka'],
    image: 'apache/kafka:3.9',
    cpu: 0.8,
    mem: 3 * GiB,
    service: true,
  },
  {
    ns: 'data',
    name: 'etl-worker',
    kind: 'Deployment',
    replicas: 4,
    containers: ['worker'],
    image: 'data/etl:2.2.0',
    cpu: 1.2,
    mem: 2 * GiB,
  },
  {
    ns: 'data',
    name: 'spark-driver',
    kind: 'Deployment',
    replicas: 1,
    containers: ['driver'],
    image: 'data/spark:3.5',
    cpu: 2,
    mem: 6 * GiB,
    broken: 'Pending',
  },
  {
    ns: 'monitoring',
    name: 'prometheus',
    kind: 'StatefulSet',
    replicas: 1,
    containers: ['prometheus', 'config-reloader'],
    image: 'prom/prometheus:v3.1.0',
    cpu: 0.9,
    mem: 4 * GiB,
    service: true,
  },
  {
    ns: 'monitoring',
    name: 'kube-state-metrics',
    kind: 'Deployment',
    replicas: 1,
    containers: ['kube-state-metrics'],
    image: 'kube-state-metrics:v2.14.0',
    cpu: 0.05,
    mem: 128 * MiB,
    service: true,
  },
  {
    ns: 'monitoring',
    name: 'node-exporter',
    kind: 'DaemonSet',
    replicas: 0,
    containers: ['node-exporter'],
    image: 'prom/node-exporter:v1.8.2',
    cpu: 0.02,
    mem: 32 * MiB,
    service: true,
  },
  {
    ns: 'monitoring',
    name: 'loki',
    kind: 'StatefulSet',
    replicas: 1,
    containers: ['loki'],
    image: 'grafana/loki:3.3.0',
    cpu: 0.4,
    mem: 1 * GiB,
    service: true,
  },
  {
    ns: 'monitoring',
    name: 'alloy',
    kind: 'DaemonSet',
    replicas: 0,
    containers: ['alloy'],
    image: 'grafana/alloy:v1.5.0',
    cpu: 0.08,
    mem: 192 * MiB,
  },
  {
    ns: 'ingress-nginx',
    name: 'ingress-nginx-controller',
    kind: 'Deployment',
    replicas: 2,
    containers: ['controller'],
    image: 'ingress-nginx/controller:v1.12.0',
    cpu: 0.2,
    mem: 256 * MiB,
    service: true,
  },
  {
    ns: 'kube-system',
    name: 'coredns',
    kind: 'Deployment',
    replicas: 2,
    containers: ['coredns'],
    image: 'coredns:1.11.3',
    cpu: 0.05,
    mem: 64 * MiB,
    service: true,
  },
  {
    ns: 'kube-system',
    name: 'kube-proxy',
    kind: 'DaemonSet',
    replicas: 0,
    containers: ['kube-proxy'],
    image: 'kube-proxy:v1.32.0',
    cpu: 0.02,
    mem: 48 * MiB,
  },
  {
    ns: 'kube-system',
    name: 'aws-node',
    kind: 'DaemonSet',
    replicas: 0,
    containers: ['aws-node', 'aws-eks-nodeagent'],
    image: 'amazon-k8s-cni:v1.19.0',
    cpu: 0.03,
    mem: 64 * MiB,
  },
  {
    ns: 'kube-system',
    name: 'ebs-csi-controller',
    kind: 'Deployment',
    replicas: 2,
    containers: ['ebs-plugin', 'csi-provisioner'],
    image: 'aws-ebs-csi-driver:v1.37.0',
    cpu: 0.02,
    mem: 96 * MiB,
  },
];

const NODES = [
  {
    name: 'ip-10-0-1-21.eu-west-1.compute.internal',
    zone: 'eu-west-1a',
    type: 'm6i.2xlarge',
    pool: 'general',
    cpu: 8,
    mem: 32 * GiB,
  },
  {
    name: 'ip-10-0-1-87.eu-west-1.compute.internal',
    zone: 'eu-west-1a',
    type: 'm6i.2xlarge',
    pool: 'general',
    cpu: 8,
    mem: 32 * GiB,
  },
  {
    name: 'ip-10-0-2-14.eu-west-1.compute.internal',
    zone: 'eu-west-1b',
    type: 'm6i.2xlarge',
    pool: 'general',
    cpu: 8,
    mem: 32 * GiB,
  },
  {
    name: 'ip-10-0-2-133.eu-west-1.compute.internal',
    zone: 'eu-west-1b',
    type: 'm6i.xlarge',
    pool: 'general',
    cpu: 4,
    mem: 16 * GiB,
    pressure: 'MemoryPressure',
  },
  {
    name: 'ip-10-0-3-40.eu-west-1.compute.internal',
    zone: 'eu-west-1c',
    type: 'r6i.2xlarge',
    pool: 'data',
    cpu: 8,
    mem: 64 * GiB,
  },
  {
    name: 'ip-10-0-3-201.eu-west-1.compute.internal',
    zone: 'eu-west-1c',
    type: 'r6i.2xlarge',
    pool: 'data',
    cpu: 8,
    mem: 64 * GiB,
  },
  {
    name: 'ip-10-0-3-77.eu-west-1.compute.internal',
    zone: 'eu-west-1c',
    type: 'm6i.large',
    pool: 'general',
    cpu: 2,
    mem: 8 * GiB,
    notReady: true,
  },
];

export const DEMO_CLUSTERS = ['demo-eks-prod', 'demo-eks-staging'];

const suffix = (r: () => number, n: number) =>
  Array.from({ length: n }, () => 'bcdfghjklmnpqrstvwxz2456789'[Math.floor(r() * 27)]).join('');

export function demoInstantData(cluster = DEMO_CLUSTERS[0]): InstantResult {
  const r = rng(cluster.length * 7919 + 17);
  const out: InstantResult = {};
  const push = (key: string, labels: Record<string, string>, value = 1) => {
    (out[key] ??= [] as InstantSample[]).push({ labels, value });
  };
  const scale = cluster === DEMO_CLUSTERS[0] ? 1 : 0.5;
  const nodes = NODES.slice(0, scale === 1 ? NODES.length : 4);

  nodes.forEach((n, i) => {
    push('nodeInfo', {
      node: n.name,
      internal_ip: `10.0.${Math.floor(i / 2) + 1}.${20 + i * 13}`,
      kubelet_version: 'v1.32.1-eks-5d632ec',
      os_image: 'Amazon Linux 2023.6.20250115',
      kernel_version: '6.1.124-134.200.amzn2023.x86_64',
      container_runtime_version: 'containerd://1.7.25',
    });
    push('nodeLabels', {
      node: n.name,
      label_topology_kubernetes_io_zone: n.zone,
      label_node_kubernetes_io_instance_type: n.type,
      label_eks_amazonaws_com_nodegroup: n.pool,
    });
    if (!n.notReady) {
      push('nodeCond', { node: n.name, condition: 'Ready' });
    }
    if (n.pressure) {
      push('nodeCond', { node: n.name, condition: n.pressure });
    }
    push('nodeAlloc', { node: n.name, resource: 'cpu' }, n.cpu - 0.1);
    push('nodeAlloc', { node: n.name, resource: 'memory' }, n.mem * 0.92);
    push('nodeAlloc', { node: n.name, resource: 'pods' }, 58);
    push('nodeCpuPrice', { node: n.name }, n.type.startsWith('r') ? 0.036 : 0.0335);
    push('nodeMemPrice', { node: n.name }, 0.0045);
  });
  const readyNodes = nodes.filter((n) => !n.notReady);

  let ipSeq = 10;
  let nodeCursor = 0;
  for (const app of APPS) {
    const replicas =
      app.kind === 'DaemonSet' ? readyNodes.length : Math.max(1, Math.round(app.replicas * (scale === 1 ? 1 : 0.67)));
    const rsName = `${app.name}-${suffix(r, 9)}`;
    const jobName = `${app.name}-${29000000 + Math.floor(r() * 99999)}`;

    if (app.kind === 'Deployment') {
      push('rsOwner', { namespace: app.ns, replicaset: rsName, owner_kind: 'Deployment', owner_name: app.name });
      push('deploySpec', { namespace: app.ns, deployment: app.name }, replicas);
    } else if (app.kind === 'StatefulSet') {
      push('stsSpec', { namespace: app.ns, statefulset: app.name }, replicas);
    } else if (app.kind === 'DaemonSet') {
      push('dsSpec', { namespace: app.ns, daemonset: app.name }, replicas);
    } else {
      push('jobOwner', { namespace: app.ns, job_name: jobName, owner_kind: 'CronJob', owner_name: app.name });
    }

    let readyCount = 0;
    const podNames: string[] = [];
    for (let i = 0; i < replicas; i++) {
      const name =
        app.kind === 'StatefulSet'
          ? `${app.name}-${i}`
          : app.kind === 'CronJob'
            ? `${jobName}-${suffix(r, 5)}`
            : app.kind === 'DaemonSet'
              ? `${app.name}-${suffix(r, 5)}`
              : `${rsName}-${suffix(r, 5)}`;
      podNames.push(name);
      const node =
        app.kind === 'DaemonSet'
          ? readyNodes[i]
          : app.ns === 'data' && app.name !== 'spark-driver'
            ? readyNodes[readyNodes.length - 1 - (i % 2)]
            : readyNodes[nodeCursor++ % readyNodes.length];
      const brokenPod = app.broken && i === 0;
      const pending = brokenPod && app.broken === 'Pending';
      const completed = app.kind === 'CronJob';
      const podIp = `10.0.${100 + Math.floor(ipSeq / 250)}.${ipSeq++ % 250}`;

      push('podInfo', {
        namespace: app.ns,
        pod: name,
        node: pending ? '' : node.name,
        pod_ip: pending ? '' : podIp,
        host_ip: pending ? '' : '10.0.0.1',
        created_by_kind: app.kind === 'Deployment' ? 'ReplicaSet' : app.kind === 'CronJob' ? 'Job' : app.kind,
        created_by_name: app.kind === 'Deployment' ? rsName : app.kind === 'CronJob' ? jobName : app.name,
      });
      const phase = pending ? 'Pending' : completed ? 'Succeeded' : 'Running';
      push('podPhase', { namespace: app.ns, pod: name, phase });
      const ready = !brokenPod && !completed;
      push('podReady', { namespace: app.ns, pod: name }, ready ? 1 : 0);
      if (ready) {
        readyCount++;
      }
      if (!pending && app.service) {
        push('endpoints', { namespace: app.ns, endpoint: app.name, ip: podIp });
      }

      app.containers.forEach((c, ci) => {
        const main = ci === 0;
        const reqCpu = main ? app.cpu : 0.05;
        const reqMem = main ? app.mem : 64 * MiB;
        const k = { namespace: app.ns, pod: name, container: c };
        push('ctrInfo', { ...k, image: main ? app.image : `${c}:latest` });
        push('ctrReady', k, ready ? 1 : 0);
        push(
          'ctrRestarts',
          k,
          brokenPod && app.broken === 'CrashLoopBackOff' ? 47 : r() < 0.08 ? Math.floor(r() * 9) : 0
        );
        if (brokenPod && main && !pending) {
          push('ctrWaiting', { ...k, reason: app.broken! });
        }
        push('ctrRequests', { ...k, resource: 'cpu' }, reqCpu);
        push('ctrRequests', { ...k, resource: 'memory' }, reqMem);
        push('ctrLimits', { ...k, resource: 'memory' }, reqMem * 1.5);
        if (main && r() < 0.5) {
          push('ctrLimits', { ...k, resource: 'cpu' }, reqCpu * 2);
        }
        if (!pending && !completed && !(brokenPod && app.broken === 'ImagePullBackOff')) {
          const hot = app.name === 'search' ? 1.6 : 1;
          push('ctrCpu', k, reqCpu * (0.2 + r() * 1.1) * hot);
          push('ctrMem', k, reqMem * (0.35 + r() * 0.75) * (app.name === 'search' ? 1.35 : 1));
        }
      });
    }

    if (app.kind === 'Deployment') {
      push('deployReady', { namespace: app.ns, deployment: app.name }, readyCount);
      push('deployUpdated', { namespace: app.ns, deployment: app.name }, replicas);
    } else if (app.kind === 'StatefulSet') {
      push('stsReady', { namespace: app.ns, statefulset: app.name }, readyCount);
      push('stsUpdated', { namespace: app.ns, statefulset: app.name }, replicas);
    } else if (app.kind === 'DaemonSet') {
      push('dsReady', { namespace: app.ns, daemonset: app.name }, readyCount);
      push('dsUpdated', { namespace: app.ns, daemonset: app.name }, app.name === 'alloy' ? replicas - 1 : replicas);
      push('dsMisscheduled', { namespace: app.ns, daemonset: app.name }, 0);
    } else {
      const k = { namespace: app.ns, cronjob: app.name };
      const lastRun = Math.floor(Date.now() / 1000 / 3600) * 3600;
      push('cronInfo', { ...k, schedule: '0 * * * *' });
      push('cronActive', k, 0);
      push('cronLastRun', k, lastRun);
      push('cronLastSuccess', k, lastRun + 42);
    }

    if (app.service) {
      push('svcInfo', {
        namespace: app.ns,
        service: app.name,
        cluster_ip: `172.20.${Math.floor(r() * 250)}.${Math.floor(r() * 250)}`,
      });
      push('svcType', {
        namespace: app.ns,
        service: app.name,
        type: app.name === 'ingress-nginx-controller' ? 'LoadBalancer' : 'ClusterIP',
      });
    }
    if (app.ingress) {
      push('ingress', {
        namespace: app.ns,
        ingress: app.name,
        host: app.ingress,
        path: '/',
        service_name: app.name,
        service_port: '80',
      });
    }
  }
  const hpa = { namespace: 'shop', horizontalpodautoscaler: 'frontend' };
  push('hpaInfo', { ...hpa, scaletargetref_kind: 'Deployment', scaletargetref_name: 'frontend' });
  push('hpaMin', hpa, 2);
  push('hpaMax', hpa, 10);
  // Between two runs: no pods.
  const backup = { namespace: 'catalog', cronjob: 'postgres-backup' };
  const midnight = Math.floor(Date.now() / 86400e3) * 86400;
  push('cronInfo', { ...backup, schedule: '0 0 * * *' });
  push('cronActive', backup, 0);
  push('cronLastRun', backup, midnight);
  push('cronLastSuccess', backup, midnight - 86100);
  demoGitOps(scale === 1).forEach(([key, labels]) => push(key, labels));
  return out;
}

/** Usage over the period, in the form returned by sizingQueries. */
export function demoSizing(pods: PodInfo[]): InstantResult {
  const out: InstantResult = { cpuP95: [], memoryMax: [], throttled: [], oomKilled: [], since: [] };
  const now = Date.now() / 1000;
  for (const p of pods) {
    // Same profile for all the pods of a workload.
    const r = rng(hashOf(`${p.namespace}/${p.ownerName}`));
    const cpuShare = 0.15 + r() * 0.75;
    const memShare = 0.25 + r() * 0.7;
    const days = p.ownerName === 'checkout' ? 0.2 : 7;
    for (const c of p.containers) {
      if (c.usage.cpu === undefined || c.usage.memory === undefined) {
        continue;
      }
      const labels = { namespace: p.namespace, pod: p.name, container: c.name };
      const oom = p.ownerName === 'search';
      out.cpuP95.push({ labels, value: (c.requests.cpu ?? 0.1) * cpuShare });
      out.memoryMax.push({
        labels,
        value: oom ? c.limits.memory! * 0.99 : (c.requests.memory ?? 64 * MiB) * memShare,
      });
      if (c.limits.cpu) {
        out.throttled.push({ labels, value: p.ownerName === 'cart' ? 0.38 : 0.01 });
      }
      if (oom) {
        out.oomKilled.push({ labels, value: 1 });
      }
      out.since.push({ labels, value: now - days * 86400 });
    }
  }
  return out;
}

/** Applications deployed by Argo CD (production only), platform deployed by Flux. */
function demoGitOps(argo: boolean): Array<['argoApps' | 'fluxObjects', Record<string, string>]> {
  const app = (name: string, ns: string, labels: Record<string, string> = {}): Record<string, string> => ({
    namespace: 'argocd',
    name,
    project: ns,
    repo: `https://github.com/example/${ns}-deploy`,
    dest_server: 'https://kubernetes.default.svc',
    dest_namespace: ns,
    sync_status: 'Synced',
    health_status: 'Healthy',
    autosync_enabled: 'true',
    phase: 'Succeeded',
    ...labels,
  });
  const flux = (kind: string, name: string, labels: Record<string, string> = {}): Record<string, string> => ({
    customresource_kind: kind,
    exported_namespace: 'flux-system',
    name,
    ready: 'True',
    ...labels,
  });
  const revision = 'main@sha1:4f2c9e1b7a30d85c6e1f92b4a7d0c83e5b6f1a29';
  const apps = [
    app('frontend', 'shop'),
    app('cart', 'shop'),
    app('checkout', 'shop', { sync_status: 'OutOfSync', autosync_enabled: 'false' }),
    app('payment', 'shop', { health_status: 'Degraded' }),
    app('catalog', 'catalog', { health_status: 'Progressing' }),
    app('data-platform', 'data', { sync_status: 'OutOfSync', phase: 'Failed' }),
  ];
  const resources = [
    flux('GitRepository', 'platform', { url: 'https://github.com/example/platform', revision }),
    flux('HelmRepository', 'prometheus-community', { url: 'https://prometheus-community.github.io/helm-charts' }),
    flux('HelmRepository', 'ingress-nginx', { url: 'https://kubernetes.github.io/ingress-nginx' }),
    flux('Kustomization', 'cluster-addons', { source_name: 'platform', revision }),
    flux('Kustomization', 'policies', { source_name: 'platform', revision, suspended: 'true' }),
    flux('HelmRelease', 'kube-prometheus-stack', {
      exported_namespace: 'monitoring',
      chart_name: 'kube-prometheus-stack',
      chart_source_name: 'prometheus-community',
      revision: '65.1.0',
    }),
    flux('HelmRelease', 'ingress-nginx', {
      exported_namespace: 'ingress-nginx',
      chart_name: 'ingress-nginx',
      chart_source_name: 'ingress-nginx',
      revision: '4.11.3',
      ready: 'False',
    }),
  ];
  return [
    ...(argo ? apps : []).map((l): ['argoApps', Record<string, string>] => ['argoApps', l]),
    ...resources.map((l): ['fluxObjects', Record<string, string>] => ['fluxObjects', l]),
  ];
}

/** Smooth noisy series for the detail charts. */
export function demoSeries(
  names: Array<{ name: string; base: number; flat?: boolean }>,
  from: number,
  to: number,
  stepMs: number
): DataFrame[] {
  const r = rng(Math.floor(from / 1e6));
  return names.map(({ name, base, flat }, idx) => {
    const times: number[] = [];
    const values: number[] = [];
    let v = base;
    for (let t = from; t <= to; t += stepMs) {
      times.push(t);
      if (!flat) {
        v = Math.max(0, v + (r() - 0.5) * base * 0.15 + (base - v) * 0.1);
        values.push(v * (1 + 0.25 * Math.sin(t / 3.6e6 + idx)));
      } else {
        values.push(base);
      }
    }
    return createDataFrame({
      refId: name,
      fields: [
        { name: 'Time', type: FieldType.time, values: times },
        { name: 'Value', type: FieldType.number, values, config: { displayNameFromDS: name } },
      ],
    });
  });
}

const LOG_TEMPLATES = [
  'level=info msg="request completed" method=GET path=/api/v1/items status=200 duration_ms=%d',
  'level=info msg="request completed" method=POST path=/api/v1/cart status=201 duration_ms=%d',
  'level=debug msg="cache hit" key=item:%d',
  'level=warn msg="slow upstream response" upstream=catalog-api duration_ms=%d',
  'level=info msg="healthcheck ok"',
  'level=error msg="connection refused" upstream=postgres:5432 retry=%d',
];

export function demoLogs(pod: string, from: number, to: number, broken: boolean) {
  const r = rng(pod.length * 131);
  const lines = [];
  const count = 120;
  for (let i = 0; i < count; i++) {
    const t = to - ((to - from) * i) / count;
    let tpl = LOG_TEMPLATES[Math.floor(r() * (LOG_TEMPLATES.length - 1))];
    if (broken && r() < 0.4) {
      tpl = LOG_TEMPLATES[LOG_TEMPLATES.length - 1];
    }
    lines.push({ t, line: tpl.replace('%d', String(Math.floor(r() * 900) + 3)), labels: { pod } });
  }
  return lines;
}

function hashOf(s: string) {
  let h = 0;
  for (const c of s) {
    h = (h * 31 + c.charCodeAt(0)) >>> 0;
  }
  return h;
}

/** Replica set of a Deployment pod: payment-7c9f8d-abcde → payment-7c9f8d */
function rsOf(pod: string) {
  return pod.replace(/-[a-z0-9]+$/, '');
}

function previousVersion(image: string) {
  return image.replace(/(\d+)(?!.*\d)/, (d) => String(Math.max(0, Number(d) - 1)));
}

/**
 * Raw history of a workload (or a single pod) in demo mode: the same shape as
 * the metrics the live provider reads, so that buildTimeline is exercised the
 * same way. Broken workloads got a rollout a few minutes ago that went wrong.
 */
export function demoTimelineInput(
  target: { kind: string; name: string; desired: number; ready: number },
  pods: PodInfo[],
  range: { from: number; to: number; stepMs: number }
): TimelineInput {
  const { from, to, stepMs } = range;
  const r = rng(hashOf(target.name));
  const broken = pods.some((p) => p.health === 'critical') || target.ready < target.desired;
  const now = to;
  const rolloutAt = broken ? now - 14 * 60e3 : now - (1 + Math.floor(r() * 30)) * 3600e3;
  const previousAt = rolloutAt - (2 + Math.floor(r() * 5)) * 24 * 3600e3;
  const grid: number[] = [];
  for (let t = from - (from % stepMs) + stepMs; t <= to; t += stepMs) {
    grid.push(t);
  }
  const series = (labels: Record<string, string>, fn: (t: number) => number | undefined): SeriesData => ({
    labels,
    points: grid.flatMap((t) => {
      const v = fn(t);
      return v === undefined ? [] : [[t, v] as [number, number]];
    }),
  });

  const input: TimelineInput = { from, to, stepMs, kind: target.kind, name: target.name, events: [] };
  const events = input.events!;
  const isDeploy = target.kind === 'Deployment';

  if (isDeploy) {
    const current = rsOf(pods[0]?.name ?? `${target.name}-5d8f7c9b4`);
    const previous = `${target.name}-${(hashOf(current) % 0xfffffff).toString(36)}`;
    input.replicaSets = [
      { name: previous, created: previousAt },
      { name: current, created: rolloutAt },
    ];
    const ctrs = pods[0]?.containers ?? [];
    input.images = [
      ...ctrs.map((c) => ({ replicaset: current, container: c.name, image: c.image ?? `${target.name}:1.0.1` })),
      ...ctrs.map((c) => ({
        replicaset: previous,
        container: c.name,
        image: previousVersion(c.image ?? `${target.name}:1.0.1`),
      })),
    ];
    if (rolloutAt >= from) {
      events.push({
        t: rolloutAt,
        line: `Normal ScalingReplicaSet deployment/${target.name} Scaled up replica set ${current} to ${target.desired}`,
      });
    }
  } else if (target.kind === 'StatefulSet' || target.kind === 'DaemonSet') {
    input.generation = [series({}, (t) => (t < rolloutAt ? 3 : 4))];
  }

  if (target.kind !== 'Pod') {
    input.desired = [series({}, () => target.desired)];
    input.ready = [
      series({}, (t) => {
        if (t < rolloutAt) {
          return target.desired;
        }
        if (broken) {
          return target.ready;
        }
        // A short dip while the new pods start.
        return t < rolloutAt + 2 * Math.max(stepMs, 60e3) ? Math.max(0, target.desired - 1) : target.desired;
      }),
    ];
  } else {
    const p = pods[0];
    input.ready = [series({}, (t) => (p && !p.ready && t >= rolloutAt + 60e3 ? 0 : 1))];
  }

  input.podsCreated = pods.map((p, i) => ({
    pod: p.name,
    created: isDeploy || broken ? rolloutAt + 15e3 * (i + 1) : now - (3 + i) * 24 * 3600e3,
  }));

  input.restarts = [];
  input.waiting = [];
  input.lastTerminated = [];
  for (const p of pods) {
    const created = input.podsCreated.find((c) => c.pod === p.name)!.created;
    for (const c of p.containers) {
      const total = c.restarts ?? 0;
      if (!total) {
        input.restarts.push(series({ pod: p.name, container: c.name }, (t) => (t >= created ? 0 : undefined)));
        continue;
      }
      const crashing = p.waitingReason === 'CrashLoopBackOff';
      // Restart times: every 5 minutes since the rollout when crash looping, spread otherwise.
      const times = crashing
        ? Array.from({ length: Math.min(total, 40) }, (_, i) => now - i * 5 * 60e3 - 30e3).filter((t) => t > created)
        : Array.from({ length: Math.min(total, 6) }, () => now - r() * 6 * 24 * 3600e3);
      const before = total - times.length;
      input.restarts.push(
        series({ pod: p.name, container: c.name }, (t) =>
          t < created ? undefined : before + times.filter((x) => x <= t).length
        )
      );
      input.lastTerminated.push({ pod: p.name, container: c.name, reason: crashing ? 'Error' : 'OOMKilled' });
      if (crashing) {
        for (const t of times.filter((x) => x >= from)) {
          events.push({
            t,
            line: `Warning BackOff pod/${p.name} Back-off restarting failed container ${c.name} in pod ${p.name}`,
          });
        }
      }
    }
    if (p.waitingReason) {
      const start = rolloutAt + 2 * 60e3;
      input.waiting.push(
        series({ pod: p.name, container: p.containers[0]?.name ?? 'main', reason: p.waitingReason }, (t) =>
          t >= start ? 1 : undefined
        )
      );
      if (p.waitingReason === 'ImagePullBackOff') {
        events.push({
          t: start,
          line: `Warning Failed pod/${p.name} Failed to pull image "${p.containers[0]?.image}": manifest unknown`,
        });
      }
    }
    if (p.phase === 'Pending') {
      events.push({
        t: rolloutAt + 30e3,
        line: `Warning FailedScheduling pod/${p.name} 0/7 nodes are available: 1 node(s) were not ready, 6 Insufficient memory.`,
      });
    }
  }
  input.events = events.filter((e) => e.t >= from && e.t <= to);
  return input;
}
