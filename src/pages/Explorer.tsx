import React from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { RADIUS } from '../components/Common/tokens';
import { Tab, TabsBar, useStyles2 } from '@grafana/ui';
import { ClusterPage } from '../components/Common/ClusterPage';
import { HealthPill, KindTag } from '../components/Common/Common';
import { DataTable } from '../components/Common/DataTable';
import { podRatio } from '../components/Map/mapping';
import { testIds } from '../components/testIds';
import { useCluster, useUrlParam } from '../hooks/useCluster';
import { ClusterSnapshot, Health, IngressInfo, NodeInfo, PodInfo, ServiceInfo, WorkloadInfo } from '../types';
import { formatBytes, formatCores, formatPct, ratio, shortNode } from '../utils/format';

const TABS = ['workloads', 'pods', 'nodes', 'services', 'ingresses'] as const;
type TabId = (typeof TABS)[number];

const HEALTH_RANK: Record<Health, number> = { critical: 0, warning: 1, unknown: 2, ok: 3 };

export default function Explorer() {
  return <ClusterPage testId={testIds.explorer.container}>{(snap) => <ExplorerBody snap={snap} />}</ClusterPage>;
}

function ExplorerBody({ snap }: { snap: ClusterSnapshot }) {
  const s = useStyles2(getStyles);
  const [tab, setTab] = useUrlParam<TabId>('list', TABS, 'workloads');
  const { select } = useCluster();
  const tabs: Array<[TabId, string, number]> = [
    ['workloads', 'Workloads', snap.workloads.length],
    ['pods', 'Pods', snap.pods.length],
    ['nodes', 'Nodes', snap.nodes.length],
    ['services', 'Services', snap.services.length],
    ['ingresses', 'Ingresses', snap.ingresses.length],
  ];

  return (
    <div className={s.box}>
      <TabsBar>
        {tabs.map(([id, label, count]) => (
          <Tab key={id} label={label} active={tab === id} onChangeTab={() => setTab(id)} counter={count} />
        ))}
      </TabsBar>
      <div className={s.content}>
        {tab === 'workloads' && (
          <DataTable<WorkloadInfo>
            rows={snap.workloads}
            rowKey={(w) => w.id}
            onRowClick={(w) => select({ type: 'workload', id: w.id })}
            defaultSort={{ id: 'health' }}
            columns={[
              {
                id: 'health',
                header: 'Status',
                render: (w) => <HealthPill health={w.health} />,
                sortValue: (w) => HEALTH_RANK[w.health],
              },
              { id: 'kind', header: 'Kind', render: (w) => <KindTag kind={w.kind} />, sortValue: (w) => w.kind },
              {
                id: 'name',
                header: 'Name',
                opensRow: true,
                render: (w) => <strong>{w.name}</strong>,
                sortValue: (w) => w.name,
              },
              { id: 'ns', header: 'Namespace', render: (w) => w.namespace, sortValue: (w) => w.namespace },
              {
                id: 'ready',
                header: 'Ready',
                align: 'right',
                render: (w) => `${w.ready}/${w.desired}`,
                sortValue: (w) => w.ready - w.desired,
              },
              {
                id: 'cpu',
                header: 'CPU',
                align: 'right',
                render: (w) => formatCores(w.usage.cpu),
                sortValue: (w) => w.usage.cpu,
              },
              {
                id: 'cpuReq',
                header: 'CPU req.',
                align: 'right',
                render: (w) => formatCores(w.requests.cpu),
                sortValue: (w) => w.requests.cpu,
              },
              {
                id: 'mem',
                header: 'Memory',
                align: 'right',
                render: (w) => formatBytes(w.usage.memory),
                sortValue: (w) => w.usage.memory,
              },
              {
                id: 'memReq',
                header: 'Mem req.',
                align: 'right',
                render: (w) => formatBytes(w.requests.memory),
                sortValue: (w) => w.requests.memory,
              },
              {
                id: 'restarts',
                header: 'Restarts',
                align: 'right',
                render: (w) => w.restarts,
                sortValue: (w) => w.restarts,
              },
            ]}
          />
        )}
        {tab === 'pods' && (
          <DataTable<PodInfo>
            rows={snap.pods}
            rowKey={(p) => p.id}
            onRowClick={(p) => select({ type: 'pod', id: p.id })}
            defaultSort={{ id: 'health' }}
            columns={[
              {
                id: 'health',
                header: 'Status',
                render: (p) => <HealthPill health={p.health} text={p.waitingReason ?? p.phase} />,
                sortValue: (p) => HEALTH_RANK[p.health],
              },
              {
                id: 'name',
                header: 'Name',
                opensRow: true,
                render: (p) => <strong>{p.name}</strong>,
                sortValue: (p) => p.name,
              },
              { id: 'ns', header: 'Namespace', render: (p) => p.namespace, sortValue: (p) => p.namespace },
              {
                id: 'owner',
                header: 'Owner',
                render: (p) =>
                  p.ownerKind ? (
                    <>
                      <KindTag kind={p.ownerKind} /> {p.ownerName}
                    </>
                  ) : (
                    '–'
                  ),
                sortValue: (p) => p.ownerName,
              },
              { id: 'node', header: 'Node', render: (p) => shortNode(p.node), sortValue: (p) => p.node },
              {
                id: 'ready',
                header: 'Ready',
                render: (p) => (p.ready ? 'yes' : 'no'),
                sortValue: (p) => (p.ready ? 1 : 0),
              },
              {
                id: 'restarts',
                header: 'Restarts',
                align: 'right',
                render: (p) => p.restarts,
                sortValue: (p) => p.restarts,
              },
              {
                id: 'cpu',
                header: 'CPU',
                align: 'right',
                render: (p) => formatCores(p.usage.cpu),
                sortValue: (p) => p.usage.cpu,
              },
              {
                id: 'cpuPct',
                header: 'CPU / lim|req',
                align: 'right',
                render: (p) => formatPct(podRatio(p, 'cpu')),
                sortValue: (p) => podRatio(p, 'cpu'),
              },
              {
                id: 'mem',
                header: 'Memory',
                align: 'right',
                render: (p) => formatBytes(p.usage.memory),
                sortValue: (p) => p.usage.memory,
              },
              {
                id: 'memPct',
                header: 'Mem / lim|req',
                align: 'right',
                render: (p) => formatPct(podRatio(p, 'memory')),
                sortValue: (p) => podRatio(p, 'memory'),
              },
              { id: 'ip', header: 'Pod IP', render: (p) => p.podIp ?? '–', sortValue: (p) => p.podIp },
            ]}
          />
        )}
        {tab === 'nodes' && (
          <DataTable<NodeInfo>
            rows={snap.nodes}
            rowKey={(n) => n.name}
            onRowClick={(n) => select({ type: 'node', id: n.name })}
            defaultSort={{ id: 'health' }}
            columns={[
              {
                id: 'health',
                header: 'Status',
                render: (n) => (
                  <HealthPill
                    health={n.health}
                    text={!n.ready ? 'NotReady' : (n.pressures[0] ?? (n.unschedulable ? 'Cordoned' : 'Ready'))}
                  />
                ),
                sortValue: (n) => HEALTH_RANK[n.health],
              },
              {
                id: 'name',
                header: 'Name',
                opensRow: true,
                render: (n) => <strong>{n.name}</strong>,
                sortValue: (n) => n.name,
              },
              {
                id: 'type',
                header: 'Instance',
                render: (n) => n.instanceType ?? '–',
                sortValue: (n) => n.instanceType,
              },
              { id: 'zone', header: 'Zone', render: (n) => n.zone ?? '–', sortValue: (n) => n.zone },
              { id: 'pool', header: 'Pool', render: (n) => n.pool ?? '–', sortValue: (n) => n.pool },
              {
                id: 'pods',
                header: 'Pods',
                align: 'right',
                render: (n) => `${n.podCount}${n.allocatable.pods ? `/${n.allocatable.pods}` : ''}`,
                sortValue: (n) => n.podCount,
              },
              {
                id: 'cpu',
                header: 'CPU used',
                align: 'right',
                render: (n) => formatPct(ratio(n.usage.cpu, n.allocatable.cpu)),
                sortValue: (n) => ratio(n.usage.cpu, n.allocatable.cpu),
              },
              {
                id: 'cpuReq',
                header: 'CPU req.',
                align: 'right',
                render: (n) => formatPct(ratio(n.requests.cpu, n.allocatable.cpu)),
                sortValue: (n) => ratio(n.requests.cpu, n.allocatable.cpu),
              },
              {
                id: 'mem',
                header: 'Mem used',
                align: 'right',
                render: (n) => formatPct(ratio(n.usage.memory, n.allocatable.memory)),
                sortValue: (n) => ratio(n.usage.memory, n.allocatable.memory),
              },
              {
                id: 'memReq',
                header: 'Mem req.',
                align: 'right',
                render: (n) => formatPct(ratio(n.requests.memory, n.allocatable.memory)),
                sortValue: (n) => ratio(n.requests.memory, n.allocatable.memory),
              },
              {
                id: 'kubelet',
                header: 'Kubelet',
                render: (n) => n.kubeletVersion ?? '–',
                sortValue: (n) => n.kubeletVersion,
              },
            ]}
          />
        )}
        {tab === 'services' && (
          <DataTable<ServiceInfo>
            rows={snap.services}
            rowKey={(x) => x.id}
            onRowClick={(x) => select({ type: 'service', id: x.id })}
            defaultSort={{ id: 'ns' }}
            columns={[
              {
                id: 'name',
                header: 'Name',
                opensRow: true,
                render: (x) => <strong>{x.name}</strong>,
                sortValue: (x) => x.name,
              },
              {
                id: 'ns',
                header: 'Namespace',
                render: (x) => x.namespace,
                sortValue: (x) => `${x.namespace}/${x.name}`,
              },
              { id: 'type', header: 'Type', render: (x) => x.type ?? '–', sortValue: (x) => x.type },
              { id: 'ip', header: 'Cluster IP', render: (x) => x.clusterIp ?? '–', sortValue: (x) => x.clusterIp },
              {
                id: 'targets',
                header: 'Routes to',
                render: (x) =>
                  x.targets.length
                    ? `${x.targets.map((t) => t.split('/')[2]).join(', ')}${x.inferred ? ' (inferred)' : ''}`
                    : '–',
                sortValue: (x) => x.targets.length,
              },
            ]}
          />
        )}
        {tab === 'ingresses' && (
          <DataTable<IngressInfo>
            rows={snap.ingresses}
            rowKey={(x) => x.id}
            onRowClick={(x) => select({ type: 'ingress', id: x.id })}
            defaultSort={{ id: 'ns' }}
            columns={[
              {
                id: 'name',
                header: 'Name',
                opensRow: true,
                render: (x) => <strong>{x.name}</strong>,
                sortValue: (x) => x.name,
              },
              {
                id: 'ns',
                header: 'Namespace',
                render: (x) => x.namespace,
                sortValue: (x) => `${x.namespace}/${x.name}`,
              },
              {
                id: 'hosts',
                header: 'Hosts',
                render: (x) => [...new Set(x.rules.map((r) => r.host ?? '*'))].join(', '),
                sortValue: (x) => x.rules[0]?.host,
              },
              {
                id: 'backends',
                header: 'Backends',
                render: (x) => [...new Set(x.rules.map((r) => `${r.service}:${r.port}`))].join(', '),
              },
            ]}
          />
        )}
      </div>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  box: css({
    background: theme.colors.background.primary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: RADIUS,
  }),
  content: css({ padding: theme.spacing(1, 2, 2) }),
});
