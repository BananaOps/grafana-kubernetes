import React from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Tooltip, useStyles2, useTheme2 } from '@grafana/ui';
import { Health, WorkloadKind } from '../../types';
import { HEALTH_LABEL, healthColor, heatColor } from '../../utils/colors';
import { formatPct } from '../../utils/format';

export function HealthDot({ health, size = 10, title }: { health: Health; size?: number; title?: string }) {
  const theme = useTheme2();
  return (
    <span
      title={title ?? HEALTH_LABEL[health]}
      aria-label={HEALTH_LABEL[health]}
      className={css({
        display: 'inline-block',
        flexShrink: 0,
        width: size,
        height: size,
        borderRadius: '50%',
        background: healthColor(theme, health),
        boxShadow: health === 'critical' ? `0 0 0 3px ${theme.colors.error.transparent}` : undefined,
      })}
    />
  );
}

export function HealthPill({ health, text }: { health: Health; text?: string }) {
  const theme = useTheme2();
  const color = healthColor(theme, health);
  return (
    <span
      className={css({
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '1px 8px',
        borderRadius: 10,
        fontSize: theme.typography.bodySmall.fontSize,
        border: `1px solid ${color}`,
        color: theme.colors.text.primary,
        whiteSpace: 'nowrap',
      })}
    >
      <HealthDot health={health} size={8} />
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
};

export function KindTag({ kind }: { kind: WorkloadKind | 'Service' | 'Ingress' | 'Node' }) {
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
  const r = capacity ? (used ?? 0) / capacity : undefined;
  const rq = capacity && requested !== undefined ? requested / capacity : undefined;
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
            style={{ width: `${Math.min(100, (r ?? 0) * 100)}%`, background: heatColor(theme, r) }}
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

export function Stat({
  title,
  value,
  sub,
  health,
  onClick,
}: {
  title: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  health?: Health;
  onClick?: () => void;
}) {
  const s = useStyles2(getStyles);
  const theme = useTheme2();
  return (
    <div
      className={cx(s.stat, onClick && s.clickable)}
      style={health ? { borderTop: `3px solid ${healthColor(theme, health)}` } : undefined}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
    >
      <div className={s.statTitle}>{title}</div>
      <div className={s.statValue}>{value}</div>
      {sub && <div className={s.statSub}>{sub}</div>}
    </div>
  );
}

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
  return (
    <section className={s.section}>
      <div className={s.sectionHeader}>
        <h4 className={s.sectionTitle}>{title}</h4>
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
    borderRadius: theme.shape.radius.default,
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
    gap: theme.spacing(1),
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  usageLabel: css({ color: theme.colors.text.secondary, minWidth: 52 }),
  usageTrack: css({
    position: 'relative',
    height: 8,
    borderRadius: 4,
    background: theme.colors.background.canvas,
    border: `1px solid ${theme.colors.border.weak}`,
    overflow: 'visible',
    minWidth: 60,
  }),
  usageFill: css({ height: '100%', borderRadius: 4 }),
  usageReq: css({
    position: 'absolute',
    top: -3,
    bottom: -3,
    width: 2,
    background: theme.colors.text.primary,
    opacity: 0.7,
  }),
  usageValue: css({ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }),
  dim: css({ color: theme.colors.text.secondary }),
  stat: css({
    background: theme.colors.background.primary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    padding: theme.spacing(1.5, 2),
    minWidth: 150,
    flex: '1 1 150px',
  }),
  clickable: css({
    cursor: 'pointer',
    '&:hover': { background: theme.colors.action.hover },
  }),
  statTitle: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
  statValue: css({
    fontSize: theme.typography.h2.fontSize,
    fontWeight: theme.typography.fontWeightMedium,
    lineHeight: 1.3,
  }),
  statSub: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
  section: css({
    background: theme.colors.background.primary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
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
  }),
  sectionTitle: css({ margin: 0, fontSize: theme.typography.h5.fontSize }),
  kv: css({
    display: 'grid',
    gridTemplateColumns: 'max-content 1fr',
    gap: theme.spacing(0.5, 2),
    margin: 0,
    fontSize: theme.typography.bodySmall.fontSize,
    dt: { color: theme.colors.text.secondary },
    dd: { margin: 0, wordBreak: 'break-all' },
  }),
});
