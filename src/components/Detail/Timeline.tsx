import React, { useEffect, useMemo, useState } from 'react';
import { css, cx } from '@emotion/css';
import { dateTimeFormat, GrafanaTheme2 } from '@grafana/data';
import { Alert, InlineSwitch, LoadingPlaceholder, RadioButtonGroup, useStyles2, useTheme2 } from '@grafana/ui';
import { TimelineResult, TimelineSubject } from '../../api/provider';
import { TimelineEvent, TimelineSeverity } from '../../api/timeline';
import { useCluster, useElementWidth } from '../../hooks/useCluster';
import { formatAgo, formatDuration } from '../../utils/format';
import { HealthDot } from '../Common/Common';
import { barColor, healthStyle, hexPoints, panel, RADIUS } from '../Common/tokens';
import { RANGES, rangeFor } from './Charts';

const CATEGORY_LABEL: Record<TimelineEvent['category'], string> = {
  rollout: 'Rollout',
  spec: 'Spec',
  replicas: 'Readiness',
  restart: 'Restart',
  state: 'State',
  pod: 'Pod',
  event: 'Kubernetes event',
};

/**
 * What happened to a workload or a pod: rollouts, restarts, stuck containers,
 * ready replicas and Kubernetes events, newest first. Meant to answer "did my
 * deployment go well?" right after a release.
 */
export function TimelineView({ subject }: { subject: TimelineSubject }) {
  const s = useStyles2(getStyles);
  const { provider, cluster, select } = useCluster();
  const [span, setSpan] = useState(6 * 3600e3);
  const [problemsOnly, setProblemsOnly] = useState(false);
  const subjectKey = subject.type === 'pod' ? subject.pod.id : subject.workload.id;
  const key = `${cluster}|${subjectKey}|${span}`;
  const [result, setResult] = useState<{
    key: string;
    range: ReturnType<typeof rangeFor>;
    data?: TimelineResult;
    error?: string;
  }>();

  useEffect(() => {
    let cancelled = false;
    const r = rangeFor(span);
    provider
      .getTimeline(subject, cluster, r)
      .then((data) => !cancelled && setResult({ key, range: r, data }))
      .catch((e) => !cancelled && setResult({ key, range: r, error: e?.message ?? String(e) }));
    return () => {
      cancelled = true;
    };
    // The subject object is rebuilt on every refresh: depend on its key only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, key]);

  const current = result?.key === key ? result : undefined;
  const data = current?.data;
  const events = useMemo(
    () =>
      (data?.events ?? []).filter(
        (e) => !problemsOnly || e.severity === 'critical' || e.severity === 'warning' || e.category === 'rollout'
      ),
    [data, problemsOnly]
  );

  return (
    <div className={s.wrap}>
      <div className={s.bar}>
        <InlineSwitch
          label="Problems and rollouts only"
          showLabel
          transparent
          value={problemsOnly}
          onChange={(e) => setProblemsOnly(e.currentTarget.checked)}
        />
        <RadioButtonGroup size="sm" value={span} options={RANGES} onChange={setSpan} />
      </div>
      {current?.error && <Alert title="Failed to load the timeline">{current.error}</Alert>}
      {!current && <LoadingPlaceholder text="Loading timeline…" />}
      {data && (
        <>
          <Summary data={data} subject={subject} />
          {data.warnings.length > 0 && (
            <Alert severity="warning" title="Part of the history could not be loaded">
              {data.warnings.join(' · ')}
            </Alert>
          )}
          <Track events={events} from={current!.range.from} to={current!.range.to} />
          {events.length === 0 ? (
            <div className={s.empty}>Nothing happened in this time range.</div>
          ) : (
            <EventList
              events={events}
              onPod={
                subject.type === 'pod'
                  ? undefined
                  : (pod) => select({ type: 'pod', id: `${podNamespace(subject)}/${pod}` })
              }
            />
          )}
          {!provider.hasEvents && (
            <div className={s.hint}>
              Built from kube-state-metrics. Set the Kubernetes events query in the app configuration to also see
              scheduling, image pull and probe events.
            </div>
          )}
        </>
      )}
    </div>
  );
}

function podNamespace(subject: TimelineSubject) {
  return subject.type === 'pod' ? subject.pod.namespace : subject.workload.namespace;
}

function Summary({ data, subject }: { data: TimelineResult; subject: TimelineSubject }) {
  const s = useStyles2(getStyles);
  const { lastChange, restarts, problems } = data.summary;
  const health = subject.type === 'pod' ? subject.pod.health : subject.workload.health;
  const status =
    restarts === 0 && problems === 0
      ? { health: health === 'critical' ? health : ('ok' as const), text: 'No restart nor problem since then' }
      : {
          health: health === 'ok' ? ('warning' as const) : health,
          text:
            [
              restarts && `${restarts} restart${restarts > 1 ? 's' : ''}`,
              problems && `${problems} problem${problems > 1 ? 's' : ''}`,
            ]
              .filter(Boolean)
              .join(' · ') + ' since then',
        };
  return (
    <div className={s.summary}>
      <div className={s.summaryMain}>
        <div className={s.summaryLabel}>{subject.type === 'pod' ? 'Started' : 'Last change'}</div>
        {lastChange ? (
          <>
            <div className={s.summaryTitle}>
              {lastChange.title} <span className={s.dim}>{formatAgo(lastChange.t)}</span>
            </div>
            <div className={s.dim}>
              {dateTimeFormat(lastChange.t, { format: 'YYYY-MM-DD HH:mm' })}
              {lastChange.detail ? ` · ${lastChange.detail}` : ''}
            </div>
          </>
        ) : (
          <div className={s.dim}>No rollout found in the available history.</div>
        )}
      </div>
      <div className={s.summaryStatus}>
        <HealthDot health={status.health} size={18} />
        <span>{status.text}</span>
      </div>
    </div>
  );
}

/** Time axis with one marker per event, problems drawn on top. */
function Track({ events, from, to }: { events: TimelineEvent[]; from: number; to: number }) {
  const s = useStyles2(getStyles);
  const theme = useTheme2();
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const pad = 10;
  const x = (t: number) => pad + ((t - from) / (to - from)) * Math.max(1, width - 2 * pad);
  const ordered = [...events].sort((a, b) => rank(b.severity) - rank(a.severity));
  const ticks = 4;
  return (
    <div ref={ref} className={s.track}>
      {width > 0 && (
        <svg width={width} height={52} role="img" aria-label="Events over time">
          <line x1={pad} x2={width - pad} y1={22} y2={22} stroke={theme.colors.border.medium} />
          {ordered.map((e) => (
            <g key={e.id}>
              {e.until && (
                <line
                  x1={x(e.t)}
                  x2={x(e.until)}
                  y1={22}
                  y2={22}
                  stroke={severityStyle(theme, e).fill}
                  strokeWidth={4}
                  strokeOpacity={0.6}
                />
              )}
              {e.ongoing && (
                <line
                  x1={x(e.t)}
                  x2={x(to)}
                  y1={22}
                  y2={22}
                  stroke={severityStyle(theme, e).fill}
                  strokeWidth={4}
                  strokeOpacity={0.6}
                />
              )}
              <polygon
                points={hexPoints(x(e.t), 22, e.category === 'rollout' ? 8 : 6)}
                fill={severityStyle(theme, e).fill}
                stroke={severityStyle(theme, e).stroke}
                strokeWidth={1}
              >
                <title>
                  {dateTimeFormat(e.t, { format: 'MM-DD HH:mm' })} {e.title}
                </title>
              </polygon>
            </g>
          ))}
          {Array.from({ length: ticks + 1 }, (_, i) => {
            const t = from + ((to - from) * i) / ticks;
            return (
              <text
                key={i}
                x={x(t)}
                y={46}
                fontSize={11}
                fill={theme.colors.text.secondary}
                textAnchor={i === 0 ? 'start' : i === ticks ? 'end' : 'middle'}
              >
                {dateTimeFormat(t, { format: to - from > 24 * 3600e3 ? 'MM-DD HH:mm' : 'HH:mm' })}
              </text>
            );
          })}
        </svg>
      )}
    </div>
  );
}

function EventList({ events, onPod }: { events: TimelineEvent[]; onPod?: (pod: string) => void }) {
  const s = useStyles2(getStyles);
  const rows: React.ReactNode[] = [];
  let day = '';
  for (const e of events) {
    const d = dateTimeFormat(e.t, { format: 'dddd D MMMM' });
    if (d !== day) {
      day = d;
      rows.push(
        <div key={`day:${d}`} className={s.day}>
          {d}
        </div>
      );
    }
    rows.push(
      <div key={e.id} className={cx(s.event, e.category === 'rollout' && s.rollout)}>
        <span className={s.time}>{dateTimeFormat(e.t, { format: 'HH:mm' })}</span>
        <SeverityIcon event={e} />
        <div className={s.body}>
          <div className={s.title}>
            {e.title}
            {e.ongoing && <span className={s.tag}>ongoing</span>}
            {e.until && !e.ongoing && <span className={s.tag}>for {formatDuration(e.until - e.t)}</span>}
            {e.source === 'events' && e.count && e.count > 1 && <span className={s.tag}>×{e.count}</span>}
          </div>
          {e.detail && <div className={s.detail}>{e.detail}</div>}
        </div>
        <div className={s.meta}>
          {e.pod && onPod && (
            <button className={s.link} onClick={() => onPod(e.pod!)}>
              Open pod
            </button>
          )}
          <span>{CATEGORY_LABEL[e.category]}</span>
        </div>
      </div>
    );
  }
  return <div className={s.list}>{rows}</div>;
}

function rank(s: TimelineSeverity) {
  return { info: 0, ok: 1, warning: 2, critical: 3 }[s];
}

function severityStyle(theme: GrafanaTheme2, e: TimelineEvent) {
  if (e.severity === 'info') {
    return e.category === 'rollout'
      ? { fill: barColor(theme), stroke: barColor(theme) }
      : { fill: theme.colors.background.secondary, stroke: theme.colors.text.secondary };
  }
  const st = healthStyle(theme, e.severity);
  return { fill: st.fill, stroke: st.stroke };
}

function SeverityIcon({ event }: { event: TimelineEvent }) {
  const theme = useTheme2();
  if (event.severity !== 'info') {
    return <HealthDot health={event.severity} size={16} />;
  }
  const st = severityStyle(theme, event);
  return (
    <svg width={16} height={18} viewBox="0 0 30 34" role="img" aria-label={CATEGORY_LABEL[event.category]}>
      <polygon
        points="15,2 27.5,9.5 27.5,24.5 15,32 2.5,24.5 2.5,9.5"
        fill={st.fill}
        stroke={st.stroke}
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
      {event.category === 'rollout' && (
        <path d="M15 9v13M9.5 16.5L15 22l5.5-5.5" stroke="#fff" strokeWidth={3} fill="none" strokeLinecap="round" />
      )}
    </svg>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrap: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(2) }),
  bar: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing(1),
    flexWrap: 'wrap',
  }),
  summary: css({
    ...panel(theme),
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: theme.spacing(2),
    padding: theme.spacing(2),
  }),
  summaryMain: css({ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }),
  summaryLabel: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
  summaryTitle: css({ fontSize: theme.typography.h5.fontSize, fontWeight: theme.typography.fontWeightMedium }),
  summaryStatus: css({ display: 'flex', alignItems: 'center', gap: theme.spacing(1) }),
  dim: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize, fontWeight: 400 }),
  track: css({ ...panel(theme), padding: theme.spacing(1, 1, 0) }),
  list: css({ ...panel(theme), display: 'flex', flexDirection: 'column' }),
  day: css({
    padding: theme.spacing(1, 2),
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: theme.typography.fontWeightMedium,
    background: theme.colors.background.secondary,
    borderBottom: `1px solid ${theme.colors.border.weak}`,
    textTransform: 'capitalize',
  }),
  event: css({
    display: 'grid',
    gridTemplateColumns: '44px 18px minmax(0, 1fr) auto',
    alignItems: 'start',
    gap: theme.spacing(1.5),
    padding: theme.spacing(1.25, 2),
    borderBottom: `1px solid ${theme.colors.border.weak}`,
    '&:last-child': { borderBottom: 0 },
    '&:hover': { background: theme.colors.action.hover },
  }),
  rollout: css({ boxShadow: `inset 3px 0 0 ${barColor(theme)}` }),
  time: css({
    fontFamily: theme.typography.fontFamilyMonospace,
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
    paddingTop: 2,
  }),
  body: css({ minWidth: 0 }),
  title: css({ display: 'flex', alignItems: 'center', gap: theme.spacing(1), flexWrap: 'wrap' }),
  tag: css({
    padding: '0 6px',
    borderRadius: RADIUS,
    border: `1px solid ${theme.colors.border.weak}`,
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  detail: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    wordBreak: 'break-word',
  }),
  meta: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    whiteSpace: 'nowrap',
  }),
  link: css({
    all: 'unset',
    cursor: 'pointer',
    color: theme.colors.text.link,
    '&:hover': { textDecoration: 'underline' },
    '&:focus-visible': { outline: `2px solid ${theme.colors.primary.main}` },
  }),
  empty: css({ color: theme.colors.text.secondary, padding: theme.spacing(2) }),
  hint: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
});
