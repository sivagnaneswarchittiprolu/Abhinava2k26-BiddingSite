import { useCallback, useEffect, useState } from 'react';
import { Volume2, VolumeX, ArrowLeft, LogOut } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useServerCountdown } from '../hooks/useServerCountdown';
import { getSlabForBid, getEffectiveBaseBid } from '../lib/slabs';
import { playBidSound, playGavelSoldSound, playLotLiveSound, playTickSound } from '../lib/sound';
import BrandMark from './BrandMark';
import DifficultyBadge from './DifficultyBadge';
import SoldHammerOverlay from './SoldHammerOverlay';

export default function StageView({
  token,
  socket,
  connected,
  reconnectTick,
  canReturnToAdmin,
  onBackToAdmin,
  onLogout,
}) {
  const [config, setConfig] = useState(null);
  const [activeLot, setActiveLot] = useState(null);
  const [bidHistory, setBidHistory] = useState([]);
  const [problems, setProblems] = useState([]);
  const [presence, setPresence] = useState({ onlineTeamCount: 0 });
  const [eligibility, setEligibility] = useState(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nextLotAt, setNextLotAt] = useState(null);
  const [soldFlash, setSoldFlash] = useState(null);
  const [soundOn, setSoundOn] = useState(true);

  const secondsLeft = useServerCountdown({
    endsAt: activeLot?.endsAt,
    isPaused: activeLot?.isPaused,
    remainingMsOnPause: activeLot?.remainingMsOnPause,
    serverOffsetMs,
  });

  const nextLotSeconds = useServerCountdown({
    endsAt: !activeLot ? nextLotAt : null,
    isPaused: false,
    remainingMsOnPause: 0,
    serverOffsetMs,
  });

  const hydrate = useCallback(async () => {
    try {
      const data = await apiRequest('/api/auction/state', { token });
      if (data.config) {
        setConfig(data.config);
        setNextLotAt(data.config.nextLotAt || null);
      }
      setActiveLot(data.activeLot || null);
      setBidHistory(data.bidHistory || []);
      setProblems(data.problems || []);
      setEligibility(data.eligibility || null);
      if (data.presence) setPresence(data.presence);
      if (data.serverNow) setServerOffsetMs(data.serverNow - Date.now());
    } catch (err) {
      console.error('[STAGE] Hydrate failed:', err);
    }
  }, [token]);

  useEffect(() => {
    hydrate();
  }, [hydrate, reconnectTick]);

  useEffect(() => {
    if (activeLot && !activeLot.isPaused && secondsLeft > 0 && secondsLeft <= 5) {
      playTickSound(soundOn);
    }
  }, [secondsLeft, activeLot, soundOn]);

  useEffect(() => {
    if (!socket) return undefined;

    const onLotLive = ({ lot, config: nextCfg, problems: nextProblems, eligibility: nextElig, serverNow }) => {
      setSoldFlash(null);
      setActiveLot(lot);
      setBidHistory([]);
      setNextLotAt(null);
      if (nextCfg) setConfig(nextCfg);
      if (nextProblems) setProblems(nextProblems);
      if (nextElig) setEligibility(nextElig);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
      playLotLiveSound(soundOn);
    };
    const onBidUpdated = ({ lot, bidLog, eligibility: nextElig, serverNow }) => {
      setActiveLot(lot);
      if (bidLog) setBidHistory((prev) => [bidLog, ...prev].slice(0, 7));
      if (nextElig) setEligibility(nextElig);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
      playBidSound(soundOn);
    };
    const onBidUndone = ({ lot, bidHistory: history, eligibility: nextElig, serverNow }) => {
      setActiveLot(lot);
      if (history) setBidHistory(history.slice(0, 7));
      if (nextElig) setEligibility(nextElig);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
    };
    const onTimerToggled = ({ lot, serverNow }) => {
      setActiveLot(lot);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
    };
    const onTimerSync = ({ serverNow, endsAt, isPaused, remainingMsOnPause }) => {
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
      setActiveLot((prev) => (prev ? { ...prev, endsAt, isPaused, remainingMsOnPause } : prev));
    };
    const onClosingSoon = ({ endsAt, serverNow }) => {
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
      setActiveLot((prev) => (prev ? { ...prev, endsAt } : prev));
    };
    const onAwaitingConfirmation = ({ lot, config: nextCfg, problems: nextProblems }) => {
      setActiveLot(lot);
      if (nextCfg) setConfig(nextCfg);
      if (nextProblems) setProblems(nextProblems);
    };
    const onResumedFromConfirmation = ({ lot, config: nextCfg, eligibility: nextElig, problems: nextProblems, serverNow }) => {
      setActiveLot(lot);
      if (nextCfg) setConfig(nextCfg);
      if (nextElig) setEligibility(nextElig);
      if (nextProblems) setProblems(nextProblems);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
    };
    const onLotClosed = ({ lot, config: nextCfg, problems: nextProblems, serverNow }) => {
      setActiveLot(null);
      setEligibility(null);
      if (nextCfg) {
        setConfig(nextCfg);
        setNextLotAt(nextCfg.nextLotAt || null);
      }
      if (nextProblems) setProblems(nextProblems);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
      setSoldFlash(lot);
      playGavelSoldSound(soundOn);
      setTimeout(() => setSoldFlash((prev) => (prev?.problemId === lot?.problemId ? null : prev)), 5500);
    };
    const onQueueUpdated = ({ problems: nextProblems }) => nextProblems && setProblems(nextProblems);
    const onConfigUpdated = ({ config: nextCfg }) => {
      if (nextCfg) {
        setConfig(nextCfg);
        setNextLotAt(nextCfg.nextLotAt || null);
      }
    };
    const onAutopilotTick = ({ nextLotAt: nextAt, serverNow }) => {
      setNextLotAt(nextAt);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
    };
    const onPresence = (p) => setPresence(p);
    const onElig = ({ eligibility: e }) => setEligibility(e);

    socket.on('lot:live', onLotLive);
    socket.on('lot:bid_updated', onBidUpdated);
    socket.on('lot:bid_undone', onBidUndone);
    socket.on('lot:timer_toggled', onTimerToggled);
    socket.on('timer:sync', onTimerSync);
    socket.on('lot:closing_soon', onClosingSoon);
    socket.on('lot:awaiting_confirmation', onAwaitingConfirmation);
    socket.on('lot:resumed_from_confirmation', onResumedFromConfirmation);
    socket.on('lot:closed', onLotClosed);
    socket.on('queue:updated', onQueueUpdated);
    socket.on('config:updated', onConfigUpdated);
    socket.on('autopilot:tick', onAutopilotTick);
    socket.on('presence:updated', onPresence);
    socket.on('lot:eligibility_updated', onElig);

    return () => {
      socket.off('lot:live', onLotLive);
      socket.off('lot:bid_updated', onBidUpdated);
      socket.off('lot:bid_undone', onBidUndone);
      socket.off('lot:timer_toggled', onTimerToggled);
      socket.off('timer:sync', onTimerSync);
      socket.off('lot:closing_soon', onClosingSoon);
      socket.off('lot:awaiting_confirmation', onAwaitingConfirmation);
      socket.off('lot:resumed_from_confirmation', onResumedFromConfirmation);
      socket.off('lot:closed', onLotClosed);
      socket.off('queue:updated', onQueueUpdated);
      socket.off('config:updated', onConfigUpdated);
      socket.off('autopilot:tick', onAutopilotTick);
      socket.off('presence:updated', onPresence);
      socket.off('lot:eligibility_updated', onElig);
    };
  }, [socket, soundOn]);

  const soldCount = problems.filter((p) => p.status === 'SOLD').length;
  const activeSlab = activeLot
    ? getSlabForBid(activeLot.currentBid || config?.baseBidAmount || 500, config)
    : null;

  const isAwaitingConfirm = activeLot?.status === 'AWAITING_CONFIRMATION';
  const timerDuration = Math.max(5, config?.timerSeconds || 15);
  const timerPct = activeLot && !isAwaitingConfirm ? Math.min(100, Math.max(0, (secondsLeft / timerDuration) * 100)) : 0;
  const isUrgent = Boolean(activeLot && !isAwaitingConfirm && !activeLot.isPaused && secondsLeft > 0 && secondsLeft <= 5);

  const callStatus = isAwaitingConfirm
    ? 'Awaiting gavel'
    : activeLot && !activeLot.isPaused
    ? secondsLeft <= 3 && secondsLeft > 0
      ? 'Going twice'
      : secondsLeft <= 7 && secondsLeft > 0
      ? 'Going once'
      : 'Live bidding'
    : 'Paused';

  return (
    <div className="min-h-screen flex flex-col bg-well text-ink select-none">
      {/* Broadcast Top Strip */}
      <header className="h-16 px-8 border-b border-line flex items-center justify-between bg-canvas">
        <div className="flex items-center gap-3.5">
          <BrandMark size={28} />
          <div className="flex items-baseline gap-3">
            <h1 className="font-display text-base font-semibold tracking-tight text-ink">
              Abhinava Live Auction
            </h1>
            <span className="hidden sm:inline text-xs text-subtle">
              ISTE · VIT Bhimavaram
            </span>
          </div>
        </div>

        <div className="flex items-center gap-5">
          <div className="hidden md:flex items-center gap-5 font-mono text-xs text-muted tabular-nums">
            <span>{presence.onlineTeamCount} teams online</span>
            <span className="text-brass">{soldCount} / {problems.length} sold</span>
          </div>
          <span className={`h-2 w-2 rounded-full ${connected ? 'bg-signal-green' : 'bg-signal-red'}`} />
          <button
            onClick={() => setSoundOn((v) => !v)}
            className="text-muted hover:text-ink transition"
            title={soundOn ? 'Mute stage audio' : 'Unmute stage audio'}
          >
            {soundOn ? <Volume2 className="h-4 w-4 text-brass" /> : <VolumeX className="h-4 w-4" />}
          </button>
          {canReturnToAdmin ? (
            <button onClick={onBackToAdmin} className="btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs">
              <ArrowLeft className="h-3.5 w-3.5" /> Studio
            </button>
          ) : (
            <button onClick={onLogout} className="text-subtle hover:text-ink transition">
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Full-Width Countdown Bar */}
      <div className="h-1.5 w-full bg-surface">
        <div
          className={`h-full transition-all duration-200 ${
            !activeLot ? 'bg-transparent' : activeLot.isPaused ? 'bg-muted' : isUrgent ? 'bg-signal-red' : 'bg-brass'
          }`}
          style={{ width: `${timerPct}%` }}
        />
      </div>

      {/* Main Broadcast Frame */}
      <main className="flex-1 flex items-center justify-center px-8 lg:px-14 py-10">
        {activeLot ? (
          <div className="w-full max-w-7xl grid lg:grid-cols-12 gap-12 items-start">
            {/* Left Hero Column */}
            <div className="lg:col-span-8 space-y-10">
              <div className="flex items-center justify-between gap-6">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-lg font-semibold text-brass">
                    {activeLot.problemId}
                  </span>
                  <span className="text-subtle">·</span>
                  <span className="font-mono text-sm text-muted">{activeLot.setLabel || 'Set 1'}</span>
                  <DifficultyBadge difficulty={activeLot.difficulty} price={getEffectiveBaseBid(activeLot, config)} size="lg" />
                  <span className={`font-mono text-xs uppercase tracking-[0.16em] ${isUrgent ? 'text-signal-red font-semibold' : 'text-signal-green'}`}>
                    {callStatus}
                  </span>
                </div>
                <span className={`font-mono text-6xl font-semibold tabular-nums leading-none ${isAwaitingConfirm ? 'text-brass' : isUrgent ? 'text-signal-red' : 'text-ink'}`}>
                  {isAwaitingConfirm ? 'HOLD' : String(secondsLeft).padStart(2, '0')}
                </span>
              </div>

              <div className="space-y-3">
                <h2 className="font-display text-4xl lg:text-5xl font-semibold leading-[1.15] tracking-[-0.025em] text-ink">
                  {activeLot.displayName || activeLot.statement}
                </h2>
                <p className="text-lg text-muted">{activeLot.domainTag || 'General'}</p>
              </div>

              <div className="grid sm:grid-cols-2 gap-10 pt-10 border-t border-line">
                <div className="space-y-2">
                  <p className="text-xs uppercase tracking-[0.14em] text-subtle">
                    {activeLot.currentBid > 0 ? 'Current bid' : 'Opening bid'}
                  </p>
                  <p
                    key={activeLot.currentBid}
                    className="animate-bid-pop font-mono text-7xl lg:text-8xl font-semibold tracking-tight tabular-nums text-brass leading-none"
                  >
                    {(activeLot.currentBid > 0
                      ? activeLot.currentBid
                      : getEffectiveBaseBid(activeLot, config)
                    ).toLocaleString()}
                  </p>
                  {activeSlab && (
                    <p className="font-mono text-sm text-muted pt-2">
                      +{activeSlab.increment} step
                      {activeSlab.nextIncrement ? ` · next tier +${activeSlab.nextIncrement} at ${activeSlab.nextThreshold.toLocaleString()}` : ''}
                    </p>
                  )}
                </div>

                <div className="flex flex-col justify-end space-y-2 pb-1">
                  <p className="text-xs uppercase tracking-[0.14em] text-subtle">Leading team</p>
                  <p className="font-display text-4xl lg:text-5xl font-semibold text-ink leading-tight truncate">
                    {activeLot.leadingTeamName || 'Awaiting opener'}
                  </p>
                  <p className="font-mono text-sm text-muted">
                    {activeLot.leadingTeamId || ''}
                    {eligibility ? ` · ${eligibility.eligibleCount} eligible · ${eligibility.ignoredCount} passed` : ''}
                  </p>
                </div>
              </div>
            </div>

            {/* Right Minimal Broadcast Ticker */}
            <aside className="lg:col-span-4 border-l border-line pl-10 space-y-5">
              <p className="font-mono text-xs uppercase tracking-[0.16em] text-subtle">
                Recent bids
              </p>
              <div className="divide-y divide-line">
                {bidHistory.length === 0 ? (
                  <p className="py-12 text-sm text-subtle">Waiting for opening bid…</p>
                ) : (
                  bidHistory.map((b, i) => (
                    <div key={b._id || `${b.teamId}-${b.amount}`} className="py-4 flex items-baseline justify-between gap-4">
                      <div className="min-w-0">
                        <p className={`truncate font-display ${i === 0 ? 'text-xl font-semibold text-ink' : 'text-base text-muted'}`}>
                          {b.teamName}
                        </p>
                        <p className="font-mono text-xs text-subtle mt-0.5">
                          {b.teamId} {b.incrementUsed > 0 ? `· +${b.incrementUsed}` : '· opening'}
                        </p>
                      </div>
                      <span className={`font-mono tabular-nums ${i === 0 ? 'text-3xl font-semibold text-brass' : 'text-lg text-muted'}`}>
                        {b.amount.toLocaleString()}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </aside>
          </div>
        ) : soldFlash ? (
          <div className="w-full max-w-4xl text-center space-y-6 animate-bid-pop">
            <p className="font-mono text-sm uppercase tracking-[0.28em] text-brass">
              {soldFlash.status === 'SOLD' ? 'Sold' : 'Closed unsold'}
            </p>
            <p className="font-mono text-xl text-muted">{soldFlash.problemId}</p>
            {soldFlash.status === 'SOLD' ? (
              <>
                <h2 className="font-display text-6xl lg:text-7xl font-semibold tracking-tight text-ink">
                  {soldFlash.winningTeamName}
                </h2>
                <p className="font-mono text-7xl lg:text-8xl font-semibold text-brass tabular-nums pt-2">
                  {soldFlash.winningBid?.toLocaleString()}
                </p>
              </>
            ) : (
              <h2 className="font-display text-4xl font-medium text-muted">
                Eligible for accelerated round
              </h2>
            )}
            {nextLotAt && nextLotSeconds > 0 && (
              <p className="pt-6 font-mono text-sm text-subtle">
                Next problem opens in {nextLotSeconds}s
              </p>
            )}
          </div>
        ) : (
          <div className="text-center space-y-4">
            <p className="font-mono text-xs uppercase tracking-[0.24em] text-brass">
              Abhinava · ISTE VIT Bhimavaram
            </p>
            <h2 className="font-display text-5xl font-semibold tracking-tight text-ink">
              Standing by for next lot
            </h2>
            <p className="text-base text-muted">
              {nextLotAt && nextLotSeconds > 0
                ? `Next statement goes live in ${nextLotSeconds}s`
                : `${soldCount} of ${problems.length} statements allocated`}
            </p>
          </div>
        )}
      </main>
      {/* Full-Screen Gavel Hammer-Drop SOLD Overlay on Projector */}
      <SoldHammerOverlay
        lot={soldFlash?.status === 'SOLD' ? soldFlash : null}
        onClose={() => setSoldFlash(null)}
        durationMs={3600}
      />
    </div>
  );
}
