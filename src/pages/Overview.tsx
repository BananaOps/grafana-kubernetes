import React, { useMemo } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Icon, LinkButton, useStyles2, useTheme2 } from '@grafana/ui';
import { ClusterPage } from '../components/Common/ClusterPage';
import { HealthDot, Section, Stat, StatStrip, UsageBar } from '../components/Common/Common';
import { barColor, barTrack, healthStyle, RADIUS } from '../components/Common/tokens';
import { HexMap } from '../components/Map/HexMap';
import { nodeColor, NodeTooltip } from '../components/Map/mapping';
import { testIds } from '../components/testIds';
import { ROUTES } from '../constants';
import { useCluster } from '../hooks/useCluster';
import { worstHealth } from '../api/snapshot';
import { ClusterSnapshot, Health, Selection } from '../types';
import { formatBytes, formatCores, formatPct, ratio, shortNode } from '../utils/format';
import { prefixRoute } from '../utils/utils.routing';
import { useLocation } from 'react-router-dom';

export default function Overview() {
  return <ClusterPage testId={testIds.overview.container}>{(snap) => <OverviewBody snap={snap} />}</ClusterPage>;
}

interface Issue {
  health: Health;
  kind: 'Node' | 'Pod' | 'Deployment' | 'StatefulSet' | 'DaemonSet' | 'Job' | 'CronJob' | 'ReplicaSet';
  name: string;
  namespace?: string;
  reason: string;
  sel: Selection;
}

function OverviewBody({ snap }: { snap: ClusterSnapshot }) {
  const s = useStyles2(getStyles);
  const theme = useTheme2();
  const { select, setNamespaces } = useCluster();
  const { search } = useLocation();

  const stats = useMemo(() => {
    const sum = (vals: Array<number | undefined>) => vals.reduce<number>((a, v) => a + (v ?? 0), 0);
    const pods = snap.pods;
    const byPhase = (ph: string) => pods.filter((p) => p.phase === ph).length;
    return {
      nodesReady: snap.nodes.filter((n) => n.ready).length,
      zones: new Set(snap.nodes.map((n) => n.zone).filter(Boolean)).size,
      running: byPhase('Running'),
      pending: byPhase('Pending'),
      failed: byPhase('Failed') + pods.filter((p) => p.health === 'critical' && p.phase === 'Running').length,
      healthyWorkloads: snap.workloads.filter((w) => w.health === 'ok').length,
      restarts: sum(pods.map((p) => p.restarts)),
      cpuUsed: sum(snap.nodes.map((n) => n.usage.cpu)),
      cpuReq: sum(snap.nodes.map((n) => n.requests.cpu)),
      cpuAlloc: sum(snap.nodes.map((n) => n.allocatable.cpu)),
      memUsed: sum(snap.nodes.map((n) => n.usage.memory)),
      memReq: sum(snap.nodes.map((n) => n.requests.memory)),
      memAlloc: sum(snap.nodes.map((n) => n.allocatable.memory)),
    };
  }, [snap]);

  const issues = useMemo<Issue[]>(() => {
    const list: Issue[] = [];
    for (const n of snap.nodes) {
      if (n.health !== 'ok') {
        const reasons = [!n.ready && 'NotReady', ...n.pressures, n.unschedulable && 'Cordoned'].filter(Boolean);
        list.push({
          health: n.health,
          kind: 'Node',
          name: n.name,
          reason: reasons.join(', '),
          sel: { type: 'node', id: n.name },
        });
      }
    }
    for (const w of snap.workloads) {
      if (w.health !== 'ok' && w.kind !== 'Pod' && w.ready < w.desired) {
        list.push({
          health: w.health,
          kind: w.kind as Issue['kind'],
          name: w.name,
          namespace: w.namespace,
          reason: `${w.ready}/${w.desired} ready`,
          sel: { type: 'workload', id: w.id },
        });
      }
    }
    for (const p of snap.pods) {
      if (
        p.health === 'critical' ||
        (p.health === 'warning' && (p.phase === 'Pending' || p.restarts >= 5 || p.waitingReason))
      ) {
        const reason =
          p.waitingReason ??
          (p.phase !== 'Running'
            ? p.phase
            : p.restarts >= 5
              ? `${p.restarts} restarts`
              : !p.ready
                ? 'Not ready'
                : 'High memory');
        list.push({
          health: p.health,
          kind: 'Pod',
          name: p.name,
          namespace: p.namespace,
          reason,
          sel: { type: 'pod', id: p.id },
        });
      }
    }
    const order: Record<Health, number> = { critical: 0, warning: 1, unknown: 2, ok: 3 };
    return list.sort((a, b) => order[a.health] - order[b.health] || a.kind.localeCompare(b.kind));
  }, [snap]);

  const namespaces = useMemo(() => {
    const m = new Map<string, { pods: number; workloads: number; cpu: number; mem: number; health: Health[] }>();
    for (const p of snap.pods) {
      const e = m.get(p.namespace) ?? { pods: 0, workloads: 0, cpu: 0, mem: 0, health: [] };
      e.pods++;
      e.cpu += p.usage.cpu ?? 0;
      e.mem += p.usage.memory ?? 0;
      e.health.push(p.health);
      m.set(p.namespace, e);
    }
    for (const w of snap.workloads) {
      const e = m.get(w.namespace);
      if (e) {
        e.workloads++;
      }
    }
    return [...m.entries()].sort((a, b) => b[1].cpu - a[1].cpu);
  }, [snap]);
  const maxNsCpu = Math.max(...namespaces.map(([, e]) => e.cpu), 0.001);

  const topCpu = [...snap.pods].sort((a, b) => (b.usage.cpu ?? 0) - (a.usage.cpu ?? 0)).slice(0, 6);
  const topMem = [...snap.pods].sort((a, b) => (b.usage.memory ?? 0) - (a.usage.memory ?? 0)).slice(0, 6);

  return (
    <div className={s.grid}>
      <div className={s.stats}>
        <StatStrip>
          <Stat
            title="Nodes ready"
            value={stats.nodesReady}
            total={snap.nodes.length}
            sub={
              stats.nodesReady === snap.nodes.length
                ? `${stats.zones} zone${stats.zones > 1 ? 's' : ''}`
                : `${snap.nodes.length - stats.nodesReady} not ready`
            }
            tone={stats.nodesReady === snap.nodes.length ? undefined : 'critical'}
          />
          <Stat
            title="Pods running"
            value={stats.running}
            total={snap.pods.length}
            sub={
              stats.failed || stats.pending
                ? [stats.failed && `${stats.failed} failing`, stats.pending && `${stats.pending} pending`]
                    .filter(Boolean)
                    .join(', ')
                : 'all running'
            }
            tone={stats.failed ? 'critical' : stats.pending ? 'warning' : undefined}
          />
          <Stat
            title="Healthy workloads"
            value={stats.healthyWorkloads}
            total={snap.workloads.length}
            sub={`${namespaces.length} namespaces · ${snap.services.length} services`}
          />
          <Stat
            title="CPU used"
            value={formatPct(ratio(stats.cpuUsed, stats.cpuAlloc))}
            unit={`${formatCores(stats.cpuUsed)} / ${formatCores(stats.cpuAlloc)} cores`}
            bar={ratio(stats.cpuUsed, stats.cpuAlloc)}
            sub={`${formatPct(ratio(stats.cpuReq, stats.cpuAlloc))} requested`}
          />
          <Stat
            title="Memory used"
            value={formatPct(ratio(stats.memUsed, stats.memAlloc))}
            unit={`${formatBytes(stats.memUsed)} / ${formatBytes(stats.memAlloc)}`}
            bar={ratio(stats.memUsed, stats.memAlloc)}
            sub={`${formatPct(ratio(stats.memReq, stats.memAlloc))} requested`}
          />
        </StatStrip>
      </div>

      <Section title={<>Needs attention {issues.length > 0 && <span className={s.count}>{issues.length}</span>}</>}>
        {issues.length === 0 ? (
          <div className={s.allGood}>
            <Icon name="check-circle" size="xl" /> Everything looks healthy.
          </div>
        ) : (
          <div className={s.issues}>
            {issues.slice(0, 50).map((i) => (
              <button key={`${i.kind}/${i.namespace}/${i.name}`} className={s.issue} onClick={() => select(i.sel)}>
                <HealthDot health={i.health} size={18} />
                <span className={s.issueText}>
                  <span className={s.issueName}>{i.kind === 'Node' ? shortNode(i.name) : i.name}</span>
                  <span className={s.issueSub}>
                    {i.kind}
                    {i.namespace ? ` · ${i.namespace}` : ''}
                  </span>
                </span>
                <span className={s.reason} style={{ color: healthStyle(theme, i.health).text }}>
                  {i.reason}
                </span>
              </button>
            ))}
          </div>
        )}
      </Section>

      <Section
        title="Capacity"
        actions={
          <LinkButton
            size="sm"
            variant="secondary"
            fill="text"
            icon="arrow-right"
            href={`${prefixRoute(ROUTES.Map)}${search}`}
          >
            Cluster map
          </LinkButton>
        }
      >
        <div className={s.capacity}>
          <UsageBar
            label="CPU"
            used={stats.cpuUsed}
            requested={stats.cpuReq}
            capacity={stats.cpuAlloc}
            format={formatCores}
          />
          <UsageBar
            label="Memory"
            used={stats.memUsed}
            requested={stats.memReq}
            capacity={stats.memAlloc}
            format={formatBytes}
          />
        </div>
        <HexMap
          radius={22}
          groups={[
            {
              key: 'nodes',
              title: 'Nodes by CPU usage',
              aside: 'label: pods',
              items: snap.nodes.map((n) => ({
                id: n.name,
                color: nodeColor(theme, n, 'cpu'),
                label: String(n.podCount),
                stroke: n.health !== 'ok' ? healthStyle(theme, n.health).stroke : undefined,
                tooltip: <NodeTooltip node={n} />,
                onClick: () => select({ type: 'node', id: n.name }),
              })),
            },
          ]}
        />
      </Section>

      <Section title="Namespaces">
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Namespace</th>
                <th className={s.num}>Workloads</th>
                <th className={s.num}>Pods</th>
                <th>CPU</th>
                <th className={s.num}>Memory</th>
              </tr>
            </thead>
            <tbody>
              {namespaces.map(([ns, e]) => (
                <tr key={ns} className={s.row} onClick={() => setNamespaces([ns])} title="Filter on this namespace">
                  <td>
                    <span className={s.nsName}>
                      <HealthDot health={worstHealth(...e.health)} size={15} />
                      {ns}
                    </span>
                  </td>
                  <td className={s.num}>{e.workloads}</td>
                  <td className={s.num}>{e.pods}</td>
                  <td>
                    <div className={s.inlineBar}>
                      <span>{formatCores(e.cpu)}</span>
                      <div>
                        <div style={{ width: `${(e.cpu / maxNsCpu) * 100}%` }} />
                      </div>
                    </div>
                  </td>
                  <td className={s.num}>{formatBytes(e.mem)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Top pods">
        <div className={s.tops}>
          <TopList
            title="CPU"
            items={topCpu.map((p) => [p.id, p.name, p.namespace, formatCores(p.usage.cpu)])}
            onSelect={(id) => select({ type: 'pod', id })}
          />
          <TopList
            title="Memory"
            items={topMem.map((p) => [p.id, p.name, p.namespace, formatBytes(p.usage.memory)])}
            onSelect={(id) => select({ type: 'pod', id })}
          />
        </div>
      </Section>
    </div>
  );
}

function TopList({
  title,
  items,
  onSelect,
}: {
  title: string;
  items: Array<[string, string, string, string]>;
  onSelect: (id: string) => void;
}) {
  const s = useStyles2(getStyles);
  return (
    <div className={s.topList}>
      <div className={s.topTitle}>{title}</div>
      {items.map(([id, name, ns, value]) => (
        <button key={id} className={s.top} onClick={() => onSelect(id)}>
          <span className={s.issueText}>
            <span className={s.topName}>{name}</span>
            <span className={s.issueSub}>{ns}</span>
          </span>
          <span className={s.topValue}>{value}</span>
        </button>
      ))}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  grid: css({
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(480px, 1fr))',
    gap: theme.spacing(2),
    alignItems: 'start',
  }),
  stats: css({ gridColumn: '1 / -1' }),
  count: css({
    padding: '0 6px',
    borderRadius: RADIUS,
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: 400,
  }),
  allGood: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    color: theme.colors.success.text,
    padding: theme.spacing(2),
  }),
  issues: css({
    display: 'flex',
    flexDirection: 'column',
    maxHeight: 420,
    overflowY: 'auto',
    margin: theme.spacing(0, -2, -2),
  }),
  issue: css({
    all: 'unset',
    boxSizing: 'border-box',
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    padding: theme.spacing(1, 2),
    cursor: 'pointer',
    '&:hover': { background: theme.colors.action.hover },
    '&:focus-visible': { outline: `2px solid ${theme.colors.primary.main}`, outlineOffset: -2 },
  }),
  issueText: css({ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }),
  issueName: css({
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }),
  issueSub: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }),
  reason: css({
    marginLeft: 'auto',
    whiteSpace: 'nowrap',
    fontSize: theme.typography.bodySmall.fontSize,
    flexShrink: 0,
  }),
  dim: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize, whiteSpace: 'nowrap' }),
  capacity: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1.5), marginBottom: theme.spacing(2) }),
  nsName: css({ display: 'inline-flex', alignItems: 'center', gap: theme.spacing(1) }),
  tableWrap: css({ margin: theme.spacing(0, -2, -2), overflowX: 'auto' }),
  table: css({
    width: '100%',
    borderCollapse: 'collapse',
    'th, td': {
      padding: theme.spacing(1, 1.5),
      whiteSpace: 'nowrap',
      '&:first-child': { paddingLeft: theme.spacing(2) },
      '&:last-child': { paddingRight: theme.spacing(2) },
      textAlign: 'left',
      borderBottom: `1px solid ${theme.colors.border.weak}`,
    },
    'tbody tr:last-child td': { borderBottom: 0 },
    th: {
      color: theme.colors.text.secondary,
      fontWeight: theme.typography.fontWeightMedium,
      fontSize: theme.typography.bodySmall.fontSize,
    },
  }),
  num: css({ textAlign: 'right !important' as any, fontVariantNumeric: 'tabular-nums' }),
  row: css({ cursor: 'pointer', '&:hover': { background: theme.colors.action.hover } }),
  inlineBar: css({
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    minWidth: 80,
    fontVariantNumeric: 'tabular-nums',
    '& > div': { height: 5, borderRadius: RADIUS, background: barTrack(theme) },
    '& > div > div': { height: '100%', borderRadius: RADIUS, background: barColor(theme) },
  }),
  tops: css({ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: theme.spacing(3) }),
  topList: css({ minWidth: 0 }),
  topTitle: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: theme.typography.fontWeightMedium,
    paddingBottom: theme.spacing(0.5),
    borderBottom: `1px solid ${theme.colors.border.weak}`,
  }),
  top: css({
    all: 'unset',
    boxSizing: 'border-box',
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    padding: theme.spacing(0.75, 0),
    borderBottom: `1px solid ${theme.colors.border.weak}`,
    cursor: 'pointer',
    '&:hover': { background: theme.colors.action.hover },
    '&:focus-visible': { outline: `2px solid ${theme.colors.primary.main}` },
  }),
  topName: css({
    fontFamily: theme.typography.fontFamilyMonospace,
    fontSize: theme.typography.bodySmall.fontSize,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }),
  topValue: css({ flexShrink: 0, fontVariantNumeric: 'tabular-nums' }),
});
