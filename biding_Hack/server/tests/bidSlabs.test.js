import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SLAB_PRESETS,
  DEFAULT_BID_SLABS,
  getIncrementForBid,
  getNextBidAmount,
  getSlabForBid,
  normalizeAndValidateSlabs,
  computeNextEndsAt,
  simulateBidSequence,
} from '../src/utils/bidSlabs.js';

const highResConfig = {
  baseBidAmount: 500,
  bidIncrement: 50,
  bidSlabs: DEFAULT_BID_SLABS,
  timerSeconds: 30,
  timerMode: 'anti_snipe',
  bidExtensionSeconds: 10,
};

test('Default 20,000-scale smooth IPL slabs match 500→+50, 1k→+100, 2.5k→+200, 5k→+400, 10k→+750, 15k+→+1000', () => {
  assert.equal(getIncrementForBid(500, highResConfig), 50);
  assert.equal(getIncrementForBid(950, highResConfig), 50);
  assert.equal(getIncrementForBid(1000, highResConfig), 100);
  assert.equal(getIncrementForBid(2400, highResConfig), 100);
  assert.equal(getIncrementForBid(2500, highResConfig), 200);
  assert.equal(getIncrementForBid(4999, highResConfig), 200);
  assert.equal(getIncrementForBid(5000, highResConfig), 400);
  assert.equal(getIncrementForBid(9999, highResConfig), 400);
  assert.equal(getIncrementForBid(10000, highResConfig), 750);
  assert.equal(getIncrementForBid(14999, highResConfig), 750);
  assert.equal(getIncrementForBid(15000, highResConfig), 1000);
  assert.equal(getIncrementForBid(20000, highResConfig), 1000);
});

const compactConfig = {
  baseBidAmount: 100,
  bidIncrement: 10,
  bidSlabs: SLAB_PRESETS.COMPACT_1000.bidSlabs,
  timerSeconds: 30,
  timerMode: 'anti_snipe',
  bidExtensionSeconds: 10,
};

test('IPL-style compact slab increments match 100 -> +10, 200 -> +15, 350 -> +25, 500 -> +50, 800 -> +75', () => {
  assert.equal(getIncrementForBid(100, compactConfig), 10);
  assert.equal(getIncrementForBid(190, compactConfig), 10);
  assert.equal(getIncrementForBid(200, compactConfig), 15);
  assert.equal(getIncrementForBid(345, compactConfig), 15);
  assert.equal(getIncrementForBid(350, compactConfig), 25);
  assert.equal(getIncrementForBid(499, compactConfig), 25);
  assert.equal(getIncrementForBid(500, compactConfig), 50);
  assert.equal(getIncrementForBid(799, compactConfig), 50);
  assert.equal(getIncrementForBid(800, compactConfig), 75);
  assert.equal(getIncrementForBid(1200, compactConfig), 75);
});

test('getNextBidAmount uses opening baseBid (or override) when no bids placed', () => {
  assert.equal(getNextBidAmount({ currentBid: 0, leadingTeamId: null }, compactConfig), 100);
  assert.equal(
    getNextBidAmount({ currentBid: 0, leadingTeamId: null, baseBidOverride: 250 }, compactConfig),
    250
  );
  assert.equal(
    getNextBidAmount({ currentBid: 190, leadingTeamId: 'TEAM_001' }, compactConfig),
    200
  );
  assert.equal(
    getNextBidAmount({ currentBid: 200, leadingTeamId: 'TEAM_002' }, compactConfig),
    215
  );
});

test('getSlabForBid exposes upcoming threshold metadata', () => {
  const slab = getSlabForBid(180, compactConfig);
  assert.equal(slab.increment, 10);
  assert.equal(slab.nextThreshold, 200);
  assert.equal(slab.nextIncrement, 15);

  const topSlab = getSlabForBid(900, compactConfig);
  assert.equal(topSlab.increment, 75);
  assert.equal(topSlab.nextIncrement, null);
});

test('normalizeAndValidateSlabs rejects overlapping or out-of-order open slabs', () => {
  assert.throws(() =>
    normalizeAndValidateSlabs([
      { minBid: 100, maxBid: 250, increment: 10 },
      { minBid: 200, maxBid: 400, increment: 15 },
    ])
  );
  assert.throws(() =>
    normalizeAndValidateSlabs([
      { minBid: 100, maxBid: null, increment: 10 },
      { minBid: 200, maxBid: 400, increment: 15 },
    ])
  );
  const valid = normalizeAndValidateSlabs([
    { minBid: 200, maxBid: null, increment: 20 },
    { minBid: 100, maxBid: 200, increment: 10 },
  ]);
  assert.equal(valid[0].minBid, 100);
  assert.equal(valid[1].minBid, 200);
});

test('computeNextEndsAt applies anti-snipe floor extension only when remaining < extension', () => {
  const now = 1_000_000;
  // Plenty of time left (22s > 10s) -> keep original endsAt
  const keep = computeNextEndsAt({
    currentEndsAt: new Date(now + 22_000),
    config: compactConfig,
    nowMs: now,
  });
  assert.equal(keep.getTime(), now + 22_000);

  // Less than 10s left (4s < 10s) -> extend to now + 10s
  const extend = computeNextEndsAt({
    currentEndsAt: new Date(now + 4_000),
    config: compactConfig,
    nowMs: now,
  });
  assert.equal(extend.getTime(), now + 10_000);

  // full_reset mode always resets to full timerSeconds
  const reset = computeNextEndsAt({
    currentEndsAt: new Date(now + 22_000),
    config: { ...compactConfig, timerMode: 'full_reset' },
    nowMs: now,
  });
  assert.equal(reset.getTime(), now + 30_000);
});

test('simulateBidSequence produces smooth ascending steps', () => {
  const seq = simulateBidSequence(compactConfig, 15);
  assert.equal(seq[0].bid, 100);
  assert.equal(seq[1].bid, 110);
  assert.equal(seq[10].bid, 200);
  assert.equal(seq[11].bid, 215);
  assert.equal(seq[11].increment, 15);
});
