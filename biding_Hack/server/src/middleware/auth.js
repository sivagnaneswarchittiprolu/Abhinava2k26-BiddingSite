import jwt from 'jsonwebtoken';
import { Team } from '../models/Team.js';

const IS_PROD = process.env.NODE_ENV === 'production';
const RAW_SECRET = process.env.JWT_SECRET;

if (!RAW_SECRET && IS_PROD) {
  throw new Error('FATAL: JWT_SECRET environment variable is required in production.');
}

const JWT_SECRET = RAW_SECRET || 'dev-only-local-secret-do-not-use-in-prod';

if (!RAW_SECRET) {
  console.warn('[AUTH] Warning: Using dev-only JWT_SECRET fallback. Set JWT_SECRET in .env.');
}

export const ADMIN_ROLES = new Set(['MASTER', 'SUPER_ADMIN', 'AUCTIONEER']);
export const SUPER_ROLES = new Set(['MASTER', 'SUPER_ADMIN']);
export const DISPLAY_ROLES = new Set(['MASTER', 'SUPER_ADMIN', 'AUCTIONEER', 'DISPLAY']);

export function normalizeRole(role) {
  if (role === 'MASTER') return 'SUPER_ADMIN';
  return role;
}

export function hasAnyRole(userRole, allowedRoles) {
  if (!userRole) return false;
  if (allowedRoles.includes(userRole)) return true;
  const normalized = normalizeRole(userRole);
  return allowedRoles.includes(normalized);
}

export function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '12h',
  });
}

export function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

export async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  if (!token) {
    return res.status(401).json({ error: 'Authentication token required.' });
  }

  try {
    const decoded = verifyToken(token);
    const normalizedRole = normalizeRole(decoded.role);

    // Enforce single active session for PARTICIPANT accounts
    if (normalizedRole === 'PARTICIPANT') {
      const team = await Team.findOne({ teamId: decoded.teamId })
        .select('activeSessionId isVerified role')
        .lean();
      if (!team) {
        return res.status(401).json({
          error: 'This team account no longer exists. Please contact the ISTE desk.',
          code: 'ACCOUNT_REMOVED',
        });
      }
      if (team.isVerified === false) {
        return res.status(403).json({
          error: 'Your team verification was revoked. Please visit the ISTE registration desk.',
          code: 'TEAM_NOT_VERIFIED',
        });
      }
      if (!decoded.sid || !team.activeSessionId || decoded.sid !== team.activeSessionId) {
        return res.status(401).json({
          error: 'Your session was signed out or reset by an organizer. Please sign in again.',
          code: 'SESSION_REVOKED',
        });
      }
    }

    req.user = {
      role: decoded.role,
      normalizedRole,
      teamId: decoded.teamId,
      sid: decoded.sid || null,
    };
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }
}

export function requireRole(...roles) {
  const flatRoles = roles.flat();
  return (req, res, next) => {
    if (!req.user || !hasAnyRole(req.user.role, flatRoles)) {
      return res.status(403).json({
        error: `Forbidden: requires one of [${flatRoles.join(', ')}].`,
      });
    }
    return next();
  };
}
