/**
 * Client-side mirror of server/src/utils/ownershipRules.js.
 */
export const DEFAULT_DIFFICULTY_PRICES = {
  Gold: 500,
  Silver: 1000,
  Bronze: 1500,
};

export function normalizeDifficulty(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'silver' || s === 's') return 'Silver';
  if (s === 'bronze' || s === 'b') return 'Bronze';
  return 'Gold';
}

export function countTeamOwnership(wonProblems = []) {
  const list = Array.isArray(wonProblems) ? wonProblems : [];
  let gold = 0;
  let silver = 0;
  let bronze = 0;
  for (const p of list) {
    const diff = normalizeDifficulty(p?.difficulty);
    if (diff === 'Gold') gold += 1;
    else if (diff === 'Silver') silver += 1;
    else bronze += 1;
  }
  return { total: list.length, gold, silver, bronze };
}

export function evaluateBidEligibility({ wonProblems = [], lot, config, availableBudget, nextBid }) {
  const minTotal = Number(config?.minProblemsPerTeam ?? 2);
  const maxTotal = Number(config?.maxProblemsPerTeam ?? 3);
  const minGold = Number(config?.minGoldPerTeam ?? 1);
  const maxGold = Number(config?.maxGoldPerTeam ?? 2);
  const guardEnabled = config?.reserveBudgetGuard !== false;
  const goldBase = Number(config?.difficultyBasePrices?.Gold ?? 500);
  const silverBase = Number(config?.difficultyBasePrices?.Silver ?? 1000);
  const bronzeBase = Number(config?.difficultyBasePrices?.Bronze ?? 1500);
  const maxBase = Math.max(goldBase, silverBase, bronzeBase);

  const owned = countTeamOwnership(wonProblems);
  const lotDiff = normalizeDifficulty(lot?.difficulty);

  if (owned.total >= maxTotal) {
    return { allowed: false, code: 'MAX_PROBLEMS_WON', reason: `Max ${maxTotal} statements won`, minReserveNeeded: 0, maxSpendable: 0 };
  }
  if (lotDiff === 'Gold' && owned.gold >= maxGold) {
    return { allowed: false, code: 'MAX_GOLD_WON', reason: `Max ${maxGold} Gold won — pick Silver/Bronze`, minReserveNeeded: 0, maxSpendable: availableBudget };
  }

  const afterTotal = owned.total + 1;
  const afterGold = owned.gold + (lotDiff === 'Gold' ? 1 : 0);
  const remainingSlots = maxTotal - afterTotal;
  if (afterGold < minGold && remainingSlots < minGold - afterGold) {
    return { allowed: false, code: 'GOLD_REQUIRED', reason: 'Final slot must be Gold (min 1 Gold required)', minReserveNeeded: 0, maxSpendable: availableBudget };
  }

  const remainingMandatory = Math.max(0, minTotal - afterTotal);
  const stillNeedsGold = Math.max(0, minGold - afterGold);
  const flexibleMandatorySlots = Math.max(0, remainingMandatory - stillNeedsGold);
  const minReserveNeeded = guardEnabled
    ? stillNeedsGold * goldBase + flexibleMandatorySlots * maxBase
    : 0;
  const maxSpendable = Math.max(0, availableBudget - minReserveNeeded);

  if (availableBudget < nextBid) {
    return { allowed: false, code: 'INSUFFICIENT_BUDGET', reason: `Need ${nextBid.toLocaleString()} credits`, minReserveNeeded, maxSpendable };
  }
  if (guardEnabled && nextBid > maxSpendable) {
    const reservePurpose =
      stillNeedsGold > 0 && flexibleMandatorySlots === 0
        ? 'for mandatory Gold'
        : flexibleMandatorySlots > 0 && stillNeedsGold === 0
        ? 'for G/S/B backup'
        : 'for mandatory pick(s)';
    return {
      allowed: false,
      code: 'MANDATORY_RESERVE_GUARD',
      reason: `Reserve ${minReserveNeeded.toLocaleString()} ${reservePurpose} (max ${maxSpendable.toLocaleString()})`,
      minReserveNeeded,
      maxSpendable,
    };
  }
  return { allowed: true, code: 'OK', reason: '', minReserveNeeded, maxSpendable };
}
