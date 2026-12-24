import { colorManipulator, createTheme } from '@grafana/data';
import { healthStyle } from '../components/Common/tokens';
import { HEAT_SCALE, inkOn, outlineOf, RESTART_SCALE, scaleColor } from './colors';

const contrast = colorManipulator.getContrastRatio;

describe.each(['dark', 'light'] as const)('%s theme', (mode) => {
  const theme = createTheme({ colors: { mode } });
  const fills = [...HEAT_SCALE, ...RESTART_SCALE].map((s) => theme.visualization.getColorByName(s.color));

  it('writes readable values in every cell', () => {
    for (const fill of [...fills, scaleColor(theme, HEAT_SCALE)]) {
      expect(contrast(inkOn(fill), fill)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps cells and status icons visible on their background', () => {
    const bg = theme.isDark ? theme.colors.background.canvas : theme.colors.background.primary;
    for (const fill of fills) {
      expect(contrast(outlineOf(theme, fill), bg)).toBeGreaterThanOrEqual(3);
    }
    for (const h of ['ok', 'warning', 'critical', 'unknown'] as const) {
      expect(contrast(healthStyle(theme, h).stroke, bg)).toBeGreaterThanOrEqual(3);
    }
  });

  it('never shows a restarted pod as one without restarts', () => {
    const none = scaleColor(theme, RESTART_SCALE, 0);
    for (const n of [1, 4, 5, 19, 20, 500]) {
      expect(scaleColor(theme, RESTART_SCALE, n)).not.toBe(none);
    }
    expect(scaleColor(theme, RESTART_SCALE, 4)).toBe(theme.visualization.getColorByName('yellow'));
    expect(scaleColor(theme, RESTART_SCALE, 5)).toBe(theme.visualization.getColorByName('orange'));
  });
});
