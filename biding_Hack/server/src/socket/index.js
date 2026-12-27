import { Server } from 'socket.io';
import { verifyToken, normalizeRole, ADMIN_ROLES, DISPLAY_ROLES } from '../middleware/auth.js';
import { Problem } from '../models/Problem.js';
import { Team } from '../models/Team.js';
import { getOrCreateConfig } from '../models/AuctionConfig.js';
import {
  placeBidAtomic,
  ignoreLotAtomic,
  closeLotAtomic,
  pushNextLotAtomic,
  computeLotEligibility,
  AuctionError,
} from '../services/auctionTransactions.js';
import {
  sanitizePublicLot,
  emitBidUpdated,
  emitLotIgnored,
  emitLotAwaitingConfirmation,
  emitLotClosed,
  emitLotLive,
} from '../services/auctionBroadcaster.js';

// Per-team short cooldown to stop rapid double-clicks / spam scripts
const BID_COOLDOWN_MS = 350;
const lastActionAtByTeam = new Map();

function checkTeamCooldown(teamId) {
  const now = Date.now();
  const prev = lastActionAtByTeam.get(teamId) || 0;
  if (now - prev < BID_COOLDOWN_MS) return false;
  lastActionAtByTeam.set(teamId, now);
  return true;
}

async function attachRedisAdapterIfConfigured(io) {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) return null;

  try {
    const [{ createAdapter }, { createClient }] = await Promise.all([
      import('@socket.io/redis-adapter'),
      import('redis'),
    ]);
    const pubClient = createClient({ url: redisUrl });
    const subClient = pubClient.duplicate();
    await Promise.all([pubClient.connect(), subClient.connect()]);
    io.adapter(createAdapter(pubClient, subClient));
    console.log('[SOCKET] Redis adapter attached for multi-instance scaling.');
    return { pubClient, subClient };
  } catch (err) {
    console.warn('[SOCKET] REDIS_URL set but adapter unavailable:', err.message);
    return null;
  }
}

export async function initSocketServer(httpServer, corsOptions) {
  const io = new Server(httpServer, {
    cors: corsOptions,
    pingTimeout: 20000,
    pingInterval: 10000,
  });

  const redisClients = await attachRedisAdapterIfConfigured(io);

  // Track online participant teams (unique teamIds across multi-tab connections)
  const socketsByTeam = new Map();

  function getPresencePayload() {
    const onlineTeamIds = [...socketsByTeam.entries()]
      .filter(([, count]) => count > 0)
      .map(([tid]) => tid);
    return {
      onlineTeamCount: onlineTeamIds.length,
      onlineTeamIds,
      totalSockets: io.engine.clientsCount || 0,
    };
  }

  function broadcastPresence() {
    io.to('role:ADMIN').to('role:DISPLAY').emit('presence:updated', getPresencePayload());
  }

  io.getPresencePayload = getPresencePayload;

  // JWT + Single-Session Socket Authentication
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) {
      return next(new Error('Unauthorized: missing token'));
    }
    try {
      const decoded = verifyToken(token);
      const normalizedRole = normalizeRole(decoded.role);
      if (normalizedRole === 'PARTICIPANT') {
        const team = await Team.findOne({ teamId: decoded.teamId })
          .select('activeSessionId isVerified')
          .lean();
        if (!team || team.isVerified === false) {
          return next(new Error('Unauthorized: account unavailable or unverified'));
        }
        if (!decoded.sid || !team.activeSessionId || decoded.sid !== team.activeSessionId) {
          return next(new Error('SESSION_REVOKED'));
        }
      }
      socket.user = {
        role: decoded.role,
        normalizedRole,
        teamId: decoded.teamId,
        sid: decoded.sid || null,
      };
      return next();
    } catch {
      return next(new Error('Unauthorized: invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const { role, normalizedRole, teamId } = socket.user;
    socket.join(`role:${role}`);
    socket.join(`role:${normalizedRole}`);
    socket.join(`team:${teamId}`);

    if (ADMIN_ROLES.has(role) || ADMIN_ROLES.has(normalizedRole)) {
      socket.join('role:ADMIN');
    }
    if (DISPLAY_ROLES.has(role) || DISPLAY_ROLES.has(normalizedRole)) {
      socket.join('role:DISPLAY');
    }

    if (normalizedRole === 'PARTICIPANT') {
      socketsByTeam.set(teamId, (socketsByTeam.get(teamId) || 0) + 1);
      broadcastPresence();
    } else if (ADMIN_ROLES.has(normalizedRole) || normalizedRole === 'DISPLAY') {
      socket.emit('presence:updated', getPresencePayload());
    }

    socket.on('bid:place', async (payload = {}, ack) => {
      if (normalizedRole !== 'PARTICIPANT') {
        return ack?.({ ok: false, error: 'Only participants can place bids.' });
      }
      if (!checkTeamCooldown(teamId)) {
        return ack?.({ ok: false, error: 'Too fast! Wait a moment before bidding again.', code: 'RATE_LIMITED' });
      }

      try {
        const result = await placeBidAtomic({
          teamId,
          problemId: payload?.problemId,
        });

        emitBidUpdated(io, result);

        // If nobody else can bid (remaining eligible bidders == 0), accelerate close to 3s
        if (result.eligibility?.eligibleCount === 0) {
          const config = await getOrCreateConfig();
          if (config.autoCloseOnAllIgnored) {
            const graceEndsAt = new Date(Date.now() + 3000);
            if (!result.lot.endsAt || new Date(result.lot.endsAt).getTime() > graceEndsAt.getTime()) {
              await Problem.updateOne(
                { _id: result.lot._id, status: 'LIVE' },
                { $set: { endsAt: graceEndsAt } }
              );
              io.emit('lot:closing_soon', {
                problemId: result.lot.problemId,
                reason: 'NO_MORE_ELIGIBLE_BIDDERS',
                endsAt: graceEndsAt,
                serverNow: Date.now(),
              });
            }
          }
        }

        return ack?.({ ok: true, lot: sanitizePublicLot(result.lot) });
      } catch (err) {
        if (err instanceof AuctionError) {
          return ack?.({ ok: false, error: err.message, code: err.code });
        }
        console.error('[SOCKET] bid:place error:', err);
        return ack?.({ ok: false, error: 'Server error placing bid.' });
      }
    });

    socket.on('lot:ignore', async (payload = {}, ack) => {
      if (normalizedRole !== 'PARTICIPANT') {
        return ack?.({ ok: false, error: 'Only participants can ignore a lot.' });
      }
      try {
        const result = await ignoreLotAtomic({
          teamId,
          problemId: payload?.problemId,
        });

        emitLotIgnored(io, result);

        // Check early auto-close when every eligible team has passed
        if (result.eligibility?.eligibleCount === 0) {
          const config = await getOrCreateConfig();
          if (config.autoCloseOnAllIgnored && !result.lot.isPaused) {
            const graceEndsAt = new Date(Date.now() + 3000);
            if (!result.lot.endsAt || new Date(result.lot.endsAt).getTime() > graceEndsAt.getTime()) {
              await Problem.updateOne(
                { _id: result.lot._id, status: 'LIVE' },
                { $set: { endsAt: graceEndsAt } }
              );
              io.emit('lot:closing_soon', {
                problemId: result.lot.problemId,
                reason: 'ALL_ELIGIBLE_IGNORED',
                endsAt: graceEndsAt,
                serverNow: Date.now(),
              });
            }
          }
        }

        return ack?.({ ok: true, problemId: result.lot.problemId });
      } catch (err) {
        if (err instanceof AuctionError) {
          return ack?.({ ok: false, error: err.message, code: err.code });
        }
        console.error('[SOCKET] lot:ignore error:', err);
        return ack?.({ ok: false, error: 'Server error ignoring lot.' });
      }
    });

    socket.on('disconnect', () => {
      if (normalizedRole === 'PARTICIPANT') {
        const nextCount = Math.max(0, (socketsByTeam.get(teamId) || 1) - 1);
        if (nextCount === 0) socketsByTeam.delete(teamId);
        else socketsByTeam.set(teamId, nextCount);
        broadcastPresence();
      }
    });
  });

  // Server-Authoritative Countdown + Auto-Pilot Loop (every 500ms, timer sync every 1000ms)
  let tickCount = 0;
  let busyTick = false;

  const timerInterval = setInterval(async () => {
    tickCount += 1;
    if (busyTick) return;
    busyTick = true;

    try {
      const activeLot = await Problem.findOne({ status: { $in: ['LIVE', 'AWAITING_CONFIRMATION'] } })
        .select('problemId status endsAt isPaused remainingMsOnPause leadingTeamId currentBid ignoredTeams')
        .lean();

      if (activeLot) {
        if (activeLot.status === 'AWAITING_CONFIRMATION') {
          // Wait quietly for the auctioneer to confirm sold / resume / mark unsold
          return;
        }

        const now = Date.now();
        if (!activeLot.isPaused && activeLot.endsAt && new Date(activeLot.endsAt).getTime() <= now) {
          const result = await closeLotAtomic({ problemId: activeLot.problemId, force: false });
          if (result.awaitingConfirmation) {
            await emitLotAwaitingConfirmation(io, result);
          } else if (result.closed) {
            await emitLotClosed(io, result);
          }
          return;
        }

        if (tickCount % 2 === 0) {
          io.emit('timer:sync', {
            problemId: activeLot.problemId,
            serverNow: now,
            endsAt: activeLot.endsAt,
            isPaused: activeLot.isPaused,
            remainingMsOnPause: activeLot.remainingMsOnPause,
          });
        }
        return;
      }

      // No LIVE lot: check Auto-Pilot inter-lot countdown
      const config = await getOrCreateConfig();
      if (config.autoPilotEnabled && config.nextLotAt) {
        const now = Date.now();
        const nextMs = new Date(config.nextLotAt).getTime();
        if (nextMs <= now) {
          try {
            const pushed = await pushNextLotAtomic();
            await emitLotLive(io, pushed);
          } catch (err) {
            // Queue empty or race -> clear nextLotAt cleanly
            config.nextLotAt = null;
            await config.save();
            if (err.code !== 'LOT_ALREADY_LIVE') {
              io.to('role:ADMIN').emit('config:updated', { config: config.toObject() });
            }
          }
        } else if (tickCount % 2 === 0) {
          io.emit('autopilot:tick', {
            nextLotAt: config.nextLotAt,
            serverNow: now,
          });
        }
      }
    } catch (err) {
      console.error('[TIMER] Loop error:', err);
    } finally {
      busyTick = false;
    }
  }, 500);

  // Graceful shutdown helper
  io.cleanup = async () => {
    clearInterval(timerInterval);
    if (redisClients) {
      await Promise.allSettled([
        redisClients.pubClient.quit(),
        redisClients.subClient.quit(),
      ]);
    }
    io.close();
  };

  return io;
}
