import { GitOpsKind, GitOpsObject, Health } from '../types';
import { HEALTH_RANK } from '../utils/colors';
import { InstantResult, InstantSample } from './ds';

/**
 * State of Argo CD applications (argocd_app_info, exported by its application
 * controller) and Flux resources (gotk_resource_info, exported by
 * kube-state-metrics with the custom resource state configuration of Flux).
 */

/** Kinds that deploy something, as opposed to the sources they read from. */
const APP_KINDS: GitOpsKind[] = ['Application', 'Kustomization', 'HelmRelease'];
const SOURCE_KINDS: GitOpsKind[] = ['GitRepository', 'OCIRepository', 'HelmRepository', 'Bucket'];

/** Kinds asked to Prometheus, see queries.ts */
export const FLUX_KINDS = [...APP_KINDS.slice(1), ...SOURCE_KINDS];

const LOCAL_CLUSTER = 'https://kubernetes.default.svc';

export const isGitOpsApp = (o: GitOpsObject) => APP_KINDS.includes(o.kind);

/** Whether an application deploys to the cluster Argo CD runs on. */
export const isLocalDestination = (o: GitOpsObject) => o.destination?.server === LOCAL_CLUSTER;

type Status = { health: Health; status: string };

const ARGO_HEALTH: Record<string, Status> = {
  Healthy: { health: 'ok', status: 'Healthy' },
  Progressing: { health: 'warning', status: 'Progressing' },
  Suspended: { health: 'warning', status: 'Suspended' },
  Missing: { health: 'warning', status: 'Missing' },
  Degraded: { health: 'critical', status: 'Degraded' },
};

/** The most serious fact about an application, worded like Argo CD. */
function argoStatus(l: Record<string, string>): Status {
  const health = ARGO_HEALTH[l.health_status] ?? { health: 'unknown', status: 'Unknown' };
  if (l.operation === 'delete') {
    return { health: 'warning', status: 'Deleting' };
  }
  if (health.health === 'critical') {
    return health;
  }
  // The phase is the one of the last sync: it is history once the application is synced.
  if ((l.phase === 'Failed' || l.phase === 'Error') && l.sync_status !== 'Synced') {
    return { health: 'critical', status: 'Sync failed' };
  }
  if (health.health === 'warning') {
    return health;
  }
  if (l.sync_status === 'OutOfSync') {
    return { health: 'warning', status: 'Out of sync' };
  }
  if (l.sync_status === 'Unknown') {
    return { health: 'warning', status: 'Sync unknown' };
  }
  return health;
}

function fluxStatus(l: Record<string, string>): Status {
  if (l.ready === 'False') {
    return { health: 'critical', status: 'Not ready' };
  }
  if (l.suspended === 'true') {
    return { health: 'warning', status: 'Suspended' };
  }
  if (l.ready === 'True') {
    return { health: 'ok', status: 'Ready' };
  }
  return l.ready === 'Unknown'
    ? { health: 'warning', status: 'Reconciling' }
    : { health: 'unknown', status: 'Unknown' };
}

/** Prometheus renames `namespace` when it is also a label of the scraped target. */
const namespaceOf = (l: Record<string, string>) => l.exported_namespace || l.namespace || '';

function argoApp({ labels: l }: InstantSample): GitOpsObject {
  const namespace = namespaceOf(l);
  return {
    id: `Application/${namespace}/${l.name}`,
    tool: 'argocd',
    kind: 'Application',
    name: l.name,
    namespace,
    ...argoStatus(l),
    sync: l.sync_status || undefined,
    project: l.project || undefined,
    source: l.repo || undefined,
    // Older versions of Argo CD do not have this label: unknown is not "off".
    autoSync: l.autosync_enabled ? l.autosync_enabled === 'true' : undefined,
    destination: { server: l.dest_server || undefined, namespace: l.dest_namespace || undefined },
  };
}

function fluxObject({ labels: l }: InstantSample): GitOpsObject {
  const namespace = namespaceOf(l);
  const kind = l.customresource_kind as GitOpsKind;
  return {
    id: `${kind}/${namespace}/${l.name}`,
    tool: 'flux',
    kind,
    name: l.name,
    namespace,
    ...fluxStatus(l),
    suspended: l.suspended === 'true',
    source: l.url || l.source_name || l.chart_source_name || l.chart_ref_name || undefined,
    chart: l.chart_name || undefined,
    appVersion: l.chart_app_version || undefined,
    revision: l.revision || undefined,
  };
}

/** Flux metrics carry the name of the source only: link it when a single source can match. */
function findSource(app: GitOpsObject, sources: GitOpsObject[]): string | undefined {
  const named = sources.filter((x) => x.name === app.source);
  const near = named.filter((x) => x.namespace === app.namespace);
  const candidates = near.length ? near : named;
  return candidates.length === 1 ? candidates[0].id : undefined;
}

export function buildGitOps(data: InstantResult): GitOpsObject[] {
  const byId = new Map<string, GitOpsObject>();
  const all = [...(data.argoApps ?? []).map(argoApp), ...(data.fluxObjects ?? []).map(fluxObject)];
  for (const o of all) {
    // A status change can leave two series for a few minutes: keep the worst.
    const known = byId.get(o.id);
    if (!known || HEALTH_RANK[o.health] < HEALTH_RANK[known.health]) {
      byId.set(o.id, o);
    }
  }
  const objects = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  const sources = objects.filter((o) => !isGitOpsApp(o));
  return objects.map((o) =>
    o.tool === 'flux' && isGitOpsApp(o) && o.source ? { ...o, sourceId: findSource(o, sources) } : o
  );
}

/** "main@sha1:4f2c9e1b7a…" -> "main@4f2c9e1" */
export function shortRevision(revision?: string): string {
  return revision ? revision.replace(/(?:sha\d+:)?([0-9a-f]{7})[0-9a-f]{33,}/, '$1') : '–';
}

/** "https://github.com/acme/shop.git" -> "acme/shop", other values unchanged */
export function shortSource(source?: string): string {
  return source
    ? source.replace(/^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?(?:github|gitlab)\.com[/:]/, '').replace(/\.git$/, '')
    : '–';
}
