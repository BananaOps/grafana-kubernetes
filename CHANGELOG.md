# Changelog

## 0.3.0 (2026-12-24)

- Optimization page and Sizing tab of workloads and pods: requests and limits against 1 or 7 days of usage, containers
  killed for memory, throttled or oversized, advised values and YAML to copy
- Costs page: monthly estimate by namespace, workload and node, with prices from OpenCost or from the configuration
- Explorer: one view per kind of workload (Deployments, StatefulSets, DaemonSets, CronJobs, Jobs) with its own columns:
  pods up to date, autoscaling, uncovered nodes, schedule, last run and last success
- CronJobs are listed between two runs, and flagged when the last run failed
- GitOps page: Argo CD applications (sync, health, destination) and Flux Kustomizations, HelmReleases and sources
  (readiness, revision), worst first, with the workloads of the destination namespace. Needs `argocd_app_info` or
  `gotk_resource_info`
- Kubernetes logo as the icon of the app
- Keyboard access to every object: map cells (arrow keys), topology boxes and pods, table rows and column sorting
- Back closes the detail drawer, or returns to the previous object
- Links keep the whole view: drawer tab and time range, cluster map options, topology switches, explorer list
- The open timeline, charts, logs and events follow the refresh, and stay visible while refreshing or when it fails
- Missing usage metrics are shown as missing instead of 0%
- Narrow screens: no more sideways scrolling; topology lanes stack and spell out their links, map options become
  dropdowns, larger pods on touch screens
- Overview: requests marked on the CPU and memory bars, which replace the Capacity panel; the node map links to the
  nodes view of the cluster map
- Cluster map: large cells show their value, and the legend includes unknown values
- Filtering is applied once typing pauses, which keeps large clusters responsive
- Fix: pods with 1 to 4 restarts had the color of pods without restarts on the cluster map
- Fix: hard to read numbers on the colored cells, faint yellow cells in the light theme
- Fix: table headers stay in view while scrolling
- Fix: refresh button without a name for screen readers

## 0.2.0 (2026-12-23)

- Timeline of workloads and pods: rollouts (image and previous image), restarts with exit reason, stuck containers,
  ready replicas, pod creations and Kubernetes events, with a summary since the last rollout
- Rollouts drawn on the workload and pod metric charts
- New look in the style of recent Grafana versions: square corners, flat panels, hexagon status icons with symbols,
  key figures strip, compact usage bars, equal-width node cards on the cluster map
- Fix: overflowing "Top pods" and "Namespaces" panels on the overview

## 0.1.0 (2026-12-23)

First preview release:

- Overview, Cluster map (pods / nodes honeycomb), Topology (ingress → service → workload → pods) and Explorer pages
- Detail drawer for pods, nodes, workloads, services and ingresses with metrics, logs and events
- Multi-cluster selector, namespace and text filters, auto refresh, shareable URLs
- Demo mode
