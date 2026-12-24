import React, { useEffect, useState } from 'react';
import { css, cx } from '@emotion/css';
import { colorManipulator, GrafanaTheme2 } from '@grafana/data';
import { RADIUS } from '../Common/tokens';
import { Alert, Combobox, Input, LinkButton, LoadingPlaceholder, RadioButtonGroup, useStyles2 } from '@grafana/ui';
import { useCluster } from '../../hooks/useCluster';
import { useRefreshable } from '../../hooks/useRefreshable';
import { LogLine, PodInfo } from '../../types';
import { exploreUrl } from '../../utils/explore';
import { RANGES, rangeFor, useSpan } from './Charts';

function levelOf(line: string): 'error' | 'warn' | 'debug' | undefined {
  const l = line.slice(0, 300).toLowerCase();
  if (/\b(level=)?(error|err|fatal|panic|exception)\b/.test(l)) {
    return 'error';
  }
  if (/\b(level=)?(warn|warning)\b/.test(l)) {
    return 'warn';
  }
  if (/\b(level=)?(debug|trace)\b/.test(l)) {
    return 'debug';
  }
  return undefined;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function LogsView({ pod }: { pod: PodInfo }) {
  const s = useStyles2(getStyles);
  const { provider, cluster, settings } = useCluster();
  const [container, setContainer] = useState<string>('');
  const [filter, setFilter] = useState('');
  const [span, setSpan] = useSpan('1h');
  const debounced = useDebounced(filter, 400);
  const key = `${cluster}|${pod.id}|${container}|${span}|${debounced}`;
  const result = useRefreshable(key, () =>
    provider.hasLogs
      ? provider.getLogs(pod, container || undefined, cluster, rangeFor(span), debounced)
      : Promise.resolve([])
  );
  const lines = result?.data;
  const error = result?.error;

  if (!provider.hasLogs) {
    return (
      <Alert severity="info" title="No Loki datasource configured">
        Select a Loki datasource in the app configuration to see pod logs here.
      </Alert>
    );
  }

  const query = provider.logsQuery(pod, container || undefined, cluster, debounced);

  return (
    <div className={s.wrap}>
      <div className={s.bar}>
        {pod.containers.length > 1 && (
          <Combobox
            aria-label="Container"
            width={24}
            value={container}
            options={[
              { value: '', label: 'All containers' },
              ...pod.containers.map((c) => ({ value: c.name, label: c.name })),
            ]}
            onChange={(o) => setContainer(o.value)}
          />
        )}
        <Input
          aria-label="Filter logs"
          placeholder="Filter (regex, case insensitive)"
          value={filter}
          onChange={(e) => setFilter(e.currentTarget.value)}
          width={32}
        />
        <RadioButtonGroup size="sm" value={span} options={RANGES} onChange={setSpan} />
        {settings.lokiUid && !provider.demo && (
          <LinkButton
            size="sm"
            fill="text"
            variant="secondary"
            icon="compass"
            target="_blank"
            href={exploreUrl(settings.lokiUid, [query])}
          >
            Explore
          </LinkButton>
        )}
      </div>
      <code className={s.query}>{query}</code>
      {error && (
        <Alert title={lines ? 'Refresh failed, showing the previous logs' : 'Failed to load logs'}>{error}</Alert>
      )}
      {!lines && !error && <LoadingPlaceholder text="Loading logs…" />}
      {lines && lines.length === 0 && <div className={s.empty}>No log lines in this time range.</div>}
      {lines && lines.length > 0 && <LogList lines={lines} label="Pod logs" />}
    </div>
  );
}

export function LogList({ lines, label }: { lines: LogLine[]; label: string }) {
  const s = useStyles2(getStyles);
  // Stable keys: the browser keeps the reading position when a refresh adds lines on top.
  const seen = new Map<string, number>();
  return (
    // Focusable to scroll with the keyboard. Not announced: a refresh can bring hundreds of lines.
    <div className={s.logs} role="log" aria-live="off" aria-label={label} tabIndex={0}>
      {lines.map((l) => {
        const level = levelOf(l.line);
        const id = `${l.t}|${l.line}`;
        const n = seen.get(id) ?? 0;
        seen.set(id, n + 1);
        return (
          <div key={`${id}|${n}`} className={cx(s.line, level && s[level])}>
            <span className={s.ts}>{new Date(l.t).toLocaleTimeString()}</span>
            <span className={s.text}>{l.line}</span>
          </div>
        );
      })}
    </div>
  );
}

export function EventsView({ namespace, name }: { namespace: string; name: string }) {
  const s = useStyles2(getStyles);
  const { provider, cluster } = useCluster();
  const result = useRefreshable(`${cluster}|${namespace}/${name}`, () =>
    provider.hasEvents ? provider.getEvents(namespace, name, cluster, rangeFor(24 * 3600e3)) : Promise.resolve([])
  );
  const lines = result?.data;
  const error = result?.error;

  if (!provider.hasEvents) {
    return (
      <Alert severity="info" title="Kubernetes events are not configured">
        Ship cluster events to Loki (for example with Grafana Alloy <code>loki.source.kubernetes_events</code>) and set
        the events query in the app configuration.
      </Alert>
    );
  }
  return (
    <div className={s.wrap}>
      {error && (
        <Alert title={lines ? 'Refresh failed, showing the previous events' : 'Failed to load events'}>{error}</Alert>
      )}
      {!lines && !error && <LoadingPlaceholder text="Loading events…" />}
      {lines && lines.length === 0 && <div className={s.empty}>No events in the last 24h.</div>}
      {lines && lines.length > 0 && <LogList lines={lines} label="Kubernetes events" />}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrap: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1) }),
  bar: css({ display: 'flex', alignItems: 'center', gap: theme.spacing(1), flexWrap: 'wrap' }),
  query: css({
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
    wordBreak: 'break-all',
  }),
  empty: css({ color: theme.colors.text.secondary, padding: theme.spacing(2) }),
  logs: css({
    fontFamily: theme.typography.fontFamilyMonospace,
    fontSize: 12,
    maxHeight: '60vh',
    overflow: 'auto',
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: RADIUS,
    background: theme.colors.background.canvas,
  }),
  line: css({
    display: 'flex',
    gap: theme.spacing(1),
    padding: '1px 8px',
    '&:hover': { background: theme.colors.action.hover },
  }),
  error: css({ background: colorManipulator.alpha(theme.colors.error.main, 0.12) }),
  warn: css({ background: colorManipulator.alpha(theme.colors.warning.main, 0.08) }),
  debug: css({ color: theme.colors.text.secondary }),
  ts: css({ color: theme.colors.text.secondary, flexShrink: 0 }),
  text: css({ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }),
});
