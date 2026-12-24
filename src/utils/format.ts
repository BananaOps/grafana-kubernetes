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

/** "1 pod", "0 pods", "2 ingresses" */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Sum of the known values, undefined when there is none: missing data is not zero. */
export function sumDefined(values: Array<number | undefined>): number | undefined {
  const known = values.filter((v): v is number => v !== undefined && !Number.isNaN(v));
  return known.length ? known.reduce((a, v) => a + v, 0) : undefined;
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
  return `${formatDuration(s * 1000)} ago`;
}

/** 90e3 -> "2m", 5400e3 -> "1h 30m", 3 days -> "3d" */
export function formatDuration(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60e3));
  if (m < 1) {
    return `${Math.max(0, Math.round(ms / 1000))}s`;
  }
  if (m < 60) {
    return `${m}m`;
  }
  const h = Math.floor(m / 60);
  if (h < 48) {
    return m % 60 && h < 10 ? `${h}h ${m % 60}m` : `${h}h`;
  }
  return `${Math.round(h / 24)}d`;
}

/** "ip-10-0-1-21.eu-west-1.compute.internal" -> "ip-10-0-1-21" */
export function shortNode(name?: string): string {
  return name ? name.split('.')[0] : '–';
}

/** 1234.5 -> "$1,235". Falls back to the code when the currency is unknown. */
export function formatMoney(v: number | undefined, currency: string): string {
  if (v === undefined || Number.isNaN(v)) {
    return '–';
  }
  const digits = Math.abs(v) < 10 ? 2 : 0;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(v);
  } catch {
    return `${v.toFixed(digits)} ${currency}`.trim();
  }
}
