// A stand-in for one chart, so that the draft on it can be drawn and dragged: jsdom has no canvas.
// Prices are drawn as in chartScale.ts, on a pane 600 wide and 400 high.
import type { ComponentProps } from 'react';
import DraftBox from '../components/Chart/DraftBox';
import { priceAtY, yOf } from './chartScale';

export function FakeChartDraft({ chartId = 'main', isPrimary = true }: { chartId?: string; isPrimary?: boolean }) {
  const container = document.createElement('div');
  Object.defineProperty(container, 'clientHeight', { value: 400 });
  const chart = { timeScale: () => ({ width: () => 600, height: () => 26 }), applyOptions: () => {} };
  const series = { priceToCoordinate: yOf, coordinateToPrice: priceAtY };
  const props = {
    chartRef: { current: chart }, seriesRef: { current: series }, containerRef: { current: container }, chartId, isPrimary,
  } as unknown as ComponentProps<typeof DraftBox>;
  return <div data-chart={chartId}><DraftBox {...props} /></div>;
}
