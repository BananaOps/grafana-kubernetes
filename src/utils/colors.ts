import { GrafanaTheme2 } from '@grafana/data';
import { Health } from '../types';

export function healthColor(theme: GrafanaTheme2, h: Health): string {
  switch (h) {
    case 'ok':
      return theme.visualization.getColorByName('green');
    case 'warning':
      return theme.visualization.getColorByName('orange');
    case 'critical':
      return theme.visualization.getColorByName('red');
    default:
      return theme.colors.text.disabled;
  }
}

export const HEALTH_LABEL: Record<Health, string> = {
  ok: 'Healthy',
  warning: 'Warning',
  critical: 'Critical',
  unknown: 'Unknown',
};

/**
 * Utilisation color scale (0 -> 1+), same idea as a Datadog host map:
 * cool when idle, hot when saturated.
 */
export function heatColor(theme: GrafanaTheme2, r?: number): string {
  if (r === undefined || Number.isNaN(r)) {
    return theme.colors.text.disabled;
  }
  const stops: Array<[number, string]> = [
    [0, 'dark-blue'],
    [0.25, 'blue'],
    [0.5, 'green'],
    [0.7, 'yellow'],
    [0.85, 'orange'],
    [1, 'red'],
  ];
  let color = stops[0][1];
  for (const [limit, c] of stops) {
    if (r >= limit) {
      color = c;
    }
  }
  return theme.visualization.getColorByName(color);
}

export const HEAT_LEGEND: Array<[string, string]> = [
  ['< 25%', 'dark-blue'],
  ['25–50%', 'blue'],
  ['50–70%', 'green'],
  ['70–85%', 'yellow'],
  ['85–100%', 'orange'],
  ['> 100%', 'red'],
];
