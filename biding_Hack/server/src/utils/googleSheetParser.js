import { parseCsv } from './csv.js';
import { normalizeDifficulty, DEFAULT_DIFFICULTY_PRICES } from './ownershipRules.js';

export const DEFAULT_GOOGLE_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/14G6dT0nMNGeoGNBdZRwr9QxCHAqFZU9jG_WAtijsOvk/edit?gid=2002#gid=2002';

/**
 * Converts a Google Sheets view/edit URL into a direct CSV export URL.
 */
export function toGoogleSheetCsvUrl(inputUrl) {
  const url = String(inputUrl || '').trim();
  const idMatch = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!idMatch) {
    throw new Error('Invalid Google Sheets URL. Expected https://docs.google.com/spreadsheets/d/<ID>/...');
  }
  const sheetId = idMatch[1];
  const gidMatch = url.match(/[?&#]gid=(\d+)/);
  const gid = gidMatch ? gidMatch[1] : '0';
  return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`;
}

function parseSetNumber(setLabel) {
  const m = String(setLabel || '').match(/(\d+)/);
  return m ? Number(m[1]) : 99;
}

function parseMoney(raw, fallback) {
  const cleaned = String(raw ?? '').replace(/[^0-9.]/g, '');
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : fallback;
}

/**
 * Finds the real header row (skipping title/banner rows present in formatted Google Sheets)
 * and maps rows into structured Abhinava 2k26 Problem documents.
 */
export function parseProblemsFromSheetCsv(csvText) {
  const lines = String(csvText || '').replace(/^\uFEFF/, '').split(/\r?\n/);

  // Detect header row containing PS ID (or Problem ID)
  let headerLineIdx = 0;
  for (let i = 0; i < Math.min(lines.length, 10); i += 1) {
    const low = lines[i].toLowerCase();
    if (low.includes('ps id') || low.includes('problemid') || low.includes('problem id')) {
      headerLineIdx = i;
      break;
    }
  }

  const trimmedCsv = lines.slice(headerLineIdx).join('\n');
  const rows = parseCsv(trimmedCsv);
  if (rows.length === 0) {
    throw new Error('No problem statement rows found in sheet CSV.');
  }

  const parsed = [];
  const seen = new Set();

  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const problemId = String(r['ps id'] || r.problemid || r['problem id'] || r.id || '').trim();
    const displayName = String(
      r['display name'] || r.displayname || r.title || r.statement || ''
    ).trim();

    if (!problemId || !displayName) continue;
    const key = problemId.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const setLabel = String(r['set #'] || r.set || r.setlabel || 'Set 1').trim() || 'Set 1';
    const positionRaw = Number(String(r['position #'] || r.position || '').replace(/[^0-9]/g, ''));
    const position = Number.isFinite(positionRaw) && positionRaw > 0 ? positionRaw : i + 1;
    const domainTag = String(r.domain || r.domaintag || r.track || 'General').trim() || 'General';
    const difficulty = normalizeDifficulty(r.difficulty);
    const defaultPrice = DEFAULT_DIFFICULTY_PRICES[difficulty];
    const basePrice = parseMoney(r['base price'] || r.baseprice || r.basebid, defaultPrice);

    const statusRaw = String(r['auction status'] || r.pool || r.status || 'Active Pool')
      .trim()
      .toLowerCase();
    const pool = statusRaw.includes('reserve') || statusRaw.includes('vault') ? 'RESERVE' : 'ACTIVE';

    const realWorldScenario = String(
      r['real-world scenario'] || r.realworldscenario || r.scenario || ''
    ).trim();
    const researchGap = String(r['research gap'] || r.researchgap || '').trim();
    const evaluationBaseline = String(
      r['48-hour challenge & evaluation baseline'] ||
        r['evaluation baseline'] ||
        r.evaluationbaseline ||
        r.baseline ||
        ''
    ).trim();

    parsed.push({
      problemId,
      displayName,
      statement: displayName,
      setLabel,
      setNumber: parseSetNumber(setLabel),
      position,
      domainTag,
      difficulty,
      basePrice,
      pool,
      realWorldScenario,
      researchGap,
      evaluationBaseline,
    });
  }

  // Deterministic ordering by Set #, then Position #
  parsed.sort((a, b) => {
    if (a.setNumber !== b.setNumber) return a.setNumber - b.setNumber;
    return a.position - b.position;
  });

  return parsed.map((p, idx) => ({
    problemId: p.problemId,
    displayName: p.displayName,
    statement: p.statement,
    setLabel: p.setLabel,
    position: p.position,
    domainTag: p.domainTag,
    difficulty: p.difficulty,
    basePrice: p.basePrice,
    pool: p.pool,
    realWorldScenario: p.realWorldScenario,
    researchGap: p.researchGap,
    evaluationBaseline: p.evaluationBaseline,
    order: idx + 1,
  }));
}

export async function fetchProblemsFromGoogleSheet(sheetUrl = DEFAULT_GOOGLE_SHEET_URL) {
  const csvUrl = toGoogleSheetCsvUrl(sheetUrl);
  const res = await fetch(csvUrl, {
    headers: { 'User-Agent': 'Abhinava-HackBid/2.0' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Google Sheet (${res.status}). Ensure sharing is set to "Anyone with the link can view".`);
  }
  const text = await res.text();
  if (text.trimStart().startsWith('<!DOCTYPE html')) {
    throw new Error('Google Sheet returned HTML instead of CSV. Ensure link sharing is enabled ("Anyone with the link").');
  }
  return parseProblemsFromSheetCsv(text);
}
