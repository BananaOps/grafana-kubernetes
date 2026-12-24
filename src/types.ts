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

/** Hourly price of one core and of one GiB of memory */
export interface Price {
  cpu: number;
  memory: number;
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
  /** From OpenCost, when it is installed */
  price?: Price;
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
  /** Pods running the latest version (Deployment, StatefulSet, DaemonSet) */
  updated?: number;
  /** Pods on nodes where the DaemonSet should not run */
  misscheduled?: number;
  autoscaling?: { min?: number; max?: number };
  cron?: CronInfo;
  job?: { start?: number; end?: number; failed: boolean };
}

/** Times in milliseconds */
export interface CronInfo {
  schedule?: string;
  suspended: boolean;
  active: number;
  lastRun?: number;
  lastSuccess?: number;
  /** The last run ended without success */
  lastFailed: boolean;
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

export type GitOpsKind =
  'Application' | 'Kustomization' | 'HelmRelease' | 'GitRepository' | 'OCIRepository' | 'HelmRepository' | 'Bucket';

/** Argo CD application, or Flux resource (applier or source). */
export interface GitOpsObject {
  /** kind/namespace/name */
  id: string;
  tool: 'argocd' | 'flux';
  kind: GitOpsKind;
  name: string;
  namespace: string;
  health: Health;
  /** Reason of the health, in the words of the tool */
  status: string;
  /** Repository URL, or name of the Flux source */
  source?: string;
  /** Id of the Flux source, when it is known for sure */
  sourceId?: string;
  /** Argo CD only */
  sync?: string;
  project?: string;
  autoSync?: boolean;
  destination?: { server?: string; namespace?: string };
  /** Flux only: Argo CD does not export revisions */
  revision?: string;
  suspended?: boolean;
  chart?: string;
  appVersion?: string;
}

export interface ClusterSnapshot {
  cluster?: string;
  fetchedAt: number;
  nodes: NodeInfo[];
  pods: PodInfo[];
  workloads: WorkloadInfo[];
  services: ServiceInfo[];
  ingresses: IngressInfo[];
  gitops: GitOpsObject[];
  namespaces: string[];
  /** Non-fatal problems while loading (missing metric, failing query...) */
  warnings: string[];
}

export interface Selection {
  type: 'pod' | 'node' | 'workload' | 'service' | 'ingress' | 'gitops';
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
