import React, { useCallback, useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2, useTheme2 } from '@grafana/ui';
import { useElementWidth } from '../../hooks/useCluster';
import { useRoving } from '../../hooks/useRoving';
import { inkOn } from '../../utils/colors';
import { hexPoints, panel, RADIUS, textButton } from '../Common/tokens';

export interface HexItem {
  id: string;
  /** What the cell stands for, read by screen readers: name, status... */
  name: string;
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
  onClick: () => void;
}

export interface HexGroup {
  key: string;
  /** Name of the group for screen readers */
  name: string;
  title?: React.ReactNode;
  /** Shown on the right of the title ("17 pods") */
  aside?: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Extra content shown under the title (usage bars...) */
  header?: React.ReactNode;
  items: HexItem[];
  emptyText?: string;
  onTitleClick?: () => void;
}

interface Hover {
  item: HexItem;
  x: number;
  y: number;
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
  plain = false,
}: {
  groups: HexGroup[];
  radius?: number;
  minCardWidth?: number;
  /** Groups without a frame, for maps that already sit in a panel */
  plain?: boolean;
}) {
  const s = useStyles2(getStyles);
  const [hover, setHover] = useState<Hover>();
  const [ref, width] = useElementWidth<HTMLDivElement>();

  const onHover = useCallback((h?: Hover) => setHover(h), []);

  const gap = 12;
  const perRow = Math.max(1, Math.min(groups.length, Math.floor((width + gap) / (minCardWidth + gap))));
  const cardWidth = width ? (width - gap * (perRow - 1)) / perRow : minCardWidth;
  const w = SQRT3 * radius;
  const cols = Math.max(1, Math.floor((cardWidth - 2 * (plain ? 0 : CARD_PADDING) - w / 2 - 2) / w));

  return (
    <div
      ref={ref}
      className={s.wrap}
      style={{ gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))` }}
      onMouseLeave={() => setHover(undefined)}
    >
      {width > 0 &&
        groups.map((g) => {
          return (
            <div key={g.key} className={cx(s.group, !plain && s.card)}>
              {(g.title || g.aside) && (
                <div className={s.head}>
                  {g.onTitleClick ? (
                    <button type="button" className={cx(s.titleButton, s.title)} onClick={g.onTitleClick}>
                      {g.title}
                    </button>
                  ) : (
                    <div className={s.title} title={typeof g.title === 'string' ? g.title : undefined}>
                      {g.title}
                    </div>
                  )}
                  {g.aside && <div className={s.aside}>{g.aside}</div>}
                </div>
              )}
              {g.subtitle && <div className={s.subtitle}>{g.subtitle}</div>}
              {g.header && <div className={s.header}>{g.header}</div>}
              {g.items.length === 0 ? (
                <div className={s.empty}>{g.emptyText ?? 'No pods'}</div>
              ) : (
                <Cells name={g.name} items={g.items} radius={radius} cols={cols} onHover={onHover} />
              )}
            </div>
          );
        })}
      {hover && (
        <div className={s.tooltip} style={tooltipPosition(hover)}>
          {hover.item.tooltip}
        </div>
      )}
    </div>
  );
}

/** Next to the pointer, on the side of the screen that has room. */
function tooltipPosition({ x, y }: Hover): React.CSSProperties {
  const gap = 14;
  return {
    ...(x > window.innerWidth / 2 ? { right: window.innerWidth - x + gap } : { left: x + gap }),
    ...(y > window.innerHeight / 2 ? { bottom: window.innerHeight - y + gap } : { top: y + gap }),
  };
}

/** Cells of one group. Memoized: hovering a cell must not redraw thousands of them. */
const Cells = React.memo(function Cells({
  name,
  items,
  radius,
  cols,
  onHover,
}: {
  name: string;
  items: HexItem[];
  radius: number;
  cols: number;
  onHover: (h?: Hover) => void;
}) {
  const s = useStyles2(getStyles);
  const theme = useTheme2();
  const { groupProps, itemProps } = useRoving(
    items.map((it) => it.id),
    cols
  );
  const w = SQRT3 * radius;
  const rows = Math.max(1, Math.ceil(items.length / cols));
  const width = Math.min(items.length, cols) * w + (rows > 1 ? w / 2 : 0) + 4;
  const height = (rows - 1) * 1.5 * radius + 2 * radius + 4;
  const r = radius * 0.92;

  return (
    <svg width={width} height={height} className={s.svg} role="group" aria-label={name} {...groupProps}>
      {items.map((it, i) => {
        const row = Math.floor(i / cols);
        const cx0 = 2 + w / 2 + (i % cols) * w + (row % 2 ? w / 2 : 0);
        const cy0 = 2 + radius + row * 1.5 * radius;
        const glyph = it.glyph && radius >= 8 ? it.glyph : undefined;
        return (
          <g
            key={it.id}
            {...itemProps(it.id)}
            role="button"
            aria-label={it.name}
            className={s.cell}
            onMouseMove={(e) => onHover({ item: it, x: e.clientX, y: e.clientY })}
            onClick={it.onClick}
            onFocus={(e) => {
              // Not when focused by a click, nor when the pointer already shows the tooltip.
              if (e.currentTarget.matches(':focus-visible')) {
                const box = e.currentTarget.getBoundingClientRect();
                onHover({ item: it, x: box.right, y: box.bottom });
              }
            }}
            onBlur={() => onHover(undefined)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                it.onClick();
              } else if (e.key === 'Escape') {
                onHover(undefined);
              }
            }}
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
                fill={it.glyphColor ?? inkOn(it.color)}
              >
                {glyph}
              </text>
            ) : (
              it.label &&
              radius >= 18 && (
                <text x={cx0} y={cy0 + 4} textAnchor="middle" fontSize={11} fontWeight={500} fill={inkOn(it.color)}>
                  {it.label}
                </text>
              )
            )}
          </g>
        );
      })}
    </svg>
  );
});

const getStyles = (theme: GrafanaTheme2) => ({
  wrap: css({ display: 'grid', gap: 12, alignItems: 'stretch' }),
  group: css({ minWidth: 0, display: 'flex', flexDirection: 'column' }),
  card: css({
    ...panel(theme),
    background: theme.isDark ? theme.colors.background.canvas : theme.colors.background.primary,
    padding: CARD_PADDING,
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
  titleButton: css(textButton(theme)),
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
    '@media (prefers-reduced-motion: no-preference)': { transition: 'transform 80ms' },
    transformBox: 'fill-box',
    transformOrigin: 'center',
    '&:hover, &:focus-visible': { transform: 'scale(1.15)' },
    '&:focus-visible': { outline: 'none' },
    '&:focus-visible polygon': { stroke: theme.colors.text.maxContrast, strokeWidth: 3 },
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
    maxWidth: 'min(420px, 50vw)',
    overflowWrap: 'anywhere',
  }),
});
