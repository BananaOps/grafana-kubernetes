import React from 'react';
import { GrafanaTheme2 } from '@grafana/data';
import { Health, NodeInfo, PodInfo } from '../../types';
import { HEALTH_LABEL, healthColor, heatColor } from '../../utils/colors';
import { formatBytes, formatCores, formatPct, ratio, shortNode } from '../../utils/format';
import { HealthDot } from '../Common/Common';
import { healthStyle } from '../Common/tokens';

export type ColorBy = 'health' | 'cpu' | 'memory' | 'restarts';

export const COLOR_BY_OPTIONS: Array<{ value: ColorBy; label: string; description: string }> = [
  { value: 'health', label: 'Status', description: 'Pod health (phase, readiness, waiting reason)' },
  { value: 'cpu', label: 'CPU', description: 'CPU usage relative to request (pods) or allocatable (nodes)' },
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
      return p.phase === 'Succeeded' ? theme.colors.text.disabled : heatColor(theme, podRatio(p, by));
    case 'restarts':
      return p.restarts === 0
        ? theme.visualization.getColorByName('green')
        : heatColor(theme, Math.min(1, 0.6 + p.restarts / 50));
    default:
      return healthColor(theme, p.health);
  }
}

export function nodeColor(theme: GrafanaTheme2, n: NodeInfo, by: ColorBy): string {
  switch (by) {
    case 'cpu':
    case 'memory':
      return heatColor(theme, nodeRatio(n, by));
    case 'restarts':
      return healthColor(theme, n.health);
    default:
      return healthColor(theme, n.health);
  }
}

/** Fill, border and status glyph of a hexagon cell. */
export function cellStyle(theme: GrafanaTheme2, color: string, health: Health, by: ColorBy) {
  if (by !== 'health') {
    return { color };
  }
  const st = healthStyle(theme, health);
  return { color: st.fill, stroke: st.stroke, glyph: st.glyph || undefined, glyphColor: st.glyphColor };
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
        {pod.ready ? ' · ready' : ' · not ready'} · {pod.restarts} restart(s)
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
        {node.podCount} pods{node.allocatable.pods ? ` / ${node.allocatable.pods}` : ''}
      </span>
    </div>
  );
}
