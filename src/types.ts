/**
 * Domain model of a Kubernetes cluster as reconstructed from metrics
 * (kube-state-metrics + cAdvisor). Everything the UI renders comes from a
 * ClusterSnapshot.
 */

export type Health = 'ok' | 'warning' | 'critical' | 'unknown';

export type PodPhase = 'Running' | 'Pending' | 'Succeeded' | 'Failed' | 'Unknown';

export type WorkloadKind = 'Deployment' | 'StatefulSet' | 'DaemonSet' | 'Job' | 'CronJob' | 'ReplicaSet' | 'Pod';

export interface ResourceUsage {
  /** CPU in cores */
  cpu?: number;
  /** Memory in bytes */
  memory?: number;
}

export interface ContainerInfo {
  name: string;
  image?: string;
  restarts: number;
  waitingReason?: string;
  ready?: boolean;
  requests: ResourceUsage;
  limits: ResourceUsage;
  usage: ResourceUsage;
}

export interface PodInfo {
  /** namespace/name */
  id: string;
  name: string;
  namespace: string;
  node?: string;
  podIp?: string;
  hostIp?: string;
  phase: PodPhase;
  ready: boolean;
  /** Top level owner (Deployment rather than ReplicaSet) */
  ownerKind?: WorkloadKind;
  ownerName?: string;
  containers: ContainerInfo[];
  restarts: number;
  /** First container waiting reason (CrashLoopBackOff, ImagePullBackOff...) */
  waitingReason?: string;
  requests: ResourceUsage;
  limits: ResourceUsage;
  usage: ResourceUsage;
  health: Health;
}

export interface NodeInfo {
  name: string;
  internalIp?: string;
  kubeletVersion?: string;
  osImage?: string;
  kernelVersion?: string;
  containerRuntime?: string;
  instanceType?: string;
  zone?: string;
  /** Node group / pool, when exposed through labels */
  pool?: string;
  ready: boolean;
  unschedulable: boolean;
  /** Conditions other than Ready that are true (MemoryPressure, DiskPressure...) */
  pressures: string[];
  allocatable: ResourceUsage & { pods?: number };
  requests: ResourceUsage;
  usage: ResourceUsage;
  podCount: number;
  health: Health;
}

export interface WorkloadInfo {
  /** kind/namespace/name */
  id: string;
  kind: WorkloadKind;
  name: string;
  namespace: string;
  desired: number;
  ready: number;
  pods: string[];
  usage: ResourceUsage;
  requests: ResourceUsage;
  restarts: number;
  health: Health;
}

export interface ServiceInfo {
  /** namespace/name */
  id: string;
  name: string;
  namespace: string;
  type?: string;
  clusterIp?: string;
  /** Workload ids this service routes to */
  targets: string[];
  /** true when targets were guessed from naming conventions instead of endpoints */
  inferred: boolean;
}

export interface IngressInfo {
  /** namespace/name */
  id: string;
  name: string;
  namespace: string;
  rules: Array<{ host?: string; path?: string; service?: string; port?: string }>;
}

export interface ClusterSnapshot {
  cluster?: string;
  fetchedAt: number;
  nodes: NodeInfo[];
  pods: PodInfo[];
  workloads: WorkloadInfo[];
  services: ServiceInfo[];
  ingresses: IngressInfo[];
  namespaces: string[];
  /** Non-fatal problems while loading (missing metric, failing query...) */
  warnings: string[];
}

export interface Selection {
  type: 'pod' | 'node' | 'workload' | 'service' | 'ingress';
  id: string;
}

export interface TimeSeriesPoint {
  t: number;
  v: number;
}

export interface NamedSeries {
  name: string;
  points: TimeSeriesPoint[];
}

export interface LogLine {
  t: number;
  line: string;
  labels?: Record<string, string>;
}
