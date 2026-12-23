import React, { useEffect, useState } from 'react';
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
import { exploreUrl } from '../../utils/explore';
import { RADIUS } from '../Common/tokens';

export const RANGES = [
  { value: 3600e3, label: '1h' },
  { value: 6 * 3600e3, label: '6h' },
  { value: 24 * 3600e3, label: '24h' },
  { value: 7 * 24 * 3600e3, label: '7d' },
];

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
  const [span, setSpan] = useState(RANGES[0].value);
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const targetKey = target.type === 'pod' ? target.pod.id : target.type === 'node' ? target.node : target.workload.id;
  const key = `${cluster}|${targetKey}|${span}`;
  const [result, setResult] = useState<{
    key: string;
    range: ReturnType<typeof rangeFor>;
    charts?: ChartData[];
    markers?: DataFrame;
    error?: string;
  }>();

  useEffect(() => {
    let cancelled = false;
    const r = rangeFor(span);
    // Rollouts are drawn on the charts to correlate them with the metrics.
    const timeline =
      target.type === 'node'
        ? Promise.resolve(undefined)
        : provider
            .getTimeline(target.type === 'pod' ? target : { type: 'workload', workload: target.workload }, cluster, r)
            .catch(() => undefined);
    Promise.all([provider.getCharts(target, cluster, r), timeline])
      .then(([charts, tl]) => {
        if (!cancelled) {
          const rollouts = (tl?.events ?? []).filter((e) => e.category === 'rollout');
          setResult({ key, range: r, charts, markers: rollouts.length ? markerFrame(rollouts) : undefined });
        }
      })
      .catch((e) => !cancelled && setResult({ key, range: r, error: e?.message ?? String(e) }));
    return () => {
      cancelled = true;
    };
    // The target object is rebuilt on every refresh: depend on its key only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, key]);

  const current = result?.key === key ? result : undefined;
  const charts = current?.charts;
  const error = current?.error;
  const range = current?.range ?? rangeFor(span);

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
      {error && <Alert title="Failed to load metrics">{error}</Alert>}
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
                annotations: current?.markers ? [current.markers] : undefined,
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
