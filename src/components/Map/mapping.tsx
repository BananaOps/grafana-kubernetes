import React from 'react';
import { GrafanaTheme2 } from '@grafana/data';
import { Health, NodeInfo, PodInfo } from '../../types';
import { HEALTH_LABEL, healthColor, HEAT_SCALE, outlineOf, RESTART_SCALE, scaleColor } from '../../utils/colors';
import { formatBytes, formatCores, formatPct, plural, ratio, shortNode } from '../../utils/format';
import { HealthDot } from '../Common/Common';
import { healthStyle } from '../Common/tokens';

export type ColorBy = 'health' | 'cpu' | 'memory' | 'restarts';

export const COLOR_BY_OPTIONS: Array<{ value: ColorBy; label: string; description: string }> = [
  { value: 'health', label: 'Status', description: 'Pod health (phase, readiness, waiting reason)' },
  { value: 'cpu', label: 'CPU', description: 'CPU usage relative to limit/request (pods) or allocatable (nodes)' },
  {
    value: 'memory',
    label: 'Memory',
    description: 'Memory usage relative to limit/request (pods) or allocatable (nodes)',
  },
  { value: 'restarts', label: 'Restarts', description: 'Container restarts' },
];

export function podRatio(p: PodInfo, by: 'cpu' | 'memory'): number | undefined {
  if (by === 'cpu') {
    return ratio(p.usage.cpu, p.limits.cpu ?? p.requests.cpu);
  }
  return ratio(p.usage.memory, p.limits.memory ?? p.requests.memory);
}

export function nodeRatio(n: NodeInfo, by: 'cpu' | 'memory'): number | undefined {
  return ratio(n.usage[by], n.allocatable[by]);
}

export function podColor(theme: GrafanaTheme2, p: PodInfo, by: ColorBy): string {
  switch (by) {
    case 'cpu':
    case 'memory':
      return p.phase === 'Succeeded' ? theme.colors.text.disabled : scaleColor(theme, HEAT_SCALE, podRatio(p, by));
    case 'restarts':
      return scaleColor(theme, RESTART_SCALE, p.restarts);
    default:
      return healthColor(theme, p.health);
  }
}

export function nodeColor(theme: GrafanaTheme2, n: NodeInfo, by: ColorBy): string {
  switch (by) {
    case 'cpu':
    case 'memory':
      return scaleColor(theme, HEAT_SCALE, nodeRatio(n, by));
    default:
      return healthColor(theme, n.health);
  }
}

/** Value written in the large cells, so that it does not rely on color alone. */
export function podValue(p: PodInfo, by: ColorBy): string | undefined {
  if (by === 'restarts') {
    return String(p.restarts);
  }
  return by === 'health' ? undefined : formatPct(podRatio(p, by));
}

/** Fill, border and status glyph of a hexagon cell. */
export function cellStyle(theme: GrafanaTheme2, color: string, health: Health, by: ColorBy) {
  if (by !== 'health') {
    return { color, stroke: outlineOf(theme, color) };
  }
  const st = healthStyle(theme, health);
  return { color: st.fill, stroke: st.stroke, glyph: st.glyph || undefined, glyphColor: st.glyphColor };
}

/** Spoken name of a pod cell. */
export function podLabel(p: PodInfo, by: ColorBy = 'health'): string {
  return [
    `Pod ${p.name}`,
    p.namespace,
    HEALTH_LABEL[p.health],
    p.waitingReason,
    valueLabel(by, podRatio, p, p.restarts),
  ]
    .filter(Boolean)
    .join(', ');
}

/** Spoken name of a node cell. */
export function nodeLabel(n: NodeInfo, by: ColorBy = 'health'): string {
  return [
    `Node ${shortNode(n.name)}`,
    n.ready ? HEALTH_LABEL[n.health] : 'NotReady',
    ...n.pressures,
    plural(n.podCount, 'pod'),
    valueLabel(by, nodeRatio, n),
  ]
    .filter(Boolean)
    .join(', ');
}

function valueLabel<T>(
  by: ColorBy,
  ratioOf: (o: T, by: 'cpu' | 'memory') => number | undefined,
  o: T,
  restarts?: number
): string | undefined {
  if (by === 'cpu' || by === 'memory') {
    return `${by === 'cpu' ? 'CPU' : 'memory'} ${formatPctOrUnknown(ratioOf(o, by))}`;
  }
  return by === 'restarts' && restarts !== undefined ? plural(restarts, 'restart') : undefined;
}

function formatPctOrUnknown(r?: number) {
  return r === undefined ? 'unknown' : formatPct(r);
}

export function PodTooltip({ pod }: { pod: PodInfo }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <HealthDot health={pod.health} size={8} /> {pod.name}
      </strong>
      <span>
        {pod.namespace} · {pod.ownerKind ?? 'Pod'} {pod.ownerName ?? ''}
      </span>
      <span>
        {pod.phase}
        {pod.waitingReason ? ` · ${pod.waitingReason}` : ''}
        {pod.ready ? ' · ready' : ' · not ready'} · {plural(pod.restarts, 'restart')}
      </span>
      <span>
        CPU {formatCores(pod.usage.cpu)} / req {formatCores(pod.requests.cpu)}
        {pod.limits.cpu ? ` / lim ${formatCores(pod.limits.cpu)}` : ''}
      </span>
      <span>
        Mem {formatBytes(pod.usage.memory)} / req {formatBytes(pod.requests.memory)}
        {pod.limits.memory ? ` / lim ${formatBytes(pod.limits.memory)}` : ''}
      </span>
      <span>Node {shortNode(pod.node)}</span>
    </div>
  );
}

export function NodeTooltip({ node }: { node: NodeInfo }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <HealthDot health={node.health} size={8} /> {node.name}
      </strong>
      <span>
        {HEALTH_LABEL[node.health]}
        {node.pressures.length ? ` · ${node.pressures.join(', ')}` : ''}
        {node.unschedulable ? ' · cordoned' : ''}
      </span>
      <span>{[node.instanceType, node.zone, node.pool].filter(Boolean).join(' · ')}</span>
      <span>
        CPU {formatCores(node.usage.cpu)} / {formatCores(node.allocatable.cpu)} ({formatPct(nodeRatio(node, 'cpu'))})
      </span>
      <span>
        Mem {formatBytes(node.usage.memory)} / {formatBytes(node.allocatable.memory)} (
        {formatPct(nodeRatio(node, 'memory'))})
      </span>
      <span>
        {node.allocatable.pods ? `${node.podCount} / ${node.allocatable.pods} pods` : plural(node.podCount, 'pod')}
      </span>
    </div>
  );
}
