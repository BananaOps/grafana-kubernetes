import { DEMO_CLUSTERS, demoInstantData } from './demo';
import { buildGitOps, isGitOpsApp, isLocalDestination, shortRevision, shortSource } from './gitops';
import { snapshotQueries } from './queries';
import { buildSnapshot, filterSnapshot } from './snapshot';

const s = (labels: Record<string, string>) => ({ labels, value: 1 });
const argo = (labels: Record<string, string>) =>
  buildGitOps({
    argoApps: [s({ namespace: 'argocd', name: 'web', sync_status: 'Synced', health_status: 'Healthy', ...labels })],
  })[0];
const flux = (labels: Record<string, string>) =>
  buildGitOps({
    fluxObjects: [s({ exported_namespace: 'flux-system', customresource_kind: 'Kustomization', name: 'x', ...labels })],
  })[0];

describe('Argo CD applications', () => {
  it.each([
    [{}, 'ok', 'Healthy'],
    [{ sync_status: 'OutOfSync' }, 'warning', 'Out of sync'],
    [{ sync_status: 'Unknown' }, 'warning', 'Sync unknown'],
    [{ health_status: 'Degraded', sync_status: 'OutOfSync' }, 'critical', 'Degraded'],
    [{ phase: 'Failed', sync_status: 'OutOfSync' }, 'critical', 'Sync failed'],
    // Failed once, synced since.
    [{ phase: 'Failed' }, 'ok', 'Healthy'],
    [{ operation: 'delete' }, 'warning', 'Deleting'],
    [{ health_status: 'Unknown' }, 'unknown', 'Unknown'],
  ])('%j is %s, %s', (labels, health, status) => {
    expect(argo(labels as Record<string, string>)).toMatchObject({ health, status });
  });

  it('reads the namespace of the application when Prometheus renamed it', () => {
    expect(argo({ namespace: 'monitoring', exported_namespace: 'team-a' }).id).toBe('Application/team-a/web');
  });

  it('does not take a missing auto sync label for a disabled one', () => {
    expect(argo({}).autoSync).toBeUndefined();
    expect(argo({ autosync_enabled: 'false' }).autoSync).toBe(false);
  });

  it('tells remote destinations apart', () => {
    expect(isLocalDestination(argo({ dest_server: 'https://kubernetes.default.svc' }))).toBe(true);
    expect(isLocalDestination(argo({ dest_server: 'https://prod.example.com' }))).toBe(false);
  });
});

describe('Flux resources', () => {
  it.each([
    [{ ready: 'True' }, 'ok', 'Ready'],
    [{ ready: 'False' }, 'critical', 'Not ready'],
    [{ ready: 'Unknown' }, 'warning', 'Reconciling'],
    [{ ready: 'True', suspended: 'true' }, 'warning', 'Suspended'],
    [{ ready: 'False', suspended: 'true' }, 'critical', 'Not ready'],
    [{}, 'unknown', 'Unknown'],
  ])('%j is %s, %s', (labels, health, status) => {
    expect(flux(labels as Record<string, string>)).toMatchObject({ health, status });
  });

  it('links the source only when it is not ambiguous', () => {
    const app = s({ exported_namespace: 'a', customresource_kind: 'Kustomization', name: 'app', source_name: 'repo' });
    const source = (ns: string, kind: string) =>
      s({ exported_namespace: ns, customresource_kind: kind, name: 'repo', url: 'https://example.com' });
    const linked = (...sources: Array<ReturnType<typeof s>>) =>
      buildGitOps({ fluxObjects: [app, ...sources] }).find(isGitOpsApp)!.sourceId;
    expect(linked(source('b', 'GitRepository'))).toBe('GitRepository/b/repo');
    expect(linked(source('b', 'GitRepository'), source('a', 'GitRepository'))).toBe('GitRepository/a/repo');
    expect(linked(source('a', 'GitRepository'), source('a', 'OCIRepository'))).toBeUndefined();
  });
});

describe('GitOps in the snapshot', () => {
  it('keeps the worst of duplicate series', () => {
    const labels = { namespace: 'argocd', name: 'web', sync_status: 'Synced' };
    const objects = buildGitOps({
      argoApps: [s({ ...labels, health_status: 'Degraded' }), s({ ...labels, health_status: 'Healthy' })],
    });
    expect(objects.map((o) => o.status)).toEqual(['Degraded']);
  });

  it('filters on the destination and keeps the sources in use', () => {
    const snap = buildSnapshot(demoInstantData(DEMO_CLUSTERS[0]), DEMO_CLUSTERS[0]);
    const shop = filterSnapshot(snap, ['shop']).gitops;
    expect(shop.length).toBeGreaterThan(0);
    expect(shop.every((o) => o.destination?.namespace === 'shop')).toBe(true);
    const release = filterSnapshot(snap, [], 'kube-prometheus-stack').gitops;
    expect(release.map((o) => o.kind).sort()).toEqual(['HelmRelease', 'HelmRepository']);
  });

  it('does not apply the kube-state-metrics matchers', () => {
    const q = snapshotQueries({ clusterLabel: 'cluster', cluster: 'prod', ksmMatchers: 'job="ksm"' });
    expect(q.argoApps).toContain('argocd_app_info{cluster="prod"}');
    expect(q.fluxObjects).not.toContain('job="ksm"');
  });
});

it('shortens revisions and sources', () => {
  const sha = '4f2c9e1b7a4f2c9e1b7a4f2c9e1b7a4f2c9e1b7a';
  expect(shortRevision(`main@sha1:${sha}`)).toBe('main@4f2c9e1');
  expect(shortRevision('65.1.0')).toBe('65.1.0');
  expect(shortRevision()).toBe('–');
  expect(shortSource('https://github.com/acme/shop.git')).toBe('acme/shop');
  expect(shortSource('git@github.com:acme/shop')).toBe('acme/shop');
  expect(shortSource('https://charts.example.com')).toBe('https://charts.example.com');
});
