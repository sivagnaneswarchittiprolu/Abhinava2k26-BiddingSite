import express from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getOrCreateConfig } from '../models/AuctionConfig.js';
import { Problem } from '../models/Problem.js';
import { BidLog } from '../models/BidLog.js';
import { Team } from '../models/Team.js';
import { ReserveRequest } from '../models/ReserveRequest.js';
import {
  placeBidAtomic,
  ignoreLotAtomic,
  computeLotEligibility,
  AuctionError,
} from '../services/auctionTransactions.js';
import {
  getPublicQueueSnapshot,
  sanitizePublicLot,
  WON_BRIEF_FIELDS,
  emitBidUpdated,
  emitLotIgnored,
} from '../services/auctionBroadcaster.js';
import { getSlabForBid } from '../utils/bidSlabs.js';
import {
  maskTeamId,
  sanitizePublicConfig,
  sanitizePublicBid,
  sanitizePublicPresence,
} from '../utils/privacy.js';

const router = express.Router();

const reserveRequestLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: (req) => req.user?.teamId || req.ip,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a minute before requesting another statement.' },
});

router.use(requireAuth);

router.get('/state', async (req, res) => {
  try {
    const isParticipant = req.user.normalizedRole === 'PARTICIPANT';
    const [config, activeLotRaw, problems, team, myReserveRequests] = await Promise.all([
      getOrCreateConfig(),
      Problem.findOne({ status: { $in: ['LIVE', 'AWAITING_CONFIRMATION'] } }).lean(),
      getPublicQueueSnapshot({ maskIdentities: isParticipant }),
      Team.findOne({ teamId: req.user.teamId })
        .populate('wonProblems', WON_BRIEF_FIELDS)
        .exec(),
      isParticipant
        ? ReserveRequest.find({ teamId: req.user.teamId })
            .select('-_id problemId reason status reviewNote createdAt reviewedAt')
            .sort({ createdAt: -1 })
            .limit(20)
            .lean()
        : Promise.resolve([]),
    ]);

    const activeLot = sanitizePublicLot(activeLotRaw, {
      maskIdentities: isParticipant,
      viewerTeamId: isParticipant ? req.user.teamId : null,
    });

    const [bidHistoryRaw, eligibility] = await Promise.all([
      activeLotRaw
        ? BidLog.find({ problem: activeLotRaw._id, undone: false })
            .select('problemId teamId teamName amount incrementUsed createdAt')
            .sort({ createdAt: -1 })
            .limit(50)
            .lean()
        : Promise.resolve([]),
      activeLotRaw && !isParticipant
        ? computeLotEligibility(activeLotRaw, config)
        : Promise.resolve(null),
    ]);

    const bidHistory = bidHistoryRaw.map((b) =>
      sanitizePublicBid(b, { maskIdentities: isParticipant })
    );

    const activeSlab = activeLot
      ? getSlabForBid(activeLot.currentBid || activeLot.basePrice || config.baseBidAmount, config)
      : null;

    const safeUser = team ? team.toSafeProfile() : null;
    if (safeUser) {
      delete safeUser._id;
      if (isParticipant) {
        safeUser.maskedId = maskTeamId(team.teamId);
      }
    }

    const rawPresence = req.app.get('io')?.getPresencePayload?.() || { onlineTeamCount: 0 };

    return res.json({
      serverNow: Date.now(),
      config: sanitizePublicConfig(config),
      activeLot,
      activeSlab,
      eligibility,
      bidHistory,
      problems,
      myReserveRequests,
      user: safeUser,
      presence: sanitizePublicPresence(rawPresence),
    });
  } catch (err) {
    console.error('[AUCTION] State error:', err);
    return res.status(500).json({ error: 'Failed to load auction state.' });
  }
});

router.post('/bid', requireRole('PARTICIPANT'), async (req, res) => {
  try {
    const { problemId } = req.body || {};
    const result = await placeBidAtomic({ teamId: req.user.teamId, problemId });
    emitBidUpdated(req.app.get('io'), result);
    return res.json({
      ok: true,
      lot: sanitizePublicLot(result.lot, {
        maskIdentities: true,
        viewerTeamId: req.user.teamId,
      }),
      activeSlab: result.activeSlab,
    });
  } catch (err) {
    if (err instanceof AuctionError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    console.error('[AUCTION] Bid error:', err);
    return res.status(500).json({ error: 'Failed to place bid.' });
  }
});

router.post('/ignore', requireRole('PARTICIPANT'), async (req, res) => {
  try {
    const { problemId } = req.body || {};
    const result = await ignoreLotAtomic({ teamId: req.user.teamId, problemId });
    emitLotIgnored(req.app.get('io'), result);
    return res.json({
      ok: true,
      lot: sanitizePublicLot(result.lot, {
        maskIdentities: true,
        viewerTeamId: req.user.teamId,
      }),
    });
  } catch (err) {
    if (err instanceof AuctionError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    console.error('[AUCTION] Ignore error:', err);
    return res.status(500).json({ error: 'Failed to ignore lot.' });
  }
});

/**
 * Participant requests a specific Reserve Vault PS ID (from the shared Google Sheet).
 * Uses uniform error messages to prevent Reserve Vault PS ID enumeration.
 */
router.post('/reserve-request', requireRole('PARTICIPANT'), reserveRequestLimiter, async (req, res) => {
  try {
    const problemId = String(req.body?.problemId || '').trim().toUpperCase();
    const reason = String(req.body?.reason || '').trim().slice(0, 240);
    if (!problemId) {
      return res.status(400).json({ error: 'Enter a valid PS ID from the sheet (e.g. ABH26-AI-G12).' });
    }

    const team = await Team.findOne({ teamId: req.user.teamId }).lean();
    if (!team || team.isVerified === false) {
      return res.status(403).json({ error: 'Only verified teams can submit Reserve Vault requests.' });
    }

    const problem = await Problem.findOne({ problemId }).lean();
    // Uniform response for missing or already-active IDs to prevent vault enumeration
    if (!problem || problem.pool !== 'RESERVE') {
      return res.status(400).json({
        error: 'That PS ID is not eligible for a Reserve Vault request. Please double-check the sheet.',
      });
    }

    const existing = await ReserveRequest.findOne({
      problemId,
      teamId: team.teamId,
      status: 'PENDING',
    }).lean();
    if (existing) {
      return res.status(409).json({ error: `You already have a pending request for ${problemId}.` });
    }

    const created = await ReserveRequest.create({
      problem: problem._id,
      problemId,
      requestedByTeam: team._id,
      teamId: team.teamId,
      teamName: team.teamName,
      reason,
      status: 'PENDING',
    });

    req.app.get('io')?.to('role:ADMIN').emit('reserve:request_created', {
      request: {
        _id: created._id,
        problemId: created.problemId,
        displayName: problem.displayName || problem.statement,
        difficulty: problem.difficulty,
        setLabel: problem.setLabel,
        domainTag: problem.domainTag,
        basePrice: problem.basePrice,
        teamId: created.teamId,
        teamName: created.teamName,
        reason: created.reason,
        status: created.status,
        createdAt: created.createdAt,
      },
    });

    return res.status(201).json({
      request: {
        problemId: created.problemId,
        reason: created.reason,
        status: created.status,
        createdAt: created.createdAt,
      },
    });
  } catch (err) {
    console.error('[AUCTION] Reserve request error:', err);
    return res.status(500).json({ error: 'Failed to submit reserve request.' });
  }
});

export default router;
