/**
 * Synthetic Load Test for Abhinava HackBid
 * Usage:
 *   BASE_URL=http://localhost:5000 CREDS_CSV=./seed-credentials.csv node src/scripts/loadTest.js
 */
import fs from 'fs';
import { io } from 'socket.io-client';
import { parseCsv } from '../utils/csv.js';

const BASE_URL = process.env.BASE_URL || 'http://localhost:5000';
const CREDS_CSV = process.env.CREDS_CSV || './seed-credentials.csv';
const MAX_TEAMS = Number(process.env.LOAD_TEAMS || 70);
const DURATION_MS = Number(process.env.DURATION_MS || 20_000);

async function login(teamId, passcode) {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ teamId, passcode }),
  });
  if (!res.ok) throw new Error(`Login failed for ${teamId}: ${res.status}`);
  return res.json();
}

async function run() {
  if (!fs.existsSync(CREDS_CSV)) {
    console.error(`Missing credentials CSV at ${CREDS_CSV}. Run npm run seed first.`);
    process.exit(1);
  }
  const rows = parseCsv(fs.readFileSync(CREDS_CSV, 'utf8'))
    .filter((r) => r.role === 'PARTICIPANT')
    .slice(0, MAX_TEAMS);

  console.log(`[LOADTEST] Logging in ${rows.length} teams against ${BASE_URL}...`);
  const sessions = await Promise.all(
    rows.map((r) => login(r.teamid, r.passcode).then((d) => ({ ...d, teamId: r.teamid })))
  );

  let connected = 0;
  let bidsSent = 0;
  let bidsOk = 0;
  const latencies = [];
  const sockets = [];

  for (const s of sessions) {
    const socket = io(BASE_URL, {
      auth: { token: s.token },
      transports: ['websocket'],
      reconnection: false,
    });
    socket.on('connect', () => {
      connected += 1;
    });
    sockets.push({ socket, teamId: s.teamId });
  }

  await new Promise((r) => setTimeout(r, 1500));
  console.log(`[LOADTEST] Connected sockets: ${connected}/${sessions.length}`);

  const interval = setInterval(() => {
    const pick = sockets[Math.floor(Math.random() * sockets.length)];
    const start = Date.now();
    bidsSent += 1;
    pick.socket.emit('bid:place', {}, (ack) => {
      latencies.push(Date.now() - start);
      if (ack?.ok) bidsOk += 1;
    });
  }, 120);

  await new Promise((r) => setTimeout(r, DURATION_MS));
  clearInterval(interval);
  sockets.forEach(({ socket }) => socket.disconnect());

  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.5)] ?? 0;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? 0;
  const p99 = latencies[Math.floor(latencies.length * 0.99)] ?? 0;

  console.log(`[LOADTEST] Done in ${DURATION_MS / 1000}s`);
  console.log(`  Bids sent: ${bidsSent} | Accepted: ${bidsOk}`);
  console.log(`  Ack latency p50=${p50}ms p95=${p95}ms p99=${p99}ms`);
}

run().catch((err) => {
  console.error('[LOADTEST] Failed:', err);
  process.exit(1);
});
