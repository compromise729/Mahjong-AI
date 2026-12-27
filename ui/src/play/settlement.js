// Keep the ledger's total and exclusions. On an equal multiplier, prefer
// the structural pattern, then the first matching bonus in rule order.
export function settlementPattern(value) {
  const base = {name:value.name, multiplier:value.patternMultiplier};
  const factors = base.multiplier === 1 && value.bonuses.length
    ? value.bonuses : [base, ...value.bonuses];
  const label = factor => factor.name === '根' && value.appliedRoots > 1
    ? `${value.appliedRoots}根` : factor.name;
  const highest = factors.reduce((best, factor) => factor.multiplier > best.multiplier ? factor : best);
  const details = factors.map(factor => `${label(factor)}×${factor.multiplier}`).join('、');
  return {name:label(highest), details:details + (value.capped ? `，${value.multiplier}倍封顶` : '')};
}
