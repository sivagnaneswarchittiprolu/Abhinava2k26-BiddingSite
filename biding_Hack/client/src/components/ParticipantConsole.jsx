import { useCallback, useEffect, useState } from 'react';
import {
  LogOut,
  Volume2,
  VolumeX,
  Check,
  AlertCircle,
  Lock,
  Search,
  Trophy,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useServerCountdown } from '../hooks/useServerCountdown';
import { getNextBidAmount, getSlabForBid } from '../lib/slabs';
import { playBidSound, playGavelSoldSound, playLotLiveSound } from '../lib/sound';
import BrandMark from './BrandMark';
import SoldHammerOverlay from './SoldHammerOverlay';

const STATUS_LABEL = {
  PENDING: 'Upcoming',
  LIVE: 'Live',
  AWAITING_CONFIRMATION: 'Confirming',
  SOLD: 'Sold',
  UNSOLD: 'Unsold',
};

export default function ParticipantConsole({
  token,
  initialUser,
  socket,
  connected,
  reconnectTick,
  onLogout,
}) {
  const [team, setTeam] = useState(initialUser);
  const [config, setConfig] = useState({
    baseBidAmount: 500,
    bidIncrement: 50,
    bidSlabs: [],
    timerSeconds: 15,
    maxProblemsPerTeam: 2,
  });
  const [activeLot, setActiveLot] = useState(null);
  const [problems, setProblems] = useState([]);
  const [bidHistory, setBidHistory] = useState([]);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nextLotAt, setNextLotAt] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmIgnore, setConfirmIgnore] = useState(false);
  const [sideTab, setSideTab] = useState('feed'); // 'feed' | 'queue' | 'won'
  const [queueQuery, setQueueQuery] = useState('');
  const [soundOn, setSoundOn] = useState(false);
  const [toast, setToast] = useState({ type: '', text: '' });
  const [soldCelebration, setSoldCelebration] = useState(null);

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

  const showToast = useCallback((type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast((prev) => (prev.text === text ? { type: '', text: '' } : prev)), 3200);
  }, []);

  const hydrateState = useCallback(async () => {
    try {
      const data = await apiRequest('/api/auction/state', { token });
      if (data.user) setTeam(data.user);
      if (data.config) {
        setConfig(data.config);
        setNextLotAt(data.config.nextLotAt || null);
      }
      setActiveLot(data.activeLot || null);
      setBidHistory(data.bidHistory || []);
      setProblems(data.problems || []);
      if (data.serverNow) setServerOffsetMs(data.serverNow - Date.now());
    } catch (err) {
      showToast('error', err.message);
    }
  }, [token, showToast]);

  useEffect(() => {
    hydrateState();
  }, [hydrateState, reconnectTick]);

  useEffect(() => {
    if (!socket) return undefined;

    const onLotLive = ({ lot, config: nextConfig, problems: nextProblems, serverNow }) => {
      setActiveLot(lot);
      setConfirmIgnore(false);
      setNextLotAt(null);
      if (nextConfig) setConfig(nextConfig);
      if (nextProblems) setProblems(nextProblems);
      setBidHistory([]);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
      showToast('info', `${lot.problemId} is now live`);
      playLotLiveSound(soundOn);
    };

    const onBidUpdated = ({ lot, bidLog, serverNow }) => {
      setActiveLot(lot);
      if (bidLog) setBidHistory((prev) => [bidLog, ...prev].slice(0, 50));
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
      playBidSound(soundOn);
    };

    const onBidUndone = ({ lot, bidHistory: history, serverNow }) => {
      setActiveLot(lot);
      if (history) setBidHistory(history);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
      showToast('info', 'Organizer reverted the last bid');
    };

    const onTimerToggled = ({ lot, serverNow }) => {
      setActiveLot(lot);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
    };

    const onTimerSync = ({ serverNow, endsAt, isPaused, remainingMsOnPause }) => {
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
      setActiveLot((prev) => (prev ? { ...prev, endsAt, isPaused, remainingMsOnPause } : prev));
    };

    const onClosingSoon = ({ endsAt, reason, serverNow }) => {
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
      setActiveLot((prev) => (prev ? { ...prev, endsAt } : prev));
      showToast(
        'info',
        reason === 'ALL_ELIGIBLE_IGNORED' ? 'All eligible teams passed — closing' : 'Final call — closing in 3s'
      );
    };

    const onAwaitingConfirmation = ({ lot, config: nextConfig, problems: nextProblems }) => {
      setActiveLot(lot);
      if (nextConfig) setConfig(nextConfig);
      if (nextProblems) setProblems(nextProblems);
      showToast('info', 'Time up — waiting for auctioneer confirmation');
    };

    const onResumedFromConfirmation = ({ lot, config: nextConfig, problems: nextProblems, serverNow }) => {
      setActiveLot(lot);
      if (nextConfig) setConfig(nextConfig);
      if (nextProblems) setProblems(nextProblems);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
      showToast('info', `${lot.problemId} re-opened for bidding!`);
    };

    const onLotClosed = ({ lot, config: nextConfig, problems: nextProblems, winningTeam }) => {
      setActiveLot(null);
      setConfirmIgnore(false);
      if (nextConfig) {
        setConfig(nextConfig);
        setNextLotAt(nextConfig.nextLotAt || null);
      }
      if (nextProblems) setProblems(nextProblems);
      if (winningTeam && winningTeam.teamId === team?.teamId) setTeam(winningTeam);

      if (lot?.status === 'SOLD') {
        setSoldCelebration(lot);
        if (lot.winningTeamId === team?.teamId) {
          setSideTab('won');
        }
      } else {
        showToast('info', `${lot?.problemId || 'Lot'} closed unsold`);
      }
      playGavelSoldSound(soundOn);
    };

    const onWalletUpdated = ({ team: updatedTeam }) => {
      if (updatedTeam) setTeam(updatedTeam);
    };

    const onLotIgnored = ({ problemId, ignoredTeams }) => {
      setActiveLot((prev) => (prev && prev.problemId === problemId ? { ...prev, ignoredTeams } : prev));
    };

    const onConfigUpdated = ({ config: nextConfig }) => {
      if (nextConfig) {
        setConfig(nextConfig);
        setNextLotAt(nextConfig.nextLotAt || null);
      }
    };

    const onQueueUpdated = ({ problems: nextProblems }) => {
      if (nextProblems) setProblems(nextProblems);
    };

    const onAutopilotTick = ({ nextLotAt: nextAt, serverNow }) => {
      setNextLotAt(nextAt);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
    };

    const onWalletsReset = () => hydrateState();

    socket.on('lot:live', onLotLive);
    socket.on('lot:bid_updated', onBidUpdated);
    socket.on('lot:bid_undone', onBidUndone);
    socket.on('lot:timer_toggled', onTimerToggled);
    socket.on('timer:sync', onTimerSync);
    socket.on('lot:closing_soon', onClosingSoon);
    socket.on('lot:awaiting_confirmation', onAwaitingConfirmation);
    socket.on('lot:resumed_from_confirmation', onResumedFromConfirmation);
    socket.on('lot:closed', onLotClosed);
    socket.on('team:wallet_updated', onWalletUpdated);
    socket.on('lot:ignored', onLotIgnored);
    socket.on('config:updated', onConfigUpdated);
    socket.on('queue:updated', onQueueUpdated);
    socket.on('autopilot:tick', onAutopilotTick);
    socket.on('wallets:reset', onWalletsReset);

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
      socket.off('team:wallet_updated', onWalletUpdated);
      socket.off('lot:ignored', onLotIgnored);
      socket.off('config:updated', onConfigUpdated);
      socket.off('queue:updated', onQueueUpdated);
      socket.off('autopilot:tick', onAutopilotTick);
      socket.off('wallets:reset', onWalletsReset);
    };
  }, [socket, team?.teamId, hydrateState, soundOn, showToast]);

  const wonCount = team?.wonProblems?.length || 0;
  const maxWon = config?.maxProblemsPerTeam || 2;
  const isCappedOut = wonCount >= maxWon;
  const isLeading = Boolean(activeLot && activeLot.leadingTeamId === team?.teamId);
  const isIgnored = Boolean(activeLot && activeLot.ignoredTeams?.includes(team?.teamId));
  const isSpectator = isCappedOut || isIgnored;

  const totalBudget = team?.totalBudget || 0;
  const spentBudget = team?.spentBudget || 0;
  const lockedBudget = team?.lockedBudget || 0;
  const availableBudget = Math.max(0, totalBudget - spentBudget - lockedBudget);

  const spentPct = totalBudget > 0 ? Math.min(100, (spentBudget / totalBudget) * 100) : 0;
  const lockedPct = totalBudget > 0 ? Math.min(100 - spentPct, (lockedBudget / totalBudget) * 100) : 0;

  const nextBidAmount = getNextBidAmount(activeLot, config);
  const isOpeningBid = !activeLot?.leadingTeamId || !activeLot?.currentBid;
  const activeSlab = activeLot
    ? getSlabForBid(isOpeningBid ? nextBidAmount : activeLot.currentBid, config)
    : null;

  const isAwaitingConfirm = activeLot?.status === 'AWAITING_CONFIRMATION';
  const timerDuration = Math.max(5, config?.timerSeconds || 15);
  const timerProgressPct = activeLot && !isAwaitingConfirm
    ? Math.min(100, Math.max(0, (secondsLeft / timerDuration) * 100))
    : 0;
  const isUrgent = Boolean(activeLot && !isAwaitingConfirm && !activeLot.isPaused && secondsLeft > 0 && secondsLeft <= 5);

  const canPlaceBid =
    Boolean(activeLot) &&
    !isAwaitingConfirm &&
    !activeLot.isPaused &&
    secondsLeft > 0 &&
    !isSpectator &&
    !isLeading &&
    availableBudget >= nextBidAmount &&
    !actionBusy;

  const handlePlaceBid = useCallback(() => {
    if (!canPlaceBid || !socket) return;
    setActionBusy(true);
    socket.emit('bid:place', { problemId: activeLot.problemId }, (res) => {
      setActionBusy(false);
      if (!res?.ok) showToast('error', res?.error || 'Bid rejected.');
    });
  }, [canPlaceBid, socket, activeLot?.problemId, showToast]);

  // Keyboard shortcut: press Space or B to bid quickly on desktop
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if ((e.code === 'Space' || e.key.toLowerCase() === 'b') && canPlaceBid) {
        e.preventDefault();
        handlePlaceBid();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canPlaceBid, handlePlaceBid]);

  const handleIgnoreLot = () => {
    if (!activeLot || isLeading || isSpectator || actionBusy || !socket) return;
    setActionBusy(true);
    socket.emit('lot:ignore', { problemId: activeLot.problemId }, (res) => {
      setActionBusy(false);
      setConfirmIgnore(false);
      if (!res?.ok) showToast('error', res?.error || 'Unable to pass.');
      else showToast('info', 'Passed — watching this lot as spectator');
    });
  };

  const filteredProblems = problems.filter((p) => {
    if (!queueQuery.trim()) return true;
    const q = queueQuery.toLowerCase();
    return (
      p.problemId.toLowerCase().includes(q) ||
      p.statement.toLowerCase().includes(q) ||
      (p.domainTag || '').toLowerCase().includes(q)
    );
  });

  const soldTotal = problems.filter((p) => p.status === 'SOLD').length;

  return (
    <div className="min-h-screen flex flex-col pb-24 sm:pb-8">
      {/* Slim Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/92 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark size={26} />
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-sm font-semibold text-ink truncate">
                {team?.teamName}
              </span>
              <span className="hidden sm:inline font-mono text-xs text-subtle">
                {team?.teamId}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-1.5 text-xs text-muted pr-1">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connected ? 'bg-signal-green' : 'bg-signal-red animate-pulse'
                }`}
              />
              <span className="hidden sm:inline">{connected ? 'Live' : 'Reconnecting'}</span>
            </div>

            <button
              onClick={() => setSoundOn((v) => !v)}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-line text-muted hover:text-ink hover:bg-surface transition"
              title={soundOn ? 'Mute sound cues' : 'Enable sound cues'}
            >
              {soundOn ? <Volume2 className="h-3.5 w-3.5 text-brass" /> : <VolumeX className="h-3.5 w-3.5" />}
            </button>

            <button
              onClick={onLogout}
              className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-line text-xs text-muted hover:text-ink hover:bg-surface transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      {!connected && (
        <div className="bg-signal-red text-white text-center py-1.5 text-xs font-medium">
          Connection dropped — reconnecting and syncing live state…
        </div>
      )}

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 pt-6 space-y-6">
        {/* Unified Purse Strip with Segmented Visual Bar */}
        <section className="panel px-5 py-4 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div className="flex flex-wrap items-baseline gap-6 sm:gap-10">
              <div>
                <p className="text-[11px] text-subtle">Available purse</p>
                <p className="font-mono text-2xl font-semibold text-ink tabular-nums">
                  {availableBudget.toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-subtle">Locked</p>
                <p className="font-mono text-base font-medium text-brass tabular-nums">
                  {lockedBudget.toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-subtle">Spent</p>
                <p className="font-mono text-base font-medium text-muted tabular-nums">
                  {spentBudget.toLocaleString()}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-5">
              <div className="text-right">
                <p className="text-[11px] text-subtle">Statements won</p>
                <p className="font-mono text-base font-semibold text-ink tabular-nums">
                  {wonCount} <span className="text-subtle font-normal">/ {maxWon}</span>
                </p>
              </div>
              <div className="hidden sm:block text-right pl-5 border-l border-line">
                <p className="text-[11px] text-subtle">Auction progress</p>
                <p className="font-mono text-base font-medium text-muted tabular-nums">
                  {soldTotal} <span className="text-subtle font-normal">/ {problems.length}</span>
                </p>
              </div>
            </div>
          </div>

          {/* Segmented Bar */}
          <div className="h-1.5 w-full rounded-full bg-well overflow-hidden flex">
            <div
              className="h-full bg-muted/45 transition-all duration-300"
              style={{ width: `${spentPct}%` }}
              title={`Spent: ${spentBudget}`}
            />
            <div
              className="h-full bg-brass transition-all duration-300"
              style={{ width: `${lockedPct}%` }}
              title={`Locked in bid: ${lockedBudget}`}
            />
          </div>
        </section>

        {/* Main Workspace Split */}
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          {/* Focal Auction Stage */}
          <section className="lg:col-span-7 panel overflow-hidden">
            {/* Linear Countdown Bar */}
            <div className="h-1 w-full bg-well">
              <div
                className={`h-full transition-all duration-200 ${
                  !activeLot
                    ? 'bg-transparent'
                    : activeLot.isPaused
                    ? 'bg-muted'
                    : isUrgent
                    ? 'bg-signal-red'
                    : 'bg-brass'
                }`}
                style={{ width: activeLot ? `${timerProgressPct}%` : '0%' }}
              />
            </div>

            {activeLot ? (
              <div className="p-6 sm:p-8 space-y-8">
                {/* Meta & Clock */}
                <div className="flex items-start justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-xs font-semibold text-brass">
                      {activeLot.problemId}
                    </span>
                    <span className="text-subtle">·</span>
                    <span className="text-xs text-muted">{activeLot.domainTag || 'General'}</span>
                    {isSpectator && (
                      <>
                        <span className="text-subtle">·</span>
                        <span className="text-xs text-muted">Spectator mode</span>
                      </>
                    )}
                  </div>
                  <div
                    className={`font-mono text-2xl font-semibold tabular-nums leading-none ${
                      isAwaitingConfirm
                        ? 'text-brass'
                        : activeLot.isPaused
                        ? 'text-muted'
                        : isUrgent
                        ? 'text-signal-red'
                        : 'text-ink'
                    }`}
                  >
                    {isAwaitingConfirm ? 'HOLD' : activeLot.isPaused ? 'PAUSED' : `${String(secondsLeft).padStart(2, '0')}s`}
                  </div>
                </div>

                {/* Statement */}
                <h1 className="font-display text-xl sm:text-2xl font-medium leading-[1.35] tracking-[-0.01em] text-ink">
                  {activeLot.statement}
                </h1>

                {/* Price + Leader Focal Block */}
                <div className="grid sm:grid-cols-2 gap-6 py-6 border-y border-line">
                  <div className="space-y-1">
                    <p className="text-xs text-muted">
                      {isOpeningBid ? 'Opening base bid' : 'Current highest bid'}
                    </p>
                    <p
                      key={activeLot.currentBid}
                      className="animate-bid-pop font-mono text-5xl font-semibold tracking-tight tabular-nums text-ink"
                    >
                      {(isOpeningBid ? nextBidAmount : activeLot.currentBid).toLocaleString()}
                    </p>
                    {activeSlab && (
                      <p className="font-mono text-xs text-subtle pt-1">
                        Increment <span className="text-brass">+{activeSlab.increment}</span>
                        {activeSlab.nextIncrement
                          ? ` · +${activeSlab.nextIncrement} at ${activeSlab.nextThreshold.toLocaleString()}`
                          : ' · top slab'}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col justify-center space-y-1.5 sm:pl-6 sm:border-l sm:border-line">
                    <p className="text-xs text-muted">Leading team</p>
                    <p className="font-display text-xl font-semibold text-ink truncate">
                      {activeLot.leadingTeamName || 'Open for first bid'}
                    </p>
                    {isLeading ? (
                      <p className="inline-flex items-center gap-1.5 text-xs font-medium text-signal-green">
                        <Check className="h-3.5 w-3.5" /> You hold the highest bid
                      </p>
                    ) : activeLot.leadingTeamId ? (
                      <p className="font-mono text-xs text-subtle">{activeLot.leadingTeamId}</p>
                    ) : (
                      <p className="text-xs text-subtle">Be the first to step in</p>
                    )}
                  </div>
                </div>

                {/* Primary Actions */}
                {isAwaitingConfirm ? (
                  <div className="rounded-xl border border-brass-border bg-brass-dim px-4 py-3.5 text-center space-y-1">
                    <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-brass">
                      Pending auctioneer confirmation
                    </p>
                    <p className="text-xs text-muted">
                      Bidding closed at <span className="font-mono text-ink">{activeLot.currentBid.toLocaleString()}</span> ({activeLot.leadingTeamName}). Waiting for the final gavel.
                    </p>
                  </div>
                ) : !isSpectator ? (
                  <div className="flex flex-col sm:flex-row items-stretch gap-3">
                    <button
                      onClick={handlePlaceBid}
                      disabled={!canPlaceBid}
                      className="btn-brass flex-1 rounded-xl px-5 py-3.5 text-sm inline-flex items-center justify-center gap-2.5"
                    >
                      <span>
                        {isLeading
                          ? 'Holding highest bid'
                          : availableBudget < nextBidAmount
                          ? `Need ${nextBidAmount.toLocaleString()} credits`
                          : isOpeningBid
                          ? `Open bid · ${nextBidAmount.toLocaleString()}`
                          : `Place bid · ${nextBidAmount.toLocaleString()}`}
                      </span>
                      {canPlaceBid && <span className="kbd hidden sm:inline-flex">SPACE</span>}
                    </button>

                    {!confirmIgnore ? (
                      <button
                        onClick={() => setConfirmIgnore(true)}
                        disabled={isLeading || actionBusy}
                        className="btn-ghost rounded-xl px-5 py-3.5 text-sm"
                      >
                        Pass
                      </button>
                    ) : (
                      <div className="flex gap-2">
                        <button
                          onClick={handleIgnoreLot}
                          disabled={actionBusy}
                          className="rounded-xl bg-signal-red px-4 py-3.5 text-sm font-medium text-white hover:bg-red-500 transition"
                        >
                          Confirm pass
                        </button>
                        <button
                          onClick={() => setConfirmIgnore(false)}
                          className="btn-ghost rounded-xl px-4 py-3.5 text-sm"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-2.5 rounded-xl bg-well border border-line px-4 py-3 text-xs text-muted">
                    <Lock className="h-4 w-4 text-subtle shrink-0" />
                    <span>
                      {isCappedOut
                        ? `You have won the maximum of ${maxWon} problem statements.`
                        : 'You passed on this lot. Bidding re-opens on the next statement.'}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="px-8 py-20 text-center space-y-2.5">
                <p className="font-mono text-xs uppercase tracking-[0.16em] text-subtle">
                  Standing by
                </p>
                <h2 className="font-display text-2xl font-semibold text-ink">
                  Waiting for next lot
                </h2>
                <p className="text-sm text-muted max-w-sm mx-auto">
                  {nextLotAt && nextLotSeconds > 0
                    ? `Next problem opens automatically in ${nextLotSeconds}s.`
                    : 'Browse upcoming problems in the Queue tab to plan your credits.'}
                </p>
              </div>
            )}
          </section>

          {/* Right Tabbed Sidebar */}
          <aside className="lg:col-span-5 panel overflow-hidden">
            <div className="flex border-b border-line px-2 pt-2">
              {[
                { id: 'feed', label: `Bids (${bidHistory.length})` },
                { id: 'queue', label: `Queue (${problems.length})` },
                { id: 'won', label: `Won (${wonCount})` },
              ].map((t) => {
                const active = sideTab === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => setSideTab(t.id)}
                    className={`flex-1 pb-2.5 pt-1.5 text-xs font-medium border-b-2 transition ${
                      active
                        ? 'border-brass text-ink'
                        : 'border-transparent text-subtle hover:text-muted'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="p-4 max-h-[460px] overflow-y-auto">
              {sideTab === 'feed' && (
                <div className="divide-y divide-line">
                  {bidHistory.length === 0 ? (
                    <p className="py-12 text-center text-xs text-subtle">
                      {activeLot ? 'No bids placed yet.' : 'No active lot.'}
                    </p>
                  ) : (
                    bidHistory.map((b, idx) => (
                      <div
                        key={b._id || `${b.teamId}-${b.amount}`}
                        className={`flex items-center justify-between py-2.5 ${
                          idx === 0 ? 'text-ink' : 'text-muted'
                        }`}
                      >
                        <div className="min-w-0 pr-3">
                          <p className="text-sm font-medium truncate">
                            {b.teamName}
                            {b.teamId === team?.teamId && (
                              <span className="ml-2 text-[11px] font-medium text-signal-green">You</span>
                            )}
                          </p>
                          <p className="font-mono text-[11px] text-subtle">
                            {b.teamId} {b.incrementUsed > 0 ? `· +${b.incrementUsed}` : '· opening'}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-sm tabular-nums ${
                            idx === 0 ? 'font-semibold text-brass' : 'font-normal text-muted'
                          }`}
                        >
                          {b.amount.toLocaleString()}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {sideTab === 'queue' && (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-subtle" />
                    <input
                      type="text"
                      placeholder="Filter statements or domain…"
                      value={queueQuery}
                      onChange={(e) => setQueueQuery(e.target.value)}
                      className="input-field w-full pl-8 pr-3 py-2 text-xs"
                    />
                  </div>
                  <div className="divide-y divide-line">
                    {filteredProblems.length === 0 ? (
                      <p className="py-10 text-center text-xs text-subtle">No matching statements.</p>
                    ) : (
                      filteredProblems.map((p) => (
                        <div key={p._id || p.problemId} className="py-3 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-medium text-brass">
                                {p.problemId}
                              </span>
                              <span className="text-[11px] text-subtle">{p.domainTag || 'General'}</span>
                            </div>
                            <span
                              className={`text-[11px] font-medium ${
                                p.status === 'LIVE'
                                  ? 'text-signal-green'
                                  : p.status === 'SOLD'
                                  ? 'text-muted'
                                  : 'text-subtle'
                              }`}
                            >
                              {STATUS_LABEL[p.status] || p.status}
                            </span>
                          </div>
                          <p className="text-xs text-ink/90 line-clamp-2 leading-relaxed">
                            {p.statement}
                          </p>
                          {p.status === 'SOLD' && (
                            <p className="font-mono text-[11px] text-subtle">
                              {p.winningTeamName} · {p.winningBid?.toLocaleString()}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {sideTab === 'won' && (
                <div className="space-y-3">
                  {wonCount === 0 ? (
                    <div className="py-12 text-center space-y-2">
                      <Trophy className="mx-auto h-5 w-5 text-subtle" />
                      <p className="text-xs text-subtle">No statements won yet.</p>
                    </div>
                  ) : (
                    team.wonProblems.map((wp) => (
                      <div key={wp._id || wp.problemId} className="panel-subtle p-4 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-semibold text-brass">
                            {wp.problemId}
                          </span>
                          <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                            {(wp.winningBid || 0).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-xs text-muted leading-relaxed">{wp.statement}</p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile Sticky Bid Bar */}
      {activeLot && !isAwaitingConfirm && !isSpectator && (
        <div className="fixed bottom-0 inset-x-0 z-40 sm:hidden border-t border-line bg-canvas/95 px-4 py-3 backdrop-blur-md">
          <button
            onClick={handlePlaceBid}
            disabled={!canPlaceBid}
            className="btn-brass w-full rounded-xl py-3.5 text-sm"
          >
            {isLeading ? 'Holding highest bid' : `Place bid · ${nextBidAmount.toLocaleString()}`}
          </button>
        </div>
      )}

      {/* Hammer Drop SOLD Celebration Overlay */}
      <SoldHammerOverlay
        lot={soldCelebration}
        isWinner={Boolean(soldCelebration && soldCelebration.winningTeamId === team?.teamId)}
        onClose={() => setSoldCelebration(null)}
        durationMs={soldCelebration?.winningTeamId === team?.teamId ? 5800 : 4200}
      />

      {/* Floating Toast (Zero layout shift!) */}
      {toast.text && (
        <div className="fixed bottom-5 right-5 z-50 hidden sm:flex items-center gap-2.5 rounded-xl border border-lineStrong bg-surface px-4 py-2.5 text-xs font-medium text-ink shadow-xl">
          {toast.type === 'error' ? (
            <AlertCircle className="h-4 w-4 text-signal-red shrink-0" />
          ) : (
            <Check className="h-4 w-4 text-brass shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
