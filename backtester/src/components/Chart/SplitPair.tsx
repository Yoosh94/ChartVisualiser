// Two charts, side by side or one above the other, with a line between them that is dragged to size them.
// With one chart it has all the room, and stays the same element when a second one joins it.

import { useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { draggedShare, firstSize, LINE, SMALLEST_CHART } from '../../utils/chartSizes';

interface Props {
  /** 'row' puts them side by side, 'column' one above the other. */
  direction: 'row' | 'column';
  /** How much of the room the first has. */
  share: number;
  onShare: (share: number) => void;
  first: ReactNode;
  second?: ReactNode;
}

const cell: CSSProperties = { display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, overflow: 'hidden' };

export default function SplitPair({ direction, share, onShare, first, second }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const across = direction === 'row';
  const smallest = across ? SMALLEST_CHART.width : SMALLEST_CHART.height;
  // Null until measured. The charts wait for it: one set up at another size fits its history to that size.
  const [size, setSize] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const roomOf = (element: HTMLElement) => (across ? element.clientWidth : element.clientHeight) - LINE;

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const read = () => setSize(across ? element.clientWidth : element.clientHeight);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, [across]);

  const room = (size ?? 0) - LINE;
  const firstPixels = room > 0 ? firstSize(share, room, smallest) : null;

  const drag = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !box.current) return;
    event.preventDefault();
    const element = box.current;
    const pointer = (e: { clientX: number; clientY: number }) => (across ? e.clientX : e.clientY);
    const line = event.currentTarget.getBoundingClientRect();
    // Where on the line it was taken, so that it does not jump under the pointer.
    const held = pointer(event) - (across ? line.left : line.top);
    const onMove = (e: MouseEvent) => {
      const { left, top } = element.getBoundingClientRect();
      const next = draggedShare(pointer(e) - held - (across ? left : top), roomOf(element), smallest);
      if (next !== null) onShare(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      setDragging(false);
    };
    document.body.style.cursor = across ? 'col-resize' : 'row-resize';
    setDragging(true);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div ref={box} style={{ ...cell, flex: 1, flexDirection: direction }}>
      <div style={{ ...cell, flex: !second ? '1 1 0' : firstPixels === null ? `${share} 1 0` : `0 0 ${firstPixels}px` }}>
        {size !== null && first}
      </div>
      {second && (
        <>
          <div
            role="separator" aria-orientation={across ? 'vertical' : 'horizontal'}
            aria-label={across ? 'Size the left and right charts' : 'Size the stacked charts'}
            onMouseDown={drag}
            style={{
              flex: `0 0 ${LINE}px`, cursor: across ? 'col-resize' : 'row-resize',
              background: dragging ? '#4a9eff' : '#222',
            }}
          />
          <div style={{ ...cell, flex: firstPixels === null ? `${1 - share} 1 0` : '1 1 0' }}>{size !== null && second}</div>
        </>
      )}
    </div>
  );
}
