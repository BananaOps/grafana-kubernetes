import React from 'react';
import { css } from '@emotion/css';
import { RadioButtonGroup, useStyles2 } from '@grafana/ui';

/** Exclusive filter with counts. Scrolls sideways when the options do not fit. */
export function PillFilter<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; count?: number }>;
  onChange: (v: T) => void;
}) {
  const s = useStyles2(getStyles);
  return (
    <div className={s}>
      <RadioButtonGroup
        aria-label={label}
        value={value}
        onChange={onChange}
        options={options.map((o) => ({
          value: o.value,
          label: o.count === undefined ? o.label : `${o.label} (${o.count})`,
        }))}
      />
    </div>
  );
}

// Room for the focus ring, which `overflow` would cut.
const getStyles = () =>
  css({
    overflowX: 'auto',
    maxWidth: 'calc(100% + 6px)',
    padding: 3,
    margin: -3,
    // Scroll rather than let the group shrink and cut its labels.
    '&& > div': { maxWidth: 'none' },
    '&& > div > div': { flexShrink: 0 },
  });
