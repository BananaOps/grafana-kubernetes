import { buildTimeline, parseK8sEvent, shortImage, TimelineInput } from './timeline';

const MIN = 60e3;
const to = 1_800_000_000_000;
const from = to - 6 * 60 * MIN;
const stepMs = MIN;

function grid(fn: (t: number) => number | undefined) {
  const points: Array<[number, number]> = [];
  for (let t = from; t <= to; t += stepMs) {
    const v = fn(t);
    if (v !== undefined) {
      points.push([t, v]);
    }
  }
  return points;
}

const base: TimelineInput = { from, to, stepMs, kind: 'Deployment', name: 'payment' };

describe('buildTimeline', () => {
  it('turns ReplicaSets into rollouts with their image and the previous one', () => {
    const { events, summary } = buildTimeline({
      ...base,
      replicaSets: [
        { name: 'payment-old', created: from - 3 * 24 * 60 * MIN },
        { name: 'payment-new', created: to - 15 * MIN },
      ],
      images: [
        { replicaset: 'payment-old', container: 'api', image: 'registry.local/shop/payment:1.2.6' },
        { replicaset: 'payment-new', container: 'api', image: 'registry.local/shop/payment:1.2.7' },
      ],
    });
    const rollouts = events.filter((e) => e.category === 'rollout');
    expect(rollouts).toHaveLength(1);
    expect(rollouts[0].title).toBe('Rollout payment:1.2.7');
    expect(rollouts[0].detail).toContain('previous payment:1.2.6');
    expect(summary.lastChange?.t).toBe(to - 15 * MIN);
  });

  it('merges a crash loop into one restart burst and counts it since the rollout', () => {
    const rollout = to - 60 * MIN;
    const restartsAt = [rollout + 10 * MIN, rollout + 15 * MIN, rollout + 20 * MIN];
    const { events, summary } = buildTimeline({
      ...base,
      replicaSets: [{ name: 'payment-new', created: rollout }],
      restarts: [
        {
          labels: { pod: 'payment-new-x', container: 'api' },
          points: grid((t) => (t < rollout ? undefined : restartsAt.filter((r) => r <= t).length)),
        },
      ],
      lastTerminated: [{ pod: 'payment-new-x', container: 'api', reason: 'OOMKilled' }],
    });
    const restarts = events.filter((e) => e.category === 'restart');
    expect(restarts).toHaveLength(1);
    expect(restarts[0].title).toBe('Container api restarted 3 times');
    expect(restarts[0].detail).toContain('OOMKilled');
    expect(restarts[0].severity).toBe('critical');
    expect(summary.restarts).toBe(3);
  });

  it('reports ongoing and resolved waiting states, ignoring short ContainerCreating', () => {
    const { events } = buildTimeline({
      ...base,
      waiting: [
        {
          labels: { pod: 'p1', container: 'api', reason: 'CrashLoopBackOff' },
          points: grid((t) => (t >= to - 20 * MIN ? 1 : undefined)),
        },
        {
          labels: { pod: 'p2', container: 'api', reason: 'ImagePullBackOff' },
          points: grid((t) => (t >= from + 30 * MIN && t <= from + 50 * MIN ? 1 : undefined)),
        },
        {
          labels: { pod: 'p3', container: 'api', reason: 'ContainerCreating' },
          points: grid((t) => (t >= from + 60 * MIN && t <= from + 61 * MIN ? 1 : undefined)),
        },
      ],
    });
    const states = events.filter((e) => e.category === 'state');
    expect(states.map((e) => e.title).sort()).toEqual(['CrashLoopBackOff', 'ImagePullBackOff']);
    expect(states.find((e) => e.title === 'CrashLoopBackOff')?.ongoing).toBe(true);
    expect(states.find((e) => e.title === 'ImagePullBackOff')?.until).toBe(from + 50 * MIN);
  });

  it('follows ready replicas against the desired count', () => {
    const { events } = buildTimeline({
      ...base,
      desired: [{ labels: {}, points: grid(() => 3) }],
      ready: [
        {
          labels: {},
          points: grid((t) => (t < from + 60 * MIN ? 3 : t < from + 90 * MIN ? 1 : 3)),
        },
      ],
    });
    const titles = events.filter((e) => e.category === 'replicas').map((e) => [e.title, e.severity]);
    expect(titles).toEqual([
      ['All replicas ready (3/3)', 'ok'],
      ['Ready replicas 3 → 1 of 3', 'warning'],
    ]);
  });

  it('does not count a recovered drop of ready replicas as a problem', () => {
    const rollout = from + 50 * MIN;
    const { summary } = buildTimeline({
      ...base,
      replicaSets: [{ name: 'payment-new', created: rollout }],
      desired: [{ labels: {}, points: grid(() => 3) }],
      ready: [{ labels: {}, points: grid((t) => (t > rollout && t < rollout + 5 * MIN ? 2 : 3)) }],
    });
    expect(summary).toMatchObject({ restarts: 0, problems: 0 });
  });

  it('merges repeated Kubernetes events', () => {
    const line = JSON.stringify({ type: 'Warning', reason: 'BackOff', kind: 'Pod', name: 'p1', msg: 'Back-off' });
    const { events } = buildTimeline({
      ...base,
      events: [0, 5, 10].map((m) => ({ t: to - 30 * MIN + m * MIN, line })),
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ title: 'BackOff', count: 3, severity: 'warning', pod: 'p1' });
  });
});

describe('parseK8sEvent', () => {
  it('reads the JSON format of Alloy', () => {
    expect(
      parseK8sEvent('{"kind":"Pod","name":"api-1","reason":"Killing","type":"Normal","msg":"Stopping container"}')
    ).toEqual({ type: 'Normal', reason: 'Killing', kind: 'Pod', name: 'api-1', msg: 'Stopping container' });
  });

  it('reads logfmt with an objectRef', () => {
    expect(
      parseK8sEvent('type=Warning reason=Unhealthy objectRef=Pod/shop/api-1 msg="Readiness probe failed: 503"')
    ).toEqual({ type: 'Warning', reason: 'Unhealthy', kind: 'Pod', name: 'api-1', msg: 'Readiness probe failed: 503' });
  });

  it('reads the plain "Type Reason kind/name message" format', () => {
    expect(parseK8sEvent('Warning FailedScheduling pod/api-1 0/3 nodes are available')).toEqual({
      type: 'Warning',
      reason: 'FailedScheduling',
      kind: 'Pod',
      name: 'api-1',
      msg: '0/3 nodes are available',
    });
  });
});

describe('shortImage', () => {
  it('keeps the name and tag, and shortens digests', () => {
    expect(shortImage('123.dkr.ecr.eu-west-1.amazonaws.com/team/api:2.0.1')).toBe('api:2.0.1');
    expect(shortImage('ghcr.io/org/api@sha256:0123456789abcdef0123')).toBe('api@0123456789ab');
  });
});
