import React from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { EmptyState, RadioButtonGroup, TextLink, useStyles2 } from '@grafana/ui';
import { isGitOpsApp, shortRevision, shortSource } from '../api/gitops';
import { ClusterPage } from '../components/Common/ClusterPage';
import { HealthPill, KindTag, Section, Stat, StatStrip } from '../components/Common/Common';
import { Column, DataTable } from '../components/Common/DataTable';
import { testIds } from '../components/testIds';
import { useCluster, useUrlParam } from '../hooks/useCluster';
import { ClusterSnapshot, GitOpsObject } from '../types';
import { HEALTH_RANK } from '../utils/colors';
import { plural } from '../utils/format';

const TOOLS = ['all', 'argocd', 'flux'] as const;

export default function GitOps() {
  return <ClusterPage testId={testIds.gitops.container}>{(snap) => <GitOpsBody snap={snap} />}</ClusterPage>;
}

function GitOpsBody({ snap }: { snap: ClusterSnapshot }) {
  const s = useStyles2(getStyles);
  const { snapshot, select } = useCluster();
  const [tool, setTool] = useUrlParam<(typeof TOOLS)[number]>('tool', TOOLS, 'all');

  // From the whole cluster, so that filters do not make a tool disappear.
  const all = snapshot?.gitops ?? [];
  const hasArgo = all.some((o) => o.tool === 'argocd');
  const hasFlux = all.some((o) => o.tool === 'flux');
  if (!hasArgo && !hasFlux) {
    return <NoData />;
  }

  const both = hasArgo && hasFlux;
  const shown = both && tool !== 'all' ? snap.gitops.filter((o) => o.tool === tool) : snap.gitops;
  const apps = shown.filter(isGitOpsApp);
  const sources = shown.filter((o) => !isGitOpsApp(o));
  const argo = apps.filter((o) => o.tool === 'argocd');
  const flux = apps.filter((o) => o.tool === 'flux');
  const showArgo = hasArgo && (!both || tool !== 'flux');
  const showFlux = hasFlux && (!both || tool !== 'argocd');
  const failing = apps.filter((o) => o.health === 'critical');
  const outOfSync = argo.filter((o) => o.sync === 'OutOfSync').length;
  const suspended = flux.filter((o) => o.suspended).length;
  const sourcesFailing = sources.filter((o) => o.health === 'critical').length;
  const open = (o: GitOpsObject) => select({ type: 'gitops', id: o.id });

  return (
    <>
      {both && (
        <div>
          <RadioButtonGroup
            aria-label="Tool"
            value={tool}
            onChange={setTool}
            options={[
              { value: 'all', label: 'All' },
              { value: 'argocd', label: 'Argo CD' },
              { value: 'flux', label: 'Flux' },
            ]}
          />
        </div>
      )}
      <StatStrip>
        <Stat
          title="Healthy applications"
          value={apps.filter((o) => o.health === 'ok').length}
          total={apps.length}
          sub={failing.length ? `${failing.length} failing` : 'None failing'}
          tone={failing.length ? 'critical' : 'ok'}
        />
        {showArgo && (
          <Stat title="Out of sync" value={outOfSync} total={argo.length} sub="Argo CD, live state differs from Git" />
        )}
        {showFlux && (
          <Stat title="Suspended" value={suspended} total={flux.length} sub="Flux, changes are not applied" />
        )}
        {showFlux && (
          <Stat
            title="Sources ready"
            value={sources.filter((o) => o.status === 'Ready').length}
            total={sources.length}
            sub={sourcesFailing ? `${sourcesFailing} failing` : 'Git, OCI, Helm and buckets'}
            tone={sourcesFailing ? 'critical' : 'ok'}
          />
        )}
      </StatStrip>
      <Section title="Applications" actions={<span className={s.count}>{plural(apps.length, 'application')}</span>}>
        <DataTable<GitOpsObject>
          // Remounted with other columns: the sorted one may be gone.
          key={`${showArgo}${showFlux}`}
          rows={apps}
          rowKey={(o) => o.id}
          onRowClick={open}
          defaultSort={{ id: 'status' }}
          columns={[
            ...identity,
            ...(showArgo ? argoColumns : []),
            { id: 'source', header: 'Source', render: (o) => shortSource(o.source), sortValue: (o) => o.source },
            ...(showFlux ? [revision] : []),
          ]}
        />
      </Section>
      {showFlux && (
        <Section title="Flux sources" actions={<span className={s.count}>{plural(sources.length, 'source')}</span>}>
          <DataTable<GitOpsObject>
            rows={sources}
            rowKey={(o) => o.id}
            onRowClick={open}
            defaultSort={{ id: 'status' }}
            columns={[
              ...identity,
              { id: 'url', header: 'URL', render: (o) => o.source ?? '–', sortValue: (o) => o.source },
              revision,
            ]}
          />
        </Section>
      )}
    </>
  );
}

const identity: Array<Column<GitOpsObject>> = [
  {
    id: 'status',
    header: 'Status',
    render: (o) => <HealthPill health={o.health} text={o.status} />,
    sortValue: (o) => HEALTH_RANK[o.health],
  },
  { id: 'kind', header: 'Kind', render: (o) => <KindTag kind={o.kind} />, sortValue: (o) => o.kind },
  {
    id: 'name',
    header: 'Name',
    opensRow: true,
    render: (o) => <strong>{o.name}</strong>,
    sortValue: (o) => o.name,
  },
  { id: 'ns', header: 'Namespace', render: (o) => o.namespace, sortValue: (o) => o.namespace },
];

const argoColumns: Array<Column<GitOpsObject>> = [
  { id: 'sync', header: 'Sync', render: (o) => o.sync ?? '–', sortValue: (o) => o.sync },
  {
    id: 'auto',
    header: 'Auto sync',
    render: (o) => (o.autoSync === undefined ? '–' : o.autoSync ? 'on' : 'off'),
    sortValue: (o) => (o.autoSync === undefined ? undefined : Number(o.autoSync)),
  },
  {
    id: 'dest',
    header: 'Deploys to',
    render: (o) => o.destination?.namespace ?? '–',
    sortValue: (o) => o.destination?.namespace,
  },
];

const revision: Column<GitOpsObject> = {
  id: 'revision',
  header: 'Revision',
  render: (o) => <span title={o.revision}>{shortRevision(o.revision)}</span>,
  sortValue: (o) => o.revision,
};

/** Neither tool is installed, or their metrics are not collected: say which ones are needed. */
function NoData() {
  return (
    <EmptyState variant="not-found" message="No Argo CD or Flux metrics for this cluster">
      This view needs <code>argocd_app_info</code> from the{' '}
      <TextLink href="https://argo-cd.readthedocs.io/en/stable/operator-manual/metrics/" external inline>
        Argo CD application controller
      </TextLink>
      , or <code>gotk_resource_info</code> from{' '}
      <TextLink href="https://fluxcd.io/flux/monitoring/metrics/" external inline>
        kube-state-metrics configured for Flux
      </TextLink>
      . When Argo CD manages several clusters, its applications are listed on the cluster it runs on.
    </EmptyState>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  count: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
});
