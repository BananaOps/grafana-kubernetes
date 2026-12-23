# Changelog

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
