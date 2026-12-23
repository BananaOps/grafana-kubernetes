import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { healthStyle, RADIUS } from '../components/Common/tokens';
import { Icon, InlineField, InlineSwitch, Tooltip, useStyles2, useTheme2 } from '@grafana/ui';
import { ClusterPage } from '../components/Common/ClusterPage';
import { HealthDot, KindTag } from '../components/Common/Common';
import { PodTooltip } from '../components/Map/mapping';
import { testIds } from '../components/testIds';
import { useCluster } from '../hooks/useCluster';
import { worstHealth } from '../api/snapshot';
import { ClusterSnapshot, IngressInfo, PodInfo, ServiceInfo, WorkloadInfo } from '../types';
import { healthColor } from '../utils/colors';
import { formatBytes, formatCores } from '../utils/format';

const SYSTEM_NS = /^(kube-system|kube-public|kube-node-lease)$/;

export default function Topology() {
  const [showSystem, setShowSystem] = useState(false);
  const [showJobs, setShowJobs] = useState(false);
  const s = useStyles2(getStyles);
  return (
    <ClusterPage testId={testIds.topology.container}>
      {(snap) => (
        <>
          <div className={s.controls}>
            <InlineField label="System namespaces" transparent>
              <InlineSwitch value={showSystem} onChange={() => setShowSystem(!showSystem)} transparent />
            </InlineField>
            <InlineField label="Jobs & CronJobs" transparent>
              <InlineSwitch value={showJobs} onChange={() => setShowJobs(!showJobs)} transparent />
            </InlineField>
            <span className={s.hint}>
              Ingress → Service → Workload → Pods. Hover a box to highlight its path, click to open details. Dashed
              links are inferred from names (when kube_endpoint_address is not available).
            </span>
          </div>
          <TopologyBody snap={snap} showSystem={showSystem} showJobs={showJobs} />
        </>
      )}
    </ClusterPage>
  );
}

function TopologyBody({
  snap,
  showSystem,
  showJobs,
}: {
  snap: ClusterSnapshot;
  showSystem: boolean;
  showJobs: boolean;
}) {
  const { namespaces: selectedNs } = useCluster();
  const podsById = useMemo(() => new Map(snap.pods.map((p) => [p.id, p])), [snap.pods]);
  const lanes = useMemo(() => {
    const nsList = [...new Set([...snap.workloads.map((w) => w.namespace), ...snap.services.map((x) => x.namespace)])]
      .filter((ns) => showSystem || selectedNs.includes(ns) || !SYSTEM_NS.test(ns))
      .sort();
    return nsList.map((ns) => ({
      ns,
      workloads: snap.workloads.filter(
        (w) => w.namespace === ns && (showJobs || (w.kind !== 'Job' && w.kind !== 'CronJob'))
      ),
      services: snap.services.filter((x) => x.namespace === ns),
      ingresses: snap.ingresses.filter((x) => x.namespace === ns),
    }));
  }, [snap, showSystem, showJobs, selectedNs]);

  if (!lanes.length) {
    return <div>No workloads match the current filters.</div>;
  }
  return (
    <>
      {lanes.map((l) => (
        <Lane key={l.ns} {...l} podsById={podsById} defaultOpen={lanes.length <= 15} />
      ))}
    </>
  );
}

interface Edge {
  from: string;
  to: string;
  inferred?: boolean;
}

function Lane({
  ns,
  workloads,
  services,
  ingresses,
  podsById,
  defaultOpen,
}: {
  ns: string;
  workloads: WorkloadInfo[];
  services: ServiceInfo[];
  ingresses: IngressInfo[];
  podsById: Map<string, PodInfo>;
  defaultOpen: boolean;
}) {
  const s = useStyles2(getStyles);
  const theme = useTheme2();
  const { select } = useCluster();
  const [open, setOpen] = useState(defaultOpen);
  const [hover, setHover] = useState<string>();
  const containerRef = useRef<HTMLDivElement>(null);
  const [paths, setPaths] = useState<Array<Edge & { d: string }>>([]);

  // Edges + ordering that limits crossings (services sorted, others follow them).
  const { edges, orderedServices, orderedWorkloads, orderedIngresses } = useMemo(() => {
    const wIds = new Set(workloads.map((w) => w.id));
    const e: Edge[] = [];
    const orderedServices = [...services].sort((a, b) => a.name.localeCompare(b.name));
    for (const svc of orderedServices) {
      for (const t of svc.targets) {
        if (wIds.has(t)) {
          e.push({ from: `svc:${svc.id}`, to: `wl:${t}`, inferred: svc.inferred });
        }
      }
    }
    for (const ing of ingresses) {
      for (const r of ing.rules) {
        const svc = services.find((x) => x.name === r.service);
        if (svc && !e.some((x) => x.from === `ing:${ing.id}` && x.to === `svc:${svc.id}`)) {
          e.push({ from: `ing:${ing.id}`, to: `svc:${svc.id}` });
        }
      }
    }
    const svcIndex = new Map(orderedServices.map((x, i) => [x.id, i]));
    const rank = (id: string, dir: 'to' | 'from', prefix: string) => {
      const idx = e
        .filter((x) => x[dir] === id && x[dir === 'to' ? 'from' : 'to'].startsWith(prefix))
        .map((x) => svcIndex.get(x[dir === 'to' ? 'from' : 'to'].slice(prefix.length)) ?? 999);
      return idx.length ? Math.min(...idx) : 1000;
    };
    const orderedWorkloads = [...workloads].sort(
      (a, b) => rank(`wl:${a.id}`, 'to', 'svc:') - rank(`wl:${b.id}`, 'to', 'svc:') || a.name.localeCompare(b.name)
    );
    const orderedIngresses = [...ingresses].sort(
      (a, b) => rank(`ing:${a.id}`, 'from', 'svc:') - rank(`ing:${b.id}`, 'from', 'svc:')
    );
    return { edges: e, orderedServices, orderedWorkloads, orderedIngresses };
  }, [workloads, services, ingresses]);

  // Nodes connected to the hovered one (whole path, both directions).
  const highlighted = useMemo(() => {
    if (!hover) {
      return undefined;
    }
    const walk = (dir: 'down' | 'up') => {
      const seen = new Set([hover]);
      const queue = [hover];
      while (queue.length) {
        const cur = queue.shift()!;
        for (const e of edges) {
          const next = dir === 'down' ? (e.from === cur ? e.to : undefined) : e.to === cur ? e.from : undefined;
          if (next && !seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }
      return seen;
    };
    return new Set([...walk('down'), ...walk('up')]);
  }, [hover, edges]);

  const measure = useCallback(() => {
    const root = containerRef.current;
    if (!root) {
      return;
    }
    const base = root.getBoundingClientRect();
    const rect = (id: string) =>
      root.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`)?.getBoundingClientRect();
    const out: Array<Edge & { d: string }> = [];
    for (const e of edges) {
      const a = rect(e.from);
      const b = rect(e.to);
      if (!a || !b) {
        continue;
      }
      const x1 = a.right - base.left;
      const y1 = a.top + a.height / 2 - base.top;
      const x2 = b.left - base.left;
      const y2 = b.top + b.height / 2 - base.top;
      const dx = Math.max(30, (x2 - x1) / 2);
      out.push({ ...e, d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}` });
    }
    setPaths(out);
  }, [edges]);

  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    measure();
    const ro = new ResizeObserver(measure);
    if (containerRef.current) {
      ro.observe(containerRef.current);
    }
    return () => ro.disconnect();
  }, [measure, open, orderedWorkloads]);

  const laneHealth = worstHealth(...workloads.map((w) => w.health));
  const dim = (id: string) => highlighted !== undefined && !highlighted.has(id);
  const nodeProps = (id: string) => ({
    'data-node': id,
    onMouseEnter: () => setHover(id),
    onMouseLeave: () => setHover(undefined),
    className: cx(s.node, dim(id) && s.dimmed, highlighted?.has(id) && s.active),
  });

  return (
    <section className={s.lane}>
      <button className={s.laneHeader} onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name={open ? 'angle-down' : 'angle-right'} />
        <HealthDot health={laneHealth} />
        <strong>{ns}</strong>
        <span className={s.dim}>
          {orderedIngresses.length} ingress · {orderedServices.length} services · {orderedWorkloads.length} workloads ·{' '}
          {orderedWorkloads.reduce((a, w) => a + w.pods.length, 0)} pods
        </span>
      </button>
      {open && (
        <div ref={containerRef} className={s.columns}>
          <svg className={s.edges}>
            {paths.map((p) => {
              const on = highlighted ? highlighted.has(p.from) && highlighted.has(p.to) : false;
              return (
                <path
                  key={`${p.from}>${p.to}`}
                  d={p.d}
                  fill="none"
                  stroke={on ? theme.colors.primary.main : theme.colors.border.strong}
                  strokeWidth={on ? 2 : 1.25}
                  strokeDasharray={p.inferred ? '4 3' : undefined}
                  opacity={highlighted && !on ? 0.15 : 0.9}
                />
              );
            })}
          </svg>
          <Column title="Ingresses" empty="No ingress">
            {orderedIngresses.map((ing) => (
              <div key={ing.id} {...nodeProps(`ing:${ing.id}`)} onClick={() => select({ type: 'ingress', id: ing.id })}>
                <div className={s.nodeTitle}>
                  <KindTag kind="Ingress" /> <span className={s.name}>{ing.name}</span>
                </div>
                {[...new Set(ing.rules.map((r) => `${r.host ?? '*'}${r.path && r.path !== '/' ? r.path : ''}`))]
                  .slice(0, 3)
                  .map((h) => (
                    <div key={h} className={s.meta}>
                      <Icon name="globe" size="xs" /> {h}
                    </div>
                  ))}
              </div>
            ))}
          </Column>
          <Column title="Services" empty="No service">
            {orderedServices.map((svc) => (
              <div key={svc.id} {...nodeProps(`svc:${svc.id}`)} onClick={() => select({ type: 'service', id: svc.id })}>
                <div className={s.nodeTitle}>
                  <KindTag kind="Service" /> <span className={s.name}>{svc.name}</span>
                </div>
                <div className={s.meta}>
                  {svc.type ?? 'Service'} · {svc.clusterIp === 'None' ? 'headless' : svc.clusterIp}
                  {svc.targets.length === 0 && (
                    <Tooltip content="No workload found behind this service">
                      <Icon name="exclamation-triangle" size="xs" className={s.warnIcon} />
                    </Tooltip>
                  )}
                </div>
              </div>
            ))}
          </Column>
          <Column title="Workloads & pods" empty="No workload">
            {orderedWorkloads.map((w) => (
              <div
                key={w.id}
                {...nodeProps(`wl:${w.id}`)}
                style={
                  w.health === 'warning' || w.health === 'critical'
                    ? { borderColor: healthStyle(theme, w.health).stroke }
                    : undefined
                }
                onClick={() => select({ type: 'workload', id: w.id })}
              >
                <div className={s.nodeTitle}>
                  <HealthDot health={w.health} size={15} />
                  <span className={s.name}>{w.name}</span>
                  <KindTag kind={w.kind} />
                  <span className={s.ready}>
                    {w.ready}/{w.desired}
                  </span>
                </div>
                <div className={s.pods}>
                  {w.pods.map((id) => {
                    const p = podsById.get(id);
                    return p ? (
                      <Tooltip key={id} content={<PodTooltip pod={p} />}>
                        <span
                          className={s.pod}
                          style={{ background: healthColor(theme, p.health) }}
                          onClick={(e) => {
                            e.stopPropagation();
                            select({ type: 'pod', id });
                          }}
                        />
                      </Tooltip>
                    ) : null;
                  })}
                  <span className={s.meta}>
                    {formatCores(w.usage.cpu)} CPU · {formatBytes(w.usage.memory)}
                    {w.restarts > 0 ? ` · ${w.restarts} restarts` : ''}
                  </span>
                </div>
              </div>
            ))}
          </Column>
        </div>
      )}
    </section>
  );
}

function Column({ title, empty, children }: { title: string; empty: string; children: React.ReactNode[] }) {
  const s = useStyles2(getStyles);
  return (
    <div className={s.column}>
      <div className={s.colTitle}>{title}</div>
      <div className={s.colBody}>{children.length ? children : <div className={s.empty}>{empty}</div>}</div>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  controls: css({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: theme.spacing(1) }),
  hint: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize, marginLeft: 'auto' }),
  lane: css({
    background: theme.colors.background.primary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: RADIUS,
  }),
  laneHeader: css({
    all: 'unset',
    boxSizing: 'border-box',
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    padding: theme.spacing(1, 2),
    cursor: 'pointer',
    '&:hover': { background: theme.colors.action.hover },
    '&:focus-visible': { outline: `2px solid ${theme.colors.primary.main}` },
  }),
  dim: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
  columns: css({
    position: 'relative',
    display: 'grid',
    gridTemplateColumns: 'minmax(180px, 1fr) minmax(200px, 1fr) minmax(320px, 1.6fr)',
    columnGap: theme.spacing(8),
    padding: theme.spacing(1, 2, 2),
  }),
  edges: css({
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
    overflow: 'visible',
  }),
  column: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1), zIndex: 1, minWidth: 0 }),
  colBody: css({ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: theme.spacing(1) }),
  colTitle: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: theme.typography.fontWeightMedium,
    alignSelf: 'flex-start',
  }),
  node: css({
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: RADIUS,
    padding: theme.spacing(0.75, 1),
    cursor: 'pointer',
    transition: 'opacity 120ms, border-color 120ms',
    minWidth: 0,
    '&:hover': { borderColor: theme.colors.primary.border },
  }),
  active: css({ outline: `1px solid ${theme.colors.text.maxContrast}`, outlineOffset: -1 }),
  dimmed: css({ opacity: 0.3 }),
  nodeTitle: css({ display: 'flex', alignItems: 'center', gap: theme.spacing(0.75), minWidth: 0 }),
  name: css({
    fontWeight: theme.typography.fontWeightMedium,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }),
  ready: css({
    marginLeft: 'auto',
    fontVariantNumeric: 'tabular-nums',
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  meta: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }),
  warnIcon: css({ color: theme.colors.warning.text }),
  pods: css({
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 3,
    marginTop: 4,
    '& > span:last-child': { marginLeft: theme.spacing(1) },
  }),
  pod: css({
    width: 11,
    height: 11,
    borderRadius: RADIUS,
    display: 'inline-block',
    '&:hover': { outline: `2px solid ${theme.colors.text.maxContrast}` },
  }),
  empty: css({ color: theme.colors.text.disabled, fontSize: theme.typography.bodySmall.fontSize }),
});
