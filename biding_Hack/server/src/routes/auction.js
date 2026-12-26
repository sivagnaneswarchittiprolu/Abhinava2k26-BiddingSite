import express from 'express';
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
import { getSlabForBid, SLAB_PRESETS } from '../utils/bidSlabs.js';

const router = express.Router();

router.use(requireAuth);

router.get('/state', async (req, res) => {
  try {
    const [config, activeLotRaw, problems, team, myReserveRequests] = await Promise.all([
      getOrCreateConfig(),
      Problem.findOne({ status: { $in: ['LIVE', 'AWAITING_CONFIRMATION'] } }).lean(),
      getPublicQueueSnapshot(),
      Team.findOne({ teamId: req.user.teamId })
        .populate('wonProblems', WON_BRIEF_FIELDS)
        .exec(),
      req.user.normalizedRole === 'PARTICIPANT'
        ? ReserveRequest.find({ teamId: req.user.teamId })
            .select('problemId reason status reviewNote createdAt reviewedAt')
            .sort({ createdAt: -1 })
            .limit(20)
            .lean()
        : Promise.resolve([]),
    ]);

    const activeLot = sanitizePublicLot(activeLotRaw);

    const [bidHistory, eligibility] = await Promise.all([
      activeLotRaw
        ? BidLog.find({ problem: activeLotRaw._id, undone: false })
            .sort({ createdAt: -1 })
            .limit(50)
            .lean()
        : Promise.resolve([]),
      activeLotRaw
        ? computeLotEligibility(activeLotRaw, config)
        : Promise.resolve(null),
    ]);

    const activeSlab = activeLot
      ? getSlabForBid(activeLot.currentBid || activeLot.basePrice || config.baseBidAmount, config)
      : null;

    return res.json({
      serverNow: Date.now(),
      config,
      slabPresets: Object.values(SLAB_PRESETS),
      activeLot,
      activeSlab,
      eligibility,
      bidHistory,
      problems,
      myReserveRequests,
      user: team ? team.toSafeProfile() : null,
      presence: req.app.get('io')?.getPresencePayload?.() || {
        onlineTeamCount: 0,
        onlineTeamIds: [],
        totalSockets: 0,
      },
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
    return res.json({ ...result, lot: sanitizePublicLot(result.lot) });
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
    return res.json({ ...result, lot: sanitizePublicLot(result.lot) });
  } catch (err) {
    if (err instanceof AuctionError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    console.error('[AUCTION] Ignore error:', err);
    return res.status(500).json({ error: 'Failed to ignore lot.' });
  }
});

/**
 * Participant requests a specific Reserve Vault PS ID (from the shared Google Sheet)
 * to be reviewed and moved into the Active Pool by Admin/Auctioneer.
 * Does NOT expose any vault listing or locked scenario details.
 */
router.post('/reserve-request', requireRole('PARTICIPANT'), async (req, res) => {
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
    if (!problem) {
      return res.status(404).json({ error: `No statement found matching ${problemId}. Check the PS ID in the sheet.` });
    }
    if (problem.pool !== 'RESERVE') {
      return res.status(409).json({ error: `${problemId} is already in the Active Pool.` });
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
        _id: created._id,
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
