import crypto from 'crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { Team } from '../models/Team.js';
import { requireAuth, signToken, normalizeRole } from '../middleware/auth.js';
import { WON_BRIEF_FIELDS } from '../services/auctionBroadcaster.js';
import { maskTeamId } from '../utils/privacy.js';

const router = express.Router();

const DEVICE_COOKIE_NAME = 'hackbid_device';
const SESSION_MAX_MS = 12 * 60 * 60 * 1000; // Matches 12h default JWT expiry
const DEVICE_ID_PATTERN = /^[a-zA-Z0-9_-]{12,128}$/;

function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    if (key) out[key] = val;
  }
  return out;
}

function getOrMintDeviceId(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const cookieId = cookies[DEVICE_COOKIE_NAME];
  if (cookieId && DEVICE_ID_PATTERN.test(cookieId)) {
    return cookieId;
  }
  const bodyId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';
  if (bodyId && DEVICE_ID_PATTERN.test(bodyId)) {
    return bodyId;
  }
  return crypto.randomUUID();
}

function setDeviceCookie(req, res, deviceId) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${DEVICE_COOKIE_NAME}=${encodeURIComponent(deviceId)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=2592000', // 30 days
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

// Campus-Wi-Fi-safe rate limiting:
// 1) Broad per-IP safety net counting FAILED attempts only (so 70 teams can log in together cleanly)
const ipFailedLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 250,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many failed login attempts from this network. Please wait a minute and try again.' },
});

// 2) Strict per-(IP + TeamID) brute-force guard on failed attempts
const teamFailedLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 12,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const tid = String(req.body?.teamId || '').trim().toUpperCase() || 'UNKNOWN';
    return `${req.ip}:${tid}`;
  },
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many wrong passcode attempts for this team. Please wait a minute and try again.' },
});

router.post('/login', ipFailedLimiter, teamFailedLimiter, async (req, res) => {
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

    const normalizedRole = normalizeRole(team.role);

    if (normalizedRole === 'PARTICIPANT' && team.isVerified === false) {
      return res.status(403).json({
        error: 'Your team registration is pending verification. Please visit the ISTE registration desk.',
        code: 'TEAM_NOT_VERIFIED',
      });
    }

    // Strict single-session rules for PARTICIPANT teams:
    // 1) One active login per team
    // 2) One active login per device
    let sessionId = null;
    if (normalizedRole === 'PARTICIPANT') {
      const deviceId = getOrMintDeviceId(req);
      const staleCutoff = new Date(Date.now() - SESSION_MAX_MS);

      // Clear any expired stale session on this team or device (>12h old)
      await Team.updateMany(
        {
          role: 'PARTICIPANT',
          activeSessionId: { $ne: null },
          activeSessionStartedAt: { $lt: staleCutoff },
        },
        {
          $set: {
            activeSessionId: null,
            activeDeviceId: null,
            activeSessionStartedAt: null,
            activeSessionLastSeenAt: null,
          },
        }
      );

      // Check Rule 2 first: is this device already logged into an active participant session?
      const existingOnDevice = await Team.findOne({
        role: 'PARTICIPANT',
        activeDeviceId: deviceId,
        activeSessionId: { $ne: null },
      })
        .select('teamId teamName')
        .lean();

      if (existingOnDevice) {
        const sameTeam = existingOnDevice.teamId === team.teamId;
        return res.status(409).json({
          error: sameTeam
            ? `This device is already signed in as ${existingOnDevice.teamName} (${existingOnDevice.teamId}). Please continue in your active tab, or log out first.`
            : `This device is already signed in as ${existingOnDevice.teamName} (${existingOnDevice.teamId}). Only one login per device is allowed — please log out first before switching teams.`,
          code: 'DEVICE_ALREADY_LOGGED_IN',
          activeTeamId: existingOnDevice.teamId,
        });
      }

      // Check Rule 1 atomically: claim team session ONLY if no active session exists
      sessionId = crypto.randomUUID();
      const now = new Date();
      let claimed;
      try {
        claimed = await Team.findOneAndUpdate(
          {
            _id: team._id,
            role: 'PARTICIPANT',
            activeSessionId: null,
          },
          {
            $set: {
              activeSessionId: sessionId,
              activeDeviceId: deviceId,
              activeSessionStartedAt: now,
              activeSessionLastSeenAt: now,
            },
          },
          { new: true }
        ).populate('wonProblems', WON_BRIEF_FIELDS);
      } catch (err) {
        if (err?.code === 11000) {
          return res.status(409).json({
            error: 'This device is already signed in to another team. Only one login per device is allowed — please log out first.',
            code: 'DEVICE_ALREADY_LOGGED_IN',
          });
        }
        throw err;
      }

      if (!claimed) {
        return res.status(409).json({
          error: `Team ${team.teamName} (${team.teamId}) is already logged in on another device. Only one active login per team is allowed. Ask your teammate to log out first, or visit the ISTE desk to reset your session.`,
          code: 'TEAM_ALREADY_LOGGED_IN',
        });
      }

      setDeviceCookie(req, res, deviceId);
      const profile = claimed.toSafeProfile();
      delete profile._id;
      profile.normalizedRole = normalizedRole;
      profile.maskedId = maskTeamId(claimed.teamId);
      req.app.get('io')?.to('role:ADMIN').emit('admin:team_updated', { team: claimed.toSafeProfile() });

      const token = signToken({ role: claimed.role, teamId: claimed.teamId, sid: sessionId });
      return res.json({ token, user: profile, deviceId });
    }

    // Admin / Auctioneer / Stage accounts remain flexible for backup laptops & projector
    const token = signToken({ role: team.role, teamId: team.teamId });
    const profile = team.toSafeProfile();
    profile.normalizedRole = normalizedRole;
    return res.json({ token, user: profile });
  } catch (err) {
    console.error('[AUTH] Login error:', err);
    return res.status(500).json({ error: 'Authentication service error.' });
  }
});

router.post('/logout', requireAuth, async (req, res) => {
  try {
    if (req.user.normalizedRole === 'PARTICIPANT') {
      const cleared = await Team.findOneAndUpdate(
        {
          teamId: req.user.teamId,
          role: 'PARTICIPANT',
          ...(req.user.sid ? { activeSessionId: req.user.sid } : {}),
        },
        {
          $set: {
            activeSessionId: null,
            activeDeviceId: null,
            activeSessionStartedAt: null,
            activeSessionLastSeenAt: null,
          },
        },
        { new: true }
      ).populate('wonProblems', WON_BRIEF_FIELDS);

      if (cleared) {
        const profile = cleared.toSafeProfile();
        profile.normalizedRole = normalizeRole(cleared.role);
        req.app.get('io')?.to('role:ADMIN').emit('admin:team_updated', { team: profile });
      }
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('[AUTH] Logout error:', err);
    return res.status(500).json({ error: 'Failed to log out.' });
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
    if (req.user.normalizedRole === 'PARTICIPANT') {
      await Team.updateOne(
        { _id: team._id, activeSessionId: req.user.sid },
        { $set: { activeSessionLastSeenAt: new Date() } }
      );
    }
    const profile = team.toSafeProfile();
    profile.normalizedRole = normalizeRole(team.role);
    if (profile.normalizedRole === 'PARTICIPANT') {
      delete profile._id;
      profile.maskedId = maskTeamId(team.teamId);
    }
    return res.json({ user: profile });
  } catch (err) {
    console.error('[AUTH] /me error:', err);
    return res.status(500).json({ error: 'Failed to load profile.' });
  }
});

export default router;
