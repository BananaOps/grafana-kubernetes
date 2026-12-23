import { InstantResult } from './ds';
import { DEMO_CLUSTERS, demoInstantData } from './demo';
import { escapeRegex, fillTemplate, sel, snapshotQueries } from './queries';
import { buildSnapshot, filterSnapshot } from './snapshot';

const s = (labels: Record<string, string>, value = 1) => ({ labels, value });

function fixture(): InstantResult {
  return {
    nodeInfo: [s({ node: 'n1', kubelet_version: 'v1.32' }), s({ node: 'n2' })],
    nodeCond: [s({ node: 'n1', condition: 'Ready' }), s({ node: 'n2', condition: 'DiskPressure' })],
    nodeAlloc: [s({ node: 'n1', resource: 'cpu' }, 4), s({ node: 'n1', resource: 'memory' }, 8e9)],
    podInfo: [
      s({
        namespace: 'shop',
        pod: 'web-7d9f8b6c5d-abcde',
        node: 'n1',
        pod_ip: '10.0.0.1',
        created_by_kind: 'ReplicaSet',
        created_by_name: 'web-7d9f8b6c5d',
      }),
      s({
        namespace: 'shop',
        pod: 'web-7d9f8b6c5d-fghij',
        node: 'n1',
        pod_ip: '10.0.0.2',
        created_by_kind: 'ReplicaSet',
        created_by_name: 'web-7d9f8b6c5d',
      }),
      s({
        namespace: 'shop',
        pod: 'db-0',
        node: 'n2',
        pod_ip: '10.0.0.3',
        created_by_kind: 'StatefulSet',
        created_by_name: 'db',
      }),
      s({ namespace: 'shop', pod: 'pending-x', created_by_kind: '<none>', created_by_name: '<none>' }),
    ],
    podPhase: [
      s({ namespace: 'shop', pod: 'web-7d9f8b6c5d-abcde', phase: 'Running' }),
      s({ namespace: 'shop', pod: 'web-7d9f8b6c5d-fghij', phase: 'Running' }),
      s({ namespace: 'shop', pod: 'db-0', phase: 'Running' }),
      s({ namespace: 'shop', pod: 'pending-x', phase: 'Pending' }),
    ],
    podReady: [
      s({ namespace: 'shop', pod: 'web-7d9f8b6c5d-abcde' }, 1),
      s({ namespace: 'shop', pod: 'web-7d9f8b6c5d-fghij' }, 0),
      s({ namespace: 'shop', pod: 'db-0' }, 1),
    ],
    ctrRestarts: [s({ namespace: 'shop', pod: 'web-7d9f8b6c5d-fghij', container: 'app' }, 12)],
    ctrWaiting: [s({ namespace: 'shop', pod: 'web-7d9f8b6c5d-fghij', container: 'app', reason: 'CrashLoopBackOff' })],
    ctrRequests: [
      s({ namespace: 'shop', pod: 'web-7d9f8b6c5d-abcde', container: 'app', resource: 'cpu' }, 0.5),
      s({ namespace: 'shop', pod: 'web-7d9f8b6c5d-abcde', container: 'sidecar', resource: 'cpu' }, 0.1),
    ],
    ctrCpu: [s({ namespace: 'shop', pod: 'web-7d9f8b6c5d-abcde', container: 'app' }, 0.25)],
    rsOwner: [s({ namespace: 'shop', replicaset: 'web-7d9f8b6c5d', owner_kind: 'Deployment', owner_name: 'web' })],
    deploySpec: [s({ namespace: 'shop', deployment: 'web' }, 2)],
    deployReady: [s({ namespace: 'shop', deployment: 'web' }, 1)],
    svcInfo: [
      s({ namespace: 'shop', service: 'web', cluster_ip: '172.20.0.1' }),
      s({ namespace: 'shop', service: 'db-headless', cluster_ip: 'None' }),
    ],
    endpoints: [s({ namespace: 'shop', endpoint: 'web', ip: '10.0.0.1' })],
    ingress: [
      s({
        namespace: 'shop',
        ingress: 'web',
        host: 'shop.example.com',
        path: '/',
        service_name: 'web',
        service_port: '80',
      }),
    ],
  };
}

describe('buildSnapshot', () => {
  const snap = buildSnapshot(fixture(), 'c1');

  it('resolves pod owners through ReplicaSets', () => {
    const web = snap.workloads.find((w) => w.id === 'Deployment/shop/web')!;
    expect(web.pods).toHaveLength(2);
    expect(web.desired).toBe(2);
    expect(web.ready).toBe(1);
    expect(web.health).toBe('warning');
  });

  it('flags crash looping pods as critical', () => {
    const p = snap.pods.find((x) => x.name === 'web-7d9f8b6c5d-fghij')!;
    expect(p.waitingReason).toBe('CrashLoopBackOff');
    expect(p.restarts).toBe(12);
    expect(p.health).toBe('critical');
  });

  it('sums container resources into pods and nodes', () => {
    const p = snap.pods.find((x) => x.name === 'web-7d9f8b6c5d-abcde')!;
    expect(p.requests.cpu).toBeCloseTo(0.6);
    expect(p.usage.cpu).toBe(0.25);
    const n1 = snap.nodes.find((n) => n.name === 'n1')!;
    expect(n1.podCount).toBe(2);
    expect(n1.requests.cpu).toBeCloseTo(0.6);
    expect(n1.health).toBe('ok');
  });

  it('computes node health from conditions', () => {
    const n2 = snap.nodes.find((n) => n.name === 'n2')!;
    expect(n2.ready).toBe(false);
    expect(n2.pressures).toEqual(['DiskPressure']);
    expect(n2.health).toBe('critical');
  });

  it('links services to workloads from endpoints, or by name as a fallback', () => {
    const web = snap.services.find((x) => x.name === 'web')!;
    expect(web.targets).toEqual(['Deployment/shop/web']);
    expect(web.inferred).toBe(false);
    const db = snap.services.find((x) => x.name === 'db-headless')!;
    expect(db.targets).toEqual(['StatefulSet/shop/db']);
    expect(db.inferred).toBe(true);
  });

  it('keeps standalone and unscheduled pods', () => {
    const p = snap.pods.find((x) => x.name === 'pending-x')!;
    expect(p.node).toBeUndefined();
    expect(p.health).toBe('warning');
    expect(snap.workloads.some((w) => w.id === 'Pod/shop/pending-x')).toBe(true);
  });

  it('filters by namespace and text', () => {
    expect(filterSnapshot(snap, ['other']).pods).toHaveLength(0);
    const f = filterSnapshot(snap, [], 'db');
    expect(f.pods.map((p) => p.name)).toEqual(['db-0']);
    expect(f.nodes).toHaveLength(2);
  });

  it('warns when cAdvisor metrics are missing', () => {
    expect(buildSnapshot({ podInfo: fixture().podInfo }).warnings.some((w) => w.includes('cAdvisor'))).toBe(true);
  });
});

describe('demo data', () => {
  it('produces a consistent cluster through the real parser', () => {
    const snap = buildSnapshot(demoInstantData(DEMO_CLUSTERS[0]), DEMO_CLUSTERS[0]);
    expect(snap.nodes.length).toBeGreaterThan(3);
    expect(snap.pods.length).toBeGreaterThan(40);
    expect(snap.pods.some((p) => p.health === 'critical')).toBe(true);
    expect(snap.services.every((x) => !x.inferred)).toBe(true);
    expect(snap.warnings).toEqual([]);
  });
});

describe('queries', () => {
  it('adds the cluster and extra matchers to kube-state-metrics queries only', () => {
    const q = snapshotQueries({ clusterLabel: 'cluster', cluster: 'prod', ksmMatchers: 'job="ksm"' });
    expect(q.podInfo).toContain('kube_pod_info{cluster="prod", job="ksm"}');
    expect(q.ctrCpu).toContain('cluster="prod"');
    expect(q.ctrCpu).not.toContain('job="ksm"');
  });

  it('escapes values', () => {
    expect(sel({ clusterLabel: 'c', cluster: 'a"b' })).toBe('{c="a\\"b"}');
    expect(escapeRegex('a.b')).toBe('a\\\\.b');
    expect(fillTemplate('{ns="$namespace", pod="$pod"} $unknown', { namespace: 'x', pod: 'y' })).toBe(
      '{ns="x", pod="y"} $unknown'
    );
  });
});
