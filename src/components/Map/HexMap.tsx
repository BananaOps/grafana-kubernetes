import React, { useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2, useTheme2 } from '@grafana/ui';

export interface HexItem {
  id: string;
  color: string;
  /** Small text drawn in the cell when cells are large enough */
  label?: string;
  tooltip: React.ReactNode;
  /** Outline the cell (e.g. selected or problematic) */
  outline?: string;
  dim?: boolean;
  onClick?: () => void;
}

export interface HexGroup {
  key: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Extra content shown under the title (usage bars...) */
  header?: React.ReactNode;
  borderColor?: string;
  items: HexItem[];
  onTitleClick?: () => void;
}

const SQRT3 = Math.sqrt(3);

function layout(n: number, minCols: number) {
  const cols = Math.max(minCols, Math.ceil(Math.sqrt(n * 1.8)));
  const rows = Math.max(1, Math.ceil(n / cols));
  return { cols, rows };
}

/** Honeycomb of items, one card per group, similar to a Datadog host / container map. */
export function HexMap({
  groups,
  radius = 11,
  minCols = 5,
}: {
  groups: HexGroup[];
  radius?: number;
  minCols?: number;
}) {
  const s = useStyles2(getStyles);
  const theme = useTheme2();
  const [hover, setHover] = useState<{ item: HexItem; x: number; y: number }>();

  return (
    <div className={s.wrap} onMouseLeave={() => setHover(undefined)}>
      {groups.map((g) => {
        const { cols, rows } = layout(g.items.length, minCols);
        const w = SQRT3 * radius;
        const width = cols * w + (rows > 1 ? w / 2 : 0) + 2;
        const height = (rows - 1) * 1.5 * radius + 2 * radius + 2;
        return (
          <div
            key={g.key}
            className={s.group}
            style={g.borderColor ? { borderTop: `3px solid ${g.borderColor}` } : undefined}
          >
            <div
              className={cx(s.title, g.onTitleClick && s.clickable)}
              onClick={g.onTitleClick}
              title={typeof g.title === 'string' ? g.title : undefined}
            >
              {g.title}
            </div>
            {g.subtitle && <div className={s.subtitle}>{g.subtitle}</div>}
            {g.header && <div className={s.header}>{g.header}</div>}
            {g.items.length === 0 ? (
              <div className={s.empty}>No pods</div>
            ) : (
              <svg width={width} height={height} className={s.svg} role="list">
                {g.items.map((it, i) => {
                  const row = Math.floor(i / cols);
                  const col = i % cols;
                  const cx0 = 1 + w / 2 + col * w + (row % 2 ? w / 2 : 0);
                  const cy0 = 1 + radius + row * 1.5 * radius;
                  const r = radius * 0.93;
                  const pts = Array.from({ length: 6 }, (_, k) => {
                    const a = (Math.PI / 180) * (60 * k - 30);
                    return `${(cx0 + r * Math.cos(a)).toFixed(1)},${(cy0 + r * Math.sin(a)).toFixed(1)}`;
                  }).join(' ');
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
                        points={pts}
                        fill={it.color}
                        fillOpacity={it.dim ? 0.25 : 0.9}
                        stroke={it.outline ?? 'none'}
                        strokeWidth={it.outline ? 2 : 0}
                      />
                      {it.label && radius >= 18 && (
                        <text
                          x={cx0}
                          y={cy0 + 4}
                          textAnchor="middle"
                          fontSize={10}
                          fill={theme.colors.getContrastText(it.color)}
                        >
                          {it.label}
                        </text>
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
  wrap: css({ display: 'flex', flexWrap: 'wrap', gap: theme.spacing(1.5), alignItems: 'flex-start' }),
  group: css({
    background: theme.colors.background.primary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    padding: theme.spacing(1, 1.5, 1.5),
    minWidth: 150,
    maxWidth: '100%',
  }),
  title: css({
    fontWeight: theme.typography.fontWeightMedium,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    maxWidth: 360,
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.75),
  }),
  clickable: css({ cursor: 'pointer', '&:hover': { color: theme.colors.text.link } }),
  subtitle: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    whiteSpace: 'nowrap',
  }),
  header: css({ margin: theme.spacing(0.75, 0), display: 'flex', flexDirection: 'column', gap: 4 }),
  svg: css({ display: 'block', marginTop: theme.spacing(0.75), overflow: 'visible' }),
  cell: css({
    cursor: 'pointer',
    transition: 'transform 80ms',
    transformBox: 'fill-box',
    transformOrigin: 'center',
    '&:hover': { transform: 'scale(1.18)' },
  }),
  empty: css({
    color: theme.colors.text.disabled,
    fontSize: theme.typography.bodySmall.fontSize,
    padding: theme.spacing(1, 0),
  }),
  tooltip: css({
    position: 'fixed',
    zIndex: theme.zIndex.tooltip,
    pointerEvents: 'none',
    background: theme.colors.background.elevated,
    border: `1px solid ${theme.colors.border.medium}`,
    boxShadow: theme.shadows.z3,
    borderRadius: theme.shape.radius.default,
    padding: theme.spacing(1, 1.5),
    fontSize: theme.typography.bodySmall.fontSize,
    maxWidth: 420,
  }),
});
