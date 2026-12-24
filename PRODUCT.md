# Product

## Register

product

## Users

**Primary: application developers.** They know their own service better than they know Kubernetes. They come to Grafana
to answer a question about that service: did my release go well, why is it restarting, what do its logs say, is it short
of CPU or memory. They often arrive from a shared link, and may not have `kubectl` access to the cluster.

**Secondary: SRE and platform engineers.** They use the same views across namespaces and nodes, for incidents and
capacity. They must stay well served, but when a trade-off comes up, the design favors the developer.

## Product Purpose

Show what is running on a Kubernetes cluster and how it is built, visually, from the metrics and logs already collected
in Grafana (kube-state-metrics, cAdvisor, optionally Loki). No agent, no Kubernetes API access.

Success is a developer going from "something is wrong with my service" to the cause (a rollout, an exit reason, a
missing image, a saturated node) without writing PromQL and without asking the platform team.

## Brand Personality

**Native, calm, precise.**

- Native: feels like a first-party Grafana app, and follows the theme of the instance.
- Calm: a healthy cluster looks quiet. Emphasis is kept for what needs attention.
- Precise: exact names, reasons, counts and times. Says so when data is inferred, partial or missing.

Voice: short, factual sentences. Kubernetes terms are kept exact (`CrashLoopBackOff`), with a plain explanation close by
when the term alone does not tell a developer what happened.

## Anti-references

- **A wall of dashboards.** Grids of generic panels that leave users to correlate the graphs themselves. This app
  connects the facts (this rollout, then these restarts, on this pod) instead of adding more charts next to each other.

## Design Principles

1. **Start from the service, not the cluster.** A developer should find their workload quickly and see its state, last
   change and problems together. Cluster-wide views lead there.
2. **Give the answer, then the evidence.** State what changed and what is failing first; charts, logs and events back
   it up on drill-down.
3. **Connect, don't collect.** Every new element should relate to what is around it (rollout to restart, service to pod,
   usage to request). If it is only one more panel, leave it out.
4. **Teach in passing.** Never assume Kubernetes expertise, and never slow down those who have it: exact term first,
   explanation within reach.
5. **Be honest about the data.** Distinguish inferred from observed, and missing from zero. Say which metric or setting
   is needed to fill a gap.

6. **Metrics and logs only.** Every feature is built from Prometheus and Loki data. The Kubernetes API is never called: what
   the metrics cannot tell is said, not fetched another way.

## Accessibility & Inclusion

Match Grafana: rely on native `@grafana/ui` components and theme colors for contrast, focus and keyboard behavior, in
both light and dark themes. No separate WCAG conformance target is set.

Status never relies on color alone: icons carry a symbol as well as a color, and this must hold for any new status.
Custom visuals (hexagon maps, topology, timeline) have no native component behind them, so they need their own labels
and keyboard access to reach the same level as the rest of Grafana.
