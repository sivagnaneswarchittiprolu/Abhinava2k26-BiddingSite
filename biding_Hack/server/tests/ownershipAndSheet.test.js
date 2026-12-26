import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateBidEligibility,
  getDifficultyBasePrice,
  normalizeDifficulty,
} from '../src/utils/ownershipRules.js';
import { parseProblemsFromSheetCsv, toGoogleSheetCsvUrl } from '../src/utils/googleSheetParser.js';

const cfg = {
  minProblemsPerTeam: 2,
  maxProblemsPerTeam: 3,
  minGoldPerTeam: 1,
  maxGoldPerTeam: 2,
  difficultyBasePrices: { Gold: 500, Silver: 1000, Bronze: 1500 },
  reserveBudgetGuard: true,
};

test('Inverted base prices: Gold 500, Silver 1000, Bronze 1500', () => {
  assert.equal(getDifficultyBasePrice('Gold', cfg), 500);
  assert.equal(getDifficultyBasePrice('Silver', cfg), 1000);
  assert.equal(getDifficultyBasePrice('Bronze', cfg), 1500);
  assert.equal(normalizeDifficulty('s'), 'Silver');
});

test('Ownership cap blocks 4th statement and 3rd Gold', () => {
  const threeWon = [{ difficulty: 'Gold' }, { difficulty: 'Silver' }, { difficulty: 'Bronze' }];
  assert.equal(
    evaluateBidEligibility({ wonProblems: threeWon, lot: { difficulty: 'Gold' }, config: cfg, availableBudget: 5000, nextBid: 500 }).code,
    'MAX_PROBLEMS_WON'
  );

  const twoGold = [{ difficulty: 'Gold' }, { difficulty: 'Gold' }];
  assert.equal(
    evaluateBidEligibility({ wonProblems: twoGold, lot: { difficulty: 'Gold' }, config: cfg, availableBudget: 5000, nextBid: 500 }).code,
    'MAX_GOLD_WON'
  );
  // 2 Gold can still win a Bronze or Silver as their 3rd!
  assert.equal(
    evaluateBidEligibility({ wonProblems: twoGold, lot: { difficulty: 'Bronze' }, config: cfg, availableBudget: 5000, nextBid: 1500 }).allowed,
    true
  );
});

test('Mandatory 1 Gold rule forces final 3rd slot to be Gold when team holds 0 Gold', () => {
  const noGold = [{ difficulty: 'Silver' }, { difficulty: 'Bronze' }];
  const tryBronze = evaluateBidEligibility({
    wonProblems: noGold,
    lot: { difficulty: 'Bronze' },
    config: cfg,
    availableBudget: 5000,
    nextBid: 1500,
  });
  assert.equal(tryBronze.allowed, false);
  assert.equal(tryBronze.code, 'GOLD_REQUIRED');

  const tryGold = evaluateBidEligibility({
    wonProblems: noGold,
    lot: { difficulty: 'Gold' },
    config: cfg,
    availableBudget: 500,
    nextBid: 500,
  });
  assert.equal(tryGold.allowed, true);
});

test('Minimum reserve purse guard protects remaining mandatory picks', () => {
  // Team has 0 won, 10000 available -> winning 1st PS leaves 1 mandatory slot (needs >= 500 left)
  const tooHigh = evaluateBidEligibility({
    wonProblems: [],
    lot: { difficulty: 'Bronze' },
    config: cfg,
    availableBudget: 10000,
    nextBid: 9600,
  });
  assert.equal(tooHigh.allowed, false);
  assert.equal(tooHigh.code, 'MANDATORY_RESERVE_GUARD');
  assert.equal(tooHigh.minReserveNeeded, 500);
  assert.equal(tooHigh.maxSpendable, 9500);

  const ok = evaluateBidEligibility({
    wonProblems: [],
    lot: { difficulty: 'Bronze' },
    config: cfg,
    availableBudget: 10000,
    nextBid: 9500,
  });
  assert.equal(ok.allowed, true);
});

test('toGoogleSheetCsvUrl converts edit URL with gid into CSV export URL', () => {
  const url = toGoogleSheetCsvUrl(
    'https://docs.google.com/spreadsheets/d/14G6dT0nMNGeoGNBdZRwr9QxCHAqFZU9jG_WAtijsOvk/edit?gid=2002#gid=2002'
  );
  assert.equal(
    url,
    'https://docs.google.com/spreadsheets/d/14G6dT0nMNGeoGNBdZRwr9QxCHAqFZU9jG_WAtijsOvk/export?format=csv&gid=2002'
  );
});

test('parseProblemsFromSheetCsv skips banner rows, strips commas, splits Active vs Reserve', () => {
  const sample = [
    'Banner row 1,,,,,,,,,,',
    'Banner row 2,,,,,,,,,,',
    'Set #,Position #,PS ID,Display Name,Domain,Difficulty,Base Price,Auction Status,Real-World Scenario,Research Gap,48-Hour Challenge & Evaluation Baseline',
    'Set 1,1,ABH26-CYB-G01,Cross-Chain Tracer,Cybersecurity,Gold,500,Active Pool,"Scenario A","Gap A","Eval A"',
    'Set 5,2,ABH26-IOT-B02,Smart Valve,"IoT, Edge",Bronze,"1,500",Reserve Vault,"Scenario B","Gap B","Eval B"',
  ].join('\n');

  const parsed = parseProblemsFromSheetCsv(sample);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].pool, 'ACTIVE');
  assert.equal(parsed[0].basePrice, 500);
  assert.equal(parsed[0].realWorldScenario, 'Scenario A');
  assert.equal(parsed[1].pool, 'RESERVE');
  assert.equal(parsed[1].basePrice, 1500);
  assert.equal(parsed[1].difficulty, 'Bronze');
  assert.equal(parsed[1].domainTag, 'IoT, Edge');
});
