import { formatPct, ratio, sumDefined } from './format';

describe('sumDefined', () => {
  it('ignores missing values', () => {
    expect(sumDefined([1, undefined, 2, NaN])).toBe(3);
    expect(sumDefined([0, undefined])).toBe(0);
  });

  it('does not turn missing data into zero', () => {
    expect(sumDefined([undefined, undefined])).toBeUndefined();
    expect(sumDefined([])).toBeUndefined();
    expect(formatPct(ratio(sumDefined([undefined]), 4))).toBe('–');
  });
});
