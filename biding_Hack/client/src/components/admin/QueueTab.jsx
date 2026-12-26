import { useState } from 'react';
import {
  RefreshCw,
  Trash2,
  Play,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  ArrowRightLeft,
  Check,
  X,
  Search,
  FileSpreadsheet,
  Lock,
} from 'lucide-react';
import DifficultyBadge from '../DifficultyBadge';

const STATUS_DOT = {
  PENDING: 'bg-subtle',
  LIVE: 'bg-signal-green',
  AWAITING_CONFIRMATION: 'bg-brass animate-pulse',
  SOLD: 'bg-brass',
  UNSOLD: 'bg-signal-red',
};

export default function QueueTab({
  problems,
  reserveRequests = [],
  sheetUrl = '',
  activeLot,
  isSuperAdmin,
  busyAction,
  parsingFile,
  onSyncGoogleSheet,
  onUploadCsv,
  onSaveQueue,
  onPushSpecific,
  onMovePool,
  onReviewRequest,
  onReorderQueue,
  onDeleteProblem,
  onReopenLot,
  onRequeueUnsold,
}) {
  const [view, setView] = useState('ACTIVE'); // 'ACTIVE' | 'RESERVE' | 'REQUESTS'
  const [urlInput, setUrlInput] = useState(sheetUrl);
  const [query, setQuery] = useState('');
  const [diffFilter, setDiffFilter] = useState('ALL');
  const [setFilter, setSetFilter] = useState('ALL');
  const [discountPct, setDiscountPct] = useState(20);

  const activeProblems = problems.filter((p) => p.pool !== 'RESERVE');
  const reserveProblems = problems.filter((p) => p.pool === 'RESERVE');
  const pendingReqCount = reserveRequests.filter((r) => r.status === 'PENDING').length;
  const unsoldCount = activeProblems.filter((p) => p.status === 'UNSOLD').length;

  const list = view === 'RESERVE' ? reserveProblems : activeProblems;
  const setOptions = ['ALL', ...Array.from(new Set(problems.map((p) => p.setLabel || 'Set 1')))];

  const filtered = list.filter((p) => {
    if (diffFilter !== 'ALL' && p.difficulty !== diffFilter) return false;
    if (setFilter !== 'ALL' && (p.setLabel || 'Set 1') !== setFilter) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      p.problemId.toLowerCase().includes(q) ||
      (p.displayName || p.statement || '').toLowerCase().includes(q) ||
      (p.domainTag || '').toLowerCase().includes(q)
    );
  });

  const handleCsvFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const rows = await onUploadCsv(file);
    if (rows?.length) {
      await onSaveQueue(rows);
    }
    e.target.value = '';
  };

  const moveProblem = (idx, dir) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= activeProblems.length) return;
    const copy = [...activeProblems];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    onReorderQueue(copy.map((p) => p.problemId));
  };

  return (
    <div className="space-y-6">
      {/* Google Sheet Sync Bar */}
      {isSuperAdmin && (
        <section className="panel p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="font-display text-sm font-semibold text-ink">
                Sync master Google Sheet
              </h2>
              <p className="text-xs text-muted">
                Imports all <span className="font-mono text-ink">Active Pool</span> &amp; <span className="font-mono text-ink">Reserve Vault</span> rows non-destructively (preserves SOLD / LIVE lots).
              </p>
            </div>
            <label className="btn-ghost cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {parsingFile ? 'Importing…' : 'Upload CSV fallback'}
              <input type="file" accept=".csv,text/csv" onChange={handleCsvFile} className="hidden" />
            </label>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/.../edit?gid=2002#gid=2002"
              className="input-field flex-1 px-3 py-2 font-mono text-xs"
            />
            <button
              onClick={() => onSyncGoogleSheet(urlInput)}
              disabled={busyAction === 'sync'}
              className="btn-brass inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'sync' ? 'animate-spin' : ''}`} />
              {busyAction === 'sync' ? 'Syncing…' : 'Sync Google Sheet'}
            </button>
          </div>
        </section>
      )}

      {/* Sub-Tabs: Active Pool | Reserve Vault (Admin Only!) | Requests */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-line bg-well p-1 gap-1">
          <button
            onClick={() => setView('ACTIVE')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
              view === 'ACTIVE' ? 'bg-surface text-ink border border-lineStrong' : 'text-subtle hover:text-muted'
            }`}
          >
            Active Pool <span className="font-mono text-brass ml-1">{activeProblems.length}</span>
          </button>
          <button
            onClick={() => setView('RESERVE')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition inline-flex items-center gap-1.5 ${
              view === 'RESERVE' ? 'bg-surface text-ink border border-lineStrong' : 'text-subtle hover:text-muted'
            }`}
          >
            <Lock className="h-3 w-3" />
            Reserve Vault <span className="font-mono text-muted ml-0.5">{reserveProblems.length}</span>
          </button>
          <button
            onClick={() => setView('REQUESTS')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
              view === 'REQUESTS' ? 'bg-surface text-ink border border-lineStrong' : 'text-subtle hover:text-muted'
            }`}
          >
            Requests{' '}
            {pendingReqCount > 0 ? (
              <span className="font-mono px-1.5 py-0.5 rounded bg-brass text-canvas ml-1">{pendingReqCount}</span>
            ) : (
              <span className="font-mono text-subtle ml-1">{reserveRequests.length}</span>
            )}
          </button>
        </div>

        {view !== 'REQUESTS' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-subtle" />
              <input
                type="text"
                placeholder="Search ID, name, domain…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="input-field pl-8 pr-3 py-1.5 text-xs w-48"
              />
            </div>
            <select
              value={diffFilter}
              onChange={(e) => setDiffFilter(e.target.value)}
              className="input-field px-2.5 py-1.5 text-xs font-mono"
            >
              <option value="ALL">All Tiers</option>
              <option value="Gold">Gold (500)</option>
              <option value="Silver">Silver (1,000)</option>
              <option value="Bronze">Bronze (1,500)</option>
            </select>
            <select
              value={setFilter}
              onChange={(e) => setSetFilter(e.target.value)}
              className="input-field px-2.5 py-1.5 text-xs font-mono"
            >
              {setOptions.map((s) => (
                <option key={s} value={s}>{s === 'ALL' ? 'All Sets' : s}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Accelerated Round Bar */}
      {isSuperAdmin && view === 'ACTIVE' && unsoldCount > 0 && (
        <div className="panel px-5 py-4 border-brass-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-ink">
              {unsoldCount} unsold lot{unsoldCount > 1 ? 's' : ''} ready for accelerated round
            </p>
            <p className="text-xs text-muted">Move unsold Active Pool statements back to PENDING with optional discount.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted">Discount %</span>
            <input
              type="number"
              min={0}
              max={80}
              value={discountPct}
              onChange={(e) => setDiscountPct(Number(e.target.value))}
              className="input-field w-16 px-2 py-1.5 font-mono text-xs"
            />
            <button onClick={() => onRequeueUnsold(discountPct)} disabled={busyAction === 'requeue'} className="btn-brass rounded-lg px-3.5 py-2 text-xs">
              Re-queue all
            </button>
          </div>
        </div>
      )}

      {/* Reserve Vault Requests Inbox */}
      {view === 'REQUESTS' ? (
        <section className="panel overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
            <h3 className="text-xs font-medium text-muted">Participant Reserve Vault requests</h3>
            <span className="font-mono text-xs text-subtle">{pendingReqCount} pending</span>
          </div>
          <div className="divide-y divide-line">
            {reserveRequests.length === 0 ? (
              <p className="py-14 text-center text-xs text-subtle">
                No reserve statement requests yet. Teams can submit a PS ID from their Request tab.
              </p>
            ) : (
              reserveRequests.map((r) => (
                <div key={r._id} className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-semibold text-brass">{r.problemId}</span>
                      <DifficultyBadge difficulty={r.difficulty} price={r.basePrice} />
                      <span className="text-xs text-subtle">{r.setLabel}</span>
                      <span
                        className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded ${
                          r.status === 'APPROVED'
                            ? 'bg-signal-greenDim text-signal-green'
                            : r.status === 'REJECTED'
                            ? 'bg-signal-redDim text-signal-red'
                            : 'bg-brass-dim text-brass'
                        }`}
                      >
                        {r.status}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-ink">{r.displayName}</p>
                    <p className="text-xs text-muted">
                      Requested by <strong className="text-ink">{r.teamName}</strong> ({r.teamId})
                      {r.reason ? ` · "${r.reason}"` : ''}
                    </p>
                  </div>
                  {r.status === 'PENDING' && (
                    <div className="flex gap-2 shrink-0">
                      <button
                        onClick={() => onReviewRequest(r._id, 'APPROVE')}
                        disabled={busyAction === 'review'}
                        className="btn-brass inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve &amp; Activate
                      </button>
                      <button
                        onClick={() => onReviewRequest(r._id, 'REJECT')}
                        disabled={busyAction === 'review'}
                        className="btn-ghost inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs hover:!border-signal-red/50 hover:!text-signal-red"
                      >
                        <X className="h-3.5 w-3.5" /> Reject
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      ) : (
        <section className="panel overflow-hidden">
          <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
            <h3 className="text-xs font-medium text-muted">
              {view === 'RESERVE'
                ? 'Reserve Vault — hidden from participants & stage until approved'
                : 'Active Pool — visible & biddable in live auction'}
            </h3>
            <span className="font-mono text-xs text-subtle tabular-nums">Showing {filtered.length}</span>
          </div>
          <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-well text-subtle border-b border-line">
                <tr>
                  <th className="px-4 py-2.5 font-medium w-16">#</th>
                  <th className="px-3 py-2.5 font-medium w-32">PS ID</th>
                  <th className="px-3 py-2.5 font-medium w-32">Tier / Base</th>
                  <th className="px-3 py-2.5 font-medium">Display name &amp; domain</th>
                  <th className="px-3 py-2.5 font-medium w-24">Status</th>
                  <th className="px-3 py-2.5 font-medium w-32 text-right">Winner / Bid</th>
                  <th className="px-4 py-2.5 font-medium w-44 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-14 text-center text-subtle">
                      No statements match. Click <strong className="text-ink">Sync Google Sheet</strong> above to load all 300 statements.
                    </td>
                  </tr>
                ) : (
                  filtered.map((p, idx) => (
                    <tr key={p._id || p.problemId} className="hover:bg-surfaceHover/40 transition">
                      <td className="px-4 py-3 font-mono text-subtle whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <span className="tabular-nums">{idx + 1}</span>
                          {isSuperAdmin && view === 'ACTIVE' && p.status === 'PENDING' && setFilter === 'ALL' && diffFilter === 'ALL' && !query && (
                            <div className="flex flex-col">
                              <button onClick={() => moveProblem(idx, -1)} className="text-subtle hover:text-ink"><ArrowUp className="h-3 w-3" /></button>
                              <button onClick={() => moveProblem(idx, 1)} className="text-subtle hover:text-ink"><ArrowDown className="h-3 w-3" /></button>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <p className="font-mono font-medium text-brass">{p.problemId}</p>
                        <p className="font-mono text-[10px] text-subtle">{p.setLabel}</p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <DifficultyBadge difficulty={p.difficulty} price={p.baseBidOverride || p.basePrice} />
                      </td>
                      <td className="px-3 py-3 max-w-md">
                        <p className="font-medium text-ink leading-snug">{p.displayName || p.statement}</p>
                        <p className="text-[11px] text-subtle mt-0.5 truncate">{p.domainTag}</p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 text-muted">
                          <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[p.status] || 'bg-subtle'}`} />
                          {p.status}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {p.status === 'SOLD' ? (
                          <span className="text-ink">{p.winningTeamId} · {p.winningBid?.toLocaleString()}</span>
                        ) : p.status === 'LIVE' ? (
                          <span className="text-brass">{p.leadingTeamId ? `${p.leadingTeamId} · ${p.currentBid}` : 'Open'}</span>
                        ) : (
                          <span className="text-subtle">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                        {view === 'ACTIVE' && p.status === 'PENDING' && (
                          <button
                            onClick={() => onPushSpecific(p.problemId)}
                            disabled={Boolean(activeLot)}
                            className="btn-ghost inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px]"
                          >
                            <Play className="h-3 w-3" /> Push
                          </button>
                        )}
                        {isSuperAdmin && (p.status === 'PENDING' || p.status === 'UNSOLD') && (
                          <button
                            onClick={() => onMovePool(p.problemId, view === 'RESERVE' ? 'ACTIVE' : 'RESERVE')}
                            className="btn-ghost inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px]"
                            title={view === 'RESERVE' ? 'Move to Active Pool' : 'Move to Reserve Vault'}
                          >
                            <ArrowRightLeft className="h-3 w-3" />
                            {view === 'RESERVE' ? 'Activate' : 'Vault'}
                          </button>
                        )}
                        {isSuperAdmin && p.status === 'PENDING' && (
                          <button onClick={() => onDeleteProblem(p.problemId)} className="inline-flex p-1 text-subtle hover:text-signal-red transition">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {isSuperAdmin && (p.status === 'SOLD' || p.status === 'UNSOLD') && (
                          <button onClick={() => onReopenLot(p.problemId)} className="btn-ghost inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px]">
                            <RotateCcw className="h-3 w-3" /> Reopen
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
