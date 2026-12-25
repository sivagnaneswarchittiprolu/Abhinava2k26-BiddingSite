import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeCsvCell, parseCsv } from '../src/utils/csv.js';

test('escapeCsvCell neutralizes Excel formula injection', () => {
  assert.equal(escapeCsvCell('=CMD|"/C calc"!A0'), '"\'=CMD|""/C calc""!A0"');
  assert.equal(escapeCsvCell('+SUM(A1:A2)'), '"\'+SUM(A1:A2)"');
  assert.equal(escapeCsvCell('-100'), '"\'-100"');
  assert.equal(escapeCsvCell('@hack'), '"\'@hack"');
  assert.equal(escapeCsvCell('Normal Team'), '"Normal Team"');
});

test('parseCsv handles quoted commas and BOM', () => {
  const raw = '\uFEFFteamId,teamName,totalBudget\nTEAM_001,"Alpha, Inc.",1200\nTEAM_002,Beta,950';
  const rows = parseCsv(raw);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].teamid, 'TEAM_001');
  assert.equal(rows[0].teamname, 'Alpha, Inc.');
  assert.equal(rows[0].totalbudget, '1200');
  assert.equal(rows[1].teamname, 'Beta');
});
