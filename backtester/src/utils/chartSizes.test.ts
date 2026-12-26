import { describe, expect, it } from 'vitest';
import { draggedShare, firstSize, SMALLEST_CHART } from './chartSizes';

const { width } = SMALLEST_CHART;

describe('the size limits of charts', () => {
  it('follows the pointer between the limits', () => {
    expect(draggedShare(400, 1000, width)).toBe(0.4);
    expect(draggedShare(650, 1000, width)).toBe(0.65);
  });

  it('stops a drag at the smallest size, at both ends', () => {
    expect(draggedShare(-50, 1000, width)).toBe(0.27);
    expect(draggedShare(5000, 1000, width)).toBe(0.73);
  });

  it('keeps the share as the room changes, except where a chart would be too small', () => {
    expect(firstSize(0.3, 2000, width)).toBe(600);
    expect(firstSize(0.3, 1200, width)).toBe(360);
    expect(firstSize(0.3, 700, width)).toBe(270);
    expect(firstSize(0.8, 700, width)).toBe(430);
  });

  it('shows both at half when they cannot both be the smallest size, then the share again', () => {
    expect(firstSize(0.8, 400, width)).toBe(200);
    expect(firstSize(0.8, 2000, width)).toBe(1600);
  });

  it('sizes nothing while there is too little room', () => {
    expect(draggedShare(100, 500, width)).toBeNull();
  });
});
