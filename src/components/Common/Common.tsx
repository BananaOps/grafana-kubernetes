import React, { useContext } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Tooltip, useStyles2, useTheme2 } from '@grafana/ui';
import { GitOpsKind, Health, WorkloadKind } from '../../types';
import { HEALTH_LABEL } from '../../utils/colors';
import { barColor, barTrack, healthStyle, panel, RADIUS } from './tokens';
import { formatPct, ratio } from '../../utils/format';

/**
 * Status icon: a hexagon (the shape of pods on the maps) carrying a symbol,
 * so that the status can be told apart without relying on color.
 */
export function HealthDot({ health, size = 14, title }: { health: Health; size?: number; title?: string }) {
  const theme = useTheme2();
  const st = healthStyle(theme, health);
  const label = title ?? HEALTH_LABEL[health];
  return (
    <svg
      width={size}
      height={Math.round(size * 1.13)}
      viewBox="0 0 30 34"
      role="img"
      aria-label={label}
      className={css({ flexShrink: 0, display: 'inline-block', verticalAlign: 'middle' })}
    >
      <title>{label}</title>
      <polygon
        points="15,2 27.5,9.5 27.5,24.5 15,32 2.5,24.5 2.5,9.5"
        fill={st.fill}
        stroke={st.stroke}
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
      {st.glyph && size >= 12 && (
        <text x="15" y="23" textAnchor="middle" fontSize="18" fontWeight="700" fill={st.glyphColor}>
          {st.glyph}
        </text>
      )}
    </svg>
  );
}

export function HealthPill({ health, text }: { health: Health; text?: string }) {
  const theme = useTheme2();
  return (
    <span
      className={css({
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        color: health === 'ok' || health === 'unknown' ? theme.colors.text.primary : healthStyle(theme, health).text,
        whiteSpace: 'nowrap',
      })}
    >
      <HealthDot health={health} size={13} />
      {text ?? HEALTH_LABEL[health]}
    </span>
  );
}

const KIND_ABBR: Record<string, string> = {
  Deployment: 'deploy',
  StatefulSet: 'sts',
  DaemonSet: 'ds',
  Job: 'job',
  CronJob: 'cron',
  ReplicaSet: 'rs',
  Pod: 'pod',
  Service: 'svc',
  Ingress: 'ing',
  Node: 'node',
  Application: 'app',
  Kustomization: 'ks',
  HelmRelease: 'hr',
  GitRepository: 'git',
  OCIRepository: 'oci',
  HelmRepository: 'helm',
  Bucket: 'bucket',
};

export function KindTag({ kind }: { kind: WorkloadKind | GitOpsKind | 'Service' | 'Ingress' | 'Node' }) {
  const s = useStyles2(getStyles);
  return (
    <span className={s.kind} title={kind}>
      {KIND_ABBR[kind] ?? kind}
    </span>
  );
}

/**
 * Horizontal bar showing usage and requests against a capacity, the way
 * Kubernetes capacity is usually reasoned about.
 */
export function UsageBar({
  used,
  requested,
  capacity,
  label,
  format,
}: {
  used?: number;
  requested?: number;
  capacity?: number;
  label?: string;
  format: (v?: number) => string;
}) {
  const theme = useTheme2();
  const s = useStyles2(getStyles);
  const r = ratio(used, capacity);
  const rq = ratio(requested, capacity);
  return (
    <Tooltip
      content={
        <div>
          <div>Used: {format(used)}</div>
          {requested !== undefined && <div>Requested: {format(requested)}</div>}
          <div>Capacity: {format(capacity)}</div>
        </div>
      }
    >
      <div className={s.usage}>
        {label && <span className={s.usageLabel}>{label}</span>}
        <div className={s.usageTrack}>
          <div
            className={s.usageFill}
            style={{ width: `${Math.min(100, (r ?? 0) * 100)}%`, background: barColor(theme, r) }}
          />
          {rq !== undefined && <div className={s.usageReq} style={{ left: `${Math.min(100, rq * 100)}%` }} />}
        </div>
        <span className={s.usageValue}>
          {format(used)} / {format(capacity)} <span className={s.dim}>({formatPct(r)})</span>
        </span>
      </div>
    </Tooltip>
  );
}

/**
 * Compact usage meter: label and percentage on one line, a thin bar below,
 * optional marker for requests.
 */
export function MiniBar({
  label,
  ratio: r,
  marker,
  title,
}: {
  label: string;
  ratio?: number;
  marker?: number;
  title?: string;
}) {
  const theme = useTheme2();
  const s = useStyles2(getStyles);
  return (
    <div className={s.mini} title={title}>
      <div className={s.miniHead}>
        <span>{label}</span>
        <span>{formatPct(r)}</span>
      </div>
      <div className={s.miniTrack}>
        <div style={{ width: `${Math.min(100, (r ?? 0) * 100)}%`, background: barColor(theme, r) }} />
        {marker !== undefined && <span className={s.miniMarker} style={{ left: `${Math.min(100, marker * 100)}%` }} />}
      </div>
    </div>
  );
}

/** Row of key figures sharing one frame, separated by thin dividers. */
export function StatStrip({ children }: { children: React.ReactNode }) {
  const s = useStyles2(getStyles);
  return <div className={s.strip}>{children}</div>;
}

export function Stat({
  title,
  value,
  total,
  unit,
  sub,
  tone,
  bar,
  marker,
}: {
  title: string;
  value: React.ReactNode;
  /** Shown after the value, smaller: "83 / 85" */
  total?: React.ReactNode;
  unit?: React.ReactNode;
  sub?: React.ReactNode;
  /** Colors the sub line */
  tone?: Health;
  /** Usage ratio drawn as a bar under the value */
  bar?: number;
  /** Second ratio marked on the bar (requests) */
  marker?: number;
}) {
  const s = useStyles2(getStyles);
  const theme = useTheme2();
  return (
    <div className={s.stat}>
      <div className={s.statTitle}>{title}</div>
      <div className={s.statValue}>
        {value}
        {total !== undefined && <span className={s.statTotal}> / {total}</span>}
        {unit && <span className={s.statUnit}>{unit}</span>}
      </div>
      {bar !== undefined && (
        <div className={s.miniTrack}>
          <div style={{ width: `${Math.min(100, bar * 100)}%`, background: barColor(theme, bar) }} />
          {marker !== undefined && (
            <span className={s.miniMarker} style={{ left: `${Math.min(100, marker * 100)}%` }} />
          )}
        </div>
      )}
      {sub && (
        <div
          className={s.statSub}
          style={tone && tone !== 'ok' && tone !== 'unknown' ? { color: healthStyle(theme, tone).text } : undefined}
        >
          {sub}
        </div>
      )}
    </div>
  );
}

/** Heading level of sections: h2 on pages, h3 in the drawer whose title is the h2. */
export const SectionLevel = React.createContext<'h2' | 'h3'>('h2');

export function Section({
  title,
  actions,
  children,
}: {
  title: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const s = useStyles2(getStyles);
  const level = useContext(SectionLevel);
  return (
    <section className={s.section}>
      <div className={s.sectionHeader}>
        {level === 'h2' ? <h2 className={s.sectionTitle}>{title}</h2> : <h3 className={s.sectionTitle}>{title}</h3>}
        {actions}
      </div>
      {children}
    </section>
  );
}

export function KeyValues({ items }: { items: Array<[string, React.ReactNode]> }) {
  const s = useStyles2(getStyles);
  return (
    <dl className={s.kv}>
      {items
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => (
          <React.Fragment key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </React.Fragment>
        ))}
    </dl>
  );
}

export const getStyles = (theme: GrafanaTheme2) => ({
  kind: css({
    fontFamily: theme.typography.fontFamilyMonospace,
    fontSize: 10,
    lineHeight: '16px',
    padding: '0 5px',
    borderRadius: RADIUS,
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    color: theme.colors.text.secondary,
    textTransform: 'uppercase',
    flexShrink: 0,
  }),
  usage: css({
    display: 'grid',
    gridTemplateColumns: 'auto 1fr auto',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  usageLabel: css({ color: theme.colors.text.secondary, minWidth: 52 }),
  usageTrack: css({
    position: 'relative',
    height: 5,
    borderRadius: RADIUS,
    background: barTrack(theme),
    minWidth: 60,
  }),
  usageFill: css({ height: '100%', borderRadius: RADIUS }),
  usageReq: css({
    position: 'absolute',
    top: -4,
    bottom: -4,
    width: 2,
    background: theme.colors.text.primary,
  }),
  usageValue: css({ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }),
  dim: css({ color: theme.colors.text.secondary }),
  mini: css({ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }),
  miniHead: css({
    display: 'flex',
    justifyContent: 'space-between',
    gap: theme.spacing(1),
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
    'span:last-child': { color: theme.colors.text.primary, fontVariantNumeric: 'tabular-nums' },
  }),
  miniTrack: css({
    position: 'relative',
    height: 5,
    borderRadius: RADIUS,
    background: barTrack(theme),
    div: { height: '100%', borderRadius: RADIUS },
  }),
  miniMarker: css({
    position: 'absolute',
    top: -3,
    bottom: -3,
    width: 2,
    background: theme.colors.text.primary,
  }),
  strip: css({
    ...panel(theme),
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
    overflow: 'hidden',
  }),
  stat: css({
    padding: theme.spacing(2, 2.25),
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.75),
    minWidth: 0,
    // Dividers between cells, also when the strip wraps.
    boxShadow: `-1px 0 0 ${theme.colors.border.weak}, 0 -1px 0 ${theme.colors.border.weak}`,
  }),
  statTitle: css({ color: theme.colors.text.secondary }),
  statValue: css({
    fontSize: 26,
    fontWeight: theme.typography.fontWeightMedium,
    lineHeight: 1.15,
    fontVariantNumeric: 'tabular-nums',
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 6,
  }),
  statTotal: css({ fontSize: theme.typography.body.fontSize, color: theme.colors.text.secondary, fontWeight: 400 }),
  statUnit: css({
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
    whiteSpace: 'nowrap',
  }),
  statSub: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
  section: css({
    ...panel(theme),
    padding: theme.spacing(2),
    minWidth: 0,
  }),
  sectionHeader: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing(1),
    marginBottom: theme.spacing(1.5),
    flexWrap: 'wrap',
    minHeight: 32,
  }),
  sectionTitle: css({
    margin: 0,
    fontSize: 15,
    lineHeight: theme.typography.h5.lineHeight,
    letterSpacing: 0,
    fontWeight: theme.typography.fontWeightMedium,
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
  }),
  kv: css({
    display: 'grid',
    gridTemplateColumns: 'max-content 1fr',
    gap: theme.spacing(0.75, 3),
    margin: 0,
    dt: { color: theme.colors.text.secondary },
    dd: { margin: 0, wordBreak: 'break-all' },
  }),
});
