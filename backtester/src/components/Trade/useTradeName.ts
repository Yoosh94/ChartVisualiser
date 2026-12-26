import { useStore } from '../../store/useStore';
import type { Trade } from '../../types';
import { openTrades, tradeLabel } from '../../utils/openTrades';
import { playbookNameOf } from '../../utils/playbookStore';

/** An open trade's name, as its label on the charts has it. */
export function useTradeName(): (trade: Trade) => string {
  const trades = useStore(s => s.trades);
  const playbooks = useStore(s => s.playbooks);
  const open = openTrades(trades);
  return trade => tradeLabel(
    trade, playbookNameOf(trade, playbooks), open.length > 1 ? open.findIndex(t => t.uid === trade.uid) + 1 : undefined);
}
