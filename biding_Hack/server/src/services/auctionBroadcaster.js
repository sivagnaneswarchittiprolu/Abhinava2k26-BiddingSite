import { Problem } from '../models/Problem.js';
import {
  maskTeamId,
  maskTeamName,
  sanitizePublicConfig,
  sanitizePublicBid,
} from '../utils/privacy.js';

export const PUBLIC_QUEUE_FIELDS =
  '-_id problemId displayName statement setLabel position domainTag difficulty basePrice baseBidOverride status order roundNumber currentBid leadingTeamId leadingTeamName winningTeamId winningTeamName winningBid';

export const WON_BRIEF_FIELDS =
  '-_id problemId displayName statement setLabel position domainTag difficulty basePrice winningBid realWorldScenario researchGap evaluationBaseline';

/**
 * Strips locked brief fields (realWorldScenario, researchGap, evaluationBaseline),
 * raw MongoDB _id, and ignoredTeams so participants NEVER receive spoilers or
 * rival-team metadata before winning.
 *
 * When maskIdentities=true (participants), leading/winning team IDs and names
 * are replaced with deterministic HMAC aliases (BID-XXXXXX / Bidder XXXXXX).
 */
export function sanitizePublicLot(lot, { maskIdentities = true, viewerTeamId = null } = {}) {
  if (!lot) return null;
  const obj = typeof lot.toObject === 'function' ? lot.toObject() : lot;
  const ignoredArr = Array.isArray(obj.ignoredTeams) ? obj.ignoredTeams : [];
  const hasIgnored = viewerTeamId ? ignoredArr.includes(viewerTeamId) : false;

  return {
    problemId: obj.problemId,
    displayName: obj.displayName || obj.statement,
    statement: obj.displayName || obj.statement,
    setLabel: obj.setLabel || 'Set 1',
    position: obj.position || 0,
    domainTag: obj.domainTag || 'General',
    difficulty: obj.difficulty || 'Gold',
    basePrice: obj.basePrice || 500,
    baseBidOverride: obj.baseBidOverride ?? null,
    status: obj.status,
    roundNumber: obj.roundNumber || 1,
    order: obj.order || 0,
    currentBid: obj.currentBid || 0,
    leadingTeamId: obj.leadingTeamId
      ? maskIdentities
        ? maskTeamId(obj.leadingTeamId)
        : obj.leadingTeamId
      : null,
    leadingTeamName: obj.leadingTeamId
      ? maskIdentities
        ? maskTeamName(obj.leadingTeamId)
        : obj.leadingTeamName
      : null,
    winningTeamId: obj.winningTeamId
      ? maskIdentities
        ? maskTeamId(obj.winningTeamId)
        : obj.winningTeamId
      : null,
    winningTeamName: obj.winningTeamId
      ? maskIdentities
        ? maskTeamName(obj.winningTeamId)
        : obj.winningTeamName
      : null,
    winningBid: obj.winningBid || 0,
    ...(viewerTeamId ? { hasIgnored } : {}),
    endsAt: obj.endsAt || null,
    isPaused: Boolean(obj.isPaused),
    remainingMsOnPause: obj.remainingMsOnPause || 0,
    soldAt: obj.soldAt || null,
  };
}

/**
 * Public Active Pool snapshot ONLY — Reserve Vault statements are NEVER included here.
 */
export async function getPublicQueueSnapshot({ maskIdentities = false } = {}) {
  const rows = await Problem.find({ pool: { $ne: 'RESERVE' } })
    .select(PUBLIC_QUEUE_FIELDS)
    .sort({ order: 1, createdAt: 1 })
    .lean();

  if (!maskIdentities) return rows;
  return rows.map((row) => ({
    ...row,
    leadingTeamId: row.leadingTeamId ? maskTeamId(row.leadingTeamId) : null,
    leadingTeamName: row.leadingTeamId ? maskTeamName(row.leadingTeamId) : null,
    winningTeamId: row.winningTeamId ? maskTeamId(row.winningTeamId) : null,
    winningTeamName: row.winningTeamId ? maskTeamName(row.winningTeamId) : null,
  }));
}

export const getQueueSnapshot = getPublicQueueSnapshot;

export async function getAdminCatalogSnapshot() {
  return Problem.find().sort({ pool: 1, order: 1, createdAt: 1 }).lean();
}

export function emitQueueUpdated(io, rawProblems = null) {
  if (!io) return;
  const run = async () => {
    const adminStageRows = rawProblems || (await getPublicQueueSnapshot({ maskIdentities: false }));
    const maskedRows = adminStageRows.map((row) => ({
      ...row,
      leadingTeamId: row.leadingTeamId ? maskTeamId(row.leadingTeamId) : null,
      leadingTeamName: row.leadingTeamId ? maskTeamName(row.leadingTeamId) : null,
      winningTeamId: row.winningTeamId ? maskTeamId(row.winningTeamId) : null,
      winningTeamName: row.winningTeamId ? maskTeamName(row.winningTeamId) : null,
    }));
    io.to('role:ADMIN').to('role:DISPLAY').emit('queue:updated', { problems: adminStageRows });
    io.to('role:PARTICIPANT').emit('queue:updated', { problems: maskedRows });
  };
  return run();
}

export function emitConfigUpdated(io, config) {
  if (!io || !config) return;
  const fullConfig = typeof config.toObject === 'function' ? config.toObject() : config;
  const publicConfig = sanitizePublicConfig(fullConfig);
  io.to('role:ADMIN').emit('config:updated', { config: fullConfig });
  io.to('role:DISPLAY').to('role:PARTICIPANT').emit('config:updated', { config: publicConfig });
}

export function emitBidUpdated(io, result) {
  if (!io) return;
  const serverNow = Date.now();
  io.to('role:ADMIN').to('role:DISPLAY').emit('lot:bid_updated', {
    lot: sanitizePublicLot(result.lot, { maskIdentities: false }),
    bidLog: sanitizePublicBid(result.bidLog, { maskIdentities: false }),
    activeSlab: result.activeSlab,
    eligibility: result.eligibility,
    serverNow,
  });
  io.to('role:PARTICIPANT').emit('lot:bid_updated', {
    lot: sanitizePublicLot(result.lot, { maskIdentities: true }),
    bidLog: sanitizePublicBid(result.bidLog, { maskIdentities: true }),
    activeSlab: result.activeSlab,
    serverNow,
  });

  if (result.updatedTeam) {
    io.to(`team:${result.updatedTeam.teamId}`).emit('team:wallet_updated', {
      team: { ...result.updatedTeam, maskedId: maskTeamId(result.updatedTeam.teamId) },
    });
    io.to('role:ADMIN').emit('admin:team_updated', { team: result.updatedTeam });
  }
  if (result.previousLeader) {
    io.to(`team:${result.previousLeader.teamId}`).emit('team:wallet_updated', {
      team: { ...result.previousLeader, maskedId: maskTeamId(result.previousLeader.teamId) },
    });
    io.to('role:ADMIN').emit('admin:team_updated', { team: result.previousLeader });
  }
}

export function emitLotIgnored(io, { lot, teamId, eligibility }) {
  if (!io) return;
  // Tell ONLY the passing team that they passed — never expose ignoredTeams array
  io.to(`team:${teamId}`).emit('lot:ignored', {
    problemId: lot.problemId,
    hasIgnored: true,
  });
  io.to('role:ADMIN').to('role:DISPLAY').emit('lot:eligibility_updated', {
    problemId: lot.problemId,
    eligibility,
  });
}

export async function emitLotAwaitingConfirmation(io, result) {
  if (!io) return;
  const serverNow = Date.now();
  const [stageProblems, maskedProblems] = await Promise.all([
    getPublicQueueSnapshot({ maskIdentities: false }),
    getPublicQueueSnapshot({ maskIdentities: true }),
  ]);
  const publicConfig = sanitizePublicConfig(result.config);
  io.to('role:ADMIN').to('role:DISPLAY').emit('lot:awaiting_confirmation', {
    lot: sanitizePublicLot(result.lot, { maskIdentities: false }),
    config: publicConfig,
    problems: stageProblems,
    serverNow,
  });
  io.to('role:PARTICIPANT').emit('lot:awaiting_confirmation', {
    lot: sanitizePublicLot(result.lot, { maskIdentities: true }),
    config: publicConfig,
    problems: maskedProblems,
    serverNow,
  });
}

export async function emitLotResumed(io, result) {
  if (!io) return;
  const serverNow = Date.now();
  const [stageProblems, maskedProblems] = await Promise.all([
    getPublicQueueSnapshot({ maskIdentities: false }),
    getPublicQueueSnapshot({ maskIdentities: true }),
  ]);
  const publicConfig = sanitizePublicConfig(result.config);
  io.to('role:ADMIN').to('role:DISPLAY').emit('lot:resumed_from_confirmation', {
    lot: sanitizePublicLot(result.lot, { maskIdentities: false }),
    config: publicConfig,
    eligibility: result.eligibility,
    problems: stageProblems,
    serverNow,
  });
  io.to('role:PARTICIPANT').emit('lot:resumed_from_confirmation', {
    lot: sanitizePublicLot(result.lot, { maskIdentities: true }),
    config: publicConfig,
    problems: maskedProblems,
    serverNow,
  });
}

export function emitBidUndone(io, result) {
  if (!io) return;
  const serverNow = Date.now();
  io.to('role:ADMIN').to('role:DISPLAY').emit('lot:bid_undone', {
    lot: sanitizePublicLot(result.lot, { maskIdentities: false }),
    undoneBid: sanitizePublicBid(result.undoneBid, { maskIdentities: false }),
    bidHistory: (result.bidHistory || []).map((b) => sanitizePublicBid(b, { maskIdentities: false })),
    eligibility: result.eligibility,
    serverNow,
  });
  io.to('role:PARTICIPANT').emit('lot:bid_undone', {
    lot: sanitizePublicLot(result.lot, { maskIdentities: true }),
    undoneBid: sanitizePublicBid(result.undoneBid, { maskIdentities: true }),
    bidHistory: (result.bidHistory || []).map((b) => sanitizePublicBid(b, { maskIdentities: true })),
    serverNow,
  });
}

export async function emitLotClosed(io, result) {
  if (!io) return;
  const serverNow = Date.now();
  const [stageProblems, maskedProblems] = await Promise.all([
    getPublicQueueSnapshot({ maskIdentities: false }),
    getPublicQueueSnapshot({ maskIdentities: true }),
  ]);
  const publicConfig = sanitizePublicConfig(result.config);
  const rawWinnerId = result.winningTeam?.teamId || null;

  io.to('role:ADMIN').to('role:DISPLAY').emit('lot:closed', {
    lot: sanitizePublicLot(result.lot, { maskIdentities: false }),
    config: publicConfig,
    problems: stageProblems,
    winningTeamId: rawWinnerId,
    serverNow,
  });
  io.to('role:PARTICIPANT').emit('lot:closed', {
    lot: sanitizePublicLot(result.lot, { maskIdentities: true }),
    config: publicConfig,
    problems: maskedProblems,
    winningTeamId: rawWinnerId ? maskTeamId(rawWinnerId) : null,
    serverNow,
  });

  // Full unlocked scenario/gap/baseline sent PRIVATELY ONLY to the winning team + admins
  if (result.winningTeam) {
    io.to(`team:${result.winningTeam.teamId}`).emit('team:wallet_updated', {
      team: { ...result.winningTeam, maskedId: maskTeamId(result.winningTeam.teamId) },
    });
    io.to('role:ADMIN').emit('admin:team_updated', { team: result.winningTeam });
  }
}

export async function emitLotLive(io, result) {
  if (!io) return;
  const serverNow = Date.now();
  const [stageProblems, maskedProblems] = await Promise.all([
    getPublicQueueSnapshot({ maskIdentities: false }),
    getPublicQueueSnapshot({ maskIdentities: true }),
  ]);
  const publicConfig = sanitizePublicConfig(result.config);

  io.to('role:ADMIN').to('role:DISPLAY').emit('lot:live', {
    lot: sanitizePublicLot(result.lot, { maskIdentities: false }),
    config: publicConfig,
    eligibility: result.eligibility || null,
    problems: stageProblems,
    serverNow,
  });
  io.to('role:PARTICIPANT').emit('lot:live', {
    lot: sanitizePublicLot(result.lot, { maskIdentities: true }),
    config: publicConfig,
    problems: maskedProblems,
    serverNow,
  });
}
