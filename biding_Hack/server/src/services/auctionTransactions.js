import mongoose from 'mongoose';
import { Team } from '../models/Team.js';
import { Problem } from '../models/Problem.js';
import { getOrCreateConfig } from '../models/AuctionConfig.js';
import { BidLog } from '../models/BidLog.js';
import {
  getIncrementForBid,
  getNextBidAmount,
  getSlabForBid,
  computeNextEndsAt,
  getEffectiveBaseBid,
} from '../utils/bidSlabs.js';
import { evaluateBidEligibility } from '../utils/ownershipRules.js';
import { WON_BRIEF_FIELDS } from './auctionBroadcaster.js';

export class AuctionError extends Error {
  constructor(message, statusCode = 400, code = 'AUCTION_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

async function runTransaction(work) {
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

/**
 * Counts how many participant teams are still eligible to place the next bid
 * on the given LIVE lot (excluding the current leader).
 */
export async function computeLotEligibility(lot, config, session = null) {
  if (!lot || lot.status !== 'LIVE') {
    return { eligibleCount: 0, ignoredCount: 0, totalParticipants: 0, maxCap: config.maxProblemsPerTeam || 3 };
  }

  const nextBid = getNextBidAmount(lot, config);
  const ignoredSet = new Set(lot.ignoredTeams || []);

  const teams = await Team.find({ role: 'PARTICIPANT', isVerified: { $ne: false } })
    .select('teamId totalBudget spentBudget lockedBudget wonProblems')
    .populate('wonProblems', 'difficulty')
    .session(session)
    .lean();

  let eligibleCount = 0;
  for (const t of teams) {
    if (t.teamId === lot.leadingTeamId) continue;
    if (ignoredSet.has(t.teamId)) continue;
    const avail = Math.max(0, t.totalBudget - t.spentBudget - t.lockedBudget);
    const check = evaluateBidEligibility({
      wonProblems: t.wonProblems || [],
      lot,
      config,
      availableBudget: avail,
      nextBid,
    });
    if (check.allowed) eligibleCount += 1;
  }

  return {
    eligibleCount,
    ignoredCount: ignoredSet.size,
    totalParticipants: teams.length,
    nextBid,
    maxCap: config.maxProblemsPerTeam || 3,
  };
}

/**
 * Atomically places a tiered-slab bid on the currently LIVE problem.
 */
export async function placeBidAtomic({ teamId, problemId }) {
  return runTransaction(async (session) => {
    const config = await getOrCreateConfig(session);
    const lot = problemId
      ? await Problem.findOne({ problemId }).session(session)
      : await Problem.findOne({ status: 'LIVE' }).session(session);

    if (!lot || lot.status !== 'LIVE') {
      throw new AuctionError('No active LIVE problem lot to bid on.', 409, 'LOT_NOT_LIVE');
    }

    if (lot.isPaused) {
      throw new AuctionError('Auction timer is currently paused.', 409, 'TIMER_PAUSED');
    }

    const nowMs = Date.now();
    if (!lot.endsAt || lot.endsAt.getTime() <= nowMs) {
      throw new AuctionError('Bidding window for this lot has expired.', 409, 'TIMER_EXPIRED');
    }

    const team = await Team.findOne({ teamId })
      .populate('wonProblems', 'difficulty')
      .session(session);
    if (!team || team.role !== 'PARTICIPANT') {
      throw new AuctionError('Only participant teams may place bids.', 403, 'FORBIDDEN_ROLE');
    }

    if (team.isVerified === false) {
      throw new AuctionError(
        'Team registration is not yet verified by ISTE organizers.',
        403,
        'TEAM_NOT_VERIFIED'
      );
    }

    if (lot.pool === 'RESERVE') {
      throw new AuctionError('Reserve Vault statements must be approved by an admin before bidding.', 403, 'RESERVE_LOCKED');
    }

    if (lot.ignoredTeams.includes(team.teamId)) {
      throw new AuctionError('You have ignored this lot and are in Spectator Mode.', 403, 'LOT_IGNORED');
    }

    if (lot.leadingTeamId === team.teamId) {
      throw new AuctionError('Your team is already the highest bidder.', 409, 'ALREADY_LEADING');
    }

    const isOpeningBid = !lot.leadingTeamId || lot.currentBid <= 0;
    const incrementUsed = isOpeningBid ? 0 : getIncrementForBid(lot.currentBid, config);
    const nextBid = getNextBidAmount(lot, config);

    const availableBudget = team.totalBudget - team.spentBudget - team.lockedBudget;
    const ruleCheck = evaluateBidEligibility({
      wonProblems: team.wonProblems || [],
      lot,
      config,
      availableBudget,
      nextBid,
    });
    if (!ruleCheck.allowed) {
      const status = ['INSUFFICIENT_BUDGET', 'MANDATORY_RESERVE_GUARD'].includes(ruleCheck.code) ? 409 : 403;
      throw new AuctionError(ruleCheck.reason, status, ruleCheck.code);
    }

    const previousLeaderId = lot.leadingTeamId;
    const previousBid = lot.currentBid;

    // 1. Unlock previous highest bidder's lockedBudget
    if (previousLeaderId && previousBid > 0) {
      await Team.updateOne(
        { teamId: previousLeaderId },
        { $inc: { lockedBudget: -previousBid } },
        { session }
      );
    }

    // 2. Lock new bidder's lockedBudget
    const updatedTeam = await Team.findOneAndUpdate(
      { teamId: team.teamId },
      { $inc: { lockedBudget: nextBid } },
      { new: true, session }
    ).populate('wonProblems', WON_BRIEF_FIELDS);

    // 3. Update active Problem lot & apply anti-snipe or full reset timer
    const newEndsAt = computeNextEndsAt({
      currentEndsAt: lot.endsAt,
      config,
      nowMs,
    });
    lot.currentBid = nextBid;
    lot.leadingTeam = team._id;
    lot.leadingTeamId = team.teamId;
    lot.leadingTeamName = team.teamName;
    lot.endsAt = newEndsAt;
    await lot.save({ session });

    // 4. Append immutable BidLog
    const [bidLog] = await BidLog.create(
      [
        {
          problem: lot._id,
          problemId: lot.problemId,
          team: team._id,
          teamId: team.teamId,
          teamName: team.teamName,
          amount: nextBid,
          incrementUsed,
          undone: false,
        },
      ],
      { session }
    );

    const previousLeader = previousLeaderId
      ? await Team.findOne({ teamId: previousLeaderId })
          .populate('wonProblems', WON_BRIEF_FIELDS)
          .session(session)
      : null;

    const eligibility = await computeLotEligibility(lot, config, session);
    const activeSlab = getSlabForBid(lot.currentBid, config);

    return {
      lot: lot.toObject(),
      bidLog: bidLog.toObject(),
      updatedTeam: updatedTeam.toSafeProfile(),
      previousLeader: previousLeader ? previousLeader.toSafeProfile() : null,
      nextBid: eligibility.nextBid,
      activeSlab,
      eligibility,
    };
  });
}

/**
 * Undoes the most recent active bid on the LIVE lot and restores the previous leader/wallet.
 */
export async function undoLastBidAtomic() {
  return runTransaction(async (session) => {
    const config = await getOrCreateConfig(session);
    const lot = await Problem.findOne({ status: { $in: ['LIVE', 'AWAITING_CONFIRMATION'] } }).session(session);
    if (!lot) {
      throw new AuctionError('No active lot to undo a bid on.', 409, 'LOT_NOT_LIVE');
    }

    const latestBid = await BidLog.findOne({ problem: lot._id, undone: false })
      .sort({ createdAt: -1 })
      .session(session);

    if (!latestBid) {
      throw new AuctionError('No bids on the current lot to undo.', 409, 'NO_BIDS');
    }

    // Mark latest bid undone
    latestBid.undone = true;
    await latestBid.save({ session });

    // Refund undone leader's locked budget
    const refundedTeam = await Team.findOneAndUpdate(
      { teamId: latestBid.teamId },
      { $inc: { lockedBudget: -latestBid.amount } },
      { new: true, session }
    ).populate('wonProblems', WON_BRIEF_FIELDS);

    // Find new previous leader
    const prevBid = await BidLog.findOne({ problem: lot._id, undone: false })
      .sort({ createdAt: -1 })
      .session(session);

    let restoredLeader = null;
    if (prevBid) {
      lot.currentBid = prevBid.amount;
      lot.leadingTeam = prevBid.team;
      lot.leadingTeamId = prevBid.teamId;
      lot.leadingTeamName = prevBid.teamName;

      restoredLeader = await Team.findOneAndUpdate(
        { teamId: prevBid.teamId },
        { $inc: { lockedBudget: prevBid.amount } },
        { new: true, session }
      ).populate('wonProblems', WON_BRIEF_FIELDS);
    } else {
      lot.currentBid = 0;
      lot.leadingTeam = null;
      lot.leadingTeamId = null;
      lot.leadingTeamName = null;
    }

    if (lot.status === 'LIVE' && !lot.isPaused) {
      lot.endsAt = new Date(Date.now() + Math.max(8, config.bidExtensionSeconds || 8) * 1000);
    }
    await lot.save({ session });

    const eligibility = await computeLotEligibility(lot, config, session);
    const bidHistory = await BidLog.find({ problem: lot._id, undone: false })
      .sort({ createdAt: -1 })
      .limit(50)
      .session(session)
      .lean();

    return {
      lot: lot.toObject(),
      undoneBid: latestBid.toObject(),
      refundedTeam: refundedTeam ? refundedTeam.toSafeProfile() : null,
      restoredLeader: restoredLeader ? restoredLeader.toSafeProfile() : null,
      bidHistory,
      eligibility,
    };
  });
}

/**
 * Free-pass ignore: adds teamId to ignoredTeams and puts team into Spectator Mode.
 */
export async function ignoreLotAtomic({ teamId, problemId }) {
  return runTransaction(async (session) => {
    const config = await getOrCreateConfig(session);
    const lot = problemId
      ? await Problem.findOne({ problemId }).session(session)
      : await Problem.findOne({ status: 'LIVE' }).session(session);

    if (!lot || lot.status !== 'LIVE') {
      throw new AuctionError('No active LIVE problem lot to ignore.', 409, 'LOT_NOT_LIVE');
    }

    const team = await Team.findOne({ teamId }).session(session);
    if (!team || team.role !== 'PARTICIPANT') {
      throw new AuctionError('Only participant teams may ignore a lot.', 403, 'FORBIDDEN_ROLE');
    }

    if (team.isVerified === false) {
      throw new AuctionError(
        'Team registration is not yet verified by ISTE organizers.',
        403,
        'TEAM_NOT_VERIFIED'
      );
    }

    const effectiveCap = config.maxProblemsPerTeam || 3;
    if (team.wonProblems.length >= effectiveCap) {
      throw new AuctionError(
        `Team has already won the maximum of ${effectiveCap} problems.`,
        403,
        'MAX_PROBLEMS_WON'
      );
    }

    if (lot.leadingTeamId === team.teamId) {
      throw new AuctionError(
        'Cannot ignore this lot while your team is the highest bidder.',
        409,
        'CANNOT_IGNORE_WHILE_LEADING'
      );
    }

    const updatedLot = await Problem.findOneAndUpdate(
      { _id: lot._id, status: 'LIVE' },
      { $addToSet: { ignoredTeams: team.teamId } },
      { new: true, session }
    );

    const eligibility = await computeLotEligibility(updatedLot, config, session);
    return { lot: updatedLot.toObject(), teamId: team.teamId, eligibility };
  });
}

/**
 * Atomically closes a LIVE lot (timer expiry, all-ignored, or admin force-close).
 * - If a leading team exists and requireAuctioneerConfirmation is enabled (default),
 *   transitions LIVE -> AWAITING_CONFIRMATION so the auctioneer approves before selling.
 * - If no bids were placed, closes immediately as UNSOLD.
 */
export async function closeLotAtomic({ problemId = null, force = false, bypassConfirmation = false } = {}) {
  return runTransaction(async (session) => {
    const config = await getOrCreateConfig(session);
    const query = problemId ? { problemId, status: 'LIVE' } : { status: 'LIVE' };
    const lot = await Problem.findOne(query).session(session);

    if (!lot) {
      return { closed: false, awaitingConfirmation: false, reason: 'NO_LIVE_LOT' };
    }

    if (!force) {
      if (lot.isPaused) return { closed: false, awaitingConfirmation: false, reason: 'PAUSED' };
      if (lot.endsAt && lot.endsAt.getTime() > Date.now()) {
        return { closed: false, awaitingConfirmation: false, reason: 'NOT_EXPIRED' };
      }
    }

    const hasLeader = Boolean(lot.leadingTeamId && lot.currentBid > 0);

    // Pause for Auctioneer Confirmation before awarding the statement
    if (hasLeader && !bypassConfirmation && config.requireAuctioneerConfirmation !== false) {
      lot.status = 'AWAITING_CONFIRMATION';
      lot.endsAt = null;
      lot.isPaused = false;
      lot.remainingMsOnPause = 0;
      await lot.save({ session });

      config.nextLotAt = null;
      await config.save({ session });

      return {
        closed: false,
        awaitingConfirmation: true,
        lot: lot.toObject(),
        config: config.toObject(),
      };
    }

    let winningTeamProfile = null;

    if (hasLeader) {
      lot.status = 'SOLD';
      lot.winningTeamId = lot.leadingTeamId;
      lot.winningTeamName = lot.leadingTeamName;
      lot.winningBid = lot.currentBid;
      lot.soldAt = new Date();
      lot.endsAt = null;
      lot.isPaused = false;
      lot.remainingMsOnPause = 0;

      const updatedWinner = await Team.findOneAndUpdate(
        { teamId: lot.leadingTeamId },
        {
          $inc: { lockedBudget: -lot.currentBid, spentBudget: lot.currentBid },
          $addToSet: { wonProblems: lot._id },
        },
        { new: true, session }
      ).populate('wonProblems', WON_BRIEF_FIELDS);

      if (updatedWinner) {
        winningTeamProfile = updatedWinner.toSafeProfile();
      }
    } else {
      lot.status = 'UNSOLD';
      lot.endsAt = null;
      lot.isPaused = false;
      lot.remainingMsOnPause = 0;
    }

    await lot.save({ session });

    const hasPending = await Problem.exists({ status: 'PENDING', pool: { $ne: 'RESERVE' } }).session(session);
    config.activeProblemId = null;
    if (config.autoPilotEnabled && hasPending) {
      config.nextLotAt = new Date(
        Date.now() + Math.max(3, config.interLotCooldownSeconds || 10) * 1000
      );
    } else {
      config.nextLotAt = null;
    }
    await config.save({ session });

    return {
      closed: true,
      awaitingConfirmation: false,
      lot: lot.toObject(),
      config: config.toObject(),
      winningTeam: winningTeamProfile,
    };
  });
}

/**
 * Auctioneer confirms the sale of an AWAITING_CONFIRMATION lot to the highest bidder.
 */
export async function confirmLotSoldAtomic({ problemId = null } = {}) {
  return runTransaction(async (session) => {
    const config = await getOrCreateConfig(session);
    const query = problemId
      ? { problemId, status: 'AWAITING_CONFIRMATION' }
      : { status: 'AWAITING_CONFIRMATION' };
    const lot = await Problem.findOne(query).session(session);

    if (!lot) {
      throw new AuctionError('No lot awaiting confirmation.', 409, 'NOT_AWAITING_CONFIRMATION');
    }
    if (!lot.leadingTeamId || lot.currentBid <= 0) {
      throw new AuctionError('Lot has no leading bidder to confirm.', 409, 'NO_LEADER');
    }

    lot.status = 'SOLD';
    lot.winningTeamId = lot.leadingTeamId;
    lot.winningTeamName = lot.leadingTeamName;
    lot.winningBid = lot.currentBid;
    lot.soldAt = new Date();
    lot.endsAt = null;
    lot.isPaused = false;
    lot.remainingMsOnPause = 0;
    await lot.save({ session });

    const updatedWinner = await Team.findOneAndUpdate(
      { teamId: lot.leadingTeamId },
      {
        $inc: { lockedBudget: -lot.currentBid, spentBudget: lot.currentBid },
        $addToSet: { wonProblems: lot._id },
      },
      { new: true, session }
    ).populate('wonProblems', WON_BRIEF_FIELDS);

    const hasPending = await Problem.exists({ status: 'PENDING', pool: { $ne: 'RESERVE' } }).session(session);
    config.activeProblemId = null;
    if (config.autoPilotEnabled && hasPending) {
      config.nextLotAt = new Date(
        Date.now() + Math.max(3, config.interLotCooldownSeconds || 10) * 1000
      );
    } else {
      config.nextLotAt = null;
    }
    await config.save({ session });

    return {
      closed: true,
      lot: lot.toObject(),
      config: config.toObject(),
      winningTeam: updatedWinner ? updatedWinner.toSafeProfile() : null,
    };
  });
}

/**
 * Auctioneer re-opens an AWAITING_CONFIRMATION lot for extra seconds of bidding.
 */
export async function resumeLotFromConfirmationAtomic({ problemId = null, extraSeconds = 10 } = {}) {
  return runTransaction(async (session) => {
    const config = await getOrCreateConfig(session);
    const query = problemId
      ? { problemId, status: 'AWAITING_CONFIRMATION' }
      : { status: 'AWAITING_CONFIRMATION' };
    const lot = await Problem.findOne(query).session(session);

    if (!lot) {
      throw new AuctionError('No lot awaiting confirmation to resume.', 409, 'NOT_AWAITING_CONFIRMATION');
    }

    const addMs = Math.min(120, Math.max(5, Number(extraSeconds || 10))) * 1000;
    lot.status = 'LIVE';
    lot.isPaused = false;
    lot.remainingMsOnPause = 0;
    lot.endsAt = new Date(Date.now() + addMs);
    await lot.save({ session });

    config.activeProblemId = lot._id;
    config.nextLotAt = null;
    await config.save({ session });

    const eligibility = await computeLotEligibility(lot, config, session);
    return { lot: lot.toObject(), config: config.toObject(), eligibility };
  });
}

/**
 * Auctioneer rejects the pending winning bid and marks the lot UNSOLD, unlocking the team's purse.
 */
export async function markLotUnsoldAtomic({ problemId = null } = {}) {
  return runTransaction(async (session) => {
    const config = await getOrCreateConfig(session);
    const query = problemId
      ? { problemId, status: { $in: ['AWAITING_CONFIRMATION', 'LIVE'] } }
      : { status: { $in: ['AWAITING_CONFIRMATION', 'LIVE'] } };
    const lot = await Problem.findOne(query).session(session);

    if (!lot) {
      throw new AuctionError('No active lot to mark UNSOLD.', 409, 'NO_ACTIVE_LOT');
    }

    let refundedTeam = null;
    if (lot.leadingTeamId && lot.currentBid > 0) {
      const refunded = await Team.findOneAndUpdate(
        { teamId: lot.leadingTeamId },
        { $inc: { lockedBudget: -lot.currentBid } },
        { new: true, session }
      ).populate('wonProblems', WON_BRIEF_FIELDS);
      if (refunded) refundedTeam = refunded.toSafeProfile();
    }

    lot.status = 'UNSOLD';
    lot.currentBid = 0;
    lot.leadingTeam = null;
    lot.leadingTeamId = null;
    lot.leadingTeamName = null;
    lot.endsAt = null;
    lot.isPaused = false;
    lot.remainingMsOnPause = 0;
    await lot.save({ session });

    const hasPending = await Problem.exists({ status: 'PENDING', pool: { $ne: 'RESERVE' } }).session(session);
    config.activeProblemId = null;
    if (config.autoPilotEnabled && hasPending) {
      config.nextLotAt = new Date(
        Date.now() + Math.max(3, config.interLotCooldownSeconds || 10) * 1000
      );
    } else {
      config.nextLotAt = null;
    }
    await config.save({ session });

    return {
      closed: true,
      lot: lot.toObject(),
      config: config.toObject(),
      winningTeam: null,
      refundedTeam,
    };
  });
}

/**
 * Atomically promotes the next PENDING problem (or a specific problemId) to LIVE.
 */
export async function pushNextLotAtomic({ problemId = null } = {}) {
  return runTransaction(async (session) => {
    const config = await getOrCreateConfig(session);

    const existingLive = await Problem.findOne({
      status: { $in: ['LIVE', 'AWAITING_CONFIRMATION'] },
    }).session(session);
    if (existingLive) {
      throw new AuctionError(
        existingLive.status === 'AWAITING_CONFIRMATION'
          ? `Problem ${existingLive.problemId} is awaiting auctioneer confirmation. Confirm or mark unsold first.`
          : `Problem ${existingLive.problemId} is currently LIVE. Close it before pushing the next problem.`,
        409,
        'LOT_ALREADY_LIVE'
      );
    }

    const nextLot = problemId
      ? await Problem.findOne({ problemId, status: 'PENDING', pool: { $ne: 'RESERVE' } }).session(session)
      : await Problem.findOne({ status: 'PENDING', pool: { $ne: 'RESERVE' } }).sort({ order: 1, createdAt: 1 }).session(session);

    if (!nextLot) {
      throw new AuctionError(
        problemId
          ? `Problem ${problemId} is not PENDING in the Active Pool.`
          : 'No PENDING problems remaining in the Active Pool.',
        404,
        'QUEUE_EMPTY'
      );
    }

    if (!config.rulesLocked) {
      config.rulesLocked = true;
    }

    nextLot.status = 'LIVE';
    nextLot.currentBid = 0;
    nextLot.leadingTeam = null;
    nextLot.leadingTeamId = null;
    nextLot.leadingTeamName = null;
    nextLot.ignoredTeams = [];
    nextLot.isPaused = false;
    nextLot.remainingMsOnPause = 0;
    nextLot.endsAt = new Date(Date.now() + Math.max(5, config.timerSeconds || 15) * 1000);
    await nextLot.save({ session });

    config.activeProblemId = nextLot._id;
    config.nextLotAt = null;
    await config.save({ session });

    const eligibility = await computeLotEligibility(nextLot, config, session);

    return {
      lot: nextLot.toObject(),
      config: config.toObject(),
      eligibility,
      effectiveBaseBid: getEffectiveBaseBid(nextLot, config),
    };
  });
}

/**
 * Re-opens a SOLD or UNSOLD problem back to PENDING (refunding the winning team if SOLD).
 */
export async function reopenLotAtomic(problemId) {
  return runTransaction(async (session) => {
    const lot = await Problem.findOne({ problemId }).session(session);
    if (!lot) {
      throw new AuctionError(`Problem ${problemId} not found.`, 404, 'NOT_FOUND');
    }
    if (lot.status === 'LIVE' || lot.status === 'PENDING') {
      throw new AuctionError(`Problem ${problemId} is already ${lot.status}.`, 409, 'INVALID_STATUS');
    }

    let refundedTeam = null;
    if (lot.status === 'SOLD' && lot.winningTeamId && lot.winningBid > 0) {
      const updated = await Team.findOneAndUpdate(
        { teamId: lot.winningTeamId },
        {
          $inc: { spentBudget: -lot.winningBid },
          $pull: { wonProblems: lot._id },
        },
        { new: true, session }
      ).populate('wonProblems', WON_BRIEF_FIELDS);
      if (updated) refundedTeam = updated.toSafeProfile();
    }

    lot.status = 'PENDING';
    lot.currentBid = 0;
    lot.leadingTeam = null;
    lot.leadingTeamId = null;
    lot.leadingTeamName = null;
    lot.winningTeamId = null;
    lot.winningTeamName = null;
    lot.winningBid = 0;
    lot.ignoredTeams = [];
    lot.endsAt = null;
    lot.soldAt = null;
    lot.isPaused = false;
    lot.remainingMsOnPause = 0;
    await lot.save({ session });

    return { lot: lot.toObject(), refundedTeam };
  });
}

/**
 * Moves all UNSOLD problems back to PENDING (Accelerated Round) with optional discount%.
 */
export async function requeueUnsoldAtomic({ discountPercent = 0 } = {}) {
  return runTransaction(async (session) => {
    const config = await getOrCreateConfig(session);
    const unsold = await Problem.find({ status: 'UNSOLD' }).sort({ order: 1 }).session(session);
    if (unsold.length === 0) {
      throw new AuctionError('No UNSOLD problems to re-queue.', 404, 'NO_UNSOLD');
    }

    const clampDiscount = Math.min(80, Math.max(0, Number(discountPercent || 0)));
    const maxOrderDoc = await Problem.findOne().sort({ order: -1 }).select('order').session(session).lean();
    let nextOrder = (maxOrderDoc?.order || 0) + 1;

    for (const lot of unsold) {
      const base = getEffectiveBaseBid(lot, config);
      const discountedBase = clampDiscount > 0 ? Math.max(1, Math.round(base * (1 - clampDiscount / 100))) : base;
      lot.status = 'PENDING';
      lot.baseBidOverride = clampDiscount > 0 ? discountedBase : lot.baseBidOverride;
      lot.roundNumber = (lot.roundNumber || 1) + 1;
      lot.order = nextOrder;
      nextOrder += 1;
      lot.ignoredTeams = [];
      lot.currentBid = 0;
      lot.leadingTeam = null;
      lot.leadingTeamId = null;
      lot.leadingTeamName = null;
      await lot.save({ session });
    }

    return { count: unsold.length, discountPercent: clampDiscount };
  });
}
