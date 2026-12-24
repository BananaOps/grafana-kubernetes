import { ClusterSnapshot } from '../types';
import { DEMO_CLUSTERS, demoInstantData, demoSizing } from './demo';
import { InstantResult } from './ds';
import { sizingQueries } from './queries';
import { buildSizing, resourcesYaml, roundCpu, roundMemory } from './sizing';
import { buildSnapshot } from './snapshot';

const MiB = 1024 ** 2;
const NOW = 1e12;
const s = (labels: Record<string, string>, value = 1) => ({ labels, value });

function cluster(requests: { cpu?: number; memory?: number }, limits: { cpu?: number; memory?: number }) {
  const pod = { namespace: 'shop', pod: 'web-7d9f8b6c5d-bcdfg' };
  const c = { ...pod, container: 'app' };
  const amounts = (r: typeof requests) =>
    Object.entries(r).map(([resource, value]) => s({ ...c, resource }, value as number));
  return buildSnapshot({
    podInfo: [s({ ...pod, node: 'n1', created_by_kind: 'ReplicaSet', created_by_name: 'web-7d9f8b6c5d' })],
    podPhase: [s({ ...pod, phase: 'Running' })],
    ctrInfo: [s({ ...c, image: 'web:1' })],
    deploySpec: [s({ namespace: 'shop', deployment: 'web' }, 3)],
    ctrRequests: amounts(requests),
    ctrLimits: amounts(limits),
  });
}

function usage(
  u: { cpu?: number; memory?: number; throttled?: number; oom?: boolean; hours?: number },
  pod = 'web-7d9f8b6c5d-bcdfg'
): InstantResult {
  const l = { namespace: 'shop', pod, container: 'app' };
  return {
    cpuP95: u.cpu === undefined ? [] : [s(l, u.cpu)],
    memoryMax: u.memory === undefined ? [] : [s(l, u.memory)],
    throttled: u.throttled === undefined ? [] : [s(l, u.throttled)],
    oomKilled: u.oom ? [s(l)] : [],
    since: [s(l, NOW / 1000 - (u.hours ?? 168) * 3600)],
  };
}

const one = (snap: ClusterSnapshot, data: InstantResult) => buildSizing(snap, data, NOW)[0];
const ids = (c: ReturnType<typeof one>) => c.findings.map((f) => f.id);
const big = { cpu: 1, memory: 1024 * MiB };

describe('buildSizing', () => {
  it('advises less when most of the request is unused, over all replicas', () => {
    const c = one(cluster(big, { memory: 1024 * MiB }), usage({ cpu: 0.2, memory: 200 * MiB }));
    expect(ids(c)).toEqual(['oversized']);
    expect(c.advised.requests).toEqual({ cpu: 0.23, memory: 240 * MiB });
    expect(c.advised.limits.memory).toBe(1024 * MiB);
    expect(c.reclaimable.cpu).toBeCloseTo(0.77 * 3);
    expect(c.reclaimable.memory).toBe((1024 - 240) * MiB * 3);
  });

  it('counts no gain on autoscaled workloads', () => {
    const snap = cluster(big, { memory: 1024 * MiB });
    snap.workloads[0].autoscaling = { min: 2, max: 9 };
    const c = one(snap, usage({ cpu: 0.2, memory: 200 * MiB }));
    expect(c.advised.requests.cpu).toBe(0.23);
    expect(c.reclaimable).toEqual({ cpu: 0, memory: 0 });
  });

  it('keeps requests that are close enough', () => {
    const c = one(cluster(big, { memory: 1500 * MiB }), usage({ cpu: 0.75, memory: 800 * MiB }));
    expect(c.findings).toEqual([]);
    expect(c.advised.requests).toEqual(big);
  });

  it('never advises less on a short history', () => {
    const c = one(cluster(big, { memory: 1500 * MiB }), usage({ cpu: 0.1, memory: 100 * MiB, hours: 3 }));
    expect(ids(c)).toEqual(['shortHistory']);
    expect(c.advised.requests).toEqual(big);
    expect(c.reclaimable).toEqual({ cpu: 0, memory: 0 });
  });

  it('raises the memory limit of a killed container and keeps its request', () => {
    const c = one(cluster(big, { memory: 1024 * MiB }), usage({ cpu: 0.8, memory: 300 * MiB, oom: true }));
    expect(ids(c)[0]).toBe('oom');
    expect(c.advised.requests.memory).toBe(1024 * MiB);
    expect(c.advised.limits.memory).toBe(1536 * MiB);
  });

  it('does not lower the CPU of a throttled container', () => {
    const c = one(cluster(big, { cpu: 1, memory: 1500 * MiB }), usage({ cpu: 0.2, memory: 800 * MiB, throttled: 0.4 }));
    expect(ids(c)).toEqual(['throttled']);
    expect(c.advised.requests.cpu).toBe(1);
    expect(c.advised.limits.cpu).toBe(2);
  });

  it('reports what is missing, and usage above the requests', () => {
    expect(ids(one(cluster({}, {}), usage({ cpu: 0.2, memory: 200 * MiB })))).toEqual(['missing']);
    const c = one(
      cluster({ cpu: 0.1, memory: 100 * MiB }, { memory: 900 * MiB }),
      usage({ cpu: 0.2, memory: 200 * MiB })
    );
    expect(ids(c)).toEqual(['under']);
    expect(c.advised.requests).toEqual({ cpu: 0.23, memory: 240 * MiB });
  });

  it('does not take missing usage for zero', () => {
    const c = one(cluster(big, big), {});
    expect(ids(c)).toEqual(['noData']);
    expect(c.advised.requests).toEqual(big);
  });

  it('counts the pods of previous rollouts, not those of other workloads', () => {
    const snap = cluster(big, { memory: 1500 * MiB });
    const old = usage({ cpu: 0.9, memory: 900 * MiB }, 'web-5c6d7f8b9g-zxwvt');
    expect(one(snap, old).cpuP95).toBe(0.9);
    expect(one(snap, usage({ cpu: 0.9 }, 'web-admin-5c6d7f8b9g-zxwvt')).cpuP95).toBeUndefined();
  });

  it('works on the demo cluster', () => {
    const snap = buildSnapshot(demoInstantData(DEMO_CLUSTERS[0]), DEMO_CLUSTERS[0]);
    const all = buildSizing(snap, demoSizing(snap.pods));
    const found = new Set(all.flatMap((c) => c.findings.map((f) => f.id)));
    expect([...found]).toEqual(expect.arrayContaining(['oom', 'oversized']));
    expect(all.some((c) => c.workload.kind === 'CronJob')).toBe(false);
  });
});

it('rounds up to readable quantities', () => {
  expect(roundCpu(0.001)).toBe(0.01);
  expect(roundCpu(0.121)).toBe(0.13);
  expect(roundCpu(1.21)).toBe(1.3);
  expect(roundMemory(1)).toBe(32 * MiB);
  expect(roundMemory(1100 * MiB)).toBe(1152 * MiB);
});

it('writes resources as YAML', () => {
  const c = one(cluster(big, { memory: 1024 * MiB }), usage({ cpu: 0.2, memory: 200 * MiB }));
  expect(resourcesYaml([c])).toBe(
    [
      'containers:',
      '  - name: app',
      '    resources:',
      '      requests:',
      '        cpu: 230m',
      '        memory: 240Mi',
      '      limits:',
      '        memory: 1024Mi',
    ].join('\n')
  );
});

it('limits the queries to the namespaces and the workload', () => {
  const scope = { clusterLabel: 'cluster', cluster: 'prod', ksmMatchers: 'job="ksm"' };
  const q = sizingQueries(scope, { namespaces: ['shop', 'data'], workload: 'web' }, '7d');
  expect(q.cpuP95).toContain('namespace=~"shop|data", pod=~"web-.+"');
  expect(q.cpuP95).toContain('[7d:10m]');
  expect(q.cpuP95).not.toContain('job="ksm"');
  expect(q.oomKilled).toContain('job="ksm"');
  expect(sizingQueries(scope, { namespaces: [] }, '1d').memoryMax).not.toContain('namespace=~');
});
