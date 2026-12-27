import crypto from 'crypto';

function getMaskSecret() {
  return (
    process.env.PRIVACY_MASK_SECRET ||
    process.env.JWT_SECRET ||
    'dev-only-mask-secret-do-not-use-in-prod'
  );
}

/**
 * Deterministic, irreversible HMAC-SHA256 public alias for a participant team.
 * Prevents rival teams from learning real Team IDs or Team Names in API/WS payloads
 * while letting each team recognize its own maskedId.
 */
export function maskTeamTag(teamId) {
  if (!teamId) return null;
  const digest = crypto
    .createHmac('sha256', getMaskSecret())
    .update(String(teamId).trim().toUpperCase())
    .digest('hex')
    .slice(0, 6)
    .toUpperCase();
  return digest;
}

export function maskTeamId(teamId) {
  const tag = maskTeamTag(teamId);
  return tag ? `BID-${tag}` : null;
}

export function maskTeamName(teamId) {
  const tag = maskTeamTag(teamId);
  return tag ? `Bidder ${tag}` : null;
}

/**
 * Allow-listed public AuctionConfig (strips sheetUrl, _id, __v, activeProblemId).
 */
export function sanitizePublicConfig(config) {
  if (!config) return null;
  const c = typeof config.toObject === 'function' ? config.toObject() : config;
  return {
    eventTitle: c.eventTitle || 'Abhinava 2k26 — ISTE VITB',
    totalBudget: c.totalBudget,
    baseBidAmount: c.baseBidAmount,
    difficultyBasePrices: c.difficultyBasePrices,
    bidIncrement: c.bidIncrement,
    bidSlabs: Array.isArray(c.bidSlabs)
      ? c.bidSlabs.map((s) => ({
          minBid: s.minBid,
          maxBid: s.maxBid ?? null,
          increment: s.increment,
        }))
      : [],
    timerSeconds: c.timerSeconds,
    timerMode: c.timerMode,
    bidExtensionSeconds: c.bidExtensionSeconds,
    requireAuctioneerConfirmation: c.requireAuctioneerConfirmation !== false,
    minProblemsPerTeam: c.minProblemsPerTeam,
    maxProblemsPerTeam: c.maxProblemsPerTeam,
    minGoldPerTeam: c.minGoldPerTeam,
    maxGoldPerTeam: c.maxGoldPerTeam,
    reserveBudgetGuard: c.reserveBudgetGuard !== false,
    autoPilotEnabled: Boolean(c.autoPilotEnabled),
    interLotCooldownSeconds: c.interLotCooldownSeconds,
    nextLotAt: c.nextLotAt || null,
    rulesLocked: Boolean(c.rulesLocked),
  };
}

/**
 * Strips raw MongoDB ObjectIds and optionally masks bidder identity.
 */
export function sanitizePublicBid(bidLog, { maskIdentities = true } = {}) {
  if (!bidLog) return null;
  const b = typeof bidLog.toObject === 'function' ? bidLog.toObject() : bidLog;
  return {
    id: crypto
      .createHash('sha256')
      .update(`${b.problemId || ''}:${b.teamId || ''}:${b.amount || 0}:${b.createdAt || ''}`)
      .digest('hex')
      .slice(0, 12),
    problemId: b.problemId,
    teamId: maskIdentities ? maskTeamId(b.teamId) : b.teamId,
    teamName: maskIdentities ? maskTeamName(b.teamId) : b.teamName,
    amount: b.amount,
    incrementUsed: b.incrementUsed || 0,
    createdAt: b.createdAt,
  };
}

/**
 * Strips individual team IDs from public presence telemetry.
 */
export function sanitizePublicPresence(presence) {
  return {
    onlineTeamCount: Number(presence?.onlineTeamCount || 0),
  };
}
