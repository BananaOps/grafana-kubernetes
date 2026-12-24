import React from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { RADIUS } from '../Common/tokens';
import { Drawer, Icon, Tab, TabsBar, TextLink, useStyles2, useTheme2 } from '@grafana/ui';
import { useCluster, useUrlParam } from '../../hooks/useCluster';
import { createPricing, podCost } from '../../api/costs';
import { isGitOpsApp, isLocalDestination } from '../../api/gitops';
import { ClusterSnapshot, GitOpsObject, IngressInfo, NodeInfo, PodInfo, ServiceInfo, WorkloadInfo } from '../../types';
import { healthColor } from '../../utils/colors';
import {
  formatAgo,
  formatBytes,
  formatCores,
  formatMoney,
  formatPct,
  plural,
  ratio,
  shortNode,
  sumDefined,
} from '../../utils/format';
import { HealthDot, HealthPill, KeyValues, KindTag, Section, SectionLevel, UsageBar } from '../Common/Common';
import { DataTable } from '../Common/DataTable';
import { HexMap } from '../Map/HexMap';
import { podColor, podLabel, PodTooltip } from '../Map/mapping';
import { testIds } from '../testIds';
import { Charts } from './Charts';
import { EventsView, LogsView } from './Logs';
import { SizingView } from './Sizing';
import { TimelineView } from './Timeline';

type TabId = 'overview' | 'timeline' | 'metrics' | 'sizing' | 'logs' | 'events';

/** Side panel with everything known about the selected object. */
export function DetailDrawer() {
  const { selection, snapshot } = useCluster();
  if (!selection || !snapshot) {
    return null;
  }
  // Keyed so that the state of the tabs resets when another object is selected.
  return (
    <DrawerContent
      key={`${selection.type}:${selection.id}`}
      snapshot={snapshot}
      type={selection.type}
      id={selection.id}
    />
  );
}

function DrawerContent({ snapshot, type, id }: { snapshot: ClusterSnapshot; type: string; id: string }) {
  const styles = useStyles2(getStyles);
  const { select } = useCluster();
  const selection = { type, id };
  const resolved = resolve(snapshot, type, id);
  const tabs = tabsOf(resolved?.type);
  // A tab that this kind of object does not have falls back to the overview.
  const [tab, setTab] = useUrlParam<TabId>(
    'tab',
    tabs.map(([t]) => t),
    'overview'
  );
  if (!resolved) {
    return (
      <Drawer title="Not found" onClose={() => select(undefined)} size="md">
        <p>
          {selection.type} <code>{selection.id}</code> is not part of the current cluster state (deleted, or in another
          cluster).
        </p>
      </Drawer>
    );
  }

  return (
    <Drawer
      title={<DrawerTitle r={resolved} />}
      onClose={() => select(undefined)}
      size="lg"
      tabs={
        <TabsBar>
          {tabs.map(([id, label]) => (
            <Tab key={id} label={label} active={tab === id} onChangeTab={() => setTab(id)} />
          ))}
        </TabsBar>
      }
    >
      <div data-testid={testIds.drawer.container}>
        {/* Drawer only renders `subtitle` for string titles, so the breadcrumb lives in the body. */}
        <div className={styles.subtitle}>
          <Subtitle r={resolved} />
        </div>
        {tab === 'overview' && (
          <SectionLevel.Provider value="h3">
            <OverviewTab r={resolved} snap={snapshot} />
          </SectionLevel.Provider>
        )}
        {tab === 'timeline' && resolved.type === 'pod' && <TimelineView subject={{ type: 'pod', pod: resolved.obj }} />}
        {tab === 'timeline' && resolved.type === 'workload' && (
          <TimelineView subject={{ type: 'workload', workload: resolved.obj }} />
        )}
        {tab === 'metrics' && resolved.type === 'pod' && <Charts target={{ type: 'pod', pod: resolved.obj }} />}
        {tab === 'metrics' && resolved.type === 'node' && <Charts target={{ type: 'node', node: resolved.obj.name }} />}
        {tab === 'metrics' && resolved.type === 'workload' && (
          <Charts target={{ type: 'workload', workload: resolved.obj }} />
        )}
        {tab === 'sizing' && resolved.type === 'workload' && <SizingView workload={resolved.obj} snap={snapshot} />}
        {tab === 'sizing' && resolved.type === 'pod' && <PodSizing pod={resolved.obj} snap={snapshot} />}
        {tab === 'logs' && resolved.type === 'pod' && <LogsView pod={resolved.obj} />}
        {tab === 'events' && resolved.type === 'pod' && (
          <EventsView namespace={resolved.obj.namespace} name={resolved.obj.name} />
        )}
      </div>
    </Drawer>
  );
}

/** Requests are set on the workload: the advice for a pod is the one of its owner. */
function PodSizing({ pod, snap }: { pod: PodInfo; snap: ClusterSnapshot }) {
  const s = useStyles2(getStyles);
  const owner = snap.workloads.find((w) => w.pods.includes(pod.id));
  if (!owner || owner.kind === 'Pod') {
    return <p className={s.hint}>No advice for a standalone pod.</p>;
  }
  return <SizingView workload={owner} snap={snap} />;
}

function tabsOf(type?: Resolved['type']): Array<[TabId, string]> {
  const tabs: Array<[TabId, string]> = [['overview', 'Overview']];
  if (type === 'pod' || type === 'workload') {
    tabs.push(['timeline', 'Timeline']);
  }
  if (type === 'pod' || type === 'node' || type === 'workload') {
    tabs.push(['metrics', 'Metrics']);
  }
  if (type === 'pod' || type === 'workload') {
    tabs.push(['sizing', 'Sizing']);
  }
  if (type === 'pod') {
    tabs.push(['logs', 'Logs'], ['events', 'Events']);
  }
  return tabs;
}

type Resolved =
  | { type: 'pod'; obj: PodInfo }
  | { type: 'node'; obj: NodeInfo }
  | { type: 'workload'; obj: WorkloadInfo }
  | { type: 'service'; obj: ServiceInfo }
  | { type: 'ingress'; obj: IngressInfo }
  | { type: 'gitops'; obj: GitOpsObject };

function resolve(s: ClusterSnapshot, type: string, id: string): Resolved | undefined {
  switch (type) {
    case 'pod': {
      const obj = s.pods.find((x) => x.id === id);
      return obj && { type, obj };
    }
    case 'node': {
      const obj = s.nodes.find((x) => x.name === id);
      return obj && { type, obj };
    }
    case 'workload': {
      const obj = s.workloads.find((x) => x.id === id);
      return obj && { type, obj };
    }
    case 'service': {
      const obj = s.services.find((x) => x.id === id);
      return obj && { type, obj };
    }
    case 'ingress': {
      const obj = s.ingresses.find((x) => x.id === id);
      return obj && { type, obj };
    }
    case 'gitops': {
      const obj = s.gitops.find((x) => x.id === id);
      return obj && { type, obj };
    }
  }
  return undefined;
}

function DrawerTitle({ r }: { r: Resolved }) {
  const s = useStyles2(getStyles);
  const kind =
    r.type === 'pod'
      ? 'Pod'
      : r.type === 'node'
        ? 'Node'
        : r.type === 'workload' || r.type === 'gitops'
          ? r.obj.kind
          : r.type === 'service'
            ? 'Service'
            : 'Ingress';
  const health = 'health' in r.obj ? r.obj.health : undefined;
  return (
    <div className={s.title}>
      {health && <HealthDot health={health} size={12} />}
      <KindTag kind={kind as any} />
      <h2 className={s.name}>{r.obj.name}</h2>
    </div>
  );
}

function Subtitle({ r }: { r: Resolved }) {
  const { select } = useCluster();
  const s = useStyles2(getStyles);
  if (r.type === 'node') {
    return <span>{[r.obj.instanceType, r.obj.zone, r.obj.pool, r.obj.internalIp].filter(Boolean).join(' · ')}</span>;
  }
  const ns = r.obj.namespace;
  if (r.type === 'pod') {
    const p = r.obj;
    return (
      <span className={s.crumbs}>
        <span>{ns}</span>
        {p.ownerKind && p.ownerName && (
          <>
            <Icon name="angle-right" />
            <button
              className={s.link}
              onClick={() => select({ type: 'workload', id: `${p.ownerKind}/${ns}/${p.ownerName}` })}
            >
              {p.ownerKind} {p.ownerName}
            </button>
          </>
        )}
        {p.node && (
          <>
            <span>· on</span>
            <button className={s.link} onClick={() => select({ type: 'node', id: p.node! })}>
              {shortNode(p.node)}
            </button>
          </>
        )}
      </span>
    );
  }
  return <span>{ns}</span>;
}

function OverviewTab({ r, snap }: { r: Resolved; snap: ClusterSnapshot }) {
  switch (r.type) {
    case 'pod':
      return <PodOverview pod={r.obj} snap={snap} />;
    case 'node':
      return <NodeOverview node={r.obj} snap={snap} />;
    case 'workload':
      return <WorkloadOverview w={r.obj} snap={snap} />;
    case 'service':
      return <ServiceOverview svc={r.obj} snap={snap} />;
    case 'ingress':
      return <IngressOverview ing={r.obj} snap={snap} />;
    case 'gitops':
      return <GitOpsOverview o={r.obj} snap={snap} />;
  }
}

function PodOverview({ pod, snap }: { pod: PodInfo; snap: ClusterSnapshot }) {
  const s = useStyles2(getStyles);
  const { select } = useCluster();
  const services = snap.services.filter((x) =>
    x.targets.includes(`${pod.ownerKind ?? 'Pod'}/${pod.namespace}/${pod.ownerName ?? pod.name}`)
  );
  return (
    <div className={s.stack}>
      <div className={s.cols}>
        <Section title="Status">
          <KeyValues
            items={[
              ['Health', <HealthPill key="h" health={pod.health} />],
              ['Phase', pod.phase],
              ['Ready', pod.ready ? 'yes' : 'no'],
              ['Waiting reason', pod.waitingReason],
              ['Restarts', pod.restarts],
              ['Pod IP', pod.podIp],
              ['Host IP', pod.hostIp],
              ['Node', pod.node],
              ['Services', services.length ? services.map((x) => x.name).join(', ') : undefined],
            ]}
          />
        </Section>
        <Section title="Resources">
          <div className={s.stack}>
            <UsageBar
              label="CPU"
              used={pod.usage.cpu}
              requested={pod.requests.cpu}
              capacity={pod.limits.cpu ?? pod.requests.cpu}
              format={formatCores}
            />
            <UsageBar
              label="Memory"
              used={pod.usage.memory}
              requested={pod.requests.memory}
              capacity={pod.limits.memory ?? pod.requests.memory}
              format={formatBytes}
            />
            <span className={s.hint}>Capacity is the limit, or the request when no limit is set.</span>
          </div>
        </Section>
      </div>
      <Section title={`Containers (${pod.containers.length})`}>
        <DataTable
          rows={pod.containers}
          rowKey={(c) => c.name}
          columns={[
            { id: 'name', header: 'Name', render: (c) => <strong>{c.name}</strong> },
            { id: 'image', header: 'Image', render: (c) => <span className={s.mono}>{c.image ?? '–'}</span> },
            {
              id: 'state',
              header: 'State',
              render: (c) => c.waitingReason ?? (c.ready === false ? 'not ready' : 'ready'),
            },
            { id: 'restarts', header: 'Restarts', align: 'right', render: (c) => c.restarts },
            {
              id: 'cpu',
              header: 'CPU use / req / lim',
              align: 'right',
              render: (c) =>
                `${formatCores(c.usage.cpu)} / ${formatCores(c.requests.cpu)} / ${formatCores(c.limits.cpu)}`,
            },
            {
              id: 'mem',
              header: 'Mem use / req / lim',
              align: 'right',
              render: (c) =>
                `${formatBytes(c.usage.memory)} / ${formatBytes(c.requests.memory)} / ${formatBytes(c.limits.memory)}`,
            },
          ]}
        />
      </Section>
      {pod.containers.some((c) => !c.requests.cpu || !c.limits.memory) && (
        <div className={s.hint}>
          <Icon name="info-circle" /> Some containers have no CPU request or no memory limit: scheduling and OOM
          behaviour may be unpredictable.
        </div>
      )}
      {services.length > 0 && (
        <Section title="Exposed by">
          {services.map((x) => (
            <button key={x.id} className={s.rowBtn} onClick={() => select({ type: 'service', id: x.id })}>
              <KindTag kind="Service" /> {x.name} <span className={s.hint}>{x.type}</span>
            </button>
          ))}
        </Section>
      )}
    </div>
  );
}

function NodeOverview({ node, snap }: { node: NodeInfo; snap: ClusterSnapshot }) {
  const s = useStyles2(getStyles);
  const theme = useTheme2();
  const { select } = useCluster();
  const pods = snap.pods.filter((p) => p.node === node.name);
  return (
    <div className={s.stack}>
      <div className={s.cols}>
        <Section title="Status">
          <KeyValues
            items={[
              ['Health', <HealthPill key="h" health={node.health} />],
              ['Ready', node.ready ? 'yes' : 'no'],
              ['Pressure', node.pressures.join(', ') || 'none'],
              ['Schedulable', node.unschedulable ? 'no (cordoned)' : 'yes'],
              ['Kubelet', node.kubeletVersion],
              ['Runtime', node.containerRuntime],
              ['OS', node.osImage],
              ['Kernel', node.kernelVersion],
            ]}
          />
        </Section>
        <Section title="Capacity">
          <div className={s.stack}>
            <UsageBar
              label="CPU"
              used={node.usage.cpu}
              requested={node.requests.cpu}
              capacity={node.allocatable.cpu}
              format={formatCores}
            />
            <UsageBar
              label="Memory"
              used={node.usage.memory}
              requested={node.requests.memory}
              capacity={node.allocatable.memory}
              format={formatBytes}
            />
            <KeyValues
              items={[
                [
                  'CPU requested',
                  `${formatCores(node.requests.cpu)} (${formatPct(ratio(node.requests.cpu, node.allocatable.cpu))})`,
                ],
                [
                  'Memory requested',
                  `${formatBytes(node.requests.memory)} (${formatPct(ratio(node.requests.memory, node.allocatable.memory))})`,
                ],
                ['Pods', `${node.podCount}${node.allocatable.pods ? ` / ${node.allocatable.pods}` : ''}`],
              ]}
            />
          </div>
        </Section>
      </div>
      <Section title={`Pods on this node (${pods.length})`}>
        <HexMap
          plain
          radius={13}
          groups={[...new Set(pods.map((p) => p.namespace))].sort().map((ns) => ({
            key: ns,
            name: `Pods in ${ns}`,
            title: ns,
            items: pods
              .filter((p) => p.namespace === ns)
              .map((p) => ({
                id: p.id,
                name: podLabel(p),
                color: podColor(theme, p, 'health'),
                tooltip: <PodTooltip pod={p} />,
                onClick: () => select({ type: 'pod', id: p.id }),
              })),
          }))}
        />
      </Section>
    </div>
  );
}

function WorkloadOverview({ w, snap }: { w: WorkloadInfo; snap: ClusterSnapshot }) {
  const s = useStyles2(getStyles);
  const theme = useTheme2();
  const { select } = useCluster();
  const pods = snap.pods.filter((p) => w.pods.includes(p.id));
  const { settings } = useCluster();
  const pricing = createPricing(snap, settings);
  const cost = pricing.source && sumDefined(pods.map((p) => podCost(p, pricing)?.total));
  const services = snap.services.filter((x) => x.targets.includes(w.id));
  const nodes = [...new Set(pods.map((p) => p.node).filter(Boolean))] as string[];
  return (
    <div className={s.stack}>
      <div className={s.cols}>
        <Section title="Status">
          <KeyValues
            items={[
              ['Health', <HealthPill key="h" health={w.health} />],
              ['Replicas ready', `${w.ready} / ${w.desired}`],
              ['Restarts', w.restarts],
              ['CPU', `${formatCores(w.usage.cpu)} used / ${formatCores(w.requests.cpu)} requested`],
              ['Memory', `${formatBytes(w.usage.memory)} used / ${formatBytes(w.requests.memory)} requested`],
              ['Spread', plural(nodes.length, 'node')],
              ['Autoscaling', w.autoscaling && `${w.autoscaling.min ?? 1} to ${w.autoscaling.max ?? '?'} replicas`],
              ['Schedule', w.cron?.schedule],
              ['Last run', w.cron?.lastRun && `${formatAgo(w.cron.lastRun)}${w.cron.lastFailed ? ', failed' : ''}`],
              ['Estimated cost', cost ? `${formatMoney(cost, settings.currency)} per month` : undefined],
            ]}
          />
        </Section>
        <Section title="Traffic">
          {services.length === 0 ? (
            <span className={s.hint}>No service routes to this workload.</span>
          ) : (
            services.map((x) => (
              <button key={x.id} className={s.rowBtn} onClick={() => select({ type: 'service', id: x.id })}>
                <KindTag kind="Service" /> {x.name}
                <span className={s.hint}>
                  {x.type} {x.inferred ? '(inferred)' : ''}
                </span>
              </button>
            ))
          )}
        </Section>
      </div>
      <Section title={`Pods (${pods.length})`}>
        <DataTable
          rows={pods}
          rowKey={(p) => p.id}
          onRowClick={(p) => select({ type: 'pod', id: p.id })}
          columns={[
            { id: 'h', header: '', render: (p) => <HealthDot health={p.health} />, width: 20 },
            { id: 'name', header: 'Name', opensRow: true, render: (p) => p.name },
            { id: 'status', header: 'Status', render: (p) => p.waitingReason ?? p.phase },
            { id: 'node', header: 'Node', render: (p) => shortNode(p.node) },
            { id: 'restarts', header: 'Restarts', align: 'right', render: (p) => p.restarts },
            { id: 'cpu', header: 'CPU', align: 'right', render: (p) => formatCores(p.usage.cpu) },
            { id: 'mem', header: 'Memory', align: 'right', render: (p) => formatBytes(p.usage.memory) },
          ]}
        />
      </Section>
      <Section title="Placement">
        <div className={s.placement}>
          {nodes.map((n) => (
            <button key={n} className={s.rowBtn} onClick={() => select({ type: 'node', id: n })}>
              <Icon name="cube" /> {shortNode(n)}
              <span className={s.dots}>
                {pods
                  .filter((p) => p.node === n)
                  .map((p) => (
                    <span key={p.id} className={s.dot} style={{ background: healthColor(theme, p.health) }} />
                  ))}
              </span>
            </button>
          ))}
          {nodes.length === 1 && w.desired > 1 && (
            <span className={s.hint}>
              <Icon name="exclamation-triangle" /> All replicas run on a single node: a node failure takes the whole
              workload down.
            </span>
          )}
        </div>
      </Section>
    </div>
  );
}

function ServiceOverview({ svc, snap }: { svc: ServiceInfo; snap: ClusterSnapshot }) {
  const s = useStyles2(getStyles);
  const { select } = useCluster();
  const ingresses = snap.ingresses.filter(
    (i) => i.namespace === svc.namespace && i.rules.some((r) => r.service === svc.name)
  );
  return (
    <div className={s.stack}>
      <Section title="Service">
        <KeyValues
          items={[
            ['Type', svc.type],
            ['Cluster IP', svc.clusterIp === 'None' ? 'None (headless)' : svc.clusterIp],
            ['Backends', svc.inferred ? 'inferred from names (kube_endpoint_address not available)' : 'from endpoints'],
          ]}
        />
      </Section>
      <Section title="Routes to">
        {svc.targets.length === 0 && <span className={s.hint}>No backend workload found.</span>}
        {svc.targets.map((t) => {
          const w = snap.workloads.find((x) => x.id === t);
          return w ? (
            <button key={t} className={s.rowBtn} onClick={() => select({ type: 'workload', id: t })}>
              <HealthDot health={w.health} /> <KindTag kind={w.kind} /> {w.name}
              <span className={s.hint}>
                {w.ready}/{w.desired} ready
              </span>
            </button>
          ) : null;
        })}
      </Section>
      {ingresses.length > 0 && (
        <Section title="Exposed by">
          {ingresses.map((i) => (
            <button key={i.id} className={s.rowBtn} onClick={() => select({ type: 'ingress', id: i.id })}>
              <KindTag kind="Ingress" /> {i.name}
              <span className={s.hint}>{[...new Set(i.rules.map((r) => r.host))].join(', ')}</span>
            </button>
          ))}
        </Section>
      )}
    </div>
  );
}

function GitOpsOverview({ o, snap }: { o: GitOpsObject; snap: ClusterSnapshot }) {
  const s = useStyles2(getStyles);
  const { select } = useCluster();
  const source = snap.gitops.find((x) => x.id === o.sourceId);
  const usedBy = snap.gitops.filter((x) => x.sourceId === o.id);
  const ns = isLocalDestination(o) ? o.destination?.namespace : undefined;
  const workloads = ns ? snap.workloads.filter((w) => w.namespace === ns) : [];
  const openObject = (x: GitOpsObject) => (
    <button key={x.id} className={s.rowBtn} onClick={() => select({ type: 'gitops', id: x.id })}>
      <HealthDot health={x.health} /> <KindTag kind={x.kind} /> {x.name}
      <span className={s.hint}>{x.status}</span>
    </button>
  );
  return (
    <div className={s.stack}>
      <div className={s.cols}>
        <Section title="Status">
          <KeyValues
            items={[
              ['Status', <HealthPill key="h" health={o.health} text={o.status} />],
              ['Sync', o.sync],
              ['Auto sync', o.autoSync === undefined ? undefined : o.autoSync ? 'on' : 'off'],
              [
                'Suspended',
                o.suspended === undefined ? undefined : o.suspended ? 'yes, changes are not applied' : 'no',
              ],
              ['Project', o.project],
            ]}
          />
        </Section>
        <Section title={isGitOpsApp(o) ? 'Source' : 'Repository'}>
          <KeyValues
            items={[
              [
                o.source?.includes('/') ? 'URL' : 'Name',
                o.source && /^https?:\/\//.test(o.source) ? (
                  <TextLink key="u" href={o.source} external inline>
                    {o.source}
                  </TextLink>
                ) : source ? undefined : (
                  o.source
                ),
              ],
              ['Chart', o.chart],
              ['Revision', o.revision],
              ['App version', o.appVersion],
              ['Destination cluster', isLocalDestination(o) ? 'this cluster' : o.destination?.server],
              ['Destination namespace', o.destination?.namespace],
            ]}
          />
          {source && openObject(source)}
          {o.tool === 'argocd' && <span className={s.hint}>Argo CD metrics do not include the revision.</span>}
        </Section>
      </div>
      {!isGitOpsApp(o) && (
        <Section title="Used by">
          {usedBy.length ? usedBy.map(openObject) : <span className={s.hint}>No application found.</span>}
        </Section>
      )}
      {ns && (
        <Section title={`Workloads in ${ns}`}>
          {workloads.map((w) => (
            <button key={w.id} className={s.rowBtn} onClick={() => select({ type: 'workload', id: w.id })}>
              <HealthDot health={w.health} /> <KindTag kind={w.kind} /> {w.name}
              <span className={s.hint}>
                {w.ready}/{w.desired} ready
              </span>
            </button>
          ))}
          <span className={s.hint}>
            All workloads of the destination namespace: Argo CD metrics do not tell which ones belong to the
            application.
          </span>
        </Section>
      )}
    </div>
  );
}

function IngressOverview({ ing, snap }: { ing: IngressInfo; snap: ClusterSnapshot }) {
  const { select } = useCluster();
  return (
    <Section title="Rules">
      <DataTable
        rows={ing.rules}
        rowKey={(r) => `${r.host}${r.path}${r.service}${r.port}`}
        onRowClick={(r) => {
          const svc = snap.services.find((x) => x.namespace === ing.namespace && x.name === r.service);
          if (svc) {
            select({ type: 'service', id: svc.id });
          }
        }}
        columns={[
          { id: 'host', header: 'Host', render: (r) => r.host ?? '*' },
          { id: 'path', header: 'Path', render: (r) => r.path ?? '/' },
          { id: 'svc', header: 'Service', opensRow: true, render: (r) => `${r.service}:${r.port}` },
        ]}
      />
    </Section>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  subtitle: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    marginBottom: theme.spacing(1.5),
  }),
  title: css({ display: 'flex', alignItems: 'center', gap: theme.spacing(1), minWidth: 0 }),
  name: css({
    ...theme.typography.h3,
    margin: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }),
  crumbs: css({ display: 'inline-flex', alignItems: 'center', gap: theme.spacing(0.5), flexWrap: 'wrap' }),
  link: css({
    all: 'unset',
    cursor: 'pointer',
    color: theme.colors.text.link,
    '&:hover': { textDecoration: 'underline' },
    '&:focus-visible': { outline: `2px solid ${theme.colors.primary.main}` },
  }),
  stack: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(2) }),
  cols: css({ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: theme.spacing(2) }),
  hint: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
  mono: css({ fontFamily: theme.typography.fontFamilyMonospace }),
  rowBtn: css({
    all: 'unset',
    boxSizing: 'border-box',
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    padding: theme.spacing(0.5, 1),
    borderRadius: RADIUS,
    cursor: 'pointer',
    '&:hover': { background: theme.colors.action.hover },
    '&:focus-visible': { outline: `2px solid ${theme.colors.primary.main}` },
  }),
  placement: css({ display: 'flex', flexDirection: 'column' }),
  dots: css({ display: 'inline-flex', gap: 3, marginLeft: 'auto' }),
  dot: css({ width: 10, height: 10, borderRadius: RADIUS }),
});
