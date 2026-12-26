import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import { Team } from '../models/Team.js';
import { AuctionConfig } from '../models/AuctionConfig.js';
import { Problem } from '../models/Problem.js';
import { BidLog } from '../models/BidLog.js';
import { AuditLog } from '../models/AuditLog.js';
import { DEFAULT_BID_SLABS } from '../utils/bidSlabs.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const ADJECTIVES = [
  'Quantum', 'Cyber', 'Hyper', 'Neon', 'Apex', 'Neural', 'Orbit', 'Solar', 'Pulse', 'Vertex',
  'Prism', 'Nova', 'Aether', 'Flux', 'Vector', 'Chrono', 'Titan', 'Vortex', 'Matrix', 'Zenith',
];
const NOUNS = [
  'Falcons', 'Kernels', 'Builders', 'Executors', 'Synthesizers',
  'Mavericks', 'Compilers', 'Pioneers', 'Architects', 'Sentinels',
];

function generatePasscode() {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

function generateTeamName(index) {
  const adj = ADJECTIVES[(index - 1) % ADJECTIVES.length];
  const noun = NOUNS[Math.floor((index - 1) / ADJECTIVES.length) % NOUNS.length];
  return `${adj} ${noun} ${String(index).padStart(2, '0')}`;
}

async function seed() {
  const mongoUri =
    process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/abhinava_hackbid?replicaSet=rs0';
  const masterPasscode = process.env.MASTER_PASSCODE || generatePasscode();
  const auctioneerPasscode = process.env.AUCTIONEER_PASSCODE || generatePasscode();
  const displayPasscode = process.env.DISPLAY_PASSCODE || generatePasscode();
  const teamCount = Math.min(200, Math.max(1, Number(process.env.DEFAULT_TEAM_COUNT || 70)));
  const defaultBudget = Number(process.env.DEFAULT_TOTAL_BUDGET || 10000);
  const defaultBaseBid = Number(process.env.DEFAULT_BASE_BID || 500);
  const sharedTeamPasscode = process.env.SHARED_TEAM_PASSCODE
    ? String(process.env.SHARED_TEAM_PASSCODE).trim()
    : '';
  const sharedPassHash = sharedTeamPasscode ? await bcrypt.hash(sharedTeamPasscode, 8) : null;

  await connectDB(mongoUri);

  console.log('[SEED] Clearing existing data...');
  await Promise.all([
    Team.deleteMany({}),
    AuctionConfig.deleteMany({}),
    Problem.deleteMany({}),
    BidLog.deleteMany({}),
    AuditLog.deleteMany({}),
  ]);

  await AuctionConfig.create({
    key: 'GLOBAL',
    eventTitle: 'Abhinava — ISTE VITB',
    totalBudget: defaultBudget,
    baseBidAmount: defaultBaseBid,
    bidIncrement: DEFAULT_BID_SLABS[0].increment,
    bidSlabs: DEFAULT_BID_SLABS.map((s) => ({ ...s })),
    timerSeconds: 15,
    timerMode: 'anti_snipe',
    bidExtensionSeconds: 8,
    requireAuctioneerConfirmation: true,
    minProblemsPerTeam: 2,
    maxProblemsPerTeam: 3,
    minGoldPerTeam: 1,
    maxGoldPerTeam: 2,
    reserveBudgetGuard: true,
    difficultyBasePrices: { Gold: 500, Silver: 1000, Bronze: 1500 },
    autoPilotEnabled: false,
    interLotCooldownSeconds: 10,
    autoCloseOnAllIgnored: true,
    rulesLocked: false,
  });

  const csvRows = ['role,teamId,teamName,passcode,totalBudget'];
  const docsToInsert = [];

  // 1. Super Admin (also accepts MASTER_PASSCODE)
  docsToInsert.push({
    teamId: 'MASTER',
    teamName: 'ISTE Super Admin',
    role: 'SUPER_ADMIN',
    passcodeHash: await bcrypt.hash(masterPasscode, 10),
    totalBudget: 0,
  });
  csvRows.push(`SUPER_ADMIN,MASTER,"ISTE Super Admin",${masterPasscode},0`);

  // 2. Auctioneer Co-Organizer
  docsToInsert.push({
    teamId: 'AUCTIONEER',
    teamName: 'Abhinava Auctioneer',
    role: 'AUCTIONEER',
    passcodeHash: await bcrypt.hash(auctioneerPasscode, 10),
    totalBudget: 0,
  });
  csvRows.push(`AUCTIONEER,AUCTIONEER,"Abhinava Auctioneer",${auctioneerPasscode},0`);

  // 3. Auditorium Projector Display (read-only)
  docsToInsert.push({
    teamId: 'STAGE',
    teamName: 'Auditorium Projector',
    role: 'DISPLAY',
    passcodeHash: await bcrypt.hash(displayPasscode, 10),
    totalBudget: 0,
  });
  csvRows.push(`DISPLAY,STAGE,"Auditorium Projector",${displayPasscode},0`);

  // 4. Participant Teams
  for (let i = 1; i <= teamCount; i += 1) {
    const teamId = `TEAM_${String(i).padStart(3, '0')}`;
    const teamName = generateTeamName(i);
    const passcode = sharedTeamPasscode || generatePasscode();
    const passcodeHash = sharedPassHash || (await bcrypt.hash(passcode, 8));

    docsToInsert.push({
      teamId,
      teamName,
      role: 'PARTICIPANT',
      passcodeHash,
      isVerified: true,
      verifiedBy: 'SEED',
      verifiedAt: new Date(),
      totalBudget: defaultBudget,
      spentBudget: 0,
      lockedBudget: 0,
      wonProblems: [],
    });

    csvRows.push(`PARTICIPANT,${teamId},"${teamName}",${passcode},${defaultBudget}`);
  }

  await Team.insertMany(docsToInsert);

  const outputPath = process.env.SEED_OUTPUT_PATH || path.resolve(__dirname, '../../seed-credentials.csv');
  try {
    fs.writeFileSync(outputPath, csvRows.join('\n'), 'utf8');
    console.log(`[SEED] Credentials CSV (gitignored!) written to: ${outputPath}`);
  } catch (err) {
    const fallbackPath = '/tmp/seed-credentials.csv';
    fs.writeFileSync(fallbackPath, csvRows.join('\n'), 'utf8');
    console.warn(`[SEED] Could not write to ${outputPath} (${err.code}); wrote to ${fallbackPath} instead.`);
  }

  console.log(`[SEED] Seeded MASTER (SUPER_ADMIN), AUCTIONEER, STAGE (DISPLAY), and ${teamCount} PARTICIPANT teams.`);
  console.log(`[SEED] Budget: ${defaultBudget} | Base Bid: ${defaultBaseBid} | IPL-style slabs enabled.`);

  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('[SEED] Failed:', err);
  process.exit(1);
});
