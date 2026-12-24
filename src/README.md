# Kubernetes Explorer

See what is running on your Kubernetes clusters, and how it is wired, without writing a single query.

Kubernetes Explorer is a Grafana app that rebuilds the state of your clusters from the metrics and logs you already
collect (kube-state-metrics, cAdvisor, Loki) and shows it visually, in the spirit of the Kubernetes views of Datadog,
New Relic or Grafana Cloud.

## Views

- **Overview**: nodes / pods / workloads health, cluster capacity (usage vs requests vs allocatable), a "needs attention"
  list (CrashLoopBackOff, ImagePullBackOff, Pending pods, NotReady nodes, degraded workloads), namespaces and top pods.
- **Cluster map**: honeycomb of every pod grouped by node, namespace, workload or zone, colored by status, CPU, memory
  or restarts. Switch to nodes to get a host map.
- **Topology**: per namespace, Ingress → Service → Workload → Pods with links; hover to highlight a path.
- **GitOps**: Argo CD applications and Flux resources: sync, health, source, revision.
- **Explorer**: sortable tables of workloads, pods, nodes, services and ingresses.
- **Optimization**: requests and limits against 1 or 7 days of usage, with advised values and YAML to copy.
- **Costs**: monthly estimate by namespace, workload and node, from OpenCost or from prices you enter.
- **Detail drawer** on any object: status, containers, requests/limits, placement, CPU/memory/network charts, pod logs
  and Kubernetes events, with links to Explore.

## Requirements

- Grafana 13.2+
- A Prometheus-compatible datasource (Prometheus, Mimir, VictoriaMetrics, Thanos) scraping:
  - **kube-state-metrics** v2+ (required)
  - **cAdvisor** through the kubelet (for CPU / memory / network usage)
- Optional, for the GitOps view: Argo CD application controller metrics, or kube-state-metrics configured for Flux.
- Optional: a **Loki** datasource with pod logs (labels `namespace` and `pod` by default) and Kubernetes events.

## Configuration

Open _Administration → Plugins → Kubernetes Explorer → Configuration_, pick the datasources, then use **Test metrics**
to check which metrics are available. Enable **demo mode** to try the app with generated data.

Kubernetes and the Kubernetes logo are trademarks of The Linux Foundation. This plugin is not affiliated with, sponsored or
endorsed by The Linux Foundation, the CNCF or the Kubernetes project.
