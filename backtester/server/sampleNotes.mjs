// Made-up notes for the check of 20 notes, when fewer have been saved.

const entry = [
  'Traded a 15-minute breakdown into a 30-minute supply area',
  'Price swept the Asia low and closed back inside, long from the demand zone',
  'London open breakout of the overnight range, retest held',
  'Fade of the weekly gap, rejection wick on the 3-minute',
  'Trend continuation: pullback to the 1-hour EMA and a higher low',
  'Double top under yesterday\'s high, short on the neckline break',
  'News spike into 4-hour resistance, sold the first lower high',
  'Opening range breakout on the 5-minute with volume',
  'Bought the retest of a broken daily level, a bit late',
  'No clear setup, entered because price was running',
];
const exit = [
  'Reached the supply zone, closed early',
  'Stopped out on a wick, the idea was still right',
  'Took half at 2R and let the rest run to target',
  'Moved the stop to breakeven too soon and was taken out',
  'Target hit without any drawdown',
  'Closed before the news, did not want to hold through it',
  'Panicked on a red candle and got out, felt anxious',
  'Held to the London close and exited by time',
  'Momentum faded at the demand zone, closed by hand',
  'Full stop loss, the breakout failed',
];

export const SAMPLE_NOTES = entry.flatMap((text, i) => [{ side: 'entry', text }, { side: 'exit', text: exit[i] }]);
