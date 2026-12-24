import React from 'react';
import { css } from '@emotion/css';
import {
  createDataFrame,
  DataFrame,
  dateTime,
  FieldConfigSource,
  FieldType,
  GrafanaTheme2,
  LoadingState,
} from '@grafana/data';
import { PanelRenderer } from '@grafana/runtime';
import { Alert, LinkButton, LoadingPlaceholder, RadioButtonGroup, useStyles2 } from '@grafana/ui';
import { ChartData, SeriesTarget } from '../../api/provider';
import { TimelineEvent } from '../../api/timeline';
import { useCluster, useElementWidth } from '../../hooks/useCluster';
import { useRefreshable } from '../../hooks/useRefreshable';
import { exploreUrl } from '../../utils/explore';
import { RADIUS } from '../Common/tokens';

export const RANGES = [
  { value: 3600e3, label: '1h' },
  { value: 6 * 3600e3, label: '6h' },
  { value: 24 * 3600e3, label: '24h' },
  { value: 7 * 24 * 3600e3, label: '7d' },
];

/** Time range of the drawer tabs: shared between them once chosen, and kept in the URL. */
export function useSpan(fallback: string): [number, (span: number) => void] {
  const { params, updateParams } = useCluster();
  const find = (label: string | null) => RANGES.find((r) => r.label === label)?.value;
  return [
    find(params.get('range')) ?? find(fallback) ?? RANGES[0].value,
    (span) => updateParams({ range: RANGES.find((r) => r.value === span)?.label }),
  ];
}

export function rangeFor(span: number) {
  const to = Date.now();
  const from = to - span;
  // ~200 points per chart, never below 30s.
  const stepMs = Math.max(30e3, Math.round(span / 200 / 30e3) * 30e3);
  return { from, to, stepMs };
}

const REFERENCE_LINES = ['request', 'limit', 'requested', 'allocatable'];

function fieldConfig(unit: string): FieldConfigSource {
  return {
    defaults: { unit, min: 0, custom: { fillOpacity: 12, lineWidth: 1, showPoints: 'never', spanNulls: true } },
    overrides: REFERENCE_LINES.map((name) => ({
      matcher: { id: 'byName', options: name },
      properties: [
        { id: 'custom.lineStyle', value: { fill: 'dash', dash: [8, 6] } },
        { id: 'custom.fillOpacity', value: 0 },
        { id: 'custom.lineWidth', value: 2 },
        {
          id: 'color',
          value: { mode: 'fixed', fixedColor: name === 'limit' || name === 'allocatable' ? 'red' : 'orange' },
        },
      ],
    })),
  };
}

function markerFrame(events: TimelineEvent[]): DataFrame {
  return createDataFrame({
    name: 'rollouts',
    fields: [
      { name: 'time', type: FieldType.time, values: events.map((e) => e.t) },
      { name: 'title', type: FieldType.string, values: events.map((e) => e.title) },
      { name: 'text', type: FieldType.string, values: events.map((e) => e.detail ?? '') },
      { name: 'color', type: FieldType.string, values: events.map(() => '#3987e5') },
      { name: 'isRegion', type: FieldType.boolean, values: events.map(() => false) },
    ],
  });
}

/** Time series for a pod / node / workload, rendered with Grafana's own timeseries panel. */
export function Charts({ target }: { target: SeriesTarget }) {
  const s = useStyles2(getStyles);
  const { provider, cluster, settings } = useCluster();
  const [span, setSpan] = useSpan('1h');
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const targetKey = target.type === 'pod' ? target.pod.id : target.type === 'node' ? target.node : target.workload.id;
  const key = `${cluster}|${targetKey}|${span}`;
  const result = useRefreshable<{ range: ReturnType<typeof rangeFor>; charts: ChartData[]; markers?: DataFrame }>(
    key,
    async () => {
      const r = rangeFor(span);
      // Rollouts are drawn on the charts to correlate them with the metrics.
      const timeline =
        target.type === 'node' ? undefined : provider.getTimeline(target, cluster, r).catch(() => undefined);
      const [charts, tl] = await Promise.all([provider.getCharts(target, cluster, r), timeline]);
      const rollouts = (tl?.events ?? []).filter((e) => e.category === 'rollout');
      return { range: r, charts, markers: rollouts.length ? markerFrame(rollouts) : undefined };
    }
  );
  const charts = result?.data?.charts;
  const error = result?.error;
  const range = result?.data?.range ?? rangeFor(span);

  const timeRange = {
    from: dateTime(range.from),
    to: dateTime(range.to),
    raw: { from: dateTime(range.from), to: dateTime(range.to) },
  };

  return (
    <div ref={ref} className={s.wrap}>
      <div className={s.bar}>
        <RadioButtonGroup size="sm" value={span} options={RANGES} onChange={setSpan} />
      </div>
      {error && (
        <Alert title={charts ? 'Refresh failed, showing the previous metrics' : 'Failed to load metrics'}>
          {error}
        </Alert>
      )}
      {!charts && !error && <LoadingPlaceholder text="Loading metrics…" />}
      {charts?.map((c) => (
        <div key={c.title} className={s.chart}>
          <div className={s.chartHeader}>
            <span className={s.chartTitle}>{c.title}</span>
            {c.queries.length > 0 && settings.prometheusUid && (
              <LinkButton
                size="sm"
                fill="text"
                variant="secondary"
                icon="compass"
                target="_blank"
                href={exploreUrl(
                  settings.prometheusUid,
                  c.queries.map((q) => q.expr),
                  String(range.from),
                  String(range.to)
                )}
              >
                Explore
              </LinkButton>
            )}
          </div>
          {c.error ? (
            <Alert severity="warning" title="Query failed">
              {c.error}
            </Alert>
          ) : width > 0 ? (
            <PanelRenderer
              pluginId="timeseries"
              title=""
              width={width}
              height={180}
              data={{
                series: c.frames,
                annotations: result?.data?.markers ? [result.data.markers] : undefined,
                state: LoadingState.Done,
                timeRange,
              }}
              fieldConfig={fieldConfig(c.unit)}
              options={{
                legend: { displayMode: 'list', placement: 'bottom', showLegend: true },
                tooltip: { mode: 'multi', sort: 'desc' },
              }}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrap: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(2) }),
  bar: css({ display: 'flex', justifyContent: 'flex-end' }),
  chart: css({
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: RADIUS,
    padding: theme.spacing(1),
  }),
  chartHeader: css({ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }),
  chartTitle: css({ fontWeight: theme.typography.fontWeightMedium }),
});
