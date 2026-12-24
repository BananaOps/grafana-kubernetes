import { formatMoney } from '../utils/format';
import { amountCost, clusterCost, costBy, createPricing, podCost } from './costs';
import { InstantResult } from './ds';
import { buildSnapshot } from './snapshot';

const GiB = 1024 ** 3;
const s = (labels: Record<string, string>, value = 1) => ({ labels, value });

function data(): InstantResult {
  const pod = (pod: string, node: string) => s({ namespace: 'shop', pod, node, created_by_kind: '<none>' });
  const amount = (p: string, resource: string, v: number) =>
    s({ namespace: 'shop', pod: p, container: 'c', resource }, v);
  return {
    nodeInfo: [s({ node: 'n1' }), s({ node: 'n2' })],
    nodeAlloc: ['n1', 'n2'].flatMap((node) => [
      s({ node, resource: 'cpu' }, 4),
      s({ node, resource: 'memory' }, 8 * GiB),
    ]),
    podInfo: [pod('a', 'n1'), pod('b', 'n2'), pod('done', 'n1'), pod('waiting', '')],
    podPhase: [
      s({ namespace: 'shop', pod: 'a', phase: 'Running' }),
      s({ namespace: 'shop', pod: 'b', phase: 'Running' }),
      s({ namespace: 'shop', pod: 'done', phase: 'Succeeded' }),
      s({ namespace: 'shop', pod: 'waiting', phase: 'Pending' }),
    ],
    ctrRequests: ['a', 'b', 'done', 'waiting'].flatMap((p) => [amount(p, 'cpu', 1), amount(p, 'memory', 2 * GiB)]),
    // Uses less CPU and more memory than requested.
    ctrCpu: [s({ namespace: 'shop', pod: 'a', container: 'c' }, 0.25)],
    ctrMem: [s({ namespace: 'shop', pod: 'a', container: 'c' }, 3 * GiB)],
  };
}
const settings = { cpuHourPrice: 0.1, memoryHourPrice: 0.01 };

describe('costs', () => {
  it('charges the larger of requests and usage', () => {
    const snap = buildSnapshot(data());
    const cost = podCost(
      snap.pods.find((p) => p.name === 'a')!,
      createPricing(snap, settings)
    )!;
    expect(cost.total).toBeCloseTo((0.1 + 0.03) * 730);
    expect(cost.unused).toBeCloseTo(0.075 * 730);
  });

  it('does not charge pods that hold nothing, nor call unknown usage unused', () => {
    const snap = buildSnapshot(data());
    const rows = costBy(snap.pods, createPricing(snap, settings), (p) => ({ id: p.name, name: p.name }));
    expect(rows.map((r) => r.id)).toEqual(['a', 'b']);
    expect(rows[1].unused).toBeUndefined();
  });

  it('splits the cluster between allocated and idle', () => {
    const snap = buildSnapshot(data());
    const c = clusterCost(snap, createPricing(snap, settings));
    expect(c.total).toBeCloseTo(2 * (0.4 + 0.08) * 730);
    expect(c.allocated! + c.idle!).toBeCloseTo(c.total!);
  });

  it('prefers OpenCost, node by node', () => {
    const d = { ...data(), nodeCpuPrice: [s({ node: 'n1' }, 0.5)], nodeMemPrice: [s({ node: 'n1' }, 0.05)] };
    const snap = buildSnapshot(d);
    expect(createPricing(snap, settings).source).toBe('mixed');
    expect(createPricing(snap, settings).of('n1')).toEqual({ cpu: 0.5, memory: 0.05 });
    expect(createPricing(snap, settings).of('n2')).toEqual({ cpu: 0.1, memory: 0.01 });
    expect(createPricing(snap, {})).toMatchObject({ source: 'opencost', unpriced: 1 });
  });

  it('has no cost without prices', () => {
    const snap = buildSnapshot(data());
    const pricing = createPricing(snap, {});
    expect(pricing.source).toBeUndefined();
    expect(clusterCost(snap, pricing).total).toBeUndefined();
    expect(amountCost({ cpu: 1, memory: 0 }, ['n1'], pricing)).toBeUndefined();
  });

  it('formats unknown currencies without failing', () => {
    expect(formatMoney(12, 'NOPE')).toBe('12 NOPE');
    expect(formatMoney(undefined, 'USD')).toBe('–');
  });
});

describe('CronJobs', () => {
  const cron = { namespace: 'shop', cronjob: 'digest' };
  const build = (extra: InstantResult) =>
    buildSnapshot({ cronInfo: [s({ ...cron, schedule: '0 * * * *' })], cronLastRun: [s(cron, 1000)], ...extra })
      .workloads[0];

  it('are listed between two runs, and flagged when the last one failed', () => {
    expect(build({ cronLastSuccess: [s(cron, 1040)] })).toMatchObject({ kind: 'CronJob', health: 'ok' });
    expect(build({ cronLastSuccess: [s(cron, 500)] })).toMatchObject({ health: 'warning', cron: { lastFailed: true } });
    // Still running, or metric not available: nothing to report.
    expect(build({ cronLastSuccess: [s(cron, 500)], cronActive: [s(cron, 1)] }).cron!.lastFailed).toBe(false);
    expect(build({}).cron!.lastFailed).toBe(false);
  });
});
