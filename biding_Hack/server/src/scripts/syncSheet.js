import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import { Problem } from '../models/Problem.js';
import { getOrCreateConfig } from '../models/AuctionConfig.js';
import { fetchProblemsFromGoogleSheet, DEFAULT_GOOGLE_SHEET_URL } from '../utils/googleSheetParser.js';

async function run() {
  const mongoUri =
    process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/abhinava_hackbid?replicaSet=rs0';
  const sheetUrl = process.env.GOOGLE_SHEET_URL || DEFAULT_GOOGLE_SHEET_URL;

  await connectDB(mongoUri);
  const config = await getOrCreateConfig();
  config.sheetUrl = sheetUrl;
  await config.save();

  console.log(`[SYNC] Fetching problems from Google Sheet...`);
  const items = await fetchProblemsFromGoogleSheet(sheetUrl);

  const existing = await Problem.find({ problemId: { $in: items.map((i) => i.problemId) } })
    .select('problemId status')
    .lean();
  const statusMap = new Map(existing.map((e) => [e.problemId, e.status]));

  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  for (const item of items) {
    const st = statusMap.get(item.problemId);
    if (st && st !== 'PENDING') {
      skipped += 1;
      continue;
    }
    if (st) updated += 1;
    else inserted += 1;

    await Problem.updateOne(
      { problemId: item.problemId },
      { $set: { ...item, status: 'PENDING' } },
      { upsert: true }
    );
  }

  const activeCount = await Problem.countDocuments({ pool: 'ACTIVE' });
  const reserveCount = await Problem.countDocuments({ pool: 'RESERVE' });
  console.log(`[SYNC] Done! Inserted=${inserted} Updated=${updated} Skipped(non-PENDING)=${skipped}`);
  console.log(`[SYNC] Totals in DB: Active Pool=${activeCount} | Reserve Vault=${reserveCount}`);
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('[SYNC] Failed:', err);
  process.exit(1);
});
