/**
 * Pure ownership & inverted-pricing rule helpers for Abhinava 2k26.
 *
 * Rules:
 * - Every team must win at least 2 PS (mandatory) and at most 3 PS (3rd optional).
 * - Every team must win at least 1 Gold and at most 2 Gold.
 * - Inverted base prices: Gold = 500, Silver = 1,000, Bronze = 1,500.
 * - Tier-aware reserve guard:
 *   - Gold-locked mandatory pick still needed -> reserve Gold base (500) per required Gold slot.
 *   - Gold quota already satisfied -> reserve highest base (Bronze = 1,500) per remaining
 *     mandatory slot so teams keep freedom to bid on Gold, Silver, or Bronze.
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

export function getDifficultyBasePrice(difficulty, config = null) {
  const diff = normalizeDifficulty(difficulty);
  const prices = config?.difficultyBasePrices || DEFAULT_DIFFICULTY_PRICES;
  const val = Number(prices[diff] ?? DEFAULT_DIFFICULTY_PRICES[diff]);
  return Number.isFinite(val) && val > 0 ? val : DEFAULT_DIFFICULTY_PRICES[diff];
}

export function getMinGoldPrice(config = null) {
  return getDifficultyBasePrice('Gold', config);
}

export function getMaxBasePrice(config = null) {
  return Math.max(
    getDifficultyBasePrice('Gold', config),
    getDifficultyBasePrice('Silver', config),
    getDifficultyBasePrice('Bronze', config)
  );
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

/**
 * Evaluates whether a team can legally win `lot` given ownership caps & purse guard.
 * Returns { allowed, code, reason, minReserveNeeded, maxSpendable }.
 */
export function evaluateBidEligibility({ wonProblems = [], lot, config, availableBudget, nextBid }) {
  const minTotal = Number(config?.minProblemsPerTeam ?? 2);
  const maxTotal = Number(config?.maxProblemsPerTeam ?? 3);
  const minGold = Number(config?.minGoldPerTeam ?? 1);
  const maxGold = Number(config?.maxGoldPerTeam ?? 2);
  const guardEnabled = config?.reserveBudgetGuard !== false;
  const goldBase = getMinGoldPrice(config);
  const maxBase = getMaxBasePrice(config);

  const owned = countTeamOwnership(wonProblems);
  const lotDiff = normalizeDifficulty(lot?.difficulty);

  if (owned.total >= maxTotal) {
    return {
      allowed: false,
      code: 'MAX_PROBLEMS_WON',
      reason: `Maximum of ${maxTotal} problem statements already won.`,
      minReserveNeeded: 0,
      maxSpendable: 0,
    };
  }

  if (lotDiff === 'Gold' && owned.gold >= maxGold) {
    return {
      allowed: false,
      code: 'MAX_GOLD_WON',
      reason: `Maximum of ${maxGold} Gold statements already won. Bid on Silver or Bronze instead.`,
      minReserveNeeded: 0,
      maxSpendable: availableBudget,
    };
  }

  const afterTotal = owned.total + 1;
  const afterGold = owned.gold + (lotDiff === 'Gold' ? 1 : 0);
  const remainingSlots = maxTotal - afterTotal;

  // If this bid fills the team's final allowed slot and they still have fewer Gold than required
  if (afterGold < minGold && remainingSlots < minGold - afterGold) {
    return {
      allowed: false,
      code: 'GOLD_REQUIRED',
      reason: `Mandatory rule: at least ${minGold} Gold required. Your remaining slot must be a Gold statement.`,
      minReserveNeeded: 0,
      maxSpendable: availableBudget,
    };
  }

  // Tier-aware reserve guard:
  // - If the team still needs mandatory Gold slot(s), reserve Gold base (500) per slot.
  // - For remaining non-Gold-locked mandatory slot(s), reserve highest base (Bronze = 1,500)
  //   so the team is not locked out of Silver/Bronze backups after winning Gold.
  const remainingMandatory = Math.max(0, minTotal - afterTotal);
  const stillNeedsGold = Math.max(0, minGold - afterGold);
  const flexibleMandatorySlots = Math.max(0, remainingMandatory - stillNeedsGold);
  const minReserveNeeded = guardEnabled
    ? stillNeedsGold * goldBase + flexibleMandatorySlots * maxBase
    : 0;
  const maxSpendable = Math.max(0, availableBudget - minReserveNeeded);

  if (availableBudget < nextBid) {
    return {
      allowed: false,
      code: 'INSUFFICIENT_BUDGET',
      reason: `Insufficient available credits (${availableBudget}) for bid of ${nextBid}.`,
      minReserveNeeded,
      maxSpendable,
    };
  }

  if (guardEnabled && nextBid > maxSpendable) {
    const reservePurpose =
      stillNeedsGold > 0 && flexibleMandatorySlots === 0
        ? 'for your mandatory Gold pick'
        : flexibleMandatorySlots > 0 && stillNeedsGold === 0
        ? 'so you can still bid on Gold, Silver, or Bronze'
        : 'for your remaining mandatory pick(s)';
    return {
      allowed: false,
      code: 'MANDATORY_RESERVE_GUARD',
      reason: `Keep at least ${minReserveNeeded.toLocaleString()} credits reserved ${reservePurpose} (max bid now: ${maxSpendable.toLocaleString()}).`,
      minReserveNeeded,
      maxSpendable,
    };
  }

  return {
    allowed: true,
    code: 'OK',
    reason: '',
    minReserveNeeded,
    maxSpendable,
  };
}
