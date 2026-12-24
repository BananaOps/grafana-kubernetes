import { nextIndex } from './useRoving';

describe('nextIndex', () => {
  it('moves inside a grid', () => {
    expect(nextIndex('ArrowRight', 0, 10, 4)).toBe(1);
    expect(nextIndex('ArrowLeft', 5, 10, 4)).toBe(4);
    expect(nextIndex('ArrowDown', 1, 10, 4)).toBe(5);
    expect(nextIndex('ArrowUp', 5, 10, 4)).toBe(1);
    expect(nextIndex('Home', 5, 10, 4)).toBe(0);
    expect(nextIndex('End', 5, 10, 4)).toBe(9);
  });

  it('stays put at the edges and ignores other keys', () => {
    expect(nextIndex('ArrowLeft', 0, 10, 4)).toBeUndefined();
    expect(nextIndex('ArrowUp', 2, 10, 4)).toBeUndefined();
    expect(nextIndex('ArrowDown', 8, 10, 4)).toBeUndefined();
    expect(nextIndex('ArrowRight', 9, 10, 4)).toBeUndefined();
    expect(nextIndex('Enter', 1, 10, 4)).toBeUndefined();
  });
});
