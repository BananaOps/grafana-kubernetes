import { GrafanaTheme2 } from '@grafana/data';
import { Health } from '../../types';

/**
 * Visual tokens of the app: flat panels with square corners, in the style of
 * the newer Grafana UI. Native @grafana/ui components keep the instance theme.
 */
export const RADIUS = 2;

export interface HealthStyle {
  fill: string;
  stroke: string;
  /** Symbol drawn in hexagons so that status never relies on color alone */
  glyph: string;
  glyphColor: string;
  /** Text color for labels in this status */
  text: string;
}

export function healthStyle(theme: GrafanaTheme2, h: Health): HealthStyle {
  const dark = theme.isDark;
  const ink = dark ? '#111217' : '#ffffff';
  switch (h) {
    case 'ok':
      return {
        fill: dark ? '#3f8a60' : '#1f8a4c',
        stroke: dark ? '#3f8a60' : '#1f8a4c',
        glyph: '',
        glyphColor: ink,
        text: theme.colors.text.primary,
      };
    case 'warning':
      return {
        fill: dark ? '#fbb315' : '#c78200',
        stroke: dark ? '#fbb315' : '#c78200',
        glyph: '!',
        glyphColor: dark ? ink : '#111217',
        text: theme.colors.warning.text,
      };
    case 'critical':
      return {
        fill: dark ? '#ff7376' : '#d10e5c',
        stroke: dark ? '#ff7376' : '#d10e5c',
        glyph: '×',
        glyphColor: ink,
        text: theme.colors.error.text,
      };
    default:
      return {
        fill: theme.colors.background.secondary,
        stroke: theme.colors.text.secondary,
        glyph: '?',
        glyphColor: theme.colors.text.primary,
        text: theme.colors.text.secondary,
      };
  }
}

/** Fill color of usage bars: calm blue, warning and error colors near saturation. */
export function barColor(theme: GrafanaTheme2, r?: number): string {
  if (r !== undefined && r >= 1) {
    return healthStyle(theme, 'critical').fill;
  }
  if (r !== undefined && r >= 0.85) {
    return healthStyle(theme, 'warning').fill;
  }
  return theme.isDark ? '#3987e5' : '#1f62e0';
}

export function barTrack(theme: GrafanaTheme2): string {
  return theme.isDark ? '#2f333b' : theme.colors.background.secondary;
}

/** Flat panel used by every card of the app. */
export function panel(theme: GrafanaTheme2) {
  return {
    background: theme.colors.background.primary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: RADIUS,
  };
}

/**
 * Button that looks like the text around it: the keyboard entry point of rows
 * and boxes that are clickable as a whole. Its click bubbles up to them.
 */
export function textButton(theme: GrafanaTheme2) {
  return {
    all: 'unset',
    cursor: 'pointer',
    '&:hover': { color: theme.colors.text.link },
    '&:focus-visible': {
      outline: `2px solid ${theme.colors.primary.main}`,
      outlineOffset: 2,
      borderRadius: RADIUS,
      // Grafana adds its own focus ring on every button.
      boxShadow: 'none',
    },
  } as const;
}

/** Points of a pointy-top hexagon centred on (cx, cy). */
export function hexPoints(cx: number, cy: number, r: number): string {
  return Array.from({ length: 6 }, (_, k) => {
    const a = (Math.PI / 180) * (60 * k - 30);
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
}
