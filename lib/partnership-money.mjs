// All values are integer cents. At the contract limit, cents * 10,000 is < 2^53.
const DENOMINATOR = 10_000;
const MAX_CENTS = 100_000_000_000;

// Largest remainders, with invitation order as a stable tie-breaker.
export function splitCents(total, shares) {
  if (!Number.isSafeInteger(total) || total < 0 || total > MAX_CENTS ||
      shares.some(({bps}) => !Number.isInteger(bps) || bps < 0) ||
      shares.reduce((sum, row) => sum + row.bps, 0) !== DENOMINATOR)
    throw new RangeError('请核对合伙金额与分配比例。');
  const pieces = shares.map(({bps}) => Math.floor(total * bps / DENOMINATOR));
  const missing = total - pieces.reduce((sum, cents) => sum + cents, 0);
  const ranked = shares.map(({bps}, i) => ({i, remainder: total * bps % DENOMINATOR}))
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  for (const {i} of ranked.slice(0, missing)) pieces[i]++;
  return pieces;
}

// Apply rounding against accumulated spend, never rewrite prior payables. Limit each
// participant to their accepted budget even for many one-cent charges. The capped
// allocation can differ from a fresh proportional split by a rounding cent.
export function splitExpense(amount, spent, budget, shares, committed) {
  if (spent + amount > budget || !Number.isSafeInteger(amount) || amount <= 0 ||
      !Number.isSafeInteger(spent) || spent < 0 || committed.length !== shares.length ||
      committed.some(c => !Number.isSafeInteger(c) || c < 0) ||
      committed.reduce((sum, c) => sum + c, 0) !== spent)
    throw new RangeError('请核对已分摊的合伙费用。');
  const caps = splitCents(budget, shares).map((c, i) => c - committed[i]);
  if (caps.some(c => c < 0)) throw new RangeError('合伙费用已超过约定上限。');
  const values = shares.map(({bps}, i) =>
    Math.min(caps[i], Math.floor(amount * bps / DENOMINATOR)));
  let missing = amount - values.reduce((sum, c) => sum + c, 0);
  while (missing > 0) {
    const ranked = shares.map(({bps}, i) => ({
      i, balance: (spent + amount) * bps - (committed[i] + values[i]) * DENOMINATOR
    })).filter(({i}) => values[i] < caps[i]).sort((a, b) => b.balance - a.balance || a.i - b.i);
    for (const {i} of ranked.slice(0, missing)) {
      values[i]++;
      missing--;
    }
  }
  return values;
}
