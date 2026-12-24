import React, { useMemo } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Combobox, InlineField, RadioButtonGroup, useStyles2, useTheme2 } from '@grafana/ui';
import { ClusterPage } from '../components/Common/ClusterPage';
import { HealthDot, KindTag, MiniBar } from '../components/Common/Common';
import { RADIUS as CORNER } from '../components/Common/tokens';
import { HexGroup, HexMap } from '../components/Map/HexMap';
import {
  cellStyle,
  COLOR_BY_OPTIONS,
  ColorBy,
  nodeColor,
  nodeLabel,
  NodeTooltip,
  nodeRatio,
  podColor,
  podLabel,
  PodTooltip,
  podValue,
} from '../components/Map/mapping';
import { useCluster, useElementWidth, useUrlParam } from '../hooks/useCluster';
import { workloadKey, worstHealth } from '../api/snapshot';
import { ClusterSnapshot, Health, NodeInfo } from '../types';
import { HEALTH_LABEL, HEAT_SCALE, outlineOf, RESTART_SCALE, scaleColor } from '../utils/colors';
import { formatBytes, formatCores, plural, ratio, shortNode, sumDefined } from '../utils/format';
import { testIds } from '../components/testIds';

const SHOW = ['pods', 'nodes'] as const;
const SIZES = ['sm', 'md', 'lg'] as const;
type Show = (typeof SHOW)[number];
type GroupBy = 'node' | 'namespace' | 'workload' | 'zone' | 'pool' | 'none';
type Size = (typeof SIZES)[number];

const RADIUS: Record<Size, number> = { sm: 8, md: 13, lg: 20 };
// Cells large enough for a finger on touch screens.
const DEFAULT_SIZE: Size = window.matchMedia?.('(pointer: coarse)').matches ? 'lg' : 'md';

export default function ClusterMap() {
  const { updateParams } = useCluster();
  const [show] = useUrlParam<Show>('show', SHOW, 'pods');

  const groupOptions: Array<{ value: GroupBy; label: string }> =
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

  const [groupBy, setGroupBy] = useUrlParam<GroupBy>(
    'group',
    groupOptions.map((o) => o.value),
    show === 'pods' ? 'node' : 'zone'
  );
  // Restarts are counted per pod.
  const colorOptions = show === 'pods' ? COLOR_BY_OPTIONS : COLOR_BY_OPTIONS.filter((o) => o.value !== 'restarts');
  const [colorBy, setColorBy] = useUrlParam<ColorBy>(
    'color',
    colorOptions.map((o) => o.value),
    'health'
  );
  const [size, setSize] = useUrlParam<Size>('size', SIZES, DEFAULT_SIZE);

  return (
    <ClusterPage testId={testIds.map.container}>
      {(snap) => (
        <>
          <Controls
            choices={[
              {
                label: 'Show',
                value: show,
                options: [
                  { value: 'pods', label: 'Pods', icon: 'cube' },
                  { value: 'nodes', label: 'Nodes', icon: 'database' },
                ],
                onChange: (v) => updateParams({ show: v === 'pods' ? undefined : v, group: undefined }),
              },
              { label: 'Group by', value: groupBy, options: groupOptions, onChange: (v) => setGroupBy(v as GroupBy) },
              { label: 'Color by', value: colorBy, options: colorOptions, onChange: (v) => setColorBy(v as ColorBy) },
              {
                label: 'Size',
                value: size,
                options: [
                  { value: 'sm', label: 'S' },
                  { value: 'md', label: 'M' },
                  { value: 'lg', label: 'L' },
                ],
                onChange: (v) => setSize(v as Size),
              },
            ]}
          />
          <Legend colorBy={colorBy} show={show} />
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

interface Choice {
  label: string;
  value: string;
  options: Array<{ value: string; label: string; icon?: string; description?: string }>;
  onChange: (v: string) => void;
}

/** Width under which the longest group of buttons no longer fits. */
const NARROW = 520;

/** Map options: button groups, or dropdowns when there is no room for them. */
function Controls({ choices }: { choices: Choice[] }) {
  const s = useStyles2(getStyles);
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const narrow = width > 0 && width < NARROW;
  return (
    <div ref={ref} className={narrow ? s.controlsNarrow : s.controls}>
      {choices.map((c) =>
        narrow ? (
          <label key={c.label} className={s.choice}>
            <span>{c.label}</span>
            <Combobox
              aria-label={c.label}
              value={c.value}
              options={c.options.map(({ value, label }) => ({ value, label }))}
              onChange={(o) => c.onChange(o.value)}
            />
          </label>
        ) : (
          <InlineField key={c.label} label={c.label}>
            <RadioButtonGroup value={c.value} options={c.options} onChange={c.onChange} />
          </InlineField>
        )
      )}
    </div>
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
            name: podLabel(p, colorBy),
            ...cellStyle(theme, podColor(theme, p, colorBy), p.health, colorBy),
            label: podValue(p, colorBy),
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
              name: 'Unscheduled pods',
              sortKey: '2',
              title: 'Unscheduled',
              aside: plural(pods.length, 'pod'),
              subtitle: 'Waiting for an available node',
              items,
            };
          }
          return {
            key,
            name: `Pods on ${shortNode(key)}`,
            sortKey: `1${key}`,
            title: (
              <>
                {n && n.health !== 'ok' && <HealthDot health={n.health} />} {shortNode(key)}
              </>
            ),
            aside: plural(pods.length, 'pod'),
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
            name: `Pods of ${kind} ${name}`,
            sortKey: `${order[health]}${ns}/${name}`,
            title: (
              <>
                <HealthDot health={health} /> <KindTag kind={kind as any} /> {name}
              </>
            ),
            aside: plural(pods.length, 'pod'),
            subtitle: ns,
            items,
            onTitleClick: () => select({ type: 'workload', id: key }),
          };
        }
        return {
          key,
          name: groupBy === 'none' ? 'All pods' : `Pods in ${key || 'no zone'}`,
          sortKey: key,
          title: (
            <>
              <HealthDot health={health} /> {key || (groupBy === 'zone' ? 'No zone' : 'All pods')}
            </>
          ),
          aside: plural(pods.length, 'pod'),
          subtitle: `${formatCores(sumDefined(pods.map((p) => p.usage.cpu)))} CPU · ${formatBytes(
            sumDefined(pods.map((p) => p.usage.memory))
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
        name: groupBy === 'none' ? 'All nodes' : `Nodes in ${key}`,
        title: (
          <>
            <HealthDot health={worstHealth(...nodes.map((n) => n.health))} /> {key}
          </>
        ),
        aside: plural(nodes.length, 'node'),
        subtitle: `${formatCores(sumDefined(nodes.map((n) => n.allocatable.cpu)))} CPU · ${formatBytes(
          sumDefined(nodes.map((n) => n.allocatable.memory))
        )}`,
        items: nodes.map((n) => ({
          id: n.name,
          name: nodeLabel(n, colorBy),
          ...cellStyle(theme, nodeColor(theme, n, colorBy), n.health, colorBy),
          label: String(n.podCount),
          tooltip: <NodeTooltip node={n} />,
          onClick: () => select({ type: 'node', id: n.name }),
        })),
      }));
  }, [snap, groupBy, colorBy, theme, select]);
  return <HexMap groups={groups} radius={radius} />;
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

function Legend({ colorBy, show }: { colorBy: ColorBy; show: Show }) {
  const base = show === 'pods' ? 'limit (or request)' : 'allocatable';
  const theme = useTheme2();
  const s = useStyles2(getStyles);
  const entries: Array<[string, string]> = (colorBy === 'restarts' ? RESTART_SCALE : HEAT_SCALE).map((x) => [
    x.label,
    scaleColor(theme, [x], x.min),
  ]);
  if (colorBy !== 'restarts') {
    entries.push(['Unknown', scaleColor(theme, HEAT_SCALE)]);
  }
  return (
    <div className={s.legend}>
      {colorBy === 'cpu' && <span>CPU usage / {base}</span>}
      {colorBy === 'memory' && <span>Memory usage / {base}</span>}
      {colorBy === 'restarts' && <span>Container restarts</span>}
      {colorBy === 'health'
        ? (['ok', 'warning', 'critical', 'unknown'] as Health[]).map((h) => (
            <span key={h} className={s.legendItem}>
              <HealthDot health={h} size={14} /> {HEALTH_LABEL[h]}
            </span>
          ))
        : entries.map(([label, color]) => (
            <span key={label} className={s.legendItem}>
              <span
                className={s.swatch}
                style={{ background: color, border: `1px solid ${outlineOf(theme, color)}` }}
              />{' '}
              {label}
            </span>
          ))}
      <span className={s.hint}>
        Click a cell for details, arrow keys move between cells
        {show === 'pods' ? ' · the bar marker shows requests' : ' · the number is the count of pods'}
      </span>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  controls: css({ display: 'flex', flexWrap: 'wrap', gap: theme.spacing(0, 2) }),
  controlsNarrow: css({
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
    gap: theme.spacing(1),
  }),
  choice: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.5),
    minWidth: 0,
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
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
