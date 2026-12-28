import { useState } from 'react';
import {
  Search,
  Upload,
  Download,
  SlidersHorizontal,
  Check,
  X,
  UserPlus,
  KeyRound,
  LogOut,
  Trash2,
  Copy,
} from 'lucide-react';

export default function TeamsTab({
  teams,
  config,
  presence,
  isSuperAdmin,
  busyAction,
  onRegisterTeam,
  onToggleVerify,
  onResetPasscode,
  onResetSession,
  onDeleteTeam,
  onImportTeamsCsv,
  onAdjustBudget,
}) {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState('ALL');
  const [showRegisterForm, setShowRegisterForm] = useState(false);
  const [regForm, setRegForm] = useState({
    teamId: '',
    teamName: '',
    leadName: '',
    email: '',
    phone: '',
    totalBudget: config?.totalBudget || 20000,
    passcode: '',
    isVerified: true,
  });
  const [issuedCreds, setIssuedCreds] = useState([]);
  const [editingTeamId, setEditingTeamId] = useState(null);
  const [deltaValue, setDeltaValue] = useState('');
  const [reason, setReason] = useState('');
  const [copiedId, setCopiedId] = useState('');

  const onlineSet = new Set(presence.onlineTeamIds || []);

  const filtered = teams.filter((t) => {
    const q = query.toLowerCase();
    const matchesQuery =
      !q ||
      t.teamId.toLowerCase().includes(q) ||
      t.teamName.toLowerCase().includes(q) ||
      (t.leadName || '').toLowerCase().includes(q) ||
      (t.email || '').toLowerCase().includes(q);
    const wonLen = t.wonProblems?.length || 0;
    const isVer = t.isVerified !== false;
    const matchesFilter =
      filterMode === 'ALL' ||
      (filterMode === 'VERIFIED' && isVer) ||
      (filterMode === 'PENDING' && !isVer) ||
      (filterMode === '0' && wonLen === 0) ||
      (filterMode === '1' && wonLen === 1) ||
      (filterMode === '2' && wonLen >= 2);
    return matchesQuery && matchesFilter;
  });

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    const creds = await onRegisterTeam({
      teamId: regForm.teamId.trim() || undefined,
      teamName: regForm.teamName.trim(),
      leadName: regForm.leadName.trim(),
      email: regForm.email.trim(),
      phone: regForm.phone.trim(),
      totalBudget: regForm.totalBudget !== '' ? Number(regForm.totalBudget) : undefined,
      passcode: regForm.passcode.trim() || undefined,
      isVerified: regForm.isVerified,
    });
    if (creds) {
      setIssuedCreds((prev) => [creds, ...prev]);
      setRegForm({
        teamId: '',
        teamName: '',
        leadName: '',
        email: '',
        phone: '',
        totalBudget: config?.totalBudget || 20000,
        passcode: '',
        isVerified: true,
      });
    }
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const creds = await onImportTeamsCsv(file);
    if (creds?.length) setIssuedCreds((prev) => [...creds, ...prev]);
    e.target.value = '';
  };

  const handleResetPass = async (teamId) => {
    const creds = await onResetPasscode(teamId);
    if (creds) setIssuedCreds((prev) => [creds, ...prev]);
  };

  const copyCredential = (c) => {
    const txt = `Abhinava HackBid\nTeam ID: ${c.teamId}\nTeam: ${c.teamName}\nPasscode: ${c.passcode}\nPurse: ${c.totalBudget}`;
    navigator.clipboard?.writeText(txt).catch(() => {});
    setCopiedId(c.teamId);
    setTimeout(() => setCopiedId(''), 1800);
  };

  const downloadCreds = () => {
    const header = 'teamId,teamName,passcode,totalBudget';
    const rows = issuedCreds.map(
      (c) => `"${c.teamId}","${String(c.teamName).replace(/"/g, '""')}","${c.passcode}",${c.totalBudget}`
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'abhinava-issued-credentials.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const submitBudgetAdjust = async (teamId) => {
    const num = Number(deltaValue);
    if (!Number.isFinite(num) || num === 0) return;
    const ok = await onAdjustBudget(teamId, { delta: num, reason });
    if (ok) {
      setEditingTeamId(null);
      setDeltaValue('');
      setReason('');
    }
  };

  const verifiedCount = teams.filter((t) => t.isVerified !== false).length;
  const pendingCount = teams.length - verifiedCount;
  const zeroCount = teams.filter((t) => (t.wonProblems?.length || 0) === 0).length;
  const oneCount = teams.filter((t) => (t.wonProblems?.length || 0) === 1).length;
  const twoCount = teams.filter((t) => (t.wonProblems?.length || 0) >= 2).length;

  return (
    <div className="space-y-6">
      <section className="panel p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="font-display text-sm font-semibold text-ink">
              Registration & verification desk
            </h2>
            <p className="text-xs text-muted">
              Only verified teams can sign in and bid. Register individually or import via CSV.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setShowRegisterForm((v) => !v)}
              className="btn-brass inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {showRegisterForm ? 'Close form' : 'Register team'}
            </button>
            {isSuperAdmin && (
              <label className="btn-ghost cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs">
                <Upload className="h-3.5 w-3.5" />
                Import CSV
                <input type="file" accept=".csv,text/csv" onChange={handleFile} className="hidden" />
              </label>
            )}
          </div>
        </div>

        {showRegisterForm && (
          <form onSubmit={handleRegisterSubmit} className="panel-subtle p-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-[11px] text-muted mb-1">Team name *</label>
                <input
                  required
                  type="text"
                  placeholder="Byte Wizards"
                  value={regForm.teamName}
                  onChange={(e) => setRegForm({ ...regForm, teamName: e.target.value })}
                  className="input-field w-full px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-muted mb-1">Email or Team ID (auto if blank)</label>
                <input
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="leader@email.com or TEAM_071"
                  value={regForm.teamId}
                  onChange={(e) => setRegForm({ ...regForm, teamId: e.target.value })}
                  className="input-field w-full px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-muted mb-1">Lead name</label>
                <input
                  type="text"
                  placeholder="Full name"
                  value={regForm.leadName}
                  onChange={(e) => setRegForm({ ...regForm, leadName: e.target.value })}
                  className="input-field w-full px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-muted mb-1">Starting purse</label>
                <input
                  type="number"
                  min={0}
                  value={regForm.totalBudget}
                  onChange={(e) => setRegForm({ ...regForm, totalBudget: e.target.value })}
                  className="input-field w-full px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-muted mb-1">Email</label>
                <input
                  type="email"
                  placeholder="lead@vishnu.edu.in"
                  value={regForm.email}
                  onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                  className="input-field w-full px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-muted mb-1">Phone</label>
                <input
                  type="text"
                  placeholder="Optional"
                  value={regForm.phone}
                  onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })}
                  className="input-field w-full px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-muted mb-1">Passcode (auto if blank)</label>
                <input
                  type="text"
                  placeholder="Auto-generated"
                  value={regForm.passcode}
                  onChange={(e) => setRegForm({ ...regForm, passcode: e.target.value })}
                  className="input-field w-full px-3 py-2 font-mono text-xs"
                />
              </div>
              <div className="flex items-end gap-2">
                <label className="input-field flex-1 flex items-center gap-2 px-3 py-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={regForm.isVerified}
                    onChange={(e) => setRegForm({ ...regForm, isVerified: e.target.checked })}
                    className="accent-brass"
                  />
                  <span>Verified</span>
                </label>
                <button
                  type="submit"
                  disabled={busyAction === 'register'}
                  className="btn-brass rounded-lg px-4 py-2 text-xs"
                >
                  Save
                </button>
              </div>
            </div>
          </form>
        )}

        {issuedCreds.length > 0 && (
          <div className="panel-subtle border-brass-border p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-ink">
                Issued credentials ({issuedCreds.length}) <span className="text-subtle">— shown once, share privately</span>
              </p>
              <div className="flex gap-2">
                <button onClick={downloadCreds} className="btn-brass inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px]">
                  <Download className="h-3 w-3" /> Export CSV
                </button>
                <button onClick={() => setIssuedCreds([])} className="btn-ghost rounded-md px-2 py-1 text-[11px]">
                  Dismiss
                </button>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 max-h-40 overflow-y-auto">
              {issuedCreds.map((c, idx) => (
                <div key={`${c.teamId}-${idx}`} className="flex items-center justify-between rounded-lg bg-surface border border-line px-3 py-2">
                  <div className="min-w-0 pr-2">
                    <p className="text-xs font-medium text-ink truncate">{c.teamName}</p>
                    <p className="font-mono text-[11px] text-brass">{c.teamId} · {c.passcode}</p>
                  </div>
                  <button
                    onClick={() => copyCredential(c)}
                    className="btn-ghost rounded-md px-2 py-1 text-[10px] inline-flex items-center gap-1 shrink-0"
                  >
                    {copiedId === c.teamId ? <Check className="h-3 w-3 text-signal-green" /> : <Copy className="h-3 w-3" />}
                    {copiedId === c.teamId ? 'Copied' : 'Copy'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-subtle" />
            <input
              type="text"
              placeholder="Search team ID, name, or lead…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="input-field w-full pl-8 pr-3 py-2 text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {[
              { id: 'ALL', label: `All ${teams.length}` },
              { id: 'VERIFIED', label: `Verified ${verifiedCount}` },
              { id: 'PENDING', label: `Pending ${pendingCount}` },
              { id: '0', label: `0 won ${zeroCount}` },
              { id: '1', label: `1 won ${oneCount}` },
              { id: '2', label: `2 won ${twoCount}` },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setFilterMode(f.id)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition ${
                  filterMode === f.id
                    ? 'bg-well border border-lineStrong text-ink'
                    : 'text-subtle hover:text-muted border border-transparent'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="panel overflow-hidden">
        <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-well text-subtle border-b border-line">
              <tr>
                <th className="px-5 py-2.5 font-medium">Team</th>
                <th className="px-3 py-2.5 font-medium">Verification</th>
                <th className="px-3 py-2.5 font-medium text-right">Purse</th>
                <th className="px-3 py-2.5 font-medium text-right">Locked</th>
                <th className="px-3 py-2.5 font-medium text-right">Spent</th>
                <th className="px-3 py-2.5 font-medium text-right">Available</th>
                <th className="px-3 py-2.5 font-medium text-center">Won</th>
                <th className="px-5 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.map((t) => {
                const avail = Math.max(0, t.totalBudget - t.spentBudget - t.lockedBudget);
                const isOnline = onlineSet.has(t.teamId);
                const isVerified = t.isVerified !== false;
                const editing = editingTeamId === t.teamId;
                return (
                  <tr key={t.teamId} className="hover:bg-surfaceHover/40 transition">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2.5">
                        <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${isOnline ? 'bg-signal-green' : 'bg-white/15'}`} />
                        <div className="min-w-0">
                          <p className="font-medium text-ink truncate">{t.teamName}</p>
                          <p className="font-mono text-[11px] text-subtle">
                            {t.teamId}
                            {t.leadName ? ` · ${t.leadName}` : ''}
                            {t.wonProblems?.length > 0 && ` · ${t.wonProblems.map((w) => w.problemId).join(', ')}`}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <button
                        onClick={() => onToggleVerify(t.teamId, !isVerified)}
                        className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-md border transition ${
                          isVerified
                            ? 'border-signal-green/25 bg-signal-greenDim text-signal-green'
                            : 'border-brass-border bg-brass-dim text-brass'
                        }`}
                      >
                        {isVerified ? 'Verified' : 'Pending'}
                      </button>
                      {t.hasActiveSession && (
                        <span className="ml-1.5 inline-flex items-center text-[10px] font-mono px-1.5 py-0.5 rounded border border-line bg-well text-muted" title="Team currently holds an active single-device session">
                          Locked
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-muted tabular-nums">{t.totalBudget.toLocaleString()}</td>
                    <td className="px-3 py-3 text-right font-mono text-brass tabular-nums">{t.lockedBudget.toLocaleString()}</td>
                    <td className="px-3 py-3 text-right font-mono text-subtle tabular-nums">{t.spentBudget.toLocaleString()}</td>
                    <td className="px-3 py-3 text-right font-mono font-medium text-ink tabular-nums">{avail.toLocaleString()}</td>
                    <td className="px-3 py-3 text-center font-mono text-muted tabular-nums whitespace-nowrap">
                      {t.wonProblems?.length || 0}/{config?.maxProblemsPerTeam || 3}
                      <span className="text-[10px] text-brass ml-1">
                        (G:{(t.wonProblems || []).filter((w) => w.difficulty === 'Gold').length})
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap space-x-1">
                      {editing ? (
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="number"
                            placeholder="+/-"
                            value={deltaValue}
                            onChange={(e) => setDeltaValue(e.target.value)}
                            className="input-field w-16 px-2 py-1 font-mono text-xs"
                          />
                          <input
                            type="text"
                            placeholder="Reason"
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            className="input-field w-24 px-2 py-1 text-xs"
                          />
                          <button onClick={() => submitBudgetAdjust(t.teamId)} className="text-signal-green hover:opacity-80">
                            <Check className="h-4 w-4" />
                          </button>
                          <button onClick={() => setEditingTeamId(null)} className="text-subtle hover:text-ink">
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <>
                          {t.hasActiveSession && (
                            <button
                              onClick={() => onResetSession(t.teamId)}
                              className="inline-flex p-1.5 rounded-md text-brass hover:text-amber-200 hover:bg-surface transition"
                              title="Force logout / reset active session"
                            >
                              <LogOut className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            onClick={() => handleResetPass(t.teamId)}
                            className="inline-flex p-1.5 rounded-md text-subtle hover:text-brass hover:bg-surface transition"
                            title="Reset passcode"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                          </button>
                          {isSuperAdmin && (
                            <>
                              <button
                                onClick={() => setEditingTeamId(t.teamId)}
                                className="inline-flex p-1.5 rounded-md text-subtle hover:text-ink hover:bg-surface transition"
                                title="Adjust purse"
                              >
                                <SlidersHorizontal className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() => onDeleteTeam(t.teamId)}
                                className="inline-flex p-1.5 rounded-md text-subtle hover:text-signal-red hover:bg-surface transition"
                                title="Delete team"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
