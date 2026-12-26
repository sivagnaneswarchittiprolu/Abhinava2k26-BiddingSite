export const SLAB_PRESETS = {
  SCALE_20000: {
    id: 'SCALE_20000',
    label: 'Recommended (20,000 Purse • Smooth Slabs)',
    description: '500→+50, 1k→+100, 2.5k→+200, 5k→+400, 10k→+750, 15k+→+1000',
    totalBudget: 20000,
    baseBidAmount: 500,
    bidIncrement: 50,
    bidSlabs: [
      { minBid: 500, maxBid: 1000, increment: 50 },
      { minBid: 1000, maxBid: 2500, increment: 100 },
      { minBid: 2500, maxBid: 5000, increment: 200 },
      { minBid: 5000, maxBid: 10000, increment: 400 },
      { minBid: 10000, maxBid: 15000, increment: 750 },
      { minBid: 15000, maxBid: null, increment: 1000 },
    ],
  },
  HIGH_RES_10000: {
    id: 'HIGH_RES_10000',
    label: 'Classic (10,000 Purse • Base 500)',
    description: '500→+50, 1k→+100, 2.5k→+250, 5k→+500, 8k+→+1000',
    totalBudget: 10000,
    baseBidAmount: 500,
    bidIncrement: 50,
    bidSlabs: [
      { minBid: 500, maxBid: 1000, increment: 50 },
      { minBid: 1000, maxBid: 2500, increment: 100 },
      { minBid: 2500, maxBid: 5000, increment: 250 },
      { minBid: 5000, maxBid: 8000, increment: 500 },
      { minBid: 8000, maxBid: null, increment: 1000 },
    ],
  },
  COMPACT_1000: {
    id: 'COMPACT_1000',
    label: 'Compact Scale (1,000 Purse • Base 100)',
    description: '100→+10, 200→+15, 350→+25, 500→+50, 800+→+75',
    totalBudget: 1000,
    baseBidAmount: 100,
    bidIncrement: 10,
    bidSlabs: [
      { minBid: 100, maxBid: 200, increment: 10 },
      { minBid: 200, maxBid: 350, increment: 15 },
      { minBid: 350, maxBid: 500, increment: 25 },
      { minBid: 500, maxBid: 800, increment: 50 },
      { minBid: 800, maxBid: null, increment: 75 },
    ],
  },
};

export const DEFAULT_BID_SLABS = SLAB_PRESETS.SCALE_20000.bidSlabs;

export function normalizeAndValidateSlabs(slabs) {
  if (!Array.isArray(slabs) || slabs.length === 0) {
    throw new Error('Provide at least one bid increment slab.');
  }

  const normalized = slabs
    .map((slab) => {
      const minBid = Number(slab.minBid);
      const maxBid =
        slab.maxBid === null || slab.maxBid === undefined || slab.maxBid === ''
          ? null
          : Number(slab.maxBid);
      const increment = Number(slab.increment);

      if (!Number.isFinite(minBid) || minBid < 0) {
        throw new Error(`Invalid slab minBid: ${slab.minBid}`);
      }
      if (maxBid !== null && (!Number.isFinite(maxBid) || maxBid <= minBid)) {
        throw new Error(`Slab maxBid (${slab.maxBid}) must be greater than minBid (${minBid}).`);
      }
      if (!Number.isFinite(increment) || increment < 1) {
        throw new Error(`Slab increment must be at least 1 (got ${slab.increment}).`);
      }
      return {
        minBid: Math.floor(minBid),
        maxBid: maxBid === null ? null : Math.floor(maxBid),
        increment: Math.floor(increment),
      };
    })
    .sort((a, b) => a.minBid - b.minBid);

  for (let i = 0; i < normalized.length - 1; i += 1) {
    const curr = normalized[i];
    const next = normalized[i + 1];
    if (curr.maxBid === null) {
      throw new Error(`Open-ended slab starting at ${curr.minBid} must be the last slab.`);
    }
    if (curr.maxBid > next.minBid) {
      throw new Error(
        `Overlapping bid slabs detected between [${curr.minBid}, ${curr.maxBid}) and [${next.minBid}, ${next.maxBid ?? '∞'}).`
      );
    }
  }

  return normalized;
}

export function getSortedSlabs(config) {
  const slabs = Array.isArray(config?.bidSlabs) ? config.bidSlabs : [];
  return [...slabs].sort((a, b) => a.minBid - b.minBid);
}

export function getSlabForBid(currentBid, config) {
  const slabs = getSortedSlabs(config);
  if (slabs.length === 0) {
    return {
      minBid: 0,
      maxBid: null,
      increment: Math.max(1, Number(config?.bidIncrement || 50)),
      nextThreshold: null,
      nextIncrement: null,
    };
  }

  const bid = Number(currentBid || 0);
  let idx = slabs.findIndex(
    (s) => bid >= s.minBid && (s.maxBid === null || bid < s.maxBid)
  );

  if (idx === -1) {
    idx = bid < slabs[0].minBid ? 0 : slabs.length - 1;
  }

  const active = slabs[idx];
  const upcoming = idx < slabs.length - 1 ? slabs[idx + 1] : null;

  return {
    minBid: active.minBid,
    maxBid: active.maxBid,
    increment: active.increment,
    nextThreshold: upcoming ? upcoming.minBid : active.maxBid,
    nextIncrement: upcoming ? upcoming.increment : null,
  };
}

export function getIncrementForBid(currentBid, config) {
  return getSlabForBid(currentBid, config).increment;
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
  return lot.currentBid + getIncrementForBid(lot.currentBid, config);
}

export function computeNextEndsAt({ currentEndsAt, config, nowMs = Date.now() }) {
  const timerMs = Math.max(5, Number(config?.timerSeconds || 15)) * 1000;
  const extensionMs = Math.max(3, Number(config?.bidExtensionSeconds || 8)) * 1000;
  const mode = config?.timerMode || 'anti_snipe';

  if (mode === 'full_reset' || !currentEndsAt) {
    return new Date(nowMs + timerMs);
  }

  const existingEndMs = new Date(currentEndsAt).getTime();
  const remainingMs = Math.max(0, existingEndMs - nowMs);
  if (remainingMs < extensionMs) {
    return new Date(nowMs + extensionMs);
  }
  return new Date(existingEndMs);
}

export function simulateBidSequence(config, maxSteps = 20, maxBid = null) {
  const base = Math.max(1, Number(config?.baseBidAmount || 500));
  const steps = [{ step: 1, bid: base, increment: 0, slabLabel: 'Opening Base' }];
  let current = base;

  for (let i = 2; i <= maxSteps; i += 1) {
    const slab = getSlabForBid(current, config);
    const next = current + slab.increment;
    if (maxBid !== null && next > maxBid) break;
    steps.push({
      step: i,
      bid: next,
      increment: slab.increment,
      slabLabel: slab.maxBid === null ? `${slab.minBid}+` : `${slab.minBid}–${slab.maxBid - 1}`,
    });
    current = next;
  }
  return steps;
}
