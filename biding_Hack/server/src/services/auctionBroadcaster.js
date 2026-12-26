import { Problem } from '../models/Problem.js';

export const PUBLIC_QUEUE_FIELDS =
  'problemId displayName statement setLabel position domainTag difficulty basePrice baseBidOverride status order roundNumber currentBid leadingTeamId leadingTeamName winningTeamId winningTeamName winningBid';

export const WON_BRIEF_FIELDS =
  'problemId displayName statement setLabel position domainTag difficulty basePrice winningBid realWorldScenario researchGap evaluationBaseline';

/**
 * Strips locked brief fields (realWorldScenario, researchGap, evaluationBaseline)
 * so participants and the /stage projector NEVER receive spoilers before winning.
 */
export function sanitizePublicLot(lot) {
  if (!lot) return null;
  const obj = typeof lot.toObject === 'function' ? lot.toObject() : lot;
  return {
    _id: obj._id,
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
    leadingTeamId: obj.leadingTeamId || null,
    leadingTeamName: obj.leadingTeamName || null,
    winningTeamId: obj.winningTeamId || null,
    winningTeamName: obj.winningTeamName || null,
    winningBid: obj.winningBid || 0,
    ignoredTeams: obj.ignoredTeams || [],
    endsAt: obj.endsAt || null,
    isPaused: Boolean(obj.isPaused),
    remainingMsOnPause: obj.remainingMsOnPause || 0,
    soldAt: obj.soldAt || null,
  };
}

/**
 * Public Active Pool snapshot ONLY — Reserve Vault statements are NEVER included here.
 */
export async function getPublicQueueSnapshot() {
  return Problem.find({ pool: { $ne: 'RESERVE' } })
    .select(PUBLIC_QUEUE_FIELDS)
    .sort({ order: 1, createdAt: 1 })
    .lean();
}

export const getQueueSnapshot = getPublicQueueSnapshot;

export async function getAdminCatalogSnapshot() {
  return Problem.find().sort({ pool: 1, order: 1, createdAt: 1 }).lean();
}

export function emitBidUpdated(io, result) {
  if (!io) return;
  io.emit('lot:bid_updated', {
    lot: sanitizePublicLot(result.lot),
    bidLog: result.bidLog,
    activeSlab: result.activeSlab,
    eligibility: result.eligibility,
    serverNow: Date.now(),
  });

  if (result.updatedTeam) {
    io.to(`team:${result.updatedTeam.teamId}`).emit('team:wallet_updated', {
      team: result.updatedTeam,
    });
    io.to('role:ADMIN').emit('admin:team_updated', { team: result.updatedTeam });
  }
  if (result.previousLeader) {
    io.to(`team:${result.previousLeader.teamId}`).emit('team:wallet_updated', {
      team: result.previousLeader,
    });
    io.to('role:ADMIN').emit('admin:team_updated', { team: result.previousLeader });
  }
}

export function emitLotIgnored(io, { lot, teamId, eligibility }) {
  if (!io) return;
  io.to(`team:${teamId}`).emit('lot:ignored', {
    problemId: lot.problemId,
    ignoredTeams: lot.ignoredTeams,
  });
  io.to('role:ADMIN').to('role:DISPLAY').emit('lot:eligibility_updated', {
    problemId: lot.problemId,
    eligibility,
  });
}

export async function emitLotAwaitingConfirmation(io, result) {
  if (!io) return;
  const problems = await getPublicQueueSnapshot();
  io.emit('lot:awaiting_confirmation', {
    lot: sanitizePublicLot(result.lot),
    config: result.config || null,
    problems,
    serverNow: Date.now(),
  });
}

export async function emitLotClosed(io, result) {
  if (!io) return;
  const problems = await getPublicQueueSnapshot();
  io.emit('lot:closed', {
    lot: sanitizePublicLot(result.lot),
    config: result.config || null,
    problems,
    winningTeamId: result.winningTeam?.teamId || null,
    serverNow: Date.now(),
  });
  // Full unlocked scenario/gap/baseline sent PRIVATELY ONLY to the winning team + admins
  if (result.winningTeam) {
    io.to(`team:${result.winningTeam.teamId}`).emit('team:wallet_updated', {
      team: result.winningTeam,
    });
    io.to('role:ADMIN').emit('admin:team_updated', { team: result.winningTeam });
  }
}

export async function emitLotLive(io, result) {
  if (!io) return;
  const problems = await getPublicQueueSnapshot();
  io.emit('lot:live', {
    lot: sanitizePublicLot(result.lot),
    config: result.config,
    eligibility: result.eligibility || null,
    problems,
    serverNow: Date.now(),
  });
}
