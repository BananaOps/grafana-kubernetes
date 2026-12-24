import React, { useMemo, useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Icon, useStyles2 } from '@grafana/ui';
import { textButton } from './tokens';

export interface Column<T> {
  id: string;
  header: string;
  render: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number | undefined;
  align?: 'left' | 'right';
  width?: string | number;
  /** The cell holds the button that opens the row, for keyboard and screen reader users */
  opensRow?: boolean;
}

/** Minimal sortable table. Rows are clickable, through the button of the `opensRow` column for the keyboard. */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onRowClick,
  defaultSort,
  maxRows = 1000,
}: {
  rows: T[];
  columns: Array<Column<T>>;
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  defaultSort?: { id: string; desc?: boolean };
  maxRows?: number;
}) {
  const s = useStyles2(getStyles);
  const [sort, setSort] = useState(defaultSort);

  const sorted = useMemo(() => {
    const col = columns.find((c) => c.id === sort?.id);
    if (!col?.sortValue) {
      return rows;
    }
    const dir = sort?.desc ? -1 : 1;
    return [...rows].sort((a, b) => {
      const va = col.sortValue!(a);
      const vb = col.sortValue!(b);
      if (va === vb) {
        return 0;
      }
      if (va === undefined) {
        return 1;
      }
      if (vb === undefined) {
        return -1;
      }
      return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb))) * dir;
    });
  }, [rows, columns, sort]);

  return (
    // Without rows to focus, the box itself takes the focus so that the keyboard can scroll it.
    <div className={s.wrap} tabIndex={onRowClick ? undefined : 0}>
      <table className={s.table}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.id}
                style={{ width: c.width, textAlign: c.align }}
                aria-sort={sort?.id === c.id ? (sort.desc ? 'descending' : 'ascending') : undefined}
              >
                {c.sortValue ? (
                  <button
                    type="button"
                    className={s.sort}
                    onClick={() => setSort({ id: c.id, desc: sort?.id === c.id ? !sort.desc : c.align === 'right' })}
                  >
                    {c.header}
                    {sort?.id === c.id && <Icon name={sort.desc ? 'arrow-down' : 'arrow-up'} size="xs" />}
                  </button>
                ) : (
                  c.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, maxRows).map((r) => (
            <tr key={rowKey(r)} className={cx(onRowClick && s.clickable)} onClick={() => onRowClick?.(r)}>
              {columns.map((c) => (
                <td key={c.id} style={{ textAlign: c.align }}>
                  {c.opensRow && onRowClick ? (
                    <button type="button" className={s.open}>
                      {c.render(r)}
                    </button>
                  ) : (
                    c.render(r)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <div className={s.empty}>Nothing matches the current filters.</div>}
      {rows.length > maxRows && (
        <div className={s.empty}>
          Showing {maxRows} of {rows.length} rows. Narrow the filters to see the others.
        </div>
      )}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  // Long tables scroll inside this box, which is what keeps their header in view.
  wrap: css({ overflow: 'auto', maxHeight: '75vh' }),
  table: css({
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: theme.typography.bodySmall.fontSize,
    'th, td': {
      padding: theme.spacing(0.75, 1),
      borderBottom: `1px solid ${theme.colors.border.weak}`,
      textAlign: 'left',
      whiteSpace: 'nowrap',
      fontVariantNumeric: 'tabular-nums',
    },
    th: {
      color: theme.colors.text.secondary,
      fontWeight: theme.typography.fontWeightMedium,
      position: 'sticky',
      top: 0,
      zIndex: 1,
      background: theme.colors.background.primary,
      // Borders of collapsed tables do not follow a sticky header.
      borderBottom: 0,
      boxShadow: `inset 0 -1px 0 ${theme.colors.border.weak}`,
      userSelect: 'none',
    },
  }),
  sort: css({ ...textButton(theme), '&:hover': { color: theme.colors.text.primary } }),
  open: css(textButton(theme)),
  clickable: css({ cursor: 'pointer', '&:hover': { background: theme.colors.action.hover } }),
  empty: css({ padding: theme.spacing(2), color: theme.colors.text.secondary }),
});
