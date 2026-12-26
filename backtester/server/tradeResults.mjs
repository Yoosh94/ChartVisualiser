// What a trade is worth, worked out from its list of actions. Every result the app shows comes from here,
// in the browser and on the server (which converts trades saved before they had a list). No I/O.
// Types: tradeResults.d.mts.
//
// R: each entry risks some number of R against its own stop when it filled. An exit earns that risk, times
// the share of the entry it closes, times its price move over the distance to that stop. So the size of a
// trade and a stop moved later change nothing.

/** The most Max RR and Potential Max RR can be. */
export const MAX_RR_CAP = 20;

/** Sent with every save of trades, so that the server can refuse a page that does not keep their actions. */
export const TRADE_FORMAT = 3;

/** Sizes, points and R are rounded here, so that adding up parts leaves no float dust behind. */
const round = (x) => Math.round(x * 1e8) / 1e8;

/** How far a price is in the trade's favour. */
const move = (direction, from, to) => (direction === 'long' ? to - from : from - to);

const isEntry = (a) => a.type === 'filled' || a.type === 'added';
const isExit = (a) => a.type === 'partlyClosed' || a.type === 'closed';

/**
 * The R that one point of price is worth on one unit of an entry's size. An entry whose stop is at its own
 * price has no distance to measure, and counts as the first entry does.
 */
function rPerPointOf(entry, first, direction) {
  const distance = move(direction, entry.stop, entry.price);
  if (distance !== 0 && entry.size > 0) return entry.risk / (entry.size * distance);
  return entry === first ? 0 : rPerPointOf(first, first, direction);
}

/**
 * Whether any entry has a stop of its own: an addition made with one, or a move of one entry's stop. Without
 * either, the trade's `stopLoss` is the stop of every entry, also where a converted trade's list does not
 * hold the move that put it there.
 */
export const hasOwnStops = (trade) =>
  (trade.actions ?? []).some((a) => a.own || (a.type === 'stopMoved' && a.entry !== undefined));

/**
 * A trade's entries, each with what is still `open` of it and the stop it has now (`liveStop`), and its
 * exits, each with its profit in points and its R. An exit takes from the entry it names (its place among
 * the entries), else from the oldest. `own` false gives every entry the trade's stop.
 */
export function partsOf(trade, own = hasOwnStops(trade)) {
  const { direction } = trade;
  const entries = [];
  const exits = [];
  for (const action of trade.actions ?? []) {
    if (isEntry(action)) {
      const entry = { ...action, open: action.size, liveStop: action.stop };
      entry.rPerPoint = rPerPointOf(entry, entries[0] ?? entry, direction);
      entries.push(entry);
    } else if (isExit(action)) {
      let left = action.size;
      let pnl = 0;
      let r = 0;
      for (const entry of action.entry === undefined ? entries : [entries[action.entry]]) {
        const size = Math.min(left, entry?.open ?? 0);
        if (size <= 0) continue;
        const gain = move(direction, entry.price, action.price) * size;
        pnl += gain;
        r += gain * entry.rPerPoint;
        entry.open = round(entry.open - size);
        left = round(left - size);
      }
      exits.push({ ...action, pnl: round(pnl), r: round(r) });
    } else if (action.type === 'stopMoved') {
      // Without a name it moves the stop of every entry there is by then.
      for (const entry of action.entry === undefined ? entries : [entries[action.entry]]) {
        if (entry) entry.liveStop = action.price;
      }
    }
  }
  if (!own) for (const entry of entries) entry.liveStop = trade.stopLoss;
  return { entries, exits };
}

/**
 * The R an entry risks when none was chosen: the first risks 1R, and a later one in proportion to what it
 * can lose, so that the trade's result stays its profit over the first risk.
 */
export function riskOfEntry(trade, price, stop, size) {
  const first = (trade.actions ?? []).find(isEntry);
  if (!first) return 1;
  const firstLoss = first.size * move(trade.direction, first.stop, first.price);
  return firstLoss === 0 ? 0 : round(first.risk * size * move(trade.direction, stop, price) / firstLoss);
}

/** Max RR: each entry's best price, weighted by the R it risks. Undefined when no best price is known. */
function maxRROf(entries, direction) {
  if (!entries.some((e) => e.best !== undefined)) return undefined;
  const sum = entries.reduce((total, e) =>
    total + (e.best === undefined ? 0 : Math.max(0, move(direction, e.price, e.best)) * e.size * e.rPerPoint), 0);
  return Math.min(round(sum), MAX_RR_CAP);
}

/** The R of what is still open, if it were closed at a price. */
export function openR(trade, price) {
  return round(partsOf(trade).entries.reduce((sum, e) => sum + move(trade.direction, e.price, price) * e.open * e.rPerPoint, 0));
}

const average = (parts, sizeOf) => {
  const size = parts.reduce((sum, p) => sum + sizeOf(p), 0);
  return size > 0 ? round(parts.reduce((sum, p) => sum + p.price * sizeOf(p), 0) / size) : undefined;
};

const RESULTS = ['pnl', 'pnlPercent', 'riskReward', 'rMultiple', 'weightedExitPrice', 'exitPrice', 'exitTime', 'duration'];

/**
 * The trade with everything that follows from its actions: status, sizes, legs and results. A trade not
 * yet filled has none of the latter.
 */
export function withResults(trade) {
  const actions = trade.actions ?? [];
  const { entries, exits } = partsOf(trade);
  const out = { ...trade };
  for (const field of RESULTS) delete out[field];
  const cancelled = actions.some((a) => a.type === 'cancelled');
  if (entries.length === 0) {
    return { ...out, status: cancelled ? 'cancelled' : 'pending', legs: [], realizedPnl: 0 };
  }

  const currentSize = round(entries.reduce((sum, e) => sum + e.open, 0));
  const realizedPnl = round(exits.reduce((sum, e) => sum + e.pnl, 0));
  const first = entries[0];
  let left = round(entries.reduce((sum, e) => sum + e.size, 0));
  // Legs are in the order things happened; an exit is final when nothing is open after it.
  const legs = actions.filter((a) => isEntry(a) || isExit(a)).map((action) => {
    const { type, time, price, size, comment } = action;
    const leg = { time, price, size, ...(comment !== undefined && { comment }) };
    if (isEntry(action)) {
      return { type: type === 'filled' ? 'entry' : 'reentry', ...leg, stop: action.stop, risk: action.risk };
    }
    const exit = exits.shift();
    left = round(left - size);
    return { leg, exit };
  });
  let open = 0;
  for (let i = 0; i < legs.length; i++) {
    const item = legs[i];
    if (!item.exit) { open = round(open + item.size); continue; }
    open = round(open - item.leg.size);
    legs[i] = { type: open <= 0 ? 'final_exit' : 'partial_exit', ...item.leg, pnl: item.exit.pnl, rMultiple: item.exit.r };
  }

  Object.assign(out, {
    status: currentSize > 0 ? 'active' : 'closed',
    entryTime: first.time,
    entryPrice: first.price,
    initialStopLoss: first.stop,
    initialSize: first.size,
    currentSize,
    legs,
    realizedPnl,
    // What is open, or for a closed trade all it ever held.
    weightedEntryPrice: average(entries, (e) => (currentSize > 0 ? e.open : e.size)) ?? first.price,
  });
  // With stops of their own, the trade's stop is that of the oldest entry still open.
  const oldest = entries.find((e) => e.open > 0);
  if (oldest && hasOwnStops(trade)) out.stopLoss = oldest.liveStop;
  const maxRR = maxRROf(entries, trade.direction);
  if (maxRR !== undefined) out.maxRR = maxRR;

  const done = legs.filter((l) => l.type === 'partial_exit' || l.type === 'final_exit');
  if (done.length > 0) {
    const rMultiple = round(done.reduce((sum, l) => sum + l.rMultiple, 0));
    const cost = entries.reduce((sum, e) => sum + e.price * e.size, 0);
    Object.assign(out, {
      pnl: realizedPnl,
      rMultiple,
      riskReward: Math.abs(rMultiple),
      pnlPercent: cost > 0 ? (realizedPnl / cost) * 100 : 0,
      weightedExitPrice: average(done, (l) => l.size),
    });
  }
  if (currentSize <= 0 && done.length > 0) {
    const last = done[done.length - 1];
    Object.assign(out, { exitPrice: last.price, exitTime: last.time, duration: last.time - first.time });
  }
  return out;
}

/**
 * A trade saved before trades kept their actions, with a list made from what it did keep: the same entries
 * and exits, and its first stop for every entry. When a stop or target was moved is not known, so its list
 * holds the first values and the trade itself the last. A trade that has a list is returned as it is.
 */
export function convertTrade(trade) {
  if (trade.actions) return trade;
  const stop = trade.initialStopLoss ?? trade.stopLoss;
  const size = trade.initialSize ?? 1;
  let legs = trade.legs ?? [];
  const traded = trade.status === 'active' || trade.status === 'closed';
  if (legs.length === 0 && traded) {
    legs = [{ type: 'entry', time: trade.entryTime, price: trade.entryPrice, size }];
    if (trade.status === 'closed' && trade.exitPrice !== undefined) {
      legs.push({ type: 'final_exit', time: trade.exitTime ?? trade.entryTime, price: trade.exitPrice, size });
    }
  }

  // A last exit that left no more than 0.001 open closed the trade and was saved with the size typed, so
  // the last exit of a closed trade takes everything still open.
  const lastExit = trade.status === 'closed' ? legs.findLastIndex((l) => l.type !== 'entry' && l.type !== 'reentry') : -1;
  if (lastExit >= 0) {
    const open = round(legs.reduce((sum, l, i) => (i === lastExit ? sum
      : sum + (l.type === 'entry' || l.type === 'reentry' ? l.size : -l.size)), 0));
    if (open > 0) legs = legs.with(lastExit, { ...legs[lastExit], size: open });
  }

  const actions = [{
    type: 'placed', time: trade.entryTime, price: trade.entryPrice, size, stop,
    ...(trade.takeProfit !== undefined && { target: trade.takeProfit }),
  }];
  // The furthest price in the trade's favour is all that was kept of the way there.
  const excursion = trade.maxFavorableExcursion;
  let best;
  for (const leg of legs) {
    const { type, time, price, comment } = leg;
    const note = comment !== undefined && { comment };
    if (type === 'entry' || type === 'reentry') {
      if (best === undefined && excursion > 0) best = trade.direction === 'long' ? price + excursion : price - excursion;
      actions.push({
        type: actions.some(isEntry) ? 'added' : 'filled', time, price, size: leg.size, stop,
        risk: riskOfEntry({ ...trade, actions }, price, stop, leg.size),
        ...(best !== undefined && { best }), ...note,
      });
    } else {
      actions.push({ type: type === 'final_exit' ? 'closed' : 'partlyClosed', time, price, size: leg.size, ...note });
    }
  }
  if (trade.status === 'cancelled') actions.push({ type: 'cancelled', time: trade.entryTime });

  const converted = { ...trade, actions };
  // Results are worked out again only where the list says enough: an exit for a closed trade.
  if (!actions.some(isEntry) || (trade.status === 'closed' && !actions.some(isExit))) return converted;
  const result = withResults(converted);
  return { ...result, initialStopLoss: stop };
}
