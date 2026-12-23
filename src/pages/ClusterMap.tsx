import React, { useMemo, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { InlineField, RadioButtonGroup, useStyles2, useTheme2 } from '@grafana/ui';
import { ClusterPage } from '../components/Common/ClusterPage';
import { HealthDot, KindTag, MiniBar } from '../components/Common/Common';
import { RADIUS as CORNER } from '../components/Common/tokens';
import { HexGroup, HexMap } from '../components/Map/HexMap';
import {
  cellStyle,
  COLOR_BY_OPTIONS,
  ColorBy,
  nodeColor,
  NodeTooltip,
  nodeRatio,
  podColor,
  PodTooltip,
} from '../components/Map/mapping';
import { useCluster } from '../hooks/useCluster';
import { workloadKey, worstHealth } from '../api/snapshot';
import { ClusterSnapshot, Health, NodeInfo } from '../types';
import { HEAT_LEGEND, HEALTH_LABEL } from '../utils/colors';
import { formatBytes, formatCores, ratio, shortNode } from '../utils/format';
import { testIds } from '../components/testIds';

type Show = 'pods' | 'nodes';
type GroupBy = 'node' | 'namespace' | 'workload' | 'zone' | 'pool' | 'none';
type Size = 'sm' | 'md' | 'lg';

const RADIUS: Record<Size, number> = { sm: 8, md: 13, lg: 20 };

export default function ClusterMap() {
  const [show, setShow] = useState<Show>('pods');
  const [groupBy, setGroupBy] = useState<GroupBy>('node');
  const [colorBy, setColorBy] = useState<ColorBy>('health');
  const [size, setSize] = useState<Size>('md');
  const s = useStyles2(getStyles);

  const groupOptions =
    show === 'pods'
      ? [
          { value: 'node' as const, label: 'Node' },
          { value: 'namespace' as const, label: 'Namespace' },
          { value: 'workload' as const, label: 'Workload' },
          { value: 'zone' as const, label: 'Zone' },
          { value: 'none' as const, label: 'None' },
        ]
      : [
          { value: 'zone' as const, label: 'Zone' },
          { value: 'pool' as const, label: 'Node pool' },
          { value: 'none' as const, label: 'None' },
        ];

  return (
    <ClusterPage testId={testIds.map.container}>
      {(snap) => (
        <>
          <div className={s.controls}>
            <InlineField label="Show">
              <RadioButtonGroup<Show>
                value={show}
                options={[
                  { value: 'pods', label: 'Pods', icon: 'cube' },
                  { value: 'nodes', label: 'Nodes', icon: 'database' },
                ]}
                onChange={(v) => {
                  setShow(v);
                  setGroupBy(v === 'pods' ? 'node' : 'zone');
                }}
              />
            </InlineField>
            <InlineField label="Group by">
              <RadioButtonGroup value={groupBy} options={groupOptions} onChange={setGroupBy} />
            </InlineField>
            <InlineField label="Color by">
              <RadioButtonGroup value={colorBy} options={COLOR_BY_OPTIONS} onChange={setColorBy} />
            </InlineField>
            <InlineField label="Size">
              <RadioButtonGroup
                value={size}
                options={[
                  { value: 'sm', label: 'S' },
                  { value: 'md', label: 'M' },
                  { value: 'lg', label: 'L' },
                ]}
                onChange={setSize}
              />
            </InlineField>
          </div>
          <Legend colorBy={colorBy} />
          {show === 'pods' ? (
            <PodMap snap={snap} groupBy={groupBy} colorBy={colorBy} radius={RADIUS[size]} />
          ) : (
            <NodeMap snap={snap} groupBy={groupBy} colorBy={colorBy} radius={Math.max(RADIUS[size] * 2, 22)} />
          )}
        </>
      )}
    </ClusterPage>
  );
}

function PodMap({
  snap,
  groupBy,
  colorBy,
  radius,
}: {
  snap: ClusterSnapshot;
  groupBy: GroupBy;
  colorBy: ColorBy;
  radius: number;
}) {
  const theme = useTheme2();
  const { select, selection, namespaces, search } = useCluster();
  const filtering = namespaces.length > 0 || search.trim() !== '';
  const nodes = useMemo(() => new Map(snap.nodes.map((n) => [n.name, n])), [snap.nodes]);

  const groups = useMemo<HexGroup[]>(() => {
    const buckets = new Map<string, typeof snap.pods>();
    for (const p of snap.pods) {
      let key: string;
      switch (groupBy) {
        case 'node':
          key = p.node ?? '';
          break;
        case 'namespace':
          key = p.namespace;
          break;
        case 'workload':
          key = workloadKey(p.ownerKind ?? 'Pod', p.namespace, p.ownerName ?? p.name);
          break;
        case 'zone':
          key = (p.node && nodes.get(p.node)?.zone) || '';
          break;
        default:
          key = 'all';
      }
      buckets.set(key, [...(buckets.get(key) ?? []), p]);
    }
    // In node view, also show empty nodes (unless a filter is active).
    if (groupBy === 'node') {
      for (const n of snap.nodes) {
        if (!buckets.has(n.name) && !filtering) {
          buckets.set(n.name, []);
        }
      }
    }

    const order: Record<Health, number> = { critical: 0, warning: 1, unknown: 2, ok: 3 };
    return [...buckets.entries()]
      .map(([key, pods]): HexGroup & { sortKey: string } => {
        const items = pods
          .slice()
          .sort((a, b) => order[a.health] - order[b.health] || a.name.localeCompare(b.name))
          .map((p) => ({
            id: p.id,
            ...cellStyle(theme, podColor(theme, p, colorBy), p.health, colorBy),
            tooltip: <PodTooltip pod={p} />,
            selected: selection?.type === 'pod' && selection.id === p.id,
            onClick: () => select({ type: 'pod', id: p.id }),
          }));
        const health = worstHealth(...pods.map((p) => p.health));
        if (groupBy === 'node') {
          const n = nodes.get(key);
          if (!key) {
            return {
              key: '__unscheduled',
              sortKey: '2',
              title: 'Unscheduled',
              aside: podCount(pods.length),
              subtitle: 'Waiting for an available node',
              items,
            };
          }
          return {
            key,
            sortKey: `1${key}`,
            title: (
              <>
                {n && n.health !== 'ok' && <HealthDot health={n.health} />} {shortNode(key)}
              </>
            ),
            aside: podCount(pods.length),
            subtitle: n ? [n.instanceType, n.zone, n.pool].filter(Boolean).join(' · ') || n.internalIp : undefined,
            header: n ? <NodeBars node={n} /> : undefined,
            emptyText: 'No pods on this node',
            items,
            onTitleClick: () => select({ type: 'node', id: key }),
          };
        }
        if (groupBy === 'workload') {
          const [kind, ns, name] = key.split('/');
          return {
            key,
            sortKey: `${order[health]}${ns}/${name}`,
            title: (
              <>
                <HealthDot health={health} /> <KindTag kind={kind as any} /> {name}
              </>
            ),
            aside: podCount(pods.length),
            subtitle: ns,
            items,
            onTitleClick: () => select({ type: 'workload', id: key }),
          };
        }
        return {
          key,
          sortKey: key,
          title: (
            <>
              <HealthDot health={health} /> {key || (groupBy === 'zone' ? 'No zone' : 'All pods')}
            </>
          ),
          aside: podCount(pods.length),
          subtitle: `${formatCores(pods.reduce((a, p) => a + (p.usage.cpu ?? 0), 0))} CPU · ${formatBytes(
            pods.reduce((a, p) => a + (p.usage.memory ?? 0), 0)
          )}`,
          items,
        };
      })
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  }, [snap, groupBy, colorBy, theme, nodes, select, selection, filtering]);

  return <HexMap groups={groups} radius={radius} />;
}

function NodeMap({
  snap,
  groupBy,
  colorBy,
  radius,
}: {
  snap: ClusterSnapshot;
  groupBy: GroupBy;
  colorBy: ColorBy;
  radius: number;
}) {
  const theme = useTheme2();
  const { select } = useCluster();
  const groups = useMemo<HexGroup[]>(() => {
    const buckets = new Map<string, NodeInfo[]>();
    for (const n of snap.nodes) {
      const key = groupBy === 'zone' ? (n.zone ?? 'No zone') : groupBy === 'pool' ? (n.pool ?? 'No pool') : 'Nodes';
      buckets.set(key, [...(buckets.get(key) ?? []), n]);
    }
    return [...buckets.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, nodes]) => ({
        key,
        title: (
          <>
            <HealthDot health={worstHealth(...nodes.map((n) => n.health))} /> {key}
          </>
        ),
        aside: `${nodes.length} node${nodes.length > 1 ? 's' : ''}`,
        subtitle: `${formatCores(nodes.reduce((a, n) => a + (n.allocatable.cpu ?? 0), 0))} CPU · ${formatBytes(
          nodes.reduce((a, n) => a + (n.allocatable.memory ?? 0), 0)
        )}`,
        items: nodes.map((n) => ({
          id: n.name,
          ...cellStyle(theme, nodeColor(theme, n, colorBy), n.health, colorBy),
          label: String(n.podCount),
          tooltip: <NodeTooltip node={n} />,
          onClick: () => select({ type: 'node', id: n.name }),
        })),
      }));
  }, [snap, groupBy, colorBy, theme, select]);
  return <HexMap groups={groups} radius={radius} />;
}

function podCount(n: number) {
  return `${n} pod${n > 1 ? 's' : ''}`;
}

function NodeBars({ node }: { node: NodeInfo }) {
  return (
    <>
      <MiniBar
        label="CPU"
        ratio={nodeRatio(node, 'cpu')}
        marker={ratio(node.requests.cpu, node.allocatable.cpu)}
        title={`CPU ${formatCores(node.usage.cpu)} used, ${formatCores(node.requests.cpu)} requested, ${formatCores(node.allocatable.cpu)} allocatable`}
      />
      <MiniBar
        label="Memory"
        ratio={nodeRatio(node, 'memory')}
        marker={ratio(node.requests.memory, node.allocatable.memory)}
        title={`Memory ${formatBytes(node.usage.memory)} used, ${formatBytes(node.requests.memory)} requested, ${formatBytes(node.allocatable.memory)} allocatable`}
      />
    </>
  );
}

function Legend({ colorBy }: { colorBy: ColorBy }) {
  const theme = useTheme2();
  const s = useStyles2(getStyles);
  const entries: Array<[string, string]> =
    colorBy === 'restarts'
      ? [
          ['0', theme.visualization.getColorByName('green')],
          ['some', theme.visualization.getColorByName('yellow')],
          ['many', theme.visualization.getColorByName('red')],
        ]
      : HEAT_LEGEND.map(([l, c]) => [l, theme.visualization.getColorByName(c)]);
  return (
    <div className={s.legend}>
      {colorBy === 'cpu' && <span>CPU usage / limit (or request)</span>}
      {colorBy === 'memory' && <span>Memory usage / limit (or request)</span>}
      {colorBy === 'health'
        ? (['ok', 'warning', 'critical', 'unknown'] as Health[]).map((h) => (
            <span key={h} className={s.legendItem}>
              <HealthDot health={h} size={14} /> {HEALTH_LABEL[h]}
            </span>
          ))
        : entries.map(([label, color]) => (
            <span key={label} className={s.legendItem}>
              <span className={s.swatch} style={{ background: color }} /> {label}
            </span>
          ))}
      <span className={s.hint}>Click a cell for details · the bar marker shows requests</span>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  controls: css({ display: 'flex', flexWrap: 'wrap', gap: theme.spacing(0, 2) }),
  legend: css({
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.spacing(2),
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  legendItem: css({ display: 'inline-flex', alignItems: 'center', gap: 6 }),
  swatch: css({ width: 12, height: 12, borderRadius: CORNER, display: 'inline-block' }),
  hint: css({ marginLeft: 'auto' }),
});
