import { expect, it } from 'vitest';
import { keepInWindow } from './popupPosition';

const view = { width: 1000, height: 800 };
const box = { width: 560, height: 300 };

it.each([
  ['leaves a box that is inside', { x: 100, y: 50 }, { x: 100, y: 50 }],
  ['stops at the top and left edges', { x: -40, y: -1 }, { x: 0, y: 0 }],
  ['stops at the bottom and right edges', { x: 900, y: 790 }, { x: 440, y: 500 }],
])('%s', (_, point, expected) => {
  expect(keepInWindow(point, box, view)).toEqual(expected);
});

it('starts a box bigger than the window at the edge', () => {
  expect(keepInWindow({ x: 20, y: 30 }, box, { width: 400, height: 200 })).toEqual({ x: 0, y: 0 });
});
