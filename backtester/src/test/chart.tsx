// A stand-in for one chart, so that the draft or trade on it can be drawn and dragged: jsdom has no canvas.
// Prices are drawn as in chartScale.ts, on a pane 600 wide and 400 high unless a
// width is given.
import type { ComponentProps } from 'react';
import DraftBox from '../components/Chart/DraftBox';
import TradeHandles from '../components/Chart/TradeHandles';
import TradeLabels from '../components/Chart/TradeLabels';
import { priceAtY, yOf } from './chartScale';

export function FakeChart({ chartId = 'main', isPrimary = true, width = 600 }: {
  chartId?: string; isPrimary?: boolean; width?: number;
}) {
  const container = document.createElement('div');
  Object.defineProperty(container, 'clientHeight', { value: 400 });
  const chart = { timeScale: () => ({ width: () => width, height: () => 26 }), applyOptions: () => {} };
  const series = { priceToCoordinate: yOf, coordinateToPrice: priceAtY };
  const props = {
    chartRef: { current: chart }, seriesRef: { current: series }, containerRef: { current: container }, chartId, isPrimary,
  } as unknown as ComponentProps<typeof DraftBox>;
  return (
    <div data-chart={chartId}>
      <TradeHandles chartRef={props.chartRef} seriesRef={props.seriesRef} containerRef={props.containerRef} />
      <TradeLabels chartRef={props.chartRef} seriesRef={props.seriesRef} containerRef={props.containerRef} chartId={chartId} />
      <DraftBox {...props} />
    </div>
  );
}
