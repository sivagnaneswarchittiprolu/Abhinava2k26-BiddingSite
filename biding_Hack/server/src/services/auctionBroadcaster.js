import { Problem } from '../models/Problem.js';

export const QUEUE_SELECT_FIELDS =
  'problemId statement domainTag baseBidOverride status order roundNumber currentBid leadingTeamId leadingTeamName winningTeamId winningTeamName winningBid';

export async function getQueueSnapshot() {
  return Problem.find()
    .select(QUEUE_SELECT_FIELDS)
    .sort({ order: 1, createdAt: 1 })
    .lean();
}

export function emitBidUpdated(io, result) {
  if (!io) return;
  io.emit('lot:bid_updated', {
    lot: result.lot,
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
  const problems = await getQueueSnapshot();
  io.emit('lot:awaiting_confirmation', {
    lot: result.lot,
    config: result.config || null,
    problems,
    serverNow: Date.now(),
  });
}

export async function emitLotClosed(io, result) {
  if (!io) return;
  const problems = await getQueueSnapshot();
  io.emit('lot:closed', {
    lot: result.lot,
    config: result.config || null,
    problems,
    winningTeam: result.winningTeam || null,
    serverNow: Date.now(),
  });
  if (result.winningTeam) {
    io.to(`team:${result.winningTeam.teamId}`).emit('team:wallet_updated', {
      team: result.winningTeam,
    });
    io.to('role:ADMIN').emit('admin:team_updated', { team: result.winningTeam });
  }
}

export async function emitLotLive(io, result) {
  if (!io) return;
  const problems = await getQueueSnapshot();
  io.emit('lot:live', {
    lot: result.lot,
    config: result.config,
    eligibility: result.eligibility || null,
    problems,
    serverNow: Date.now(),
  });
}
