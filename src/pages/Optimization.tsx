import React, { useMemo, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Button, EmptyState, LoadingPlaceholder, useStyles2 } from '@grafana/ui';
import { amountCost, createPricing } from '../api/costs';
import { SizingData } from '../api/provider';
import { buildSizing, ContainerSizing, sizingRank } from '../api/sizing';
import { ClusterPage } from '../components/Common/ClusterPage';
import { Section, Stat, StatStrip } from '../components/Common/Common';
import { Column, DataTable } from '../components/Common/DataTable';
import { PillFilter } from '../components/Common/PillFilter';
import { FindingText, Method, SIZING_MAX_AGE, useSizingWindow, WindowPicker } from '../components/Detail/Sizing';
import { testIds } from '../components/testIds';
import { useCluster, useUrlParam } from '../hooks/useCluster';
import { useRefreshable } from '../hooks/useRefreshable';
import { ClusterSnapshot } from '../types';
import { formatAgo, formatBytes, formatCores, formatMoney, plural } from '../utils/format';

/** Above this, reading days of usage for the whole cluster is only done when asked. */
const LARGE_CLUSTER = 500;

const FILTERS = ['all', 'risk', 'oversized', 'missing'] as const;
type Filter = (typeof FILTERS)[number];

const RISKS = ['oom', 'memoryLimit', 'throttled', 'under'];
const matches: Record<Filter, (c: ContainerSizing) => boolean> = {
  all: () => true,
  risk: (c) => c.findings.some((f) => RISKS.includes(f.id)),
  oversized: (c) => c.findings.some((f) => f.id === 'oversized'),
  missing: (c) => c.findings.some((f) => f.id === 'missing'),
};

export default function Optimization() {
  return (
    <ClusterPage testId={testIds.optimization.container}>{(snap) => <OptimizationGate snap={snap} />}</ClusterPage>
  );
}

function OptimizationGate({ snap }: { snap: ClusterSnapshot }) {
  const { snapshot, namespaces, cluster } = useCluster();
  const [allowed, setAllowed] = useState<string>();
  const full = snapshot ?? snap;
  if (!namespaces.length && full.pods.length > LARGE_CLUSTER && allowed !== (cluster ?? '')) {
    return (
      <EmptyState
        variant="call-to-action"
        message="Choose namespaces to analyze"
        button={
          <Button variant="secondary" onClick={() => setAllowed(cluster ?? '')}>
            Analyze all {plural(full.pods.length, 'pod')}
          </Button>
        }
      >
        This page reads days of usage for each container. On a cluster of this size, that is a heavy query for
        Prometheus: select one or more namespaces above.
      </EmptyState>
    );
  }
  return <OptimizationBody snap={snap} full={full} />;
}

function OptimizationBody({ snap, full }: { snap: ClusterSnapshot; full: ClusterSnapshot }) {
  const s = useStyles2(getStyles);
  const { provider, cluster, namespaces, select, settings } = useCluster();
  const [window] = useSizingWindow();
  const [filter, setFilter] = useUrlParam<Filter>('issue', FILTERS, 'all');
  const result = useRefreshable<SizingData>(
    `${cluster}|${namespaces.join(',')}|${window}`,
    () => provider.getSizing({ namespaces }, cluster, window),
    SIZING_MAX_AGE
  );
  const data = result?.data;

  // Computed on the whole cluster: the text filter hides pods, which would change the results.
  const sizing = useMemo(() => (data ? buildSizing(full, data.data, data.fetchedAt) : []), [full, data]);
  const pricing = useMemo(() => createPricing(full, settings), [full, settings]);
  const nodeOf = useMemo(() => new Map(full.pods.map((p) => [p.id, p.node])), [full]);
  const visible = new Set(snap.workloads.map((w) => w.id));
  const all = sizing.filter((c) => visible.has(c.workload.id));
  const rows = all.filter(matches[filter]);

  if (!result) {
    return <LoadingPlaceholder text={`Reading ${window} of usage…`} />;
  }
  if (!data) {
    return (
      <Alert severity="error" title="Unable to read the usage">
        {result.error}
      </Alert>
    );
  }

  const saving = (c: ContainerSizing) =>
    c.reclaimable.cpu || c.reclaimable.memory
      ? amountCost(
          c.reclaimable,
          c.workload.pods.map((p) => nodeOf.get(p)),
          pricing
        )
      : undefined;
  const sum = (pick: (c: ContainerSizing) => number) => all.reduce((a, c) => a + pick(c), 0);
  const requested = (r: 'cpu' | 'memory') => sum((c) => (c.requests[r] ?? 0) * c.replicas);
  const risk = all.filter(matches.risk).length;
  const killed = all.filter((c) => c.findings.some((f) => f.id === 'oom')).length;
  const missing = all.filter(matches.missing).length;

  const containersOf = new Map<string, number>();
  sizing.forEach((c) => containersOf.set(c.workload.id, (containersOf.get(c.workload.id) ?? 0) + 1));

  const columns: Array<Column<ContainerSizing>> = [
    {
      id: 'finding',
      header: 'Finding',
      render: (c) => (
        <span className={s.finding}>
          <FindingText finding={c.findings[0]} />
          {c.findings.length > 1 && (
            <span
              className={s.dim}
              title={c.findings
                .slice(1)
                .map((f) => f.text)
                .join(', ')}
            >
              +{c.findings.length - 1}
            </span>
          )}
        </span>
      ),
      sortValue: sizingRank,
    },
    {
      id: 'name',
      header: 'Workload',
      opensRow: true,
      render: (c) => (
        <>
          <strong>{c.workload.name}</strong>
          {(containersOf.get(c.workload.id) ?? 0) > 1 && <span className={s.dim}> / {c.container}</span>}
        </>
      ),
      sortValue: (c) => c.workload.name,
    },
    { id: 'ns', header: 'Namespace', render: (c) => c.workload.namespace, sortValue: (c) => c.workload.namespace },
    {
      id: 'cpu',
      header: 'CPU p95',
      align: 'right',
      render: (c) => formatCores(c.cpuP95),
      sortValue: (c) => c.cpuP95,
    },
    {
      id: 'cpuReq',
      header: 'CPU req.',
      align: 'right',
      render: (c) => <Change now={c.requests.cpu} advised={c.advised.requests.cpu} format={formatCores} />,
      sortValue: (c) => c.requests.cpu,
    },
    {
      id: 'mem',
      header: 'Mem max',
      align: 'right',
      render: (c) => formatBytes(c.memoryMax),
      sortValue: (c) => c.memoryMax,
    },
    {
      id: 'memReq',
      header: 'Mem req.',
      align: 'right',
      render: (c) => <Change now={c.requests.memory} advised={c.advised.requests.memory} format={formatBytes} />,
      sortValue: (c) => c.requests.memory,
    },
    ...(pricing.source
      ? [
          {
            id: 'saving',
            header: 'Saving / mo',
            align: 'right' as const,
            render: (c: ContainerSizing) => formatMoney(saving(c), settings.currency),
            sortValue: saving,
          },
        ]
      : []),
  ];

  return (
    <>
      {result.error && <Alert severity="warning" title={`Last refresh failed: ${result.error}`} />}
      {data.warnings.map((w) => (
        <Alert key={w} severity="warning" title={w} />
      ))}
      <StatStrip>
        <Stat
          title="CPU to free"
          value={formatCores(sum((c) => c.reclaimable.cpu))}
          unit="cores"
          sub={`of ${formatCores(requested('cpu'))} requested`}
        />
        <Stat
          title="Memory to free"
          value={formatBytes(sum((c) => c.reclaimable.memory))}
          sub={`of ${formatBytes(requested('memory'))} requested`}
        />
        {pricing.source && (
          <Stat
            title="Possible saving"
            value={formatMoney(
              sum((c) => saving(c) ?? 0),
              settings.currency
            )}
            unit="per month"
            sub="Once the freed nodes are removed"
          />
        )}
        <Stat
          title="At risk"
          value={risk}
          total={all.length}
          sub={killed ? `${plural(killed, 'container')} killed, out of memory` : 'Containers short of CPU or memory'}
          tone={killed ? 'critical' : 'ok'}
        />
        <Stat
          title="Incomplete"
          value={missing}
          total={all.length}
          sub="Containers without a request or memory limit"
        />
      </StatStrip>
      <div className={s.bar}>
        <PillFilter<Filter>
          label="Findings"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: all.length },
            { value: 'risk', label: 'At risk', count: risk },
            { value: 'oversized', label: 'Oversized', count: all.filter(matches.oversized).length },
            { value: 'missing', label: 'Incomplete', count: missing },
          ]}
        />
        <WindowPicker />
      </div>
      <Section
        title="Containers"
        actions={<span className={s.dim}>Usage of the busiest pod, read {formatAgo(data.fetchedAt)}</span>}
      >
        <DataTable<ContainerSizing>
          rows={rows}
          rowKey={(c) => c.id}
          onRowClick={(c) => select({ type: 'workload', id: c.workload.id }, 'sizing')}
          defaultSort={{ id: 'finding' }}
          columns={columns}
        />
      </Section>
      <Method />
    </>
  );
}

function Change({ now, advised, format }: { now?: number; advised?: number; format: (v?: number) => string }) {
  const current = now === undefined ? 'none' : format(now);
  return advised === undefined || advised === now ? (
    <>{current}</>
  ) : (
    <>
      {current} → <strong>{format(advised)}</strong>
    </>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  bar: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing(1),
    flexWrap: 'wrap',
  }),
  finding: css({ display: 'inline-flex', alignItems: 'center', gap: theme.spacing(1) }),
  dim: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
});
