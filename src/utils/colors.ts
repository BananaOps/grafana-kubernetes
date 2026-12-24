import { colorManipulator, GrafanaTheme2 } from '@grafana/data';
import { Health } from '../types';
import { healthStyle } from '../components/Common/tokens';

export function healthColor(theme: GrafanaTheme2, h: Health): string {
  return healthStyle(theme, h).fill;
}

/** Sort order, worst first */
export const HEALTH_RANK: Record<Health, number> = { critical: 0, warning: 1, unknown: 2, ok: 3 };

export const HEALTH_LABEL: Record<Health, string> = {
  ok: 'Healthy',
  warning: 'Warning',
  critical: 'Critical',
  unknown: 'Unknown',
};

interface ScaleStep {
  /** Lowest value of the step */
  min: number;
  label: string;
  /** Name in the Grafana visualization palette */
  color: string;
}

/** Usage (0 -> 1+), same idea as a Datadog host map: cool when idle, hot when saturated. */
export const HEAT_SCALE: ScaleStep[] = [
  { min: 0, label: '< 25%', color: 'dark-blue' },
  { min: 0.25, label: '25–50%', color: 'blue' },
  { min: 0.5, label: '50–70%', color: 'green' },
  { min: 0.7, label: '70–85%', color: 'yellow' },
  { min: 0.85, label: '85–100%', color: 'orange' },
  { min: 1, label: '≥ 100%', color: 'red' },
];

/** Restarts: any restart leaves the healthy color. 5 is also where a pod gets the warning status. */
export const RESTART_SCALE: ScaleStep[] = [
  { min: 0, label: '0', color: 'green' },
  { min: 1, label: '1–4', color: 'yellow' },
  { min: 5, label: '5–19', color: 'orange' },
  { min: 20, label: '≥ 20', color: 'red' },
];

/** Color of a value on a scale. Scales are also the source of the legends. */
export function scaleColor(theme: GrafanaTheme2, scale: ScaleStep[], v?: number): string {
  const step = v === undefined ? undefined : [...scale].reverse().find((x) => v >= x.min);
  return step ? theme.visualization.getColorByName(step.color) : theme.colors.text.disabled;
}

const INK = { dark: '#111217', light: '#ffffff' };

/** Most readable ink on a fill. Grafana's getContrastText settles for 3:1, too low for the small text of cells. */
export function inkOn(fill: string): string {
  const { getContrastRatio } = colorManipulator;
  return getContrastRatio(INK.dark, fill) >= getContrastRatio(INK.light, fill) ? INK.dark : INK.light;
}

/** Outline of a shape: its own fill, or a darker line when the fill fades into the background (yellow on white). */
export function outlineOf(theme: GrafanaTheme2, fill: string): string {
  const ratio = colorManipulator.getContrastRatio(fill, theme.colors.background.primary);
  return theme.isLight && ratio < 3 ? theme.colors.text.secondary : fill;
}
