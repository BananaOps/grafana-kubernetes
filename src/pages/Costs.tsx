import React, { useMemo } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { EmptyState, LinkButton, TextLink, useStyles2, useTheme2 } from '@grafana/ui';
import { useLocation } from 'react-router-dom';
import { clusterCost, costBy, CostRow, createPricing, HOURS_PER_MONTH } from '../api/costs';
import { workloadKey } from '../api/snapshot';
import { ClusterPage } from '../components/Common/ClusterPage';
import { KindTag, Section, Stat, StatStrip } from '../components/Common/Common';
import { Column, DataTable } from '../components/Common/DataTable';
import { PillFilter } from '../components/Common/PillFilter';
import { barColor, barTrack, RADIUS } from '../components/Common/tokens';
import { testIds } from '../components/testIds';
import { PLUGIN_ID, ROUTES } from '../constants';
import { useCluster, useUrlParam } from '../hooks/useCluster';
import { ClusterSnapshot, WorkloadKind } from '../types';
import { formatMoney, formatPct, plural, ratio, shortNode, sumDefined } from '../utils/format';
import { prefixRoute } from '../utils/utils.routing';

const VIEWS = ['namespace', 'workload', 'node'] as const;
type View = (typeof VIEWS)[number];

export default function Costs() {
  return <ClusterPage testId={testIds.costs.container}>{(snap) => <CostsBody snap={snap} />}</ClusterPage>;
}

function CostsBody({ snap }: { snap: ClusterSnapshot }) {
  const s = useStyles2(getStyles);
  const { snapshot, settings, namespaces, search, select, setNamespaces } = useCluster();
  const { search: query } = useLocation();
  const [view, setView] = useUrlParam<View>('by', VIEWS, 'namespace');
  const full = snapshot ?? snap;
  const pricing = useMemo(() => createPricing(full, settings), [full, settings]);
  const cluster = useMemo(() => clusterCost(full, pricing), [full, pricing]);
  const byNamespace = useMemo(
    () => costBy(snap.pods, pricing, (p) => ({ id: p.namespace, name: p.namespace })),
    [snap, pricing]
  );
  const byWorkload = useMemo(
    () =>
      costBy(snap.pods, pricing, (p) => {
        const name = p.ownerName ?? p.name;
        return { id: workloadKey(p.ownerKind ?? 'Pod', p.namespace, name), name, namespace: p.namespace };
      }),
    [snap, pricing]
  );

  if (!pricing.source) {
    return (
      <EmptyState
        variant="call-to-action"
        message="Prices are needed to estimate costs"
        button={
          <LinkButton icon="cog" href={`/plugins/${PLUGIN_ID}`}>
            Open configuration
          </LinkButton>
        }
      >
        Cluster metrics do not contain prices. Enter the price of a CPU core and of a GiB of memory in the
        configuration, or install{' '}
        <TextLink href="https://opencost.io/docs/" external inline>
          OpenCost
        </TextLink>
        : its <code>node_cpu_hourly_cost</code> and <code>node_ram_hourly_cost</code> metrics are used when they are in
        the same datasource.
      </EmptyState>
    );
  }

  const money = (v?: number) => formatMoney(v, settings.currency);
  const filtered = namespaces.length > 0 || search !== '';
  const total = sumDefined(byNamespace.map((r) => r.total));
  const unused = sumDefined(byNamespace.map((r) => r.unused));
  const max = (rows: CostRow[]) => rows[0]?.total ?? 0;
  const amounts = (rows: CostRow[]): Array<Column<CostRow>> => [
    { id: 'pods', header: 'Pods', align: 'right', render: (r) => r.pods, sortValue: (r) => r.pods },
    {
      id: 'total',
      header: 'Cost / month',
      align: 'right',
      render: (r) => <Amount text={money(r.total)} share={ratio(r.total, max(rows))} />,
      sortValue: (r) => r.total,
    },
    {
      id: 'share',
      header: 'Share of cluster',
      align: 'right',
      render: (r) => formatPct(ratio(r.total, cluster.total)),
      sortValue: (r) => r.total,
    },
    {
      id: 'unused',
      header: 'Unused now',
      align: 'right',
      render: (r) => money(r.unused),
      sortValue: (r) => r.unused,
    },
  ];

  return (
    <>
      <StatStrip>
        <Stat title="Cluster" value={money(cluster.total)} unit="per month" sub={plural(full.nodes.length, 'node')} />
        <Stat
          title={filtered ? 'Selected pods' : 'Pods'}
          value={money(total)}
          unit="per month"
          sub={`${formatPct(ratio(total, cluster.total))} of the cluster`}
        />
        <Stat
          title="Not allocated"
          value={money(cluster.idle)}
          unit="per month"
          sub={`${formatPct(ratio(cluster.idle, cluster.total))} of the cluster is free for more pods`}
        />
        <Stat
          title="Requested, unused now"
          value={money(unused)}
          unit="per month"
          sub={<TextLink href={prefixRoute(ROUTES.Optimization) + query}>See what can be reduced</TextLink>}
        />
      </StatStrip>
      <PillFilter<View>
        label="Costs by"
        value={view}
        onChange={setView}
        options={[
          { value: 'namespace', label: 'Namespaces', count: byNamespace.length },
          { value: 'workload', label: 'Workloads', count: byWorkload.length },
          { value: 'node', label: 'Nodes', count: cluster.nodes.length },
        ]}
      />
      {view === 'namespace' && (
        <Section title="Namespaces">
          <DataTable<CostRow>
            rows={byNamespace}
            rowKey={(r) => r.id}
            onRowClick={(r) => setNamespaces([r.id])}
            defaultSort={{ id: 'total', desc: true }}
            columns={[
              {
                id: 'name',
                header: 'Namespace',
                opensRow: true,
                render: (r) => <strong>{r.name}</strong>,
                sortValue: (r) => r.name,
              },
              ...amounts(byNamespace),
            ]}
          />
        </Section>
      )}
      {view === 'workload' && (
        <Section title="Workloads">
          <DataTable<CostRow>
            rows={byWorkload}
            rowKey={(r) => r.id}
            onRowClick={(r) => select({ type: 'workload', id: r.id })}
            defaultSort={{ id: 'total', desc: true }}
            columns={[
              {
                id: 'name',
                header: 'Name',
                opensRow: true,
                render: (r) => <strong>{r.name}</strong>,
                sortValue: (r) => r.name,
              },
              {
                id: 'kind',
                header: 'Kind',
                render: (r) => <KindTag kind={r.id.split('/')[0] as WorkloadKind} />,
                sortValue: (r) => r.id,
              },
              { id: 'ns', header: 'Namespace', render: (r) => r.namespace, sortValue: (r) => r.namespace },
              ...amounts(byWorkload),
            ]}
          />
        </Section>
      )}
      {view === 'node' && (
        <Section title="Nodes">
          <DataTable
            rows={cluster.nodes}
            rowKey={(n) => n.node.name}
            onRowClick={(n) => select({ type: 'node', id: n.node.name })}
            defaultSort={{ id: 'total', desc: true }}
            columns={[
              {
                id: 'name',
                header: 'Name',
                opensRow: true,
                render: (n) => <strong>{shortNode(n.node.name)}</strong>,
                sortValue: (n) => n.node.name,
              },
              {
                id: 'type',
                header: 'Instance',
                render: (n) => n.node.instanceType ?? '–',
                sortValue: (n) => n.node.instanceType,
              },
              { id: 'pool', header: 'Pool', render: (n) => n.node.pool ?? '–', sortValue: (n) => n.node.pool },
              {
                id: 'total',
                header: 'Cost / month',
                align: 'right',
                render: (n) => <Amount text={money(n.total)} share={ratio(n.total, cluster.nodes[0]?.total)} />,
                sortValue: (n) => n.total,
              },
              {
                id: 'allocated',
                header: 'Allocated',
                align: 'right',
                render: (n) => formatPct(ratio(n.allocated, n.total)),
                sortValue: (n) => ratio(n.allocated, n.total),
              },
              {
                id: 'idle',
                header: 'Not allocated',
                align: 'right',
                render: (n) => money(n.idle),
                sortValue: (n) => n.idle,
              },
            ]}
          />
        </Section>
      )}
      <p className={s.hint}>
        Estimate for {HOURS_PER_MONTH} hours at the current size:{' '}
        {pricing.source === 'opencost'
          ? 'prices from OpenCost'
          : pricing.source === 'settings'
            ? 'prices from the configuration'
            : 'prices from OpenCost, and from the configuration for the other nodes'}
        . A pod costs the CPU and memory it requests, or uses when that is more. Storage, network, discounts and the
        control plane are not included.
        {pricing.unpriced > 0 && ` ${plural(pricing.unpriced, 'node')} without a price left out.`}
      </p>
    </>
  );
}

function Amount({ text, share }: { text: string; share?: number }) {
  const s = useStyles2(getStyles);
  const theme = useTheme2();
  return (
    <span className={s.amount}>
      <span className={s.track}>
        <span style={{ width: `${Math.min(100, (share ?? 0) * 100)}%`, background: barColor(theme) }} />
      </span>
      <span className={s.value}>{text}</span>
    </span>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  hint: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    margin: 0,
    maxWidth: '75ch',
  }),
  amount: css({ display: 'inline-flex', alignItems: 'center', gap: theme.spacing(1) }),
  track: css({
    width: 72,
    height: 5,
    borderRadius: RADIUS,
    background: barTrack(theme),
    '> span': { display: 'block', height: '100%', borderRadius: RADIUS },
  }),
  value: css({ minWidth: 56 }),
});
