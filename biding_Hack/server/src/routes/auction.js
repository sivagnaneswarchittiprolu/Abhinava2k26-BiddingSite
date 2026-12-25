import express from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getOrCreateConfig } from '../models/AuctionConfig.js';
import { Problem } from '../models/Problem.js';
import { BidLog } from '../models/BidLog.js';
import { Team } from '../models/Team.js';
import {
  placeBidAtomic,
  ignoreLotAtomic,
  computeLotEligibility,
  AuctionError,
} from '../services/auctionTransactions.js';
import {
  getQueueSnapshot,
  emitBidUpdated,
  emitLotIgnored,
} from '../services/auctionBroadcaster.js';
import { getSlabForBid, SLAB_PRESETS } from '../utils/bidSlabs.js';

const router = express.Router();

router.use(requireAuth);

router.get('/state', async (req, res) => {
  try {
    const [config, activeLot, problems, team] = await Promise.all([
      getOrCreateConfig(),
      Problem.findOne({ status: { $in: ['LIVE', 'AWAITING_CONFIRMATION'] } }).lean(),
      getQueueSnapshot(),
      Team.findOne({ teamId: req.user.teamId })
        .populate('wonProblems', 'problemId statement winningBid domainTag')
        .exec(),
    ]);

    const [bidHistory, eligibility] = await Promise.all([
      activeLot
        ? BidLog.find({ problem: activeLot._id, undone: false })
            .sort({ createdAt: -1 })
            .limit(50)
            .lean()
        : Promise.resolve([]),
      activeLot
        ? computeLotEligibility(activeLot, config)
        : Promise.resolve(null),
    ]);

    const activeSlab = activeLot ? getSlabForBid(activeLot.currentBid || config.baseBidAmount, config) : null;

    return res.json({
      serverNow: Date.now(),
      config,
      slabPresets: Object.values(SLAB_PRESETS),
      activeLot,
      activeSlab,
      eligibility,
      bidHistory,
      problems,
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
    return res.json(result);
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
    return res.json(result);
  } catch (err) {
    if (err instanceof AuctionError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    console.error('[AUCTION] Ignore error:', err);
    return res.status(500).json({ error: 'Failed to ignore lot.' });
  }
});

export default router;
