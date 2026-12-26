import { Play, Pause, Square, RotateCcw, ArrowRight, Check } from 'lucide-react';
import { getSlabForBid, getEffectiveBaseBid } from '../../lib/slabs';
import DifficultyBadge from '../DifficultyBadge';

export default function StageTab({
  config,
  activeLot,
  bidHistory,
  secondsLeft,
  nextLotSeconds,
  eligibility,
  presence,
  counts,
  teams,
  busyAction,
  onNavigate,
  onPushNext,
  onPauseResume,
  onForceClose,
  onUndoBid,
  onConfirmSold,
  onResumeFromConfirmation,
  onMarkUnsold,
  onToggleAutoPilot,
}) {
  const isAwaitingConfirm = activeLot?.status === 'AWAITING_CONFIRMATION';
  const activeSlab = activeLot
    ? getSlabForBid(
        activeLot.currentBid > 0 ? activeLot.currentBid : getEffectiveBaseBid(activeLot, config),
        config
      )
    : null;

  const timerDuration = Math.max(5, config?.timerSeconds || 15);
  const timerPct = activeLot && !isAwaitingConfirm ? Math.min(100, Math.max(0, (secondsLeft / timerDuration) * 100)) : 0;
  const isUrgent = Boolean(activeLot && !isAwaitingConfirm && !activeLot.isPaused && secondsLeft > 0 && secondsLeft <= 5);

  const totalProblems = counts.PENDING + counts.LIVE + counts.SOLD + counts.UNSOLD + (activeLot?.status === 'AWAITING_CONFIRMATION' ? 1 : 0);
  const verifiedTeams = teams.filter((t) => t.isVerified !== false).length;

  const checklist = [
    {
      done: verifiedTeams > 0,
      label: `${verifiedTeams} verified teams ready`,
      cta: 'Manage teams',
      tab: 'teams',
    },
    {
      done: totalProblems > 0,
      label: totalProblems > 0 ? `${totalProblems} problem statements queued` : 'Upload problem statements (PDF or CSV)',
      cta: 'Go to Problems',
      tab: 'queue',
    },
    {
      done: config.rulesLocked,
      label: config.rulesLocked
        ? 'Bid slabs & rules locked'
        : `Review & lock rules (Base ${(config.baseBidAmount || 500).toLocaleString()})`,
      cta: 'Review rules',
      tab: 'rules',
    },
  ];

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Online teams', value: `${presence.onlineTeamCount}`, sub: `of ${teams.length} registered` },
          { label: 'Verified teams', value: `${verifiedTeams}`, sub: teams.length - verifiedTeams > 0 ? `${teams.length - verifiedTeams} pending check-in` : 'All checked in' },
          { label: 'Lots sold', value: `${counts.SOLD}`, sub: `${counts.PENDING} waiting · ${counts.UNSOLD} unsold` },
          {
            label: 'Auto-pilot',
            value: config.autoPilotEnabled ? 'On' : 'Off',
            sub: !activeLot && config.autoPilotEnabled && nextLotSeconds > 0
              ? `Next lot in ${nextLotSeconds}s`
              : `${config.interLotCooldownSeconds}s inter-lot gap`,
            toggle: true,
          },
        ].map((kpi) => (
          <div key={kpi.label} className="panel p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between">
              <p className="text-xs text-subtle">{kpi.label}</p>
              {kpi.toggle && (
                <button
                  onClick={() => onToggleAutoPilot(!config.autoPilotEnabled)}
                  disabled={busyAction === 'autopilot'}
                  className={`relative h-5 w-9 rounded-full transition ${
                    config.autoPilotEnabled ? 'bg-brass' : 'bg-white/10'
                  }`}
                  aria-label="Toggle auto-pilot"
                >
                  <span
                    className={`absolute top-0.5 h-4 w-4 rounded-full bg-canvas transition-all ${
                      config.autoPilotEnabled ? 'left-[18px]' : 'left-0.5'
                    }`}
                  />
                </button>
              )}
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-ink tabular-nums">{kpi.value}</p>
              <p className="text-[11px] text-muted mt-0.5">{kpi.sub}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Main Stage Grid */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        <section className="lg:col-span-8 panel overflow-hidden">
          <div className="h-1 w-full bg-well">
            <div
              className={`h-full transition-all duration-200 ${
                !activeLot ? 'bg-transparent' : activeLot.isPaused ? 'bg-muted' : isUrgent ? 'bg-signal-red' : 'bg-brass'
              }`}
              style={{ width: `${timerPct}%` }}
            />
          </div>

          {/* Operator Controls Bar */}
          <div className="px-6 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  isAwaitingConfirm
                    ? 'bg-brass animate-pulse'
                    : activeLot
                    ? activeLot.isPaused
                      ? 'bg-muted'
                      : 'bg-signal-green'
                    : 'bg-subtle'
                }`}
              />
              <span className="text-sm font-medium text-ink">
                {isAwaitingConfirm
                  ? `${activeLot.problemId} · Awaiting confirmation`
                  : activeLot
                  ? `${activeLot.problemId} · ${activeLot.isPaused ? 'Paused' : 'Live'}`
                  : 'Stage idle'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={onPushNext}
                disabled={Boolean(activeLot) || counts.PENDING === 0 || busyAction === 'push'}
                className="btn-brass inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs"
              >
                <Play className="h-3.5 w-3.5" /> Push next
              </button>
              <button
                onClick={onPauseResume}
                disabled={!activeLot || isAwaitingConfirm || busyAction === 'pause'}
                className="btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs"
              >
                {activeLot?.isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                {activeLot?.isPaused ? 'Resume' : 'Pause'}
              </button>
              <button
                onClick={onUndoBid}
                disabled={!activeLot || bidHistory.length === 0 || busyAction === 'undo'}
                className="btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Undo bid
              </button>
              <button
                onClick={onForceClose}
                disabled={!activeLot || isAwaitingConfirm || busyAction === 'close'}
                className="btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs hover:!border-signal-red/50 hover:!text-signal-red"
              >
                <Square className="h-3 w-3" /> Close lot
              </button>
            </div>
          </div>

          {activeLot ? (
            <div className="p-6 space-y-6">
              {isAwaitingConfirm && (
                <div className="rounded-xl border border-brass-border bg-brass-dim p-5 space-y-4">
                  <div className="space-y-1">
                    <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-brass">
                      Auctioneer confirmation required
                    </p>
                    <p className="font-display text-lg font-semibold text-ink">
                      Award {activeLot.problemId} to {activeLot.leadingTeamName} for{' '}
                      <span className="font-mono text-brass tabular-nums">
                        {activeLot.currentBid.toLocaleString()}
                      </span>
                      ?
                    </p>
                    <p className="text-xs text-muted">
                      Bidding is frozen. Confirm to trigger the gavel SOLD animation on every dashboard, or re-open for last-second bids.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      onClick={onConfirmSold}
                      disabled={busyAction === 'confirm'}
                      className="btn-brass inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm"
                    >
                      <Check className="h-4 w-4" />
                      Confirm Sold
                    </button>
                    <button
                      onClick={() => onResumeFromConfirmation(10)}
                      disabled={busyAction === 'resume'}
                      className="btn-ghost inline-flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-xs"
                    >
                      <Play className="h-3.5 w-3.5" /> Resume (+10s)
                    </button>
                    <button
                      onClick={onMarkUnsold}
                      disabled={busyAction === 'unsold'}
                      className="btn-ghost inline-flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-xs hover:!border-signal-red/50 hover:!text-signal-red"
                    >
                      Mark unsold
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-start justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs text-muted">{activeLot.setLabel || 'Set 1'}</span>
                    <DifficultyBadge difficulty={activeLot.difficulty} price={getEffectiveBaseBid(activeLot, config)} />
                  </div>
                  <p className="font-display text-xl font-semibold text-ink leading-snug">
                    {activeLot.displayName || activeLot.statement}
                  </p>
                  <p className="text-xs text-muted">{activeLot.domainTag || 'General'}</p>
                </div>
                <span className={`font-mono text-3xl font-semibold tabular-nums shrink-0 ${isAwaitingConfirm ? 'text-brass' : isUrgent ? 'text-signal-red' : 'text-ink'}`}>
                  {isAwaitingConfirm ? 'HOLD' : `${String(secondsLeft).padStart(2, '0')}s`}
                </span>
              </div>

              <div className="grid sm:grid-cols-3 gap-6 pt-5 border-t border-line">
                <div>
                  <p className="text-xs text-subtle">Highest bid</p>
                  <p className="font-mono text-3xl font-semibold text-brass tabular-nums mt-0.5">
                    {activeLot.currentBid > 0
                      ? activeLot.currentBid.toLocaleString()
                      : getEffectiveBaseBid(activeLot, config).toLocaleString()}
                  </p>
                  {activeSlab && (
                    <p className="font-mono text-[11px] text-muted mt-0.5">
                      +{activeSlab.increment} tier
                    </p>
                  )}
                </div>
                <div>
                  <p className="text-xs text-subtle">Leading team</p>
                  <p className="font-display text-base font-semibold text-ink mt-1 truncate">
                    {activeLot.leadingTeamName || 'No bids yet'}
                  </p>
                  <p className="font-mono text-xs text-subtle">{activeLot.leadingTeamId || 'Open'}</p>
                </div>
                <div>
                  <p className="text-xs text-subtle">Bidder pool</p>
                  <p className="font-mono text-base font-semibold text-ink mt-1 tabular-nums">
                    {eligibility ? `${eligibility.eligibleCount} eligible` : '—'}
                  </p>
                  <p className="text-xs text-subtle">
                    {eligibility ? `${eligibility.ignoredCount} passed` : ''}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-6 space-y-5">
              <div className="space-y-1">
                <h2 className="font-display text-base font-semibold text-ink">
                  {counts.PENDING > 0 ? 'Ready for next lot' : 'Pre-auction checklist'}
                </h2>
                <p className="text-xs text-muted">
                  {counts.PENDING > 0
                    ? `${counts.PENDING} problem statement(s) queued. Click Push next or toggle Auto-pilot above.`
                    : 'Complete these steps before opening the floor to bidders.'}
                </p>
              </div>
              <div className="divide-y divide-line border-t border-line">
                {checklist.map((item) => (
                  <div key={item.label} className="py-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span
                        className={`h-5 w-5 rounded-full inline-flex items-center justify-center border ${
                          item.done
                            ? 'bg-signal-greenDim border-signal-green/40 text-signal-green'
                            : 'border-lineStrong text-subtle'
                        }`}
                      >
                        {item.done && <Check className="h-3 w-3" />}
                      </span>
                      <span className={`text-sm ${item.done ? 'text-muted' : 'text-ink'}`}>
                        {item.label}
                      </span>
                    </div>
                    <button
                      onClick={() => onNavigate(item.tab)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-brass hover:text-brass-hover shrink-0"
                    >
                      {item.cta} <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Bid Feed */}
        <section className="lg:col-span-4 panel overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
            <h3 className="text-xs font-medium text-muted">Live bids</h3>
            <span className="font-mono text-xs text-subtle tabular-nums">{bidHistory.length}</span>
          </div>
          <div className="px-5 py-2 max-h-[340px] overflow-y-auto divide-y divide-line">
            {bidHistory.length === 0 ? (
              <p className="py-12 text-center text-xs text-subtle">
                Bids appear here in real time.
              </p>
            ) : (
              bidHistory.map((b, i) => (
                <div key={b._id || `${b.teamId}-${b.amount}`} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className={`text-xs font-medium truncate ${i === 0 ? 'text-ink' : 'text-muted'}`}>
                      {b.teamName}
                    </p>
                    <p className="font-mono text-[10px] text-subtle">
                      {b.teamId} {b.incrementUsed > 0 ? `· +${b.incrementUsed}` : '· opening'}
                    </p>
                  </div>
                  <span className={`font-mono text-xs tabular-nums ${i === 0 ? 'font-semibold text-brass' : 'text-muted'}`}>
                    {b.amount.toLocaleString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
