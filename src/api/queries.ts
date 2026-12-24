/**
 * PromQL used to rebuild the cluster state.
 *
 * Every query aggregates with `max by (...)` / `sum by (...)` so that only the
 * labels we use come back: it keeps payloads small and removes target labels
 * (instance, the kube-state-metrics pod's own namespace/pod...) that would
 * otherwise collide with object labels.
 *
 * Required exporters: kube-state-metrics (v2+) and cAdvisor (kubelet).
 */

import { FLUX_KINDS } from './gitops';

export interface QueryScope {
  clusterLabel?: string;
  cluster?: string;
  /** Extra matchers for kube-state-metrics queries, e.g. job="kube-state-metrics" */
  ksmMatchers?: string;
}

export function escapeLabelValue(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function escapeRegex(v: string): string {
  return v.replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&');
}

/** Builds a `{...}` selector with the cluster matcher plus the given matchers. */
export function sel(scope: QueryScope, matchers: string[] = [], ksm = true): string {
  const all: string[] = [];
  if (scope.clusterLabel && scope.cluster) {
    all.push(`${scope.clusterLabel}="${escapeLabelValue(scope.cluster)}"`);
  }
  if (ksm && scope.ksmMatchers?.trim()) {
    all.push(scope.ksmMatchers.trim());
  }
  all.push(...matchers.filter(Boolean));
  return `{${all.join(', ')}}`;
}

const CADVISOR = ['container!=""', 'container!="POD"'];

/** Instant queries composing a ClusterSnapshot. Keys are used as refIds. */
export function snapshotQueries(scope: QueryScope): Record<string, string> {
  const s = (m: string[] = []) => sel(scope, m);
  const c = (m: string[] = []) => sel(scope, [...CADVISOR, ...m], false);

  return {
    // Nodes
    nodeInfo: `max by (node, internal_ip, kubelet_version, os_image, kernel_version, container_runtime_version) (kube_node_info${s()})`,
    nodeLabels: `max by (node, label_topology_kubernetes_io_zone, label_failure_domain_beta_kubernetes_io_zone, label_node_kubernetes_io_instance_type, label_beta_kubernetes_io_instance_type, label_eks_amazonaws_com_nodegroup, label_karpenter_sh_nodepool, label_cloud_google_com_gke_nodepool, label_kubernetes_azure_com_agentpool) (kube_node_labels${s()})`,
    nodeCond: `max by (node, condition) (kube_node_status_condition${s(['status="true"'])}) == 1`,
    nodeUnsched: `max by (node) (kube_node_spec_unschedulable${s()}) == 1`,
    nodeAlloc: `max by (node, resource) (kube_node_status_allocatable${s(['resource=~"cpu|memory|pods"'])})`,

    // Pods & containers
    podInfo: `max by (namespace, pod, node, pod_ip, host_ip, created_by_kind, created_by_name) (kube_pod_info${s()})`,
    podPhase: `max by (namespace, pod, phase) (kube_pod_status_phase${s()}) == 1`,
    podReady: `max by (namespace, pod) (kube_pod_status_ready${s(['condition="true"'])})`,
    ctrInfo: `max by (namespace, pod, container, image) (kube_pod_container_info${s()})`,
    ctrReady: `max by (namespace, pod, container) (kube_pod_container_status_ready${s()})`,
    ctrRestarts: `max by (namespace, pod, container) (kube_pod_container_status_restarts_total${s()})`,
    ctrWaiting: `max by (namespace, pod, container, reason) (kube_pod_container_status_waiting_reason${s()}) == 1`,
    ctrRequests: `max by (namespace, pod, container, resource) (kube_pod_container_resource_requests${s(['resource=~"cpu|memory"'])})`,
    ctrLimits: `max by (namespace, pod, container, resource) (kube_pod_container_resource_limits${s(['resource=~"cpu|memory"'])})`,
    ctrCpu: `sum by (namespace, pod, container) (rate(container_cpu_usage_seconds_total${c()}[5m]))`,
    ctrMem: `sum by (namespace, pod, container) (container_memory_working_set_bytes${c()})`,

    // Ownership
    rsOwner: `max by (namespace, replicaset, owner_kind, owner_name) (kube_replicaset_owner${s()})`,
    jobOwner: `max by (namespace, job_name, owner_kind, owner_name) (kube_job_owner${s()})`,

    // Workload desired / ready replicas
    deploySpec: `max by (namespace, deployment) (kube_deployment_spec_replicas${s()})`,
    deployReady: `max by (namespace, deployment) (kube_deployment_status_replicas_available${s()})`,
    stsSpec: `max by (namespace, statefulset) (kube_statefulset_replicas${s()})`,
    stsReady: `max by (namespace, statefulset) (kube_statefulset_status_replicas_ready${s()})`,
    dsSpec: `max by (namespace, daemonset) (kube_daemonset_status_desired_number_scheduled${s()})`,
    dsReady: `max by (namespace, daemonset) (kube_daemonset_status_number_ready${s()})`,

    // Networking
    svcInfo: `max by (namespace, service, cluster_ip) (kube_service_info${s()})`,
    svcType: `max by (namespace, service, type) (kube_service_spec_type${s()})`,
    endpoints: `max by (namespace, endpoint, ip) (kube_endpoint_address${s()})`,
    ingress: `max by (namespace, ingress, host, path, service_name, service_port) (kube_ingress_path${s()})`,

    // GitOps, optional. Not limited by the kube-state-metrics matchers: Argo CD exports its own
    // metrics, and Flux resources often come from a second kube-state-metrics.
    argoApps: `max by (namespace, exported_namespace, name, project, repo, dest_server, dest_namespace, sync_status, health_status, operation, phase, autosync_enabled) (argocd_app_info${sel(scope, [], false)})`,
    fluxObjects: `max by (namespace, exported_namespace, customresource_kind, name, ready, suspended, revision, url, source_name, chart_name, chart_app_version, chart_source_name, chart_ref_name) (gotk_resource_info${sel(scope, [`customresource_kind=~"${FLUX_KINDS.join('|')}"`], false)})`,
  };
}

/** Lists the clusters visible in the datasource. */
export function clusterListQuery(clusterLabel: string, ksmMatchers?: string): string {
  const m = ksmMatchers?.trim() ? `{${ksmMatchers.trim()}}` : '';
  return `count by (${clusterLabel}) (kube_node_info${m})`;
}

export interface SeriesQuery {
  expr: string;
  legend?: string;
}

export function podSeriesQueries(scope: QueryScope, namespace: string, pod: string) {
  const ns = `namespace="${escapeLabelValue(namespace)}"`;
  const p = `pod="${escapeLabelValue(pod)}"`;
  const c = sel(scope, [...CADVISOR, ns, p], false);
  const k = (res: string) => sel(scope, [ns, p, `resource="${res}"`]);
  const net = sel(scope, [ns, p], false);
  return {
    cpu: {
      cpu: { expr: `sum by (container) (rate(container_cpu_usage_seconds_total${c}[5m]))`, legend: '{{container}}' },
      cpuReq: { expr: `sum(kube_pod_container_resource_requests${k('cpu')})`, legend: 'request' },
      cpuLim: { expr: `sum(kube_pod_container_resource_limits${k('cpu')})`, legend: 'limit' },
    },
    memory: {
      mem: { expr: `sum by (container) (container_memory_working_set_bytes${c})`, legend: '{{container}}' },
      memReq: { expr: `sum(kube_pod_container_resource_requests${k('memory')})`, legend: 'request' },
      memLim: { expr: `sum(kube_pod_container_resource_limits${k('memory')})`, legend: 'limit' },
    },
    network: {
      rx: { expr: `sum(rate(container_network_receive_bytes_total${net}[5m]))`, legend: 'receive' },
      tx: { expr: `-sum(rate(container_network_transmit_bytes_total${net}[5m]))`, legend: 'transmit' },
    },
  };
}

export function nodeSeriesQueries(scope: QueryScope, node: string) {
  const n = `node="${escapeLabelValue(node)}"`;
  // cAdvisor series do not always carry a `node` label: join through kube_pod_info.
  const join = (metric: string) =>
    `sum(${metric} * on (namespace, pod) group_left () max by (namespace, pod) (kube_pod_info${sel(scope, [n])}))`;
  const alloc = (res: string) => `max(kube_node_status_allocatable${sel(scope, [n, `resource="${res}"`])})`;
  const req = (res: string) => `sum(kube_pod_container_resource_requests${sel(scope, [n, `resource="${res}"`])})`;
  const c = sel(scope, CADVISOR, false);
  return {
    cpu: {
      used: { expr: join(`sum by (namespace, pod) (rate(container_cpu_usage_seconds_total${c}[5m]))`), legend: 'used' },
      requested: { expr: req('cpu'), legend: 'requested' },
      allocatable: { expr: alloc('cpu'), legend: 'allocatable' },
    },
    memory: {
      used: { expr: join(`sum by (namespace, pod) (container_memory_working_set_bytes${c})`), legend: 'used' },
      requested: { expr: req('memory'), legend: 'requested' },
      allocatable: { expr: alloc('memory'), legend: 'allocatable' },
    },
  };
}

export function workloadSeriesQueries(scope: QueryScope, namespace: string, pods: string[]) {
  const ns = `namespace="${escapeLabelValue(namespace)}"`;
  const p = `pod=~"${pods.map(escapeRegex).join('|') || '__none__'}"`;
  const c = sel(scope, [...CADVISOR, ns, p], false);
  return {
    cpu: { cpu: { expr: `sum by (pod) (rate(container_cpu_usage_seconds_total${c}[5m]))`, legend: '{{pod}}' } },
    memory: { mem: { expr: `sum by (pod) (container_memory_working_set_bytes${c})`, legend: '{{pod}}' } },
  };
}

export interface TimelineTarget {
  kind: string;
  namespace: string;
  name: string;
  pods: string[];
}

const KSM_WORKLOAD: Record<string, { label: string; ready: string; desired: string }> = {
  Deployment: {
    label: 'deployment',
    ready: 'kube_deployment_status_replicas_available',
    desired: 'kube_deployment_spec_replicas',
  },
  StatefulSet: {
    label: 'statefulset',
    ready: 'kube_statefulset_status_replicas_ready',
    desired: 'kube_statefulset_replicas',
  },
  DaemonSet: {
    label: 'daemonset',
    ready: 'kube_daemonset_status_number_ready',
    desired: 'kube_daemonset_status_desired_number_scheduled',
  },
};

/** Queries behind the timeline of a workload or a pod (see api/timeline.ts). */
export function timelineQueries(scope: QueryScope, t: TimelineTarget) {
  const s = (m: string[] = []) => sel(scope, m);
  const ns = `namespace="${escapeLabelValue(t.namespace)}"`;
  const pods = `pod=~"${t.pods.map(escapeRegex).join('|') || '__none__'}"`;
  const instant: Record<string, string> = {
    podCreated: `max by (pod) (kube_pod_created${s([ns, pods])})`,
    lastTerminated: `max by (pod, container, reason) (kube_pod_container_status_last_terminated_reason${s([ns, pods])}) == 1`,
  };
  const range: Record<string, { expr: string }> = {
    restarts: { expr: `max by (pod, container) (kube_pod_container_status_restarts_total${s([ns, pods])})` },
    waiting: {
      expr: `max by (pod, container, reason) (kube_pod_container_status_waiting_reason${s([ns, pods])}) == 1`,
    },
  };
  if (t.kind === 'Deployment') {
    const name = escapeLabelValue(t.name);
    instant.replicaSets = `max by (replicaset) (max by (namespace, replicaset) (kube_replicaset_created${s([ns])}) * on (namespace, replicaset) group_left () max by (namespace, replicaset) (kube_replicaset_owner${s([ns, 'owner_kind="Deployment"', `owner_name="${name}"`])}))`;
    instant.images = `max by (owner_name, container, image) (max by (namespace, pod, container, image) (kube_pod_container_info${s([ns])}) * on (namespace, pod) group_left (owner_name) max by (namespace, pod, owner_name) (kube_pod_owner${s([ns, 'owner_kind="ReplicaSet"', `owner_name=~"${escapeRegex(t.name)}-[a-z0-9]+"`])}))`;
  }
  const w = KSM_WORKLOAD[t.kind];
  if (w) {
    const m = s([ns, `${w.label}="${escapeLabelValue(t.name)}"`]);
    range.generation = { expr: `max (kube_${w.label}_metadata_generation${m})` };
    range.ready = { expr: `max (${w.ready}${m})` };
    range.desired = { expr: `max (${w.desired}${m})` };
  } else if (t.kind === 'Pod') {
    range.ready = { expr: `max (kube_pod_status_ready${s([ns, pods, 'condition="true"'])})` };
  }
  return { instant, range };
}

/** Fills $placeholders in a LogQL template. */
export function fillTemplate(template: string, vars: Record<string, string | undefined>): string {
  return template.replace(/\$(\w+)/g, (match, name: string) => {
    const v = vars[name];
    return v === undefined ? match : escapeLabelValue(v);
  });
}
