import React, { useEffect, useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { RADIUS } from '../Common/tokens';
import { Alert, Combobox, Input, LinkButton, LoadingPlaceholder, RadioButtonGroup, useStyles2 } from '@grafana/ui';
import { useCluster } from '../../hooks/useCluster';
import { LogLine, PodInfo } from '../../types';
import { exploreUrl } from '../../utils/explore';
import { RANGES, rangeFor } from './Charts';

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
  const [span, setSpan] = useState(RANGES[0].value);
  const debounced = useDebounced(filter, 400);
  const key = `${cluster}|${pod.id}|${container}|${span}|${debounced}`;
  const [result, setResult] = useState<{ key: string; lines?: LogLine[]; error?: string }>();

  useEffect(() => {
    let cancelled = false;
    provider
      .getLogs(pod, container || undefined, cluster, rangeFor(span), debounced)
      .then((lines) => !cancelled && setResult({ key, lines }))
      .catch((e) => !cancelled && setResult({ key, error: e?.message ?? String(e) }));
    return () => {
      cancelled = true;
    };
    // Depend on the request key only: the pod object is rebuilt on every snapshot refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, key]);
  const lines = result?.key === key ? result.lines : undefined;
  const error = result?.key === key ? result.error : undefined;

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
      {error && <Alert title="Failed to load logs">{error}</Alert>}
      {!lines && !error && <LoadingPlaceholder text="Loading logs…" />}
      {lines && lines.length === 0 && <div className={s.empty}>No log lines in this time range.</div>}
      {lines && lines.length > 0 && <LogList lines={lines} />}
    </div>
  );
}

export function LogList({ lines }: { lines: LogLine[] }) {
  const s = useStyles2(getStyles);
  return (
    <div className={s.logs} role="log">
      {lines.map((l, i) => {
        const level = levelOf(l.line);
        return (
          <div key={i} className={cx(s.line, level && s[level])}>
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
  const [lines, setLines] = useState<LogLine[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    provider
      .getEvents(namespace, name, cluster, rangeFor(24 * 3600e3))
      .then((l) => !cancelled && setLines(l))
      .catch((e) => !cancelled && setError(e?.message ?? String(e)));
    return () => {
      cancelled = true;
    };
  }, [provider, namespace, name, cluster]);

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
      {error && <Alert title="Failed to load events">{error}</Alert>}
      {!lines && !error && <LoadingPlaceholder text="Loading events…" />}
      {lines && lines.length === 0 && <div className={s.empty}>No events in the last 24h.</div>}
      {lines && lines.length > 0 && <LogList lines={lines} />}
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
    borderLeft: '3px solid transparent',
    '&:hover': { background: theme.colors.action.hover },
  }),
  error: css({ borderLeftColor: theme.colors.error.main }),
  warn: css({ borderLeftColor: theme.colors.warning.main }),
  debug: css({ color: theme.colors.text.secondary }),
  ts: css({ color: theme.colors.text.secondary, flexShrink: 0 }),
  text: css({ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }),
});
