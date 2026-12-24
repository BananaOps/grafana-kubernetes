import React from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2 } from '@grafana/ui';
import { HealthPill, KindTag } from '../components/Common/Common';
import { Column, DataTable } from '../components/Common/DataTable';
import { PillFilter } from '../components/Common/PillFilter';
import { useCluster, useUrlParam } from '../hooks/useCluster';
import { WorkloadInfo, WorkloadKind } from '../types';
import { HEALTH_RANK } from '../utils/colors';
import { formatAgo, formatBytes, formatCores, formatDuration } from '../utils/format';

const KINDS = ['all', 'Deployment', 'StatefulSet', 'DaemonSet', 'CronJob', 'Job', 'ReplicaSet', 'Pod'] as const;
type Kind = 'all' | WorkloadKind;

const LABELS: Record<(typeof KINDS)[number], string> = {
  all: 'All',
  Deployment: 'Deployments',
  StatefulSet: 'StatefulSets',
  DaemonSet: 'DaemonSets',
  CronJob: 'CronJobs',
  Job: 'Jobs',
  ReplicaSet: 'ReplicaSets',
  Pod: 'Standalone pods',
};

type Col = Column<WorkloadInfo>;

/** Workloads of all kinds, or of one kind with the columns that matter for it. */
export function WorkloadsTable({ workloads }: { workloads: WorkloadInfo[] }) {
  const s = useStyles2(getStyles);
  const { select, snapshot } = useCluster();
  const [kind, setKind] = useUrlParam<Kind>('kind', KINDS, 'all');
  // Kinds of the whole cluster: filters must not remove the selected one.
  const present = new Set((snapshot?.workloads ?? workloads).map((w) => w.kind));
  const count = (k: Kind) => (k === 'all' ? workloads.length : workloads.filter((w) => w.kind === k).length);

  return (
    <div className={s.stack}>
      <PillFilter<Kind>
        label="Kind of workload"
        value={kind}
        onChange={setKind}
        options={KINDS.filter((k) => k === 'all' || k === kind || present.has(k)).map((k) => ({
          value: k,
          label: LABELS[k],
          count: count(k),
        }))}
      />
      <DataTable<WorkloadInfo>
        // Remounted with other columns: the sorted one may be gone.
        key={kind}
        rows={kind === 'all' ? workloads : workloads.filter((w) => w.kind === kind)}
        rowKey={(w) => w.id}
        onRowClick={(w) => select({ type: 'workload', id: w.id })}
        defaultSort={{ id: 'health' }}
        columns={columnsOf(kind)}
      />
    </div>
  );
}

const time = (id: string, header: string, pick: (w: WorkloadInfo) => number | undefined): Col => ({
  id,
  header,
  render: (w) => {
    const t = pick(w);
    return t === undefined ? '–' : <span title={new Date(t).toLocaleString()}>{formatAgo(t)}</span>;
  },
  sortValue: pick,
});

const ready = (header = 'Ready'): Col => ({
  id: 'ready',
  header,
  align: 'right',
  render: (w) => `${w.ready}/${w.desired}`,
  sortValue: (w) => w.ready - w.desired,
});

const updated: Col = {
  id: 'updated',
  header: 'Up to date',
  align: 'right',
  render: (w) => (w.updated === undefined ? '–' : `${w.updated}/${w.desired}`),
  sortValue: (w) => (w.updated === undefined ? undefined : w.updated - w.desired),
};

const autoscaling: Col = {
  id: 'hpa',
  header: 'Autoscaling',
  render: (w) => (w.autoscaling ? `${w.autoscaling.min ?? 1} to ${w.autoscaling.max ?? '?'}` : 'no'),
  sortValue: (w) => w.autoscaling?.max,
};

function specific(kind: Kind): Col[] {
  switch (kind) {
    case 'Deployment':
    case 'StatefulSet':
      return [ready(), updated, autoscaling];
    case 'DaemonSet':
      return [
        ready('Nodes ready'),
        updated,
        {
          id: 'misscheduled',
          header: 'Misplaced',
          align: 'right',
          render: (w) => w.misscheduled ?? '–',
          sortValue: (w) => w.misscheduled,
        },
      ];
    case 'CronJob':
      return [
        { id: 'schedule', header: 'Schedule', render: (w) => <code>{w.cron?.schedule ?? '–'}</code> },
        time('lastRun', 'Last run', (w) => w.cron?.lastRun),
        time('lastSuccess', 'Last success', (w) => w.cron?.lastSuccess),
        {
          id: 'active',
          header: 'Running',
          align: 'right',
          render: (w) => w.cron?.active ?? '–',
          sortValue: (w) => w.cron?.active,
        },
      ];
    case 'Job': {
      const duration = (w: WorkloadInfo) => (w.job?.start && w.job.end ? w.job.end - w.job.start : undefined);
      return [
        time('start', 'Started', (w) => w.job?.start),
        {
          id: 'duration',
          header: 'Duration',
          align: 'right',
          render: (w) => {
            const d = duration(w);
            return d === undefined ? '–' : formatDuration(d);
          },
          sortValue: duration,
        },
      ];
    }
    default:
      return [ready()];
  }
}

function statusText(w: WorkloadInfo): string | undefined {
  if (w.cron) {
    return w.cron.lastFailed
      ? 'Last run failed'
      : w.cron.suspended
        ? 'Suspended'
        : w.cron.active
          ? 'Running'
          : undefined;
  }
  return w.job ? (w.job.failed ? 'Failed' : w.job.end ? 'Completed' : 'Running') : undefined;
}

function columnsOf(kind: Kind): Col[] {
  const amount = (
    id: string,
    header: string,
    pick: (w: WorkloadInfo) => number | undefined,
    f: typeof formatCores
  ) => ({
    id,
    header,
    align: 'right' as const,
    render: (w: WorkloadInfo) => f(pick(w)),
    sortValue: pick,
  });
  return [
    {
      id: 'health',
      header: 'Status',
      render: (w) => <HealthPill health={w.health} text={statusText(w)} />,
      sortValue: (w) => HEALTH_RANK[w.health],
    },
    ...(kind === 'all'
      ? [
          {
            id: 'kind',
            header: 'Kind',
            render: (w: WorkloadInfo) => <KindTag kind={w.kind} />,
            sortValue: (w: WorkloadInfo) => w.kind,
          },
        ]
      : []),
    {
      id: 'name',
      header: 'Name',
      opensRow: true,
      render: (w) => <strong>{w.name}</strong>,
      sortValue: (w) => w.name,
    },
    { id: 'ns', header: 'Namespace', render: (w) => w.namespace, sortValue: (w) => w.namespace },
    ...specific(kind),
    amount('cpu', 'CPU', (w) => w.usage.cpu, formatCores),
    amount('cpuReq', 'CPU req.', (w) => w.requests.cpu, formatCores),
    amount('mem', 'Memory', (w) => w.usage.memory, formatBytes),
    amount('memReq', 'Mem req.', (w) => w.requests.memory, formatBytes),
    {
      id: 'restarts',
      header: 'Restarts',
      align: 'right',
      render: (w) => w.restarts,
      sortValue: (w) => w.restarts,
    },
  ];
}

const getStyles = (theme: GrafanaTheme2) => ({
  stack: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1.5), paddingTop: theme.spacing(1) }),
});
