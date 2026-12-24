# Kubernetes Explorer for Grafana

A Grafana app plugin that shows **what is running on a Kubernetes cluster and how it is built**, visually, from the
metrics and logs you already collect — in the spirit of the Kubernetes views of Datadog, New Relic or Grafana Cloud.

No agent and no Kubernetes API access: everything is rebuilt from **kube-state-metrics**, **cAdvisor** and, optionally,
**Loki**, through Grafana's own datasources (auth and permissions included).

| Overview                                                     | Cluster map                                                       |
| ------------------------------------------------------------ | ----------------------------------------------------------------- |
| ![Overview](docs/screenshots/overview.png)                   | ![Cluster map](docs/screenshots/cluster-map.png)                  |
| **Topology**                                                 | **Pod drill-down**                                                |
| ![Topology](docs/screenshots/topology.png)                   | ![Pod metrics](docs/screenshots/pod-metrics.png)                  |
| **GitOps**                                                   | **Optimization**                                                  |
| ![GitOps](docs/screenshots/gitops.png)                       | ![Optimization](docs/screenshots/optimization.png)                |
| **Workload timeline**                                        | **Rollouts on the metrics**                                       |
| ![Workload timeline](docs/screenshots/workload-timeline.png) | ![Rollouts on the metrics](docs/screenshots/workload-metrics.png) |

## Features

- **Overview** — nodes / pods / workloads health, capacity (usage vs requests vs allocatable), a _needs attention_ list
  (CrashLoopBackOff, ImagePullBackOff, Pending, NotReady nodes, degraded workloads), namespaces and top pods.
- **Cluster map** — honeycomb of pods grouped by node / namespace / workload / zone, colored by status, CPU, memory or
  restarts; node map mode.
- **Topology** — per namespace: Ingress → Service → Workload → Pods with links and path highlighting.
- **Keyboard access** to every object: Tab between groups, arrow keys between pods, Enter to open.
- **GitOps** — Argo CD applications (sync, health, repository, destination) and Flux Kustomizations, HelmReleases and
  sources (readiness, suspended, revision), worst first.
- **Explorer** — sortable tables of workloads, pods, nodes, services and ingresses; one view per kind of workload with
  the columns that matter for it (autoscaling, uncovered nodes, schedule, last success…).
- **Optimization** — requests and limits of each container against its usage over 1 or 7 days: out of memory kills, CPU
  throttling, missing or oversized requests, with advised values and YAML to copy.
- **Costs** — monthly estimate by namespace, workload and node, and what is paid but not allocated.
- **Detail drawer** — status, containers, requests/limits, placement, Grafana time series (CPU, memory, network),
  pod logs and Kubernetes events from Loki, links to Explore.
- **Timeline** of a workload or a pod, to check a release: rollouts with the image deployed and the previous one,
  container restarts with their exit reason, stuck containers (CrashLoopBackOff, ImagePullBackOff…), ready replicas and
  Kubernetes events, with a "since the last rollout" summary. Rollouts are also drawn on the metric charts. Works
  from kube-state-metrics alone; Kubernetes events are added when the events query is configured.
- Multi-cluster selector, namespace / text filters, auto refresh; the view, its options and the open object (tab and
  time range included) live in the URL.
- **Demo mode** with a generated cluster, to try the app or develop without a cluster.

## Data requirements

| Source                                | Metrics / labels                                                                                                                                                                                                                          | Used for                                                                |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| kube-state-metrics v2+ (**required**) | `kube_pod_info`, `kube_pod_status_*`, `kube_pod_container_*`, `kube_node_*`, `kube_deployment_*`, `kube_statefulset_*`, `kube_daemonset_*`, `kube_replicaset_owner`, `kube_job_owner`, `kube_service_*`, `kube_ingress_path`              | Inventory, status, ownership, requests/limits                           |
| kube-state-metrics, optional          | `kube_endpoint_address`                                                                                                                                                                                                                   | Exact Service → Pod links (otherwise inferred from names, shown dashed) |
| kube-state-metrics, optional          | `kube_node_labels` with `--metric-labels-allowlist=nodes=[topology.kubernetes.io/zone,node.kubernetes.io/instance-type,eks.amazonaws.com/nodegroup,karpenter.sh/nodepool]`                                                                | Zone / instance type / node pool                                        |
| cAdvisor (kubelet)                    | `container_cpu_usage_seconds_total`, `container_memory_working_set_bytes`, `container_network_*`                                                                                                                                          | Usage, heat maps, charts                                                |
| cAdvisor, optional                    | `container_cpu_cfs_throttled_periods_total`, `container_cpu_cfs_periods_total`                                                                                                                                                            | Optimization (throttling)                                               |
| kube-state-metrics, optional          | `kube_horizontalpodautoscaler_*`, `kube_cronjob_*`, `kube_job_*`                                                                                                                                                                          | Views by kind of workload                                               |
| OpenCost, optional                    | `node_cpu_hourly_cost`, `node_ram_hourly_cost`                                                                                                                                                                                            | Costs (otherwise, prices from the configuration)                        |
| Loki, optional                        | streams labelled `namespace`, `pod` (configurable)                                                                                                                                                                                        | Pod logs                                                                |
| kube-state-metrics, timeline          | `kube_replicaset_created`, `kube_pod_owner`, `kube_pod_created`, `kube_pod_container_status_restarts_total`, `kube_pod_container_status_last_terminated_reason`, `kube_pod_container_status_waiting_reason`, `kube_*_metadata_generation` | Timeline (rollouts, restarts, stuck containers)                         |
| Argo CD, optional                     | `argocd_app_info` from the [application controller](https://argo-cd.readthedocs.io/en/stable/operator-manual/metrics/)                                                                                                                    | GitOps page                                                             |
| kube-state-metrics, optional          | `gotk_resource_info`, with the [custom resource configuration of Flux](https://fluxcd.io/flux/monitoring/metrics/)                                                                                                                        | GitOps page                                                             |
| Loki, optional                        | Kubernetes events (e.g. Alloy `loki.source.kubernetes_events`, JSON or logfmt)                                                                                                                                                            | Events tab, timeline                                                    |

All series must share a cluster label (default `cluster`) to use the cluster selector; leave it empty for one cluster.

## Configuration

_Administration → Plugins and data → Plugins → Kubernetes Explorer → Configuration_:

- **Metrics datasource** (Prometheus, Mimir, VictoriaMetrics, Thanos) — then **Test metrics** to see what is available.
- **Logs datasource** (Loki), **pod log selector** (`{namespace="$namespace", pod="$pod"}` by default) and optional
  **events query** (placeholders `$namespace`, `$name`, `$cluster`).
- **Costs**: price of a CPU core and of a GiB of memory per hour, and currency. Not needed with OpenCost.
- **Cluster label** and **extra kube-state-metrics matchers** (e.g. `job="kube-state-metrics"`).

When provisioning the app, escape the placeholders as `$$namespace`: Grafana expands `$var` in provisioning files.

## Development

Requires Node.js 24 (see `.nvmrc`) and Docker.

```bash
npm install
npm run dev          # build + watch
npm run server       # Grafana 13 on http://localhost:3000, app provisioned in demo mode
npm run test:ci      # unit tests
npm run typecheck && npm run lint
npm run e2e          # Playwright, against the running server
npm run build        # production build in dist/
```

Code layout:

```
src/
  api/          datasource calls (/api/ds/query), PromQL, snapshot builder, demo data
  hooks/        shared cluster state (cluster, filters, selection) kept in the URL
  components/   hex map, detail drawer, charts (PanelRenderer), logs, tables, config page
  pages/        Overview, ClusterMap, Topology, GitOps, Explorer, Optimization, Costs
```

The core is `src/api/snapshot.ts`: a pure function turning raw samples into nodes, pods, workloads, services and
ingresses, shared by the live and the demo providers and covered by unit tests.

## Limitations

- Instant snapshot of the cluster: history is only available in the drawer charts.
- Large clusters (several thousand pods) are fully loaded in the browser; filter by namespace if it gets slow.
- Objects that kube-state-metrics does not expose (ConfigMaps, NetworkPolicies, CRDs…) are not shown.
- GitOps: Argo CD metrics have no revision, and applications are listed on the cluster Argo CD runs on, even when they
  deploy to another one. Neither tool's metrics tell which workloads an application owns.

- Optimization: advice based on past usage (95th percentile of CPU plus 15%, highest memory plus 20%). It covers
  Deployments, StatefulSets and DaemonSets, and does not advise less with under 20 hours of history. The queries read
  days of samples: on large clusters, select namespaces.
- Costs: an estimate at the current size, without storage, network, discounts nor the control plane.

## Trademarks

Kubernetes and the Kubernetes logo are trademarks of The Linux Foundation. This project is not affiliated with, sponsored
or endorsed by The Linux Foundation, the CNCF or the Kubernetes project. Logo from the
[CNCF artwork](https://github.com/cncf/artwork/tree/main/projects/kubernetes), unmodified.
