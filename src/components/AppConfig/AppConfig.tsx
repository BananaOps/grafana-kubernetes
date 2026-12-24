import React, { useState } from 'react';
import { lastValueFrom } from 'rxjs';
import { css } from '@emotion/css';
import { AppPluginMeta, GrafanaTheme2, PluginConfigPageProps, PluginMeta } from '@grafana/data';
import { DataSourcePicker, getBackendSrv } from '@grafana/runtime';
import { Alert, Button, Field, FieldSet, Input, Stack, Switch, useStyles2 } from '@grafana/ui';
import { promInstant } from '../../api/ds';
import { AppSettings, DEFAULT_SETTINGS } from '../../settings';
import { testIds } from '../testIds';

export interface AppConfigProps extends PluginConfigPageProps<AppPluginMeta<AppSettings>> {}

interface Check {
  label: string;
  expr: string;
  required: boolean;
}

/** Metrics the app relies on, checked by "Test". */
const CHECKS: Check[] = [
  { label: 'kube-state-metrics: pods', expr: 'count(kube_pod_info)', required: true },
  { label: 'kube-state-metrics: nodes', expr: 'count(kube_node_info)', required: true },
  { label: 'cAdvisor: container CPU', expr: 'count(container_cpu_usage_seconds_total)', required: false },
  { label: 'cAdvisor: container memory', expr: 'count(container_memory_working_set_bytes)', required: false },
  { label: 'kube-state-metrics: endpoints (service links)', expr: 'count(kube_endpoint_address)', required: false },
  { label: 'kube-state-metrics: ingresses', expr: 'count(kube_ingress_path)', required: false },
  { label: 'kube-state-metrics: node labels (zone, pool)', expr: 'count(kube_node_labels)', required: false },
  { label: 'Argo CD: applications', expr: 'count(argocd_app_info)', required: false },
  { label: 'kube-state-metrics: Flux resources', expr: 'count(gotk_resource_info)', required: false },
  {
    label: 'cAdvisor: CPU throttling (optimization)',
    expr: 'count(container_cpu_cfs_periods_total)',
    required: false,
  },
  { label: 'OpenCost: node prices (costs)', expr: 'count(node_cpu_hourly_cost)', required: false },
];

const AppConfig = ({ plugin }: AppConfigProps) => {
  const s = useStyles2(getStyles);
  const { enabled, pinned, jsonData } = plugin.meta;
  const [state, setState] = useState<AppSettings>({ ...DEFAULT_SETTINGS, ...(jsonData ?? {}) });
  const [checks, setChecks] = useState<Array<{ label: string; count?: number; error?: string; required: boolean }>>();
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) =>
    setState((prev) => ({ ...prev, [key]: value }));

  const onTest = async () => {
    if (!state.prometheusUid) {
      return;
    }
    setTesting(true);
    try {
      const { data, errors } = await promInstant(
        state.prometheusUid,
        Object.fromEntries(CHECKS.map((c, i) => [`c${i}`, c.expr]))
      );
      setChecks(
        CHECKS.map((c, i) => ({
          label: c.label,
          required: c.required,
          count: data[`c${i}`]?.[0]?.value,
          error: errors[`c${i}`],
        }))
      );
    } catch (e: any) {
      setChecks([{ label: 'Datasource', required: true, error: e?.message ?? String(e) }]);
    } finally {
      setTesting(false);
    }
  };

  const onSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updatePlugin(plugin.meta.id, { enabled, pinned, jsonData: state });
      // Plugin settings are read at boot time: reload so that the app picks them up.
      window.location.reload();
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={onSubmit} data-testid={testIds.appConfig.container} className={s.form}>
      <FieldSet label="Data sources">
        <Field
          label="Demo mode"
          description="Show a generated cluster instead of querying datasources. Useful to try the app or for development."
        >
          <Switch
            id="config-demo-mode"
            data-testid={testIds.appConfig.demoMode}
            value={Boolean(state.demoMode)}
            onChange={(e) => set('demoMode', e.currentTarget.checked)}
          />
        </Field>
        <Field
          label="Metrics datasource"
          description="Prometheus-compatible datasource (Prometheus, Mimir, VictoriaMetrics, Thanos) scraping kube-state-metrics and cAdvisor."
          required={!state.demoMode}
        >
          <Stack direction="row" gap={1}>
            <DataSourcePicker
              inputId="config-prometheus"
              type="prometheus"
              noDefault
              current={state.prometheusUid ?? null}
              onChange={(ds) => set('prometheusUid', ds.uid)}
              width={40}
            />
            <Button
              type="button"
              variant="secondary"
              icon="heart-rate"
              onClick={onTest}
              disabled={!state.prometheusUid || testing}
            >
              {testing ? 'Testing…' : 'Test metrics'}
            </Button>
          </Stack>
        </Field>
        {checks && (
          <Alert
            severity={
              checks.some((c) => c.required && !c.count)
                ? 'error'
                : checks.some((c) => !c.count)
                  ? 'warning'
                  : 'success'
            }
            title="Metrics check"
          >
            <ul className={s.checks}>
              {checks.map((c) => (
                <li key={c.label}>
                  {c.count ? '✔' : c.required ? '✘' : '–'} {c.label}:{' '}
                  {c.error ?? (c.count ? `${c.count} series` : 'not found')}
                </li>
              ))}
            </ul>
          </Alert>
        )}
        <Field label="Logs datasource" description="Optional Loki datasource used for pod logs and Kubernetes events.">
          <DataSourcePicker
            inputId="config-loki"
            type="loki"
            noDefault
            current={state.lokiUid ?? null}
            onChange={(ds) => set('lokiUid', ds.uid)}
            onClear={() => set('lokiUid', undefined)}
            width={40}
          />
        </Field>
      </FieldSet>

      <FieldSet label="Labels and queries">
        <Field
          label="Cluster label"
          description="Label identifying the cluster on every series, used for the cluster selector. Leave empty for a single cluster."
        >
          <Input
            id="config-cluster-label"
            width={40}
            value={state.clusterLabel ?? ''}
            onChange={(e) => set('clusterLabel', e.currentTarget.value.trim())}
            placeholder="cluster"
          />
        </Field>
        <Field
          label="Extra kube-state-metrics matchers"
          description='Added to every kube-state-metrics query, e.g. job="kube-state-metrics" when several exporters expose the same metrics.'
        >
          <Input
            id="config-extra-matchers"
            width={60}
            value={state.extraMatchers ?? ''}
            onChange={(e) => set('extraMatchers', e.currentTarget.value)}
            placeholder='job="kube-state-metrics"'
          />
        </Field>
        <Field
          label="Pod log selector"
          description="LogQL stream selector for a pod. Placeholders: $namespace, $pod, $container, $cluster."
        >
          <Input
            id="config-loki-selector"
            width={60}
            value={state.lokiPodSelector ?? ''}
            onChange={(e) => set('lokiPodSelector', e.currentTarget.value)}
          />
        </Field>
        <Field
          label="Kubernetes events query"
          description='Optional LogQL query returning events of an object. Placeholders: $namespace, $name, $cluster. Example for Alloy: {job="integrations/kubernetes/eventhandler", namespace="$namespace"} |= "$name"'
        >
          <Input
            id="config-events"
            width={80}
            value={state.lokiEventsQuery ?? ''}
            onChange={(e) => set('lokiEventsQuery', e.currentTarget.value)}
          />
        </Field>
      </FieldSet>

      <FieldSet label="Costs">
        <p className={s.hint}>
          Cluster metrics do not contain prices. These are used for the nodes that OpenCost does not cover; leave them
          empty to hide costs.
        </p>
        <Field label="CPU price" description="Price of one core for one hour.">
          <PriceInput id="config-cpu-price" value={state.cpuHourPrice} onChange={(v) => set('cpuHourPrice', v)} />
        </Field>
        <Field label="Memory price" description="Price of one GiB for one hour.">
          <PriceInput
            id="config-memory-price"
            value={state.memoryHourPrice}
            onChange={(v) => set('memoryHourPrice', v)}
          />
        </Field>
        <Field
          label="Currency"
          description="Code of the currency, such as USD or EUR. OpenCost prices are not converted."
        >
          <Input
            id="config-currency"
            width={12}
            maxLength={3}
            value={state.currency ?? ''}
            onChange={(e) => set('currency', e.currentTarget.value.trim().toUpperCase())}
            placeholder="USD"
          />
        </Field>
      </FieldSet>

      <Button
        type="submit"
        data-testid={testIds.appConfig.submit}
        disabled={saving || (!state.demoMode && !state.prometheusUid)}
      >
        Save settings
      </Button>
    </form>
  );
};

function PriceInput({ id, value, onChange }: { id: string; value?: number; onChange: (v?: number) => void }) {
  return (
    <Input
      id={id}
      type="number"
      min={0}
      step="any"
      width={20}
      value={value ?? ''}
      onChange={(e) => {
        const v = e.currentTarget.valueAsNumber;
        onChange(Number.isFinite(v) && v >= 0 ? v : undefined);
      }}
    />
  );
}

export default AppConfig;

const getStyles = (theme: GrafanaTheme2) => ({
  form: css({ maxWidth: 900 }),
  hint: css({ color: theme.colors.text.secondary }),
  checks: css({ margin: 0, paddingLeft: theme.spacing(1), listStyle: 'none' }),
});

const updatePlugin = async (pluginId: string, data: Partial<PluginMeta>) => {
  const response = getBackendSrv().fetch({
    url: `/api/plugins/${pluginId}/settings`,
    method: 'POST',
    data,
  });
  return lastValueFrom(response);
};
