import { ResourceUsage } from '../types';

export function formatCores(v?: number): string {
  if (v === undefined || Number.isNaN(v)) {
    return '–';
  }
  if (v === 0) {
    return '0';
  }
  if (v < 1) {
    return `${Math.round(v * 1000)}m`;
  }
  return `${v.toFixed(v < 10 ? 2 : 1)}`;
}

export function formatBytes(v?: number): string {
  if (v === undefined || Number.isNaN(v)) {
    return '–';
  }
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let i = 0;
  let n = v;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
}

export function ratio(a?: number, b?: number): number | undefined {
  if (a === undefined || !b) {
    return undefined;
  }
  return a / b;
}

export function formatPct(r?: number): string {
  return r === undefined ? '–' : `${Math.round(r * 100)}%`;
}

export function formatUsage(u: ResourceUsage): string {
  return `${formatCores(u.cpu)} CPU · ${formatBytes(u.memory)}`;
}

export function formatAgo(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) {
    return `${s}s ago`;
  }
  if (s < 3600) {
    return `${Math.round(s / 60)}m ago`;
  }
  return `${Math.round(s / 3600)}h ago`;
}

/** "ip-10-0-1-21.eu-west-1.compute.internal" -> "ip-10-0-1-21" */
export function shortNode(name?: string): string {
  return name ? name.split('.')[0] : '–';
}
