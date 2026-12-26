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

test('Tier-aware reserve guard reserves 1500 after Gold and 500 when Gold is still needed', () => {
  // 0 won, 20000 available -> bidding on GOLD first satisfies Gold quota, so reserve 1500 (Bronze base)
  const goldTooHigh = evaluateBidEligibility({
    wonProblems: [],
    lot: { difficulty: 'Gold' },
    config: cfg,
    availableBudget: 20000,
    nextBid: 18550,
  });
  assert.equal(goldTooHigh.allowed, false);
  assert.equal(goldTooHigh.code, 'MANDATORY_RESERVE_GUARD');
  assert.equal(goldTooHigh.minReserveNeeded, 1500);
  assert.equal(goldTooHigh.maxSpendable, 18500);

  const goldOk = evaluateBidEligibility({
    wonProblems: [],
    lot: { difficulty: 'Gold' },
    config: cfg,
    availableBudget: 20000,
    nextBid: 18500,
  });
  assert.equal(goldOk.allowed, true);

  // 0 won, 20000 available -> bidding on SILVER/BRONZE first still needs 1 mandatory Gold (reserve 500)
  const bronzeTooHigh = evaluateBidEligibility({
    wonProblems: [],
    lot: { difficulty: 'Bronze' },
    config: cfg,
    availableBudget: 20000,
    nextBid: 19600,
  });
  assert.equal(bronzeTooHigh.allowed, false);
  assert.equal(bronzeTooHigh.code, 'MANDATORY_RESERVE_GUARD');
  assert.equal(bronzeTooHigh.minReserveNeeded, 500);
  assert.equal(bronzeTooHigh.maxSpendable, 19500);

  const bronzeOk = evaluateBidEligibility({
    wonProblems: [],
    lot: { difficulty: 'Bronze' },
    config: cfg,
    availableBudget: 20000,
    nextBid: 19500,
  });
  assert.equal(bronzeOk.allowed, true);

  // Holding 1 non-Gold, bidding on 2nd Silver -> still needs 1 mandatory Gold for 3rd slot (reserve 500)
  const secondSilverTooHigh = evaluateBidEligibility({
    wonProblems: [{ difficulty: 'Bronze' }],
    lot: { difficulty: 'Silver' },
    config: cfg,
    availableBudget: 5000,
    nextBid: 4600,
  });
  assert.equal(secondSilverTooHigh.allowed, false);
  assert.equal(secondSilverTooHigh.minReserveNeeded, 500);
  assert.equal(secondSilverTooHigh.maxSpendable, 4500);

  // Holding 1 Gold, bidding on 2nd PS (any tier) -> quota met, reserve 0
  const secondAfterGold = evaluateBidEligibility({
    wonProblems: [{ difficulty: 'Gold' }],
    lot: { difficulty: 'Bronze' },
    config: cfg,
    availableBudget: 5000,
    nextBid: 5000,
  });
  assert.equal(secondAfterGold.allowed, true);
  assert.equal(secondAfterGold.minReserveNeeded, 0);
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
