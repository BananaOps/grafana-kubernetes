import { ClusterSnapshot, NodeInfo, PodInfo, Price } from '../types';
import { sumDefined } from '../utils/format';

/**
 * Cost estimates: the price of the CPU and memory that pods reserve, or use
 * when that is more. Prices come from OpenCost metrics when there are some,
 * otherwise from the settings. Storage, network and discounts are not covered.
 */

const GiB = 1024 ** 3;
export const HOURS_PER_MONTH = 730;

export interface PriceSettings {
  cpuHourPrice?: number;
  memoryHourPrice?: number;
}

function settingsPrice(s: PriceSettings): Price | undefined {
  return s.cpuHourPrice || s.memoryHourPrice ? { cpu: s.cpuHourPrice ?? 0, memory: s.memoryHourPrice ?? 0 } : undefined;
}

export type PriceSource = 'opencost' | 'settings' | 'mixed';

/** Price of a node, and where the prices of the cluster come from (undefined: no price at all). */
export function createPricing(snap: ClusterSnapshot, settings: PriceSettings) {
  const fallback = settingsPrice(settings);
  const byNode = new Map(snap.nodes.map((n) => [n.name, n.price ?? fallback]));
  const measured = snap.nodes.filter((n) => n.price).length;
  const source: PriceSource | undefined = !measured
    ? fallback && 'settings'
    : measured === snap.nodes.length || !fallback
      ? 'opencost'
      : 'mixed';
  return {
    source,
    /** Nodes left out of the totals because nothing gives their price */
    unpriced: snap.nodes.filter((n) => !byNode.get(n.name)).length,
    of: (node?: string) => (node ? byNode.get(node) : undefined),
  };
}

export type Pricing = ReturnType<typeof createPricing>;

const monthly = (price: Price, cpu = 0, memory = 0) =>
  (cpu * price.cpu + (memory / GiB) * price.memory) * HOURS_PER_MONTH;

/** Monthly cost of a pod at its current size. Undefined when unknown, zero when it holds nothing. */
export function podCost(p: PodInfo, pricing: Pricing): { total: number; unused?: number } | undefined {
  if (p.phase === 'Succeeded' || p.phase === 'Failed' || !p.node) {
    return { total: 0 };
  }
  const price = pricing.of(p.node);
  if (!price) {
    return undefined;
  }
  const { requests: r, usage: u } = p;
  return {
    total: monthly(price, Math.max(r.cpu ?? 0, u.cpu ?? 0), Math.max(r.memory ?? 0, u.memory ?? 0)),
    unused:
      u.cpu === undefined && u.memory === undefined
        ? undefined
        : monthly(
            price,
            u.cpu === undefined ? 0 : Math.max(0, (r.cpu ?? 0) - u.cpu),
            u.memory === undefined ? 0 : Math.max(0, (r.memory ?? 0) - u.memory)
          ),
  };
}

export function nodeCost(n: NodeInfo, pricing: Pricing): number | undefined {
  const price = pricing.of(n.name);
  return price && monthly(price, n.allocatable.cpu, n.allocatable.memory);
}

export interface CostRow {
  id: string;
  name: string;
  namespace?: string;
  pods: number;
  total?: number;
  /** Requested but not used right now */
  unused?: number;
}

export function costBy(pods: PodInfo[], pricing: Pricing, keyOf: (p: PodInfo) => Omit<CostRow, 'pods'>): CostRow[] {
  const rows = new Map<string, CostRow>();
  for (const p of pods) {
    const cost = podCost(p, pricing);
    if (cost?.total === 0) {
      continue;
    }
    const k = keyOf(p);
    const row = rows.get(k.id) ?? { ...k, pods: 0 };
    row.pods++;
    row.total = sumDefined([row.total, cost?.total]);
    row.unused = sumDefined([row.unused, cost?.unused]);
    rows.set(k.id, row);
  }
  return [...rows.values()].sort((a, b) => (b.total ?? 0) - (a.total ?? 0));
}

export function clusterCost(snap: ClusterSnapshot, pricing: Pricing) {
  const byNode = costBy(snap.pods, pricing, (p) => ({ id: p.node ?? '', name: p.node ?? '' }));
  const nodes = snap.nodes
    .map((node) => {
      const total = nodeCost(node, pricing);
      const allocated = byNode.find((r) => r.id === node.name)?.total ?? 0;
      return { node, total, allocated, idle: total === undefined ? undefined : Math.max(0, total - allocated) };
    })
    .sort((a, b) => (b.total ?? 0) - (a.total ?? 0));
  return {
    nodes,
    total: sumDefined(nodes.map((n) => n.total)),
    allocated: sumDefined(nodes.filter((n) => n.total !== undefined).map((n) => n.allocated)),
    idle: sumDefined(nodes.map((n) => n.idle)),
  };
}

/** Monthly price of an amount of resources, at the average price of the nodes a workload runs on. */
export function amountCost(
  amount: { cpu: number; memory: number },
  nodes: Array<string | undefined>,
  pricing: Pricing
): number | undefined {
  const prices = nodes.map((n) => pricing.of(n)).filter((p): p is Price => Boolean(p));
  if (!prices.length) {
    return undefined;
  }
  const avg = (k: keyof Price) => prices.reduce((a, p) => a + p[k], 0) / prices.length;
  return monthly({ cpu: avg('cpu'), memory: avg('memory') }, amount.cpu, amount.memory);
}
