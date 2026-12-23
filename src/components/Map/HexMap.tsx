import React, { useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2, useTheme2 } from '@grafana/ui';
import { useElementWidth } from '../../hooks/useCluster';
import { hexPoints, panel, RADIUS } from '../Common/tokens';

export interface HexItem {
  id: string;
  color: string;
  /** Border color, defaults to the fill color */
  stroke?: string;
  /** Symbol drawn in the cell (status glyph) */
  glyph?: string;
  glyphColor?: string;
  /** Small text drawn in the cell when cells are large enough (and no glyph) */
  label?: string;
  tooltip: React.ReactNode;
  selected?: boolean;
  dim?: boolean;
  onClick?: () => void;
}

export interface HexGroup {
  key: string;
  title: React.ReactNode;
  /** Shown on the right of the title ("17 pods") */
  aside?: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Extra content shown under the title (usage bars...) */
  header?: React.ReactNode;
  items: HexItem[];
  emptyText?: string;
  onTitleClick?: () => void;
}

const SQRT3 = Math.sqrt(3);
const CARD_PADDING = 16;

/**
 * Honeycomb of items, one card per group, laid out on a grid of equal-width
 * cards (host / container map).
 */
export function HexMap({
  groups,
  radius = 11,
  minCardWidth = 300,
}: {
  groups: HexGroup[];
  radius?: number;
  minCardWidth?: number;
}) {
  const s = useStyles2(getStyles);
  const theme = useTheme2();
  const [hover, setHover] = useState<{ item: HexItem; x: number; y: number }>();
  const [ref, width] = useElementWidth<HTMLDivElement>();

  const gap = 12;
  const perRow = Math.max(1, Math.min(groups.length, Math.floor((width + gap) / (minCardWidth + gap))));
  const cardWidth = width ? (width - gap * (perRow - 1)) / perRow : minCardWidth;
  const w = SQRT3 * radius;
  const cols = Math.max(1, Math.floor((cardWidth - 2 * CARD_PADDING - w / 2 - 2) / w));

  return (
    <div
      ref={ref}
      className={s.wrap}
      style={{ gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))` }}
      onMouseLeave={() => setHover(undefined)}
    >
      {width > 0 &&
        groups.map((g) => {
          const rows = Math.max(1, Math.ceil(g.items.length / cols));
          const svgWidth = Math.min(g.items.length, cols) * w + (rows > 1 ? w / 2 : 0) + 4;
          const height = (rows - 1) * 1.5 * radius + 2 * radius + 4;
          return (
            <div key={g.key} className={s.group}>
              <div className={s.head}>
                <div
                  className={cx(s.title, g.onTitleClick && s.clickable)}
                  onClick={g.onTitleClick}
                  title={typeof g.title === 'string' ? g.title : undefined}
                >
                  {g.title}
                </div>
                {g.aside && <div className={s.aside}>{g.aside}</div>}
              </div>
              {g.subtitle && <div className={s.subtitle}>{g.subtitle}</div>}
              {g.header && <div className={s.header}>{g.header}</div>}
              {g.items.length === 0 ? (
                <div className={s.empty}>{g.emptyText ?? 'No pods'}</div>
              ) : (
                <svg width={svgWidth} height={height} className={s.svg} role="list">
                  {g.items.map((it, i) => {
                    const row = Math.floor(i / cols);
                    const col = i % cols;
                    const cx0 = 2 + w / 2 + col * w + (row % 2 ? w / 2 : 0);
                    const cy0 = 2 + radius + row * 1.5 * radius;
                    const r = radius * 0.92;
                    const glyph = it.glyph && radius >= 8 ? it.glyph : undefined;
                    return (
                      <g
                        key={it.id}
                        role="listitem"
                        aria-label={it.id}
                        className={s.cell}
                        onMouseMove={(e) => setHover({ item: it, x: e.clientX, y: e.clientY })}
                        onClick={it.onClick}
                      >
                        <polygon
                          points={hexPoints(cx0, cy0, r)}
                          fill={it.color}
                          fillOpacity={it.dim ? 0.25 : 1}
                          stroke={it.selected ? theme.colors.text.maxContrast : (it.stroke ?? it.color)}
                          strokeOpacity={it.dim ? 0.25 : 1}
                          strokeWidth={it.selected ? 2.5 : 1}
                          strokeLinejoin="round"
                        />
                        {glyph ? (
                          <text
                            x={cx0}
                            y={cy0 + radius * 0.36}
                            textAnchor="middle"
                            fontSize={Math.round(radius * 1.05)}
                            fontWeight={700}
                            fill={it.glyphColor ?? theme.colors.getContrastText(it.color)}
                          >
                            {glyph}
                          </text>
                        ) : (
                          it.label &&
                          radius >= 18 && (
                            <text
                              x={cx0}
                              y={cy0 + 4}
                              textAnchor="middle"
                              fontSize={11}
                              fontWeight={500}
                              fill={theme.colors.getContrastText(it.color)}
                            >
                              {it.label}
                            </text>
                          )
                        )}
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>
          );
        })}
      {hover && (
        <div className={s.tooltip} style={{ left: hover.x + 14, top: hover.y + 14 }}>
          {hover.item.tooltip}
        </div>
      )}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrap: css({ display: 'grid', gap: 12, alignItems: 'stretch' }),
  group: css({
    ...panel(theme),
    background: theme.isDark ? theme.colors.background.canvas : theme.colors.background.primary,
    padding: CARD_PADDING,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
  }),
  head: css({ display: 'flex', alignItems: 'center', gap: theme.spacing(1), minWidth: 0 }),
  title: css({
    fontWeight: theme.typography.fontWeightMedium,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.75),
    minWidth: 0,
  }),
  aside: css({
    marginLeft: 'auto',
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    whiteSpace: 'nowrap',
  }),
  clickable: css({ cursor: 'pointer', '&:hover': { color: theme.colors.text.link } }),
  subtitle: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    marginTop: 2,
  }),
  header: css({
    margin: theme.spacing(1.5, 0, 0.5),
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
    gap: theme.spacing(1, 2),
  }),
  svg: css({ display: 'block', marginTop: theme.spacing(1.5), overflow: 'visible' }),
  cell: css({
    cursor: 'pointer',
    transition: 'transform 80ms',
    transformBox: 'fill-box',
    transformOrigin: 'center',
    '&:hover': { transform: 'scale(1.15)' },
  }),
  empty: css({
    color: theme.colors.text.disabled,
    fontSize: theme.typography.bodySmall.fontSize,
    padding: theme.spacing(1.5, 0, 0),
  }),
  tooltip: css({
    position: 'fixed',
    zIndex: theme.zIndex.tooltip,
    pointerEvents: 'none',
    background: theme.colors.background.elevated,
    border: `1px solid ${theme.colors.border.medium}`,
    boxShadow: theme.shadows.z3,
    borderRadius: RADIUS,
    padding: theme.spacing(1, 1.5),
    fontSize: theme.typography.bodySmall.fontSize,
    maxWidth: 420,
  }),
});
