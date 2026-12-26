import express from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { Team } from '../models/Team.js';
import { requireAuth, signToken, normalizeRole } from '../middleware/auth.js';
import { WON_BRIEF_FIELDS } from '../services/auctionBroadcaster.js';

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait a minute and try again.' },
});

router.post('/login', loginLimiter, async (req, res) => {
  try {
    const { teamId, passcode } = req.body || {};
    if (!teamId || !passcode) {
      return res.status(400).json({ error: 'Team ID and Passcode are required.' });
    }

    const normalizedId = String(teamId).trim().toUpperCase();
    const team = await Team.findOne({ teamId: normalizedId }).populate(
      'wonProblems',
      WON_BRIEF_FIELDS
    );

    if (!team) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const valid = await bcrypt.compare(String(passcode).trim(), team.passcodeHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    if (team.role === 'PARTICIPANT' && team.isVerified === false) {
      return res.status(403).json({
        error: 'Your team registration is pending verification. Please visit the ISTE registration desk.',
        code: 'TEAM_NOT_VERIFIED',
      });
    }

    const token = signToken({ role: team.role, teamId: team.teamId });
    const profile = team.toSafeProfile();
    profile.normalizedRole = normalizeRole(team.role);

    return res.json({
      token,
      user: profile,
    });
  } catch (err) {
    console.error('[AUTH] Login error:', err);
    return res.status(500).json({ error: 'Authentication service error.' });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  try {
    const team = await Team.findOne({ teamId: req.user.teamId }).populate(
      'wonProblems',
      WON_BRIEF_FIELDS
    );
    if (!team) {
      return res.status(404).json({ error: 'Account not found.' });
    }
    const profile = team.toSafeProfile();
    profile.normalizedRole = normalizeRole(team.role);
    return res.json({ user: profile });
  } catch (err) {
    console.error('[AUTH] /me error:', err);
    return res.status(500).json({ error: 'Failed to load profile.' });
  }
});

export default router;
