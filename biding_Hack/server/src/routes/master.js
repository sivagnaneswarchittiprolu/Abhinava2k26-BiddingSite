import crypto from 'crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parseProblemsFromPdf } from '../utils/pdfProblemParser.js';
import { escapeCsvCell, parseCsv } from '../utils/csv.js';
import { normalizeAndValidateSlabs, SLAB_PRESETS } from '../utils/bidSlabs.js';
import { Problem } from '../models/Problem.js';
import { Team } from '../models/Team.js';
import { BidLog } from '../models/BidLog.js';
import { AuditLog, recordAudit } from '../models/AuditLog.js';
import { getOrCreateConfig } from '../models/AuctionConfig.js';
import {
  closeLotAtomic,
  confirmLotSoldAtomic,
  resumeLotFromConfirmationAtomic,
  markLotUnsoldAtomic,
  pushNextLotAtomic,
  undoLastBidAtomic,
  reopenLotAtomic,
  requeueUnsoldAtomic,
  AuctionError,
} from '../services/auctionTransactions.js';
import {
  getQueueSnapshot,
  emitLotLive,
  emitLotAwaitingConfirmation,
  emitLotClosed,
} from '../services/auctionBroadcaster.js';

const router = express.Router();

const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are accepted.'));
    }
  },
});

const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (
      file.mimetype.includes('csv') ||
      file.mimetype === 'text/plain' ||
      file.originalname.toLowerCase().endsWith('.csv')
    ) {
      cb(null, true);
    } else {
      cb(new Error('Only CSV files are accepted.'));
    }
  },
});

// Allow SUPER_ADMIN (or legacy MASTER) and AUCTIONEER into master namespace
router.use(requireAuth, requireRole('MASTER', 'SUPER_ADMIN', 'AUCTIONEER'));

const requireSuperAdmin = requireRole('MASTER', 'SUPER_ADMIN');

// 1. Get Master Dashboard State
router.get('/state', async (req, res) => {
  try {
    const [config, problems, teams, auditLogs] = await Promise.all([
      getOrCreateConfig(),
      Problem.find().sort({ order: 1, createdAt: 1 }).lean(),
      Team.find({ role: 'PARTICIPANT' })
        .select('teamId teamName leadName email phone isVerified verifiedBy verifiedAt totalBudget spentBudget lockedBudget wonProblems')
        .populate('wonProblems', 'problemId winningBid domainTag')
        .sort({ teamId: 1 })
        .lean(),
      AuditLog.find().sort({ createdAt: -1 }).limit(100).lean(),
    ]);

    return res.json({
      config,
      slabPresets: Object.values(SLAB_PRESETS),
      problems,
      teams,
      auditLogs,
      presence: req.app.get('io')?.getPresencePayload?.() || {
        onlineTeamCount: 0,
        onlineTeamIds: [],
        totalSockets: 0,
      },
    });
  } catch (err) {
    console.error('[MASTER] State error:', err);
    return res.status(500).json({ error: 'Failed to load Master Control state.' });
  }
});

// 2. PDF Ingestion & Line-by-Line Preview
router.post('/parse-pdf', pdfUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No PDF file uploaded.' });
    }
    const problems = await parseProblemsFromPdf(req.file.buffer);
    return res.json({ problems });
  } catch (err) {
    console.error('[MASTER] PDF parse error:', err);
    return res.status(400).json({ error: err.message || 'Failed to parse PDF.' });
  }
});

// 3. CSV Problem Ingestion & Preview
router.post('/parse-problems-csv', csvUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No CSV file uploaded.' });
    const rows = parseCsv(req.file.buffer.toString('utf8'));
    if (rows.length === 0) {
      return res.status(400).json({ error: 'CSV is empty or missing header row.' });
    }
    const problems = rows
      .map((r, idx) => ({
        problemId: String(r.problemid || r.id || `PS-${String(idx + 1).padStart(2, '0')}`).trim(),
        statement: String(r.statement || r.title || r.description || '').trim(),
        domainTag: String(r.domaintag || r.domain || r.track || 'General').trim() || 'General',
        baseBidOverride: r.basebid ? Number(r.basebid) : null,
      }))
      .filter((p) => p.problemId && p.statement);

    return res.json({ problems });
  } catch (err) {
    console.error('[MASTER] CSV problem parse error:', err);
    return res.status(400).json({ error: err.message || 'Failed to parse CSV.' });
  }
});

// 4. Save Edited Problem Queue (Upsert PENDING only)
router.post('/problems/queue', requireSuperAdmin, async (req, res) => {
  try {
    const { problems } = req.body || {};
    if (!Array.isArray(problems) || problems.length === 0) {
      return res.status(400).json({ error: 'Provide a non-empty array of problems.' });
    }

    const sanitized = [];
    const seenIds = new Set();

    for (let i = 0; i < problems.length; i += 1) {
      const problemId = String(problems[i].problemId || '').trim();
      const statement = String(problems[i].statement || '').trim();
      const domainTag = String(problems[i].domainTag || 'General').trim() || 'General';
      const baseBidRaw = problems[i].baseBidOverride;
      const baseBidOverride =
        baseBidRaw !== undefined && baseBidRaw !== null && baseBidRaw !== '' && Number(baseBidRaw) > 0
          ? Math.floor(Number(baseBidRaw))
          : null;

      if (!problemId || !statement) {
        return res.status(400).json({ error: `Row ${i + 1} is missing Problem ID or Statement.` });
      }
      if (seenIds.has(problemId.toUpperCase())) {
        return res.status(400).json({ error: `Duplicate Problem ID detected: ${problemId}` });
      }
      seenIds.add(problemId.toUpperCase());
      sanitized.push({ problemId, statement, domainTag, baseBidOverride, order: i + 1 });
    }

    const existing = await Problem.find({ problemId: { $in: sanitized.map((p) => p.problemId) } });
    const existingMap = new Map(existing.map((p) => [p.problemId, p]));

    const ops = sanitized
      .map((item) => {
        const found = existingMap.get(item.problemId);
        if (found && found.status !== 'PENDING') return null;
        return Problem.updateOne(
          { problemId: item.problemId },
          {
            $set: {
              statement: item.statement,
              domainTag: item.domainTag,
              baseBidOverride: item.baseBidOverride,
              order: item.order,
              status: 'PENDING',
            },
          },
          { upsert: true }
        );
      })
      .filter(Boolean);

    if (ops.length > 0) await Promise.all(ops);

    const allProblems = await getQueueSnapshot();
    req.app.get('io')?.emit('queue:updated', { problems: allProblems });

    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'QUEUE_SAVED',
      details: { count: ops.length },
    });

    return res.json({ problems: allProblems });
  } catch (err) {
    console.error('[MASTER] Queue save error:', err);
    return res.status(500).json({ error: 'Failed to save problems to queue.' });
  }
});

// 5. Reorder PENDING Queue
router.put('/problems/reorder', requireSuperAdmin, async (req, res) => {
  try {
    const { orderedIds } = req.body || {};
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return res.status(400).json({ error: 'Provide orderedIds array.' });
    }

    await Promise.all(
      orderedIds.map((problemId, idx) =>
        Problem.updateOne({ problemId }, { $set: { order: idx + 1 } })
      )
    );

    const allProblems = await getQueueSnapshot();
    req.app.get('io')?.emit('queue:updated', { problems: allProblems });
    return res.json({ problems: allProblems });
  } catch (err) {
    console.error('[MASTER] Reorder error:', err);
    return res.status(500).json({ error: 'Failed to reorder queue.' });
  }
});

// 6. Delete a PENDING Problem
router.delete('/problems/:problemId', requireSuperAdmin, async (req, res) => {
  try {
    const { problemId } = req.params;
    const lot = await Problem.findOne({ problemId });
    if (!lot) return res.status(404).json({ error: 'Problem not found.' });
    if (lot.status !== 'PENDING') {
      return res.status(409).json({ error: `Cannot delete a ${lot.status} problem.` });
    }
    await Problem.deleteOne({ _id: lot._id });

    const allProblems = await getQueueSnapshot();
    req.app.get('io')?.emit('queue:updated', { problems: allProblems });
    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'PROBLEM_DELETED',
      target: problemId,
    });
    return res.json({ problems: allProblems });
  } catch (err) {
    console.error('[MASTER] Delete problem error:', err);
    return res.status(500).json({ error: 'Failed to delete problem.' });
  }
});

// 7. Update & Lock Global Auction Rules + Bid Slabs + Phase
router.put('/config', requireSuperAdmin, async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    const {
      eventTitle,
      totalBudget,
      baseBidAmount,
      bidIncrement,
      bidSlabs,
      timerSeconds,
      timerMode,
      bidExtensionSeconds,
      maxProblemsPerTeam,
      autoPilotEnabled,
      interLotCooldownSeconds,
      autoCloseOnAllIgnored,
      requireAuctioneerConfirmation,
      rulesLocked,
      applyBudgetToAllTeams,
    } = req.body || {};

    // Automation toggles stay editable even when rules are locked!
    const onlyLiveToggle =
      rulesLocked === undefined &&
      totalBudget === undefined &&
      baseBidAmount === undefined &&
      bidSlabs === undefined &&
      bidIncrement === undefined &&
      timerSeconds === undefined &&
      timerMode === undefined &&
      bidExtensionSeconds === undefined;

    if (config.rulesLocked && rulesLocked !== false && !onlyLiveToggle) {
      return res.status(409).json({ error: 'Auction rules are locked. Unlock rules to edit budgets or slabs.' });
    }

    if (typeof eventTitle === 'string' && eventTitle.trim()) {
      config.eventTitle = eventTitle.trim();
    }
    if (totalBudget !== undefined) config.totalBudget = Math.max(10, Number(totalBudget));
    if (baseBidAmount !== undefined) config.baseBidAmount = Math.max(1, Number(baseBidAmount));
    if (bidIncrement !== undefined) config.bidIncrement = Math.max(1, Number(bidIncrement));
    if (bidSlabs !== undefined) {
      config.bidSlabs = normalizeAndValidateSlabs(bidSlabs);
      config.bidIncrement = config.bidSlabs[0].increment;
    }
    if (timerSeconds !== undefined) {
      config.timerSeconds = Math.min(600, Math.max(5, Number(timerSeconds)));
    }
    if (timerMode === 'anti_snipe' || timerMode === 'full_reset') {
      config.timerMode = timerMode;
    }
    if (bidExtensionSeconds !== undefined) {
      config.bidExtensionSeconds = Math.min(120, Math.max(3, Number(bidExtensionSeconds)));
    }
    if (maxProblemsPerTeam === 1 || maxProblemsPerTeam === 2) {
      config.maxProblemsPerTeam = maxProblemsPerTeam;
    }
    if (typeof autoCloseOnAllIgnored === 'boolean') {
      config.autoCloseOnAllIgnored = autoCloseOnAllIgnored;
    }
    if (typeof requireAuctioneerConfirmation === 'boolean') {
      config.requireAuctioneerConfirmation = requireAuctioneerConfirmation;
    }
    if (interLotCooldownSeconds !== undefined) {
      config.interLotCooldownSeconds = Math.min(120, Math.max(3, Number(interLotCooldownSeconds)));
    }
    if (typeof autoPilotEnabled === 'boolean') {
      config.autoPilotEnabled = autoPilotEnabled;
      if (!autoPilotEnabled) {
        config.nextLotAt = null;
      } else {
        const hasLive = await Problem.exists({ status: 'LIVE' });
        const hasPending = await Problem.exists({ status: 'PENDING' });
        if (!hasLive && hasPending) {
          config.nextLotAt = new Date(Date.now() + config.interLotCooldownSeconds * 1000);
        }
      }
    }
    if (typeof rulesLocked === 'boolean') {
      config.rulesLocked = rulesLocked;
    }

    await config.save();

    // Only overwrite all team budgets when explicitly requested AND no lot has sold/gone live
    const activeOrSold = await Problem.exists({ status: { $in: ['LIVE', 'SOLD'] } });
    if (!activeOrSold && totalBudget !== undefined && applyBudgetToAllTeams !== false) {
      await Team.updateMany(
        { role: 'PARTICIPANT' },
        { $set: { totalBudget: config.totalBudget } }
      );
      req.app.get('io')?.emit('wallets:reset', { totalBudget: config.totalBudget });
    }

    req.app.get('io')?.emit('config:updated', { config: config.toObject() });

    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'CONFIG_UPDATED',
      details: {
        maxProblemsPerTeam: config.maxProblemsPerTeam,
        autoPilotEnabled: config.autoPilotEnabled,
        rulesLocked: config.rulesLocked,
        slabCount: config.bidSlabs.length,
      },
    });

    return res.json({ config });
  } catch (err) {
    console.error('[MASTER] Config update error:', err);
    return res.status(400).json({ error: err.message || 'Failed to update auction rules.' });
  }
});

// 8. Toggle Auto-Pilot (accessible to both SUPER_ADMIN and AUCTIONEER)
router.post('/autopilot', async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    const { enabled, interLotCooldownSeconds } = req.body || {};
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ error: 'enabled boolean is required.' });
    }
    if (interLotCooldownSeconds !== undefined) {
      config.interLotCooldownSeconds = Math.min(120, Math.max(3, Number(interLotCooldownSeconds)));
    }
    config.autoPilotEnabled = enabled;
    if (!enabled) {
      config.nextLotAt = null;
    } else {
      const [hasLive, hasPending] = await Promise.all([
        Problem.exists({ status: 'LIVE' }),
        Problem.exists({ status: 'PENDING' }),
      ]);
      if (!hasLive && hasPending) {
        config.nextLotAt = new Date(Date.now() + config.interLotCooldownSeconds * 1000);
      }
    }
    await config.save();

    req.app.get('io')?.emit('config:updated', { config: config.toObject() });
    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: enabled ? 'AUTOPILOT_ENABLED' : 'AUTOPILOT_PAUSED',
      details: { cooldown: config.interLotCooldownSeconds },
    });

    return res.json({ config });
  } catch (err) {
    console.error('[MASTER] Auto-pilot error:', err);
    return res.status(500).json({ error: 'Failed to toggle Auto-Pilot.' });
  }
});

// 9. Register a Single Verified Team via Admin Dashboard
router.post('/teams/register', async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    const {
      teamId: rawTeamId,
      teamName: rawTeamName,
      leadName = '',
      email = '',
      phone = '',
      totalBudget: rawBudget,
      passcode: rawPasscode,
      isVerified = true,
    } = req.body || {};

    const teamName = String(rawTeamName || '').trim();
    if (!teamName) {
      return res.status(400).json({ error: 'Team Name is required.' });
    }

    let teamId = String(rawTeamId || '').trim().toUpperCase();
    if (!teamId) {
      // Auto-assign next sequential TEAM_XXX ID
      const existingIds = await Team.find({ teamId: /^TEAM_\d+$/ })
        .select('teamId')
        .lean();
      let maxNum = 0;
      for (const t of existingIds) {
        const n = Number(t.teamId.replace('TEAM_', ''));
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
      teamId = `TEAM_${String(maxNum + 1).padStart(3, '0')}`;
    }

    const dup = await Team.findOne({ teamId }).lean();
    if (dup) {
      return res.status(409).json({ error: `Team ID ${teamId} already exists.` });
    }

    const passcode = rawPasscode
      ? String(rawPasscode).trim()
      : crypto.randomBytes(4).toString('hex').toUpperCase();
    const totalBudget =
      rawBudget !== undefined && rawBudget !== '' && Number.isFinite(Number(rawBudget))
        ? Math.max(0, Math.floor(Number(rawBudget)))
        : config.totalBudget;

    const verifiedFlag = Boolean(isVerified);
    const created = await Team.create({
      teamId,
      teamName,
      leadName: String(leadName).trim(),
      email: String(email).trim(),
      phone: String(phone).trim(),
      isVerified: verifiedFlag,
      verifiedBy: verifiedFlag ? req.user.teamId : '',
      verifiedAt: verifiedFlag ? new Date() : null,
      role: 'PARTICIPANT',
      passcodeHash: await bcrypt.hash(passcode, 8),
      totalBudget,
      spentBudget: 0,
      lockedBudget: 0,
      wonProblems: [],
    });

    const profile = created.toSafeProfile();
    req.app.get('io')?.to('role:ADMIN').emit('admin:team_updated', { team: profile });

    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'TEAM_REGISTERED',
      target: teamId,
      details: { teamName, totalBudget, isVerified: verifiedFlag },
    });

    return res.status(201).json({
      team: profile,
      credentials: { teamId, teamName, passcode, totalBudget, isVerified: verifiedFlag },
    });
  } catch (err) {
    console.error('[MASTER] Register team error:', err);
    return res.status(500).json({ error: err.message || 'Failed to register team.' });
  }
});

// 9b. Verify / Unverify Team Registration (Check-in Desk)
router.post('/teams/:teamId/verify', async (req, res) => {
  try {
    const teamId = String(req.params.teamId).toUpperCase();
    const { isVerified } = req.body || {};
    if (typeof isVerified !== 'boolean') {
      return res.status(400).json({ error: 'isVerified boolean is required.' });
    }

    const team = await Team.findOne({ teamId, role: 'PARTICIPANT' }).populate(
      'wonProblems',
      'problemId winningBid domainTag'
    );
    if (!team) return res.status(404).json({ error: 'Team not found.' });

    team.isVerified = isVerified;
    team.verifiedBy = isVerified ? req.user.teamId : '';
    team.verifiedAt = isVerified ? new Date() : null;
    await team.save();

    const profile = team.toSafeProfile();
    req.app.get('io')?.to('role:ADMIN').emit('admin:team_updated', { team: profile });
    if (!isVerified) {
      req.app.get('io')?.to(`team:${teamId}`).emit('team:wallet_updated', { team: profile });
    }

    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: isVerified ? 'TEAM_VERIFIED' : 'TEAM_UNVERIFIED',
      target: teamId,
    });

    return res.json({ team: profile });
  } catch (err) {
    console.error('[MASTER] Verify team error:', err);
    return res.status(500).json({ error: 'Failed to update team verification.' });
  }
});

// 9c. Reset Team Passcode (Lost credentials at desk)
router.post('/teams/:teamId/reset-passcode', async (req, res) => {
  try {
    const teamId = String(req.params.teamId).toUpperCase();
    const team = await Team.findOne({ teamId, role: 'PARTICIPANT' });
    if (!team) return res.status(404).json({ error: 'Team not found.' });

    const passcode = crypto.randomBytes(4).toString('hex').toUpperCase();
    team.passcodeHash = await bcrypt.hash(passcode, 8);
    await team.save();

    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'TEAM_PASSCODE_RESET',
      target: teamId,
    });

    return res.json({
      credentials: { teamId: team.teamId, teamName: team.teamName, passcode, totalBudget: team.totalBudget },
    });
  } catch (err) {
    console.error('[MASTER] Reset passcode error:', err);
    return res.status(500).json({ error: 'Failed to reset passcode.' });
  }
});

// 9d. Delete Team (Only if no won problems and not leading live lot)
router.delete('/teams/:teamId', requireSuperAdmin, async (req, res) => {
  try {
    const teamId = String(req.params.teamId).toUpperCase();
    const team = await Team.findOne({ teamId, role: 'PARTICIPANT' });
    if (!team) return res.status(404).json({ error: 'Team not found.' });

    if (team.wonProblems.length > 0) {
      return res.status(409).json({ error: 'Cannot delete a team that has won problem statements.' });
    }
    const leadingLive = await Problem.exists({ status: 'LIVE', leadingTeamId: teamId });
    if (leadingLive) {
      return res.status(409).json({ error: 'Cannot delete a team currently leading a LIVE lot.' });
    }

    await Team.deleteOne({ _id: team._id });
    req.app.get('io')?.to('role:ADMIN').emit('admin:team_deleted', { teamId });

    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'TEAM_DELETED',
      target: teamId,
    });

    return res.json({ deleted: true, teamId });
  } catch (err) {
    console.error('[MASTER] Delete team error:', err);
    return res.status(500).json({ error: 'Failed to delete team.' });
  }
});

// 10. Push Next (or Specific) Problem Live
router.post('/lot/push-next', async (req, res) => {
  try {
    const { problemId } = req.body || {};
    const result = await pushNextLotAtomic({ problemId });
    await emitLotLive(req.app.get('io'), result);
    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'LOT_PUSHED_LIVE',
      target: result.lot.problemId,
    });
    return res.json(result);
  } catch (err) {
    if (err instanceof AuctionError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    console.error('[MASTER] Push next error:', err);
    return res.status(500).json({ error: 'Failed to push next problem live.' });
  }
});

// 11. Pause / Resume Timer
router.post('/lot/pause-resume', async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    const lot = await Problem.findOne({ status: 'LIVE' });
    if (!lot) {
      return res.status(409).json({ error: 'No LIVE problem lot to pause or resume.' });
    }

    if (!lot.isPaused) {
      const remaining = lot.endsAt ? Math.max(0, lot.endsAt.getTime() - Date.now()) : 0;
      lot.isPaused = true;
      lot.remainingMsOnPause = remaining;
      lot.endsAt = null;
    } else {
      const resumeMs = lot.remainingMsOnPause > 0 ? lot.remainingMsOnPause : config.timerSeconds * 1000;
      lot.isPaused = false;
      lot.endsAt = new Date(Date.now() + resumeMs);
      lot.remainingMsOnPause = 0;
    }

    await lot.save();
    req.app.get('io')?.emit('lot:timer_toggled', {
      lot: lot.toObject(),
      serverNow: Date.now(),
    });
    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: lot.isPaused ? 'LOT_PAUSED' : 'LOT_RESUMED',
      target: lot.problemId,
    });

    return res.json({ lot });
  } catch (err) {
    console.error('[MASTER] Pause/resume error:', err);
    return res.status(500).json({ error: 'Failed to toggle timer.' });
  }
});

// 12. Force Close Lot (sends to AWAITING_CONFIRMATION if there is a leader & confirmation enabled)
router.post('/lot/force-close', async (req, res) => {
  try {
    const result = await closeLotAtomic({ force: true });
    if (result.awaitingConfirmation) {
      await emitLotAwaitingConfirmation(req.app.get('io'), result);
      await recordAudit({
        actorId: req.user.teamId,
        actorRole: req.user.normalizedRole,
        action: 'LOT_AWAITING_CONFIRMATION',
        target: result.lot.problemId,
        details: { leadingTeamId: result.lot.leadingTeamId, currentBid: result.lot.currentBid },
      });
      return res.json({ awaitingConfirmation: true, lot: result.lot, config: result.config });
    }
    if (!result.closed) {
      return res.status(409).json({ error: 'No LIVE lot to close.' });
    }
    await emitLotClosed(req.app.get('io'), result);
    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'LOT_FORCE_CLOSED',
      target: result.lot.problemId,
      details: { status: result.lot.status, winningTeamId: result.lot.winningTeamId, winningBid: result.lot.winningBid },
    });
    return res.json({ lot: result.lot, config: result.config });
  } catch (err) {
    console.error('[MASTER] Force close error:', err);
    return res.status(500).json({ error: 'Failed to force close lot.' });
  }
});

// 12b. Auctioneer Confirm Sale -> Hammer Drop SOLD!
router.post('/lot/confirm-sold', async (req, res) => {
  try {
    const { problemId } = req.body || {};
    const result = await confirmLotSoldAtomic({ problemId });
    await emitLotClosed(req.app.get('io'), result);
    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'LOT_CONFIRMED_SOLD',
      target: result.lot.problemId,
      details: { winningTeamId: result.lot.winningTeamId, winningBid: result.lot.winningBid },
    });
    return res.json({ lot: result.lot, config: result.config, winningTeam: result.winningTeam });
  } catch (err) {
    if (err instanceof AuctionError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    console.error('[MASTER] Confirm sold error:', err);
    return res.status(500).json({ error: 'Failed to confirm sale.' });
  }
});

// 12c. Resume Bidding from Awaiting Confirmation (+extraSeconds)
router.post('/lot/resume-from-confirmation', async (req, res) => {
  try {
    const { problemId, extraSeconds = 10 } = req.body || {};
    const result = await resumeLotFromConfirmationAtomic({ problemId, extraSeconds });
    const problems = await getQueueSnapshot();
    const io = req.app.get('io');
    io?.emit('lot:resumed_from_confirmation', {
      lot: result.lot,
      config: result.config,
      eligibility: result.eligibility,
      problems,
      serverNow: Date.now(),
    });
    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'LOT_RESUMED_FOR_BIDS',
      target: result.lot.problemId,
      details: { extraSeconds },
    });
    return res.json(result);
  } catch (err) {
    if (err instanceof AuctionError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    console.error('[MASTER] Resume from confirmation error:', err);
    return res.status(500).json({ error: 'Failed to resume lot.' });
  }
});

// 12d. Mark Lot UNSOLD (refunds leader's locked budget)
router.post('/lot/mark-unsold', async (req, res) => {
  try {
    const { problemId } = req.body || {};
    const result = await markLotUnsoldAtomic({ problemId });
    const io = req.app.get('io');
    await emitLotClosed(io, result);
    if (result.refundedTeam) {
      io?.to(`team:${result.refundedTeam.teamId}`).emit('team:wallet_updated', {
        team: result.refundedTeam,
      });
      io?.to('role:ADMIN').emit('admin:team_updated', { team: result.refundedTeam });
    }
    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'LOT_MARKED_UNSOLD',
      target: result.lot.problemId,
      details: { refundedTeamId: result.refundedTeam?.teamId || null },
    });
    return res.json({ lot: result.lot, config: result.config });
  } catch (err) {
    if (err instanceof AuctionError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    console.error('[MASTER] Mark unsold error:', err);
    return res.status(500).json({ error: 'Failed to mark lot unsold.' });
  }
});

// 13. Undo Last Bid on LIVE Lot
router.post('/lot/undo-bid', async (req, res) => {
  try {
    const result = await undoLastBidAtomic();
    const io = req.app.get('io');
    io?.emit('lot:bid_undone', {
      lot: result.lot,
      undoneBid: result.undoneBid,
      bidHistory: result.bidHistory,
      eligibility: result.eligibility,
      serverNow: Date.now(),
    });
    if (result.refundedTeam) {
      io?.to(`team:${result.refundedTeam.teamId}`).emit('team:wallet_updated', { team: result.refundedTeam });
      io?.to('role:ADMIN').emit('admin:team_updated', { team: result.refundedTeam });
    }
    if (result.restoredLeader) {
      io?.to(`team:${result.restoredLeader.teamId}`).emit('team:wallet_updated', { team: result.restoredLeader });
      io?.to('role:ADMIN').emit('admin:team_updated', { team: result.restoredLeader });
    }
    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'BID_UNDONE',
      target: result.lot.problemId,
      details: { teamId: result.undoneBid.teamId, amount: result.undoneBid.amount },
    });
    return res.json(result);
  } catch (err) {
    if (err instanceof AuctionError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    console.error('[MASTER] Undo bid error:', err);
    return res.status(500).json({ error: 'Failed to undo bid.' });
  }
});

// 14. Re-open a SOLD / UNSOLD Lot back to PENDING
router.post('/lot/reopen', requireSuperAdmin, async (req, res) => {
  try {
    const { problemId } = req.body || {};
    if (!problemId) return res.status(400).json({ error: 'problemId is required.' });
    const result = await reopenLotAtomic(problemId);
    const problems = await getQueueSnapshot();
    const io = req.app.get('io');
    io?.emit('queue:updated', { problems });
    if (result.refundedTeam) {
      io?.to(`team:${result.refundedTeam.teamId}`).emit('team:wallet_updated', { team: result.refundedTeam });
      io?.to('role:ADMIN').emit('admin:team_updated', { team: result.refundedTeam });
    }
    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'LOT_REOPENED',
      target: problemId,
      details: { refundedTeamId: result.refundedTeam?.teamId || null },
    });
    return res.json({ lot: result.lot, problems });
  } catch (err) {
    if (err instanceof AuctionError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    console.error('[MASTER] Reopen lot error:', err);
    return res.status(500).json({ error: 'Failed to reopen lot.' });
  }
});

// 15. Accelerated Round: Re-queue all UNSOLD lots
router.post('/lots/requeue-unsold', requireSuperAdmin, async (req, res) => {
  try {
    const { discountPercent = 0 } = req.body || {};
    const result = await requeueUnsoldAtomic({ discountPercent });
    const problems = await getQueueSnapshot();
    req.app.get('io')?.emit('queue:updated', { problems });
    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'UNSOLD_REQUEUED',
      details: result,
    });
    return res.json({ ...result, problems });
  } catch (err) {
    if (err instanceof AuctionError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    console.error('[MASTER] Requeue unsold error:', err);
    return res.status(500).json({ error: 'Failed to requeue unsold lots.' });
  }
});

// 16. CSV Team Import (Non-destructive upsert with per-team initial purses!)
router.post('/teams/import-csv', requireSuperAdmin, csvUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No CSV file uploaded.' });
    const rows = parseCsv(req.file.buffer.toString('utf8'));
    if (rows.length === 0) {
      return res.status(400).json({ error: 'CSV is empty or missing header row.' });
    }

    const config = await getOrCreateConfig();
    const credentials = [];
    let createdCount = 0;
    let updatedCount = 0;

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const teamId = String(r.teamid || r.id || `TEAM_${String(i + 1).padStart(3, '0')}`)
        .trim()
        .toUpperCase();
      const teamName = String(r.teamname || r.name || teamId).trim();
      const leadName = String(r.leadname || r.leader || r.lead || '').trim();
      const email = String(r.email || '').trim();
      const phone = String(r.phone || r.mobile || '').trim();
      const verifiedRaw = String(r.isverified ?? r.verified ?? '').trim().toLowerCase();
      const isVerified = verifiedRaw === '' ? true : !['false', '0', 'no', 'pending'].includes(verifiedRaw);
      const budgetVal = r.totalbudget || r.budget || r.credits || r.purse || r.score;
      const totalBudget =
        budgetVal !== undefined && budgetVal !== '' && Number.isFinite(Number(budgetVal))
          ? Math.max(0, Math.floor(Number(budgetVal)))
          : config.totalBudget;

      const existing = await Team.findOne({ teamId });
      if (existing) {
        existing.teamName = teamName;
        if (leadName) existing.leadName = leadName;
        if (email) existing.email = email;
        if (phone) existing.phone = phone;
        existing.totalBudget = totalBudget;
        if (verifiedRaw !== '') {
          existing.isVerified = isVerified;
          existing.verifiedBy = isVerified ? req.user.teamId : '';
          existing.verifiedAt = isVerified ? new Date() : null;
        }
        if (r.passcode) {
          existing.passcodeHash = await bcrypt.hash(String(r.passcode).trim(), 8);
          credentials.push({ teamId, teamName, passcode: String(r.passcode).trim(), totalBudget, isVerified: existing.isVerified });
        }
        await existing.save();
        updatedCount += 1;
      } else {
        const passcode = r.passcode
          ? String(r.passcode).trim()
          : crypto.randomBytes(4).toString('hex').toUpperCase();
        const passcodeHash = await bcrypt.hash(passcode, 8);
        await Team.create({
          teamId,
          teamName,
          leadName,
          email,
          phone,
          isVerified,
          verifiedBy: isVerified ? req.user.teamId : '',
          verifiedAt: isVerified ? new Date() : null,
          role: 'PARTICIPANT',
          passcodeHash,
          totalBudget,
          spentBudget: 0,
          lockedBudget: 0,
          wonProblems: [],
        });
        credentials.push({ teamId, teamName, passcode, totalBudget, isVerified });
        createdCount += 1;
      }
    }

    const teams = await Team.find({ role: 'PARTICIPANT' })
      .select('teamId teamName leadName email phone isVerified verifiedBy verifiedAt totalBudget spentBudget lockedBudget wonProblems')
      .populate('wonProblems', 'problemId winningBid domainTag')
      .sort({ teamId: 1 })
      .lean();

    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'TEAMS_IMPORTED',
      details: { createdCount, updatedCount },
    });

    return res.json({ createdCount, updatedCount, credentials, teams });
  } catch (err) {
    console.error('[MASTER] Import teams CSV error:', err);
    return res.status(400).json({ error: err.message || 'Failed to import teams CSV.' });
  }
});

// 17. Manual Team Credit Adjustment (Score-based Abhinava rounds)
router.put('/teams/:teamId/budget', requireSuperAdmin, async (req, res) => {
  try {
    const teamId = String(req.params.teamId).toUpperCase();
    const { delta, setTotal, reason = '' } = req.body || {};
    const team = await Team.findOne({ teamId, role: 'PARTICIPANT' }).populate(
      'wonProblems',
      'problemId winningBid domainTag'
    );
    if (!team) return res.status(404).json({ error: 'Team not found.' });

    const prevBudget = team.totalBudget;
    let nextBudget = prevBudget;
    if (setTotal !== undefined && Number.isFinite(Number(setTotal))) {
      nextBudget = Math.max(team.spentBudget + team.lockedBudget, Math.floor(Number(setTotal)));
    } else if (delta !== undefined && Number.isFinite(Number(delta))) {
      nextBudget = Math.max(team.spentBudget + team.lockedBudget, prevBudget + Math.floor(Number(delta)));
    } else {
      return res.status(400).json({ error: 'Provide delta or setTotal.' });
    }

    team.totalBudget = nextBudget;
    await team.save();

    const profile = team.toSafeProfile();
    const io = req.app.get('io');
    io?.to(`team:${teamId}`).emit('team:wallet_updated', { team: profile });
    io?.to('role:ADMIN').emit('admin:team_updated', { team: profile });

    await recordAudit({
      actorId: req.user.teamId,
      actorRole: req.user.normalizedRole,
      action: 'TEAM_BUDGET_ADJUSTED',
      target: teamId,
      details: { prevBudget, nextBudget, reason: String(reason).slice(0, 200) },
    });

    return res.json({ team: profile });
  } catch (err) {
    console.error('[MASTER] Adjust team budget error:', err);
    return res.status(500).json({ error: 'Failed to update team budget.' });
  }
});

// 18. Export Final Allocations CSV (formula-injection safe)
router.get('/export-csv', async (_req, res) => {
  try {
    const problems = await Problem.find().sort({ order: 1, createdAt: 1 }).lean();
    const header = 'problemId,domainTag,roundNumber,statement,status,winningTeamId,winningTeamName,winningBid,soldAt';
    const rows = problems.map((p) =>
      [
        escapeCsvCell(p.problemId),
        escapeCsvCell(p.domainTag || 'General'),
        p.roundNumber || 1,
        escapeCsvCell(p.statement),
        escapeCsvCell(p.status),
        escapeCsvCell(p.winningTeamId || ''),
        escapeCsvCell(p.winningTeamName || ''),
        p.winningBid || 0,
        escapeCsvCell(p.soldAt ? new Date(p.soldAt).toISOString() : ''),
      ].join(',')
    );

    const csv = [header, ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="abhinava-final-allocations.csv"');
    return res.send(csv);
  } catch (err) {
    console.error('[MASTER] Export CSV error:', err);
    return res.status(500).json({ error: 'Failed to export CSV.' });
  }
});

// 19. Export Complete Bid Log CSV
router.get('/export-bids-csv', async (_req, res) => {
  try {
    const bids = await BidLog.find().sort({ createdAt: 1 }).lean();
    const header = 'timestamp,problemId,teamId,teamName,amount,incrementUsed,undone';
    const rows = bids.map((b) =>
      [
        escapeCsvCell(b.createdAt ? new Date(b.createdAt).toISOString() : ''),
        escapeCsvCell(b.problemId),
        escapeCsvCell(b.teamId),
        escapeCsvCell(b.teamName),
        b.amount,
        b.incrementUsed || 0,
        b.undone ? 'YES' : 'NO',
      ].join(',')
    );

    const csv = [header, ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="abhinava-bid-history.csv"');
    return res.send(csv);
  } catch (err) {
    console.error('[MASTER] Export bids CSV error:', err);
    return res.status(500).json({ error: 'Failed to export bid history CSV.' });
  }
});

export default router;
