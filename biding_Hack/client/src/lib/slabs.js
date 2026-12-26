/**
 * Shared client-side IPL-style bid slab helpers (mirrors server/src/utils/bidSlabs.js).
 */
export const DEFAULT_SLAB_PRESETS = [
  {
    id: 'SCALE_20000',
    label: 'Recommended (20,000 Purse • Smooth)',
    description: '500→+50, 1k→+100, 2.5k→+200, 5k→+400, 10k→+750, 15k+→+1000',
    totalBudget: 20000,
    baseBidAmount: 500,
    bidSlabs: [
      { minBid: 500, maxBid: 1000, increment: 50 },
      { minBid: 1000, maxBid: 2500, increment: 100 },
      { minBid: 2500, maxBid: 5000, increment: 200 },
      { minBid: 5000, maxBid: 10000, increment: 400 },
      { minBid: 10000, maxBid: 15000, increment: 750 },
      { minBid: 15000, maxBid: null, increment: 1000 },
    ],
  },
  {
    id: 'HIGH_RES_10000',
    label: 'Classic (10,000 Purse • Base 500)',
    description: '500→+50, 1k→+100, 2.5k→+250, 5k→+500, 8k+→+1000',
    totalBudget: 10000,
    baseBidAmount: 500,
    bidSlabs: [
      { minBid: 500, maxBid: 1000, increment: 50 },
      { minBid: 1000, maxBid: 2500, increment: 100 },
      { minBid: 2500, maxBid: 5000, increment: 250 },
      { minBid: 5000, maxBid: 8000, increment: 500 },
      { minBid: 8000, maxBid: null, increment: 1000 },
    ],
  },
];

export function getSortedSlabs(config) {
  return [...(config?.bidSlabs || [])].sort((a, b) => a.minBid - b.minBid);
}

export function getSlabForBid(currentBid, config) {
  const slabs = getSortedSlabs(config);
  if (slabs.length === 0) {
    return {
      minBid: 0,
      maxBid: null,
      increment: Math.max(1, Number(config?.bidIncrement || 10)),
      nextThreshold: null,
      nextIncrement: null,
    };
  }
  const bid = Number(currentBid || 0);
  let idx = slabs.findIndex((s) => bid >= s.minBid && (s.maxBid === null || bid < s.maxBid));
  if (idx === -1) idx = bid < slabs[0].minBid ? 0 : slabs.length - 1;
  const active = slabs[idx];
  const upcoming = idx < slabs.length - 1 ? slabs[idx + 1] : null;
  return {
    ...active,
    nextThreshold: upcoming ? upcoming.minBid : active.maxBid,
    nextIncrement: upcoming ? upcoming.increment : null,
  };
}

export function getEffectiveBaseBid(lot, config) {
  if (lot && typeof lot.baseBidOverride === 'number' && lot.baseBidOverride > 0) {
    return lot.baseBidOverride;
  }
  if (lot && typeof lot.basePrice === 'number' && lot.basePrice > 0) {
    return lot.basePrice;
  }
  if (lot?.difficulty && config?.difficultyBasePrices?.[lot.difficulty]) {
    return Number(config.difficultyBasePrices[lot.difficulty]);
  }
  return Math.max(1, Number(config?.baseBidAmount || 500));
}

export function getNextBidAmount(lot, config) {
  if (!lot || !lot.leadingTeamId || !lot.currentBid || lot.currentBid <= 0) {
    return getEffectiveBaseBid(lot, config);
  }
  return lot.currentBid + getSlabForBid(lot.currentBid, config).increment;
}

export function simulateBidSequence(config, maxSteps = 18) {
  const base = Math.max(1, Number(config?.baseBidAmount || 500));
  const steps = [{ step: 1, bid: base, increment: 0, label: 'Base' }];
  let current = base;
  for (let i = 2; i <= maxSteps; i += 1) {
    const slab = getSlabForBid(current, config);
    const next = current + slab.increment;
    steps.push({ step: i, bid: next, increment: slab.increment, label: `+${slab.increment}` });
    current = next;
  }
  return steps;
}
