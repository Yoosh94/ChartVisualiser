// Where a pop-up the user has dragged sits, in pixels from the top left of the window.

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }

/** The point moved by as little as keeps the whole box in the window. A box too big for it starts at the edge. */
export function keepInWindow(point: Point, box: Size, view: Size): Point {
  const within = (at: number, room: number) => Math.max(0, Math.min(at, room));
  return { x: within(point.x, view.width - box.width), y: within(point.y, view.height - box.height) };
}
