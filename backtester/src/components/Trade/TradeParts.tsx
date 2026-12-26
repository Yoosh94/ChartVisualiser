// The entries and exits of one trade, shown where a trade is expanded. It draws the trade it is given, so
// one seen as of the replay time shows nothing later.

import type { CSSProperties } from 'react';
import { useStore } from '../../store/useStore';
import type { Trade } from '../../types';
import { formatInZone } from '../../utils/timezone';

// Narrow enough for the trade panel.
const cell: CSSProperties = { padding: '2px 6px 2px 0', textAlign: 'left', whiteSpace: 'nowrap', verticalAlign: 'top' };
const head: CSSProperties = { ...cell, color: '#a0a0a0', fontWeight: 600 };

const NAMES = { entry: 'Entry', reentry: 'Addition', partial_exit: 'Partial exit', final_exit: 'Exit' };
const signed = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;

export default function TradeParts({ trade }: { trade: Trade }) {
  const zone = useStore((s) => s.displayTimezoneZone);
  if (!trade.legs?.length) return null;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table aria-label="Entries and exits" style={{ borderCollapse: 'collapse', fontSize: 11, margin: '6px 0' }}>
        <thead>
          <tr>
            {[['Part'], ['Price'], ['Size'], ['Stop', 'The entry\'s stop when it filled'], ['Profit', 'Points']].map(([name, hint]) => (
              <th key={name} title={hint} style={head}>{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {trade.legs.map((leg, i) => {
            const isEntry = leg.type === 'entry' || leg.type === 'reentry';
            return (
              <tr key={i}>
                <td style={cell}>
                  <div style={{ fontWeight: 600 }}>{NAMES[leg.type]}</div>
                  <div style={{ color: '#a0a0a0' }}>{formatInZone(leg.time, zone, true)}</div>
                </td>
                <td style={cell}>{leg.price.toFixed(2)}</td>
                <td style={cell}>{leg.size.toFixed(2)}</td>
                <td style={cell}>{isEntry ? leg.stop?.toFixed(2) ?? '—' : ''}</td>
                <td style={{ ...cell, color: (leg.pnl ?? 0) >= 0 ? '#4ade80' : '#f87171' }}>{isEntry || leg.pnl === undefined ? '' : signed(leg.pnl)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
