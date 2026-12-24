import React, { useState } from 'react';

/** Marks the elements that arrow keys move between. */
export const ROVING_ITEM = 'data-roving-item';

/** Index reached from `index` with a key in a grid of `cols` columns, undefined when the key does not apply. */
export function nextIndex(key: string, index: number, count: number, cols = count): number | undefined {
  const target = {
    ArrowLeft: index - 1,
    ArrowRight: index + 1,
    ArrowUp: index - cols,
    ArrowDown: index + cols,
    Home: 0,
    End: count - 1,
  }[key];
  return target !== undefined && target !== index && target >= 0 && target < count ? target : undefined;
}

/**
 * One tab stop for a whole group of cells, arrow keys to move inside it, so
 * that thousands of pods do not mean thousands of tab stops.
 * The handlers live on the container: Grafana's Tooltip replaces those of its child.
 */
export function useRoving(ids: string[], cols?: number) {
  const [active, setActive] = useState<string>();
  const tabStop = active !== undefined && ids.includes(active) ? active : ids[0];

  return {
    itemProps: (id: string) => ({ [ROVING_ITEM]: id, tabIndex: id === tabStop ? 0 : -1 }),
    groupProps: {
      onFocus: (e: React.FocusEvent<Element>) => {
        const id = e.target.getAttribute(ROVING_ITEM);
        if (id !== null) {
          setActive(id);
        }
      },
      onKeyDown: (e: React.KeyboardEvent<Element>) => {
        const id = (e.target as Element).getAttribute(ROVING_ITEM);
        if (id === null || e.altKey || e.ctrlKey || e.metaKey) {
          return;
        }
        const next = nextIndex(e.key, ids.indexOf(id), ids.length, cols);
        if (next !== undefined) {
          e.preventDefault();
          e.currentTarget.querySelectorAll<HTMLElement | SVGElement>(`[${ROVING_ITEM}]`)[next]?.focus();
        }
      },
    },
  };
}
