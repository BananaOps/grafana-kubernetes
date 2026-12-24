import React, { useEffect, useId, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { PluginPage } from '@grafana/runtime';
import {
  Alert,
  Combobox,
  EmptyState,
  Icon,
  Input,
  LinkButton,
  LoadingPlaceholder,
  MultiCombobox,
  RefreshPicker,
  Tooltip,
  useStyles2,
} from '@grafana/ui';
import { PLUGIN_ID } from '../../constants';
import { REFRESH_INTERVALS, useCluster } from '../../hooks/useCluster';
import { ClusterSnapshot } from '../../types';
import { formatAgo, plural } from '../../utils/format';
import { DetailDrawer } from '../Detail/DetailDrawer';
import { RADIUS } from './tokens';

/**
 * Common frame of every page: filter toolbar, loading / error / empty states
 * and the detail drawer.
 */
export function ClusterPage({
  children,
  testId,
}: {
  children: (snapshot: ClusterSnapshot) => React.ReactNode;
  testId?: string;
}) {
  const s = useStyles2(getStyles);
  const st = useCluster();
  const { snapshot, filtered, loading, error, settings } = st;

  const notConfigured = !settings.demoMode && !settings.prometheusUid;

  return (
    <PluginPage>
      <div className={s.page} data-testid={testId}>
        {!notConfigured && <Toolbar />}
        {notConfigured ? (
          <EmptyState
            variant="call-to-action"
            message="Connect a Prometheus datasource"
            button={
              <LinkButton icon="cog" href={`/plugins/${PLUGIN_ID}`}>
                Open configuration
              </LinkButton>
            }
          >
            Select the Prometheus (or Mimir / VictoriaMetrics) datasource that scrapes kube-state-metrics and cAdvisor,
            and optionally a Loki datasource for logs. You can also enable demo mode to explore the app.
          </EmptyState>
        ) : error && !snapshot ? (
          <Alert severity="error" title="Unable to load the cluster state">
            {error}
          </Alert>
        ) : !filtered ? (
          <LoadingPlaceholder text="Loading cluster state…" />
        ) : (
          <>
            {error && (
              <Alert severity="warning" title="Last refresh failed">
                {error}
              </Alert>
            )}
            {snapshot && snapshot.warnings.length > 0 && (
              <Alert severity="warning" title={plural(snapshot.warnings.length, 'data warning')} className={s.alert}>
                <ul className={s.warnings}>
                  {snapshot.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </Alert>
            )}
            {loading && !snapshot ? <LoadingPlaceholder text="Loading…" /> : children(filtered)}
          </>
        )}
      </div>
      <DetailDrawer />
    </PluginPage>
  );
}

function Toolbar() {
  const s = useStyles2(getStyles);
  const st = useCluster();
  const nsLabel = useId();
  const nsOptions = (st.snapshot?.namespaces ?? []).map((n) => ({ value: n, label: n }));

  return (
    <div className={s.toolbar}>
      {st.clusters.length > 0 && (
        <div className={s.field}>
          <Icon name="cube" />
          <Combobox
            aria-label="Cluster"
            width={28}
            value={st.cluster ?? null}
            options={st.clusters.map((c) => ({ value: c, label: c }))}
            onChange={(o) => st.setCluster(o.value)}
          />
        </div>
      )}
      <div className={s.field}>
        {/* MultiCombobox ignores aria-label. */}
        <span id={nsLabel} className="sr-only">
          Namespaces
        </span>
        <MultiCombobox
          aria-labelledby={nsLabel}
          placeholder="All namespaces"
          width="auto"
          minWidth={22}
          maxWidth={60}
          value={st.namespaces}
          options={nsOptions}
          isClearable
          onChange={(opts) => st.setNamespaces(opts.map((o) => o.value))}
        />
      </div>
      <div className={s.search}>
        <SearchInput value={st.search} onCommit={st.setSearch} />
      </div>
      <div className={s.spacer} />
      {st.provider.demo && (
        <Tooltip content="The data shown is generated. Disable demo mode and select your datasources in the app configuration.">
          <a className={s.demo} href={`/plugins/${PLUGIN_ID}`}>
            Demo data
          </a>
        </Tooltip>
      )}
      {st.snapshot && (
        <Tooltip content={new Date(st.snapshot.fetchedAt).toLocaleString()}>
          <span className={s.updated}>Updated {formatAgo(st.snapshot.fetchedAt)}</span>
        </Tooltip>
      )}
      <RefreshPicker
        value={st.refreshInterval}
        intervals={REFRESH_INTERVALS}
        onIntervalChanged={st.setRefreshInterval}
        onRefresh={st.refresh}
        tooltip="Refresh"
        isLoading={st.loading}
      />
    </div>
  );
}

/** Filters once typing pauses: redrawing thousands of pods on each letter would block the input. */
function SearchInput({ value, onCommit }: { value: string; onCommit: (q: string) => void }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  const [sent, setSent] = useState<string>();
  if (value !== seen) {
    setSeen(value);
    // Changed from elsewhere (Back, a link) rather than by this input.
    if (value !== sent) {
      setSent(undefined);
      setText(value);
    }
  }
  useEffect(() => {
    if (text === value) {
      return;
    }
    const t = setTimeout(() => {
      setSent(text);
      onCommit(text);
    }, 200);
    return () => clearTimeout(t);
    // Only typing starts the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  return (
    <Input
      aria-label="Search"
      prefix={<Icon name="search" />}
      placeholder="Filter by name, workload or node"
      value={text}
      onChange={(e) => setText(e.currentTarget.value)}
      width={36}
    />
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  page: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(2) }),
  toolbar: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    flexWrap: 'wrap',
  }),
  field: css({ display: 'flex', alignItems: 'center', gap: theme.spacing(1) }),
  search: css({ minWidth: 200 }),
  spacer: css({ flex: 1 }),
  updated: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
  alert: css({ marginBottom: 0 }),
  demo: css({
    padding: '2px 8px',
    border: `1px dashed ${theme.colors.border.strong}`,
    borderRadius: RADIUS,
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    '&:hover': { color: theme.colors.text.primary },
  }),
  warnings: css({ margin: 0, paddingLeft: theme.spacing(2) }),
});
