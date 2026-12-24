import React, { useMemo } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Alert, ClipboardButton, Icon, LoadingPlaceholder, RadioButtonGroup, useStyles2 } from '@grafana/ui';
import { SizingData } from '../../api/provider';
import { SizingWindow } from '../../api/queries';
import {
  buildSizing,
  ContainerSizing,
  Finding,
  isChanged,
  resourcesYaml,
  SIZED_KINDS,
  SIZING_RULES,
} from '../../api/sizing';
import { useCluster, useUrlParam } from '../../hooks/useCluster';
import { useRefreshable } from '../../hooks/useRefreshable';
import { ClusterSnapshot, WorkloadInfo } from '../../types';
import { formatAgo, formatBytes, formatCores, formatDuration } from '../../utils/format';
import { HealthPill, Section, SectionLevel } from '../Common/Common';
import { RADIUS } from '../Common/tokens';

export const SIZING_WINDOWS: SizingWindow[] = ['1d', '7d'];
/** These queries read days of samples: auto refresh does not run them more often. */
export const SIZING_MAX_AGE = 10 * 60e3;

export function useSizingWindow() {
  return useUrlParam<SizingWindow>('window', SIZING_WINDOWS, '7d');
}

export function WindowPicker() {
  const [window, setWindow] = useSizingWindow();
  return (
    <RadioButtonGroup
      size="sm"
      aria-label="Period"
      value={window}
      onChange={setWindow}
      options={SIZING_WINDOWS.map((w) => ({ value: w, label: w }))}
    />
  );
}

export function FindingText({ finding }: { finding?: Finding }) {
  if (!finding) {
    return <HealthPill health="ok" text="Well sized" />;
  }
  // Waste is not a problem of health: no status color.
  if (finding.id === 'oversized') {
    return (
      <span className={css({ display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' })}>
        <Icon name="arrow-down" size="sm" /> {finding.text}
      </span>
    );
  }
  return <HealthPill health={finding.health} text={finding.text} />;
}

/** Requests and limits of a workload against its usage, with a manifest to copy. */
export function SizingView({ workload, snap }: { workload: WorkloadInfo; snap: ClusterSnapshot }) {
  const s = useStyles2(getStyles);
  const { provider, cluster } = useCluster();
  const [window] = useSizingWindow();
  const supported = SIZED_KINDS.includes(workload.kind);
  const result = useRefreshable<SizingData | undefined>(
    `${cluster}|${workload.id}|${window}`,
    async () =>
      supported
        ? provider.getSizing({ namespaces: [workload.namespace], workload: workload.name }, cluster, window)
        : undefined,
    SIZING_MAX_AGE
  );
  const data = result?.data;
  const containers = useMemo(
    () => (data ? buildSizing(snap, data.data, data.fetchedAt).filter((c) => c.workload.id === workload.id) : []),
    [snap, data, workload.id]
  );

  if (!supported) {
    return (
      <p className={s.hint}>
        No advice for a {workload.kind}: it does not run long enough for its usage to be compared with its requests.
      </p>
    );
  }
  const changed = containers.some(isChanged);
  const yaml = resourcesYaml(containers);
  return (
    <SectionLevel.Provider value="h3">
      <div className={s.stack}>
        <div className={s.bar}>
          <span className={s.hint}>
            {data ? `Usage of the busiest pod, read ${formatAgo(data.fetchedAt)}` : 'Usage of the busiest pod'}
          </span>
          <WindowPicker />
        </div>
        {result?.error && (
          <Alert severity="error" title="Unable to read the usage">
            {result.error}
          </Alert>
        )}
        {data?.warnings.map((w) => (
          <Alert key={w} severity="warning" title={w} />
        ))}
        {!result && <LoadingPlaceholder text={`Reading ${window} of usage…`} />}
        {workload.autoscaling && (
          <Alert severity="info" title="This workload is autoscaled">
            A HorizontalPodAutoscaler targets it. When it scales on CPU or memory utilization, the target is a share of
            the requests: lower requests can mean more replicas, so no saving is counted.
          </Alert>
        )}
        {containers.map((c) => (
          <ContainerAdvice key={c.id} c={c} />
        ))}
        {data && containers.length > 0 && (
          <Section
            title="Manifest"
            actions={
              <ClipboardButton size="sm" variant="secondary" icon="copy" getText={() => yaml}>
                Copy YAML
              </ClipboardButton>
            }
          >
            <p className={s.hint}>
              {changed
                ? 'To merge in the pod template. Applying it restarts the pods.'
                : 'Current values: nothing to change.'}
            </p>
            {/* Focusable: it can scroll sideways. */}
            <pre className={s.yaml} tabIndex={0} aria-label="Manifest">
              {yaml}
            </pre>
          </Section>
        )}
        {data && <Method />}
      </div>
    </SectionLevel.Provider>
  );
}

function ContainerAdvice({ c }: { c: ContainerSizing }) {
  const s = useStyles2(getStyles);
  const rows: Array<
    [string, string, string | undefined, number | undefined, number | undefined, (v?: number) => string]
  > = [
    ['CPU request', 'p95', formatCores(c.cpuP95), c.requests.cpu, c.advised.requests.cpu, formatCores],
    ['CPU limit', '', undefined, c.limits.cpu, c.advised.limits.cpu, formatCores],
    ['Mem. request', 'max', formatBytes(c.memoryMax), c.requests.memory, c.advised.requests.memory, formatBytes],
    ['Mem. limit', '', undefined, c.limits.memory, c.advised.limits.memory, formatBytes],
  ];
  return (
    <Section title={c.container}>
      <ul className={s.findings}>
        {(c.findings.length ? c.findings : [undefined]).map((f) => (
          <li key={f?.id ?? 'ok'}>
            <FindingText finding={f} />
          </li>
        ))}
      </ul>
      <div className={s.scroll} tabIndex={0} role="group" aria-label={`Resources of ${c.container}`}>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Resource</th>
              <th>Used</th>
              <th>Now</th>
              <th>Advised</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, how, used, now, advised, format]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{used === undefined ? '' : used === '–' ? used : `${used} ${how}`}</td>
                <td>{now === undefined ? 'none' : format(now)}</td>
                <td>
                  {advised === undefined ? 'none' : advised === now ? 'keep' : <strong>{format(advised)}</strong>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {c.shortHistory && c.observedMs !== undefined && (
        <p className={s.hint}>
          <Icon name="info-circle" /> Only {formatDuration(c.observedMs)} of history: too short to advise lower
          requests.
        </p>
      )}
    </Section>
  );
}

const pct = (v: number) => `${Math.round((v - 1) * 100)}%`;

/** How the advice is computed, for those who have to defend it in a review. */
export function Method() {
  const s = useStyles2(getStyles);
  const R = SIZING_RULES;
  return (
    <p className={s.hint}>
      Advice, not a guarantee: CPU request is the 95th percentile plus {pct(R.cpuMargin)}, memory request the highest
      use plus {pct(R.memoryMargin)}. Peaks outside of the period (month end, sales) are not seen, and runtimes such as
      the JVM take the memory they are given.
    </p>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  stack: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(2) }),
  bar: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing(1),
    flexWrap: 'wrap',
  }),
  hint: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    margin: 0,
    maxWidth: '75ch',
  }),
  findings: css({ listStyle: 'none', margin: theme.spacing(0, 0, 1.5), display: 'grid', gap: theme.spacing(0.5) }),
  scroll: css({ overflowX: 'auto' }),
  table: css({
    width: '100%',
    fontVariantNumeric: 'tabular-nums',
    fontSize: theme.typography.bodySmall.fontSize,
    'th, td': {
      padding: theme.spacing(0.75, 0.5),
      textAlign: 'right',
      whiteSpace: 'nowrap',
      borderBottom: `1px solid ${theme.colors.border.weak}`,
    },
    th: { color: theme.colors.text.secondary, fontWeight: theme.typography.fontWeightMedium },
    'th:first-child': { textAlign: 'left' },
  }),
  yaml: css({
    margin: theme.spacing(1, 0, 0),
    padding: theme.spacing(1.5),
    borderRadius: RADIUS,
    fontSize: theme.typography.bodySmall.fontSize,
    overflow: 'auto',
  }),
});
