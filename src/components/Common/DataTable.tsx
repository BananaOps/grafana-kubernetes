import React, { useMemo, useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Icon, useStyles2 } from '@grafana/ui';

export interface Column<T> {
  id: string;
  header: string;
  render: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number | undefined;
  align?: 'left' | 'right';
  width?: string | number;
}

/** Minimal sortable table, rows are clickable. */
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
    <div className={s.wrap}>
      <table className={s.table}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.id}
                style={{ width: c.width, textAlign: c.align }}
                className={cx(c.sortValue && s.sortable)}
                onClick={() =>
                  c.sortValue && setSort({ id: c.id, desc: sort?.id === c.id ? !sort.desc : c.align === 'right' })
                }
                aria-sort={sort?.id === c.id ? (sort.desc ? 'descending' : 'ascending') : undefined}
              >
                {c.header}
                {sort?.id === c.id && <Icon name={sort.desc ? 'arrow-down' : 'arrow-up'} size="xs" />}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, maxRows).map((r) => (
            <tr key={rowKey(r)} className={cx(onRowClick && s.clickable)} onClick={() => onRowClick?.(r)}>
              {columns.map((c) => (
                <td key={c.id} style={{ textAlign: c.align }}>
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <div className={s.empty}>Nothing matches the current filters.</div>}
      {rows.length > maxRows && (
        <div className={s.empty}>
          Showing {maxRows} of {rows.length} rows — narrow the filters.
        </div>
      )}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrap: css({ overflowX: 'auto' }),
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
      background: theme.colors.background.primary,
      userSelect: 'none',
    },
  }),
  sortable: css({ cursor: 'pointer', '&:hover': { color: theme.colors.text.primary } }),
  clickable: css({ cursor: 'pointer', '&:hover': { background: theme.colors.action.hover } }),
  empty: css({ padding: theme.spacing(2), color: theme.colors.text.secondary }),
});
