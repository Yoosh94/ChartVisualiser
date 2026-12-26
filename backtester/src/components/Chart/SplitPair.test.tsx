import { act, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SplitPair from './SplitPair';

/** Reports the width of its cell when it is first set up, which is when a chart fits its history to it. */
function Chart({ onSetUp }: { onSetUp: (basis: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { onSetUp(box.current!.parentElement!.style.flexBasis); }, [onSetUp]);
  return <div ref={box} />;
}

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('sets up a chart at the size it is shown at, not at its share of a smaller window', () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(580);
  const onSetUp = vi.fn();
  const root = createRoot(document.createElement('div'));

  act(() => root.render(
    <SplitPair direction="row" share={0.2} onShare={() => {}} first={<Chart onSetUp={onSetUp} />} second={<div />} />,
  ));

  expect(onSetUp.mock.calls).toEqual([['270px']]);   // a fifth of the room is below the smallest
  act(() => root.unmount());
});
