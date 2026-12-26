// What the user fills in to start a backtest, and what is wrong with it.

/** The answers as typed. */
export interface BacktestForm {
  name: string;
  symbol: string;
  /** YYYY-MM-DD */
  startDate: string;
  /** US dollars per lot, round trip. */
  commission: string;
  /** What 1R is worth, in US dollars. */
  riskAmount: string;
}

/** What to correct in the form, or null. Whether there are prices is checked once they are loaded. */
export function formProblem(form: BacktestForm): string | null {
  if (!form.name.trim()) return 'Enter a name.';
  if (!form.symbol) return 'Choose an instrument.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.startDate)) return 'Enter a start date.';
  if (!form.commission.trim() || !Number.isFinite(Number(form.commission))) return 'Enter the commission as a number. Use 0 for none.';
  if (Number(form.commission) < 0) return 'The commission cannot be below zero.';
  return riskAmountProblem(Number(form.riskAmount));
}

export function riskAmountProblem(amount: number): string | null {
  return Number.isFinite(amount) && amount > 0 ? null : 'Enter what 1R is worth in US dollars, above zero.';
}

export const noPricesFrom = (date: string) => `There are no prices on or after ${date}. Choose an earlier start date.`;
