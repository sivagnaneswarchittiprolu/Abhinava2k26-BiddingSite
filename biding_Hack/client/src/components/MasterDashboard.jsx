import { useCallback, useEffect, useState } from 'react';
import {
  LogOut,
  Check,
  AlertCircle,
  ExternalLink,
  ListOrdered,
  Users,
  Sliders,
  History,
  Radio,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useServerCountdown } from '../hooks/useServerCountdown';
import BrandMark from './BrandMark';
import StageTab from './admin/StageTab';
import QueueTab from './admin/QueueTab';
import TeamsTab from './admin/TeamsTab';
import RulesSlabsTab from './admin/RulesSlabsTab';
import LogsTab from './admin/LogsTab';
import SoldHammerOverlay from './SoldHammerOverlay';

export default function MasterDashboard({
  token,
  user,
  socket,
  connected,
  reconnectTick,
  onOpenStage,
  onLogout,
}) {
  const [activeTab, setActiveTab] = useState('stage');
  const [config, setConfig] = useState({
    totalBudget: 20000,
    baseBidAmount: 500,
    bidIncrement: 50,
    bidSlabs: [],
    timerSeconds: 15,
    timerMode: 'anti_snipe',
    bidExtensionSeconds: 8,
    requireAuctioneerConfirmation: true,
    minProblemsPerTeam: 2,
    maxProblemsPerTeam: 3,
    minGoldPerTeam: 1,
    maxGoldPerTeam: 2,
    reserveBudgetGuard: true,
    difficultyBasePrices: { Gold: 500, Silver: 1000, Bronze: 1500 },
    sheetUrl: 'https://docs.google.com/spreadsheets/d/14G6dT0nMNGeoGNBdZRwr9QxCHAqFZU9jG_WAtijsOvk/edit?gid=2002#gid=2002',
    autoPilotEnabled: false,
    interLotCooldownSeconds: 10,
    autoCloseOnAllIgnored: true,
    rulesLocked: false,
    nextLotAt: null,
  });
  const [problems, setProblems] = useState([]);
  const [reserveRequests, setReserveRequests] = useState([]);
  const [teams, setTeams] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [activeLot, setActiveLot] = useState(null);
  const [bidHistory, setBidHistory] = useState([]);
  const [eligibility, setEligibility] = useState(null);
  const [presence, setPresence] = useState({ onlineTeamCount: 0, onlineTeamIds: [] });
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [parsingFile, setParsingFile] = useState(false);
  const [toast, setToast] = useState({ type: '', text: '' });
  const [busyAction, setBusyAction] = useState('');
  const [soldCelebration, setSoldCelebration] = useState(null);

  const role = user?.role === 'MASTER' ? 'SUPER_ADMIN' : user?.role || 'SUPER_ADMIN';
  const isSuperAdmin = role === 'SUPER_ADMIN';

  const secondsLeft = useServerCountdown({
    endsAt: activeLot?.endsAt,
    isPaused: activeLot?.isPaused,
    remainingMsOnPause: activeLot?.remainingMsOnPause,
    serverOffsetMs,
  });

  const nextLotSeconds = useServerCountdown({
    endsAt: !activeLot ? config?.nextLotAt : null,
    isPaused: false,
    remainingMsOnPause: 0,
    serverOffsetMs,
  });

  const showToast = useCallback((type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast((prev) => (prev.text === text ? { type: '', text: '' } : prev)), 3600);
  }, []);

  const loadMasterState = useCallback(async () => {
    try {
      const [masterData, auctionData] = await Promise.all([
        apiRequest('/api/master/state', { token }),
        apiRequest('/api/auction/state', { token }),
      ]);
      if (masterData.config) setConfig(masterData.config);
      if (masterData.problems) setProblems(masterData.problems);
      if (masterData.reserveRequests) setReserveRequests(masterData.reserveRequests);
      if (masterData.teams) setTeams(masterData.teams);
      if (masterData.auditLogs) setAuditLogs(masterData.auditLogs);
      if (masterData.presence) setPresence(masterData.presence);
      if (auctionData.activeLot !== undefined) setActiveLot(auctionData.activeLot);
      if (auctionData.bidHistory) setBidHistory(auctionData.bidHistory);
      if (auctionData.eligibility !== undefined) setEligibility(auctionData.eligibility);
      if (auctionData.serverNow) setServerOffsetMs(auctionData.serverNow - Date.now());
    } catch (err) {
      showToast('error', err.message);
    }
  }, [token, showToast]);

  useEffect(() => {
    loadMasterState();
  }, [loadMasterState, reconnectTick]);

  useEffect(() => {
    if (!socket) return undefined;

    const onLotLive = ({ lot, config: nextConfig, problems: nextProblems, eligibility: nextElig, serverNow }) => {
      setSoldCelebration(null);
      setActiveLot(lot);
      if (nextConfig) setConfig(nextConfig);
      if (nextProblems) setProblems(nextProblems);
      if (nextElig) setEligibility(nextElig);
      setBidHistory([]);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
    };
    const onBidUpdated = ({ lot, bidLog, eligibility: nextElig, serverNow }) => {
      setActiveLot(lot);
      if (bidLog) setBidHistory((prev) => [bidLog, ...prev].slice(0, 50));
      if (nextElig) setEligibility(nextElig);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
    };
    const onBidUndone = ({ lot, bidHistory: history, eligibility: nextElig, serverNow }) => {
      setActiveLot(lot);
      if (history) setBidHistory(history);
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
    const onAwaitingConfirmation = ({ lot, config: nextConfig, problems: nextProblems }) => {
      setActiveLot(lot);
      if (nextConfig) setConfig(nextConfig);
      if (nextProblems) setProblems(nextProblems);
      showToast('info', `${lot.problemId} timer ended — confirm sale or resume`);
    };
    const onResumedFromConfirmation = ({ lot, config: nextConfig, eligibility: nextElig, problems: nextProblems, serverNow }) => {
      setActiveLot(lot);
      if (nextConfig) setConfig(nextConfig);
      if (nextElig) setEligibility(nextElig);
      if (nextProblems) setProblems(nextProblems);
      if (serverNow) setServerOffsetMs(serverNow - Date.now());
    };
    const onLotClosed = ({ lot, config: nextConfig, problems: nextProblems }) => {
      setActiveLot(null);
      setEligibility(null);
      if (nextConfig) setConfig(nextConfig);
      if (nextProblems) setProblems(nextProblems);
      if (lot?.status === 'SOLD') setSoldCelebration(lot);
    };
    const onQueueUpdated = ({ problems: nextProblems }) => {
      if (nextProblems) {
        // Keep Reserve Vault items in admin state — re-fetch full admin catalog quietly
        apiRequest('/api/master/state', { token })
          .then((d) => d.problems && setProblems(d.problems))
          .catch(() => {});
      }
    };
    const onReserveRequestCreated = ({ request }) => {
      if (!request) return;
      setReserveRequests((prev) => [request, ...prev]);
      showToast('info', `Reserve request: ${request.problemId} from ${request.teamName}`);
    };
    const onConfigUpdated = ({ config: nextConfig }) => {
      if (nextConfig) setConfig(nextConfig);
    };
    const onTeamUpdated = ({ team: updatedTeam }) => {
      if (!updatedTeam) return;
      setTeams((prev) => {
        const exists = prev.some((t) => t.teamId === updatedTeam.teamId);
        if (!exists) return [...prev, updatedTeam].sort((a, b) => a.teamId.localeCompare(b.teamId));
        return prev.map((t) => (t.teamId === updatedTeam.teamId ? { ...t, ...updatedTeam } : t));
      });
    };
    const onTeamDeleted = ({ teamId }) => {
      setTeams((prev) => prev.filter((t) => t.teamId !== teamId));
    };
    const onAutopilotTick = ({ nextLotAt, serverNow }) => {
      setConfig((prev) => ({ ...prev, nextLotAt }));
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
    socket.on('reserve:request_created', onReserveRequestCreated);
    socket.on('config:updated', onConfigUpdated);
    socket.on('admin:team_updated', onTeamUpdated);
    socket.on('admin:team_deleted', onTeamDeleted);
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
      socket.off('reserve:request_created', onReserveRequestCreated);
      socket.off('config:updated', onConfigUpdated);
      socket.off('admin:team_updated', onTeamUpdated);
      socket.off('admin:team_deleted', onTeamDeleted);
      socket.off('autopilot:tick', onAutopilotTick);
      socket.off('presence:updated', onPresence);
      socket.off('lot:eligibility_updated', onElig);
    };
  }, [socket]);

  const runAction = async (key, fn, successMsg) => {
    setBusyAction(key);
    try {
      const res = await fn();
      if (successMsg) showToast('success', successMsg);
      return res;
    } catch (err) {
      showToast('error', err.message);
      return null;
    } finally {
      setBusyAction('');
    }
  };

  const handleUploadPdf = async (file) => {
    setParsingFile(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiRequest('/api/master/parse-pdf', { method: 'POST', token, body: fd, isFormData: true });
      showToast('success', `Extracted ${data.problems?.length || 0} statements from PDF`);
      return data.problems || [];
    } catch (err) {
      showToast('error', err.message);
      return [];
    } finally {
      setParsingFile(false);
    }
  };

  const handleUploadCsv = async (file) => {
    setParsingFile(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiRequest('/api/master/parse-problems-csv', { method: 'POST', token, body: fd, isFormData: true });
      showToast('success', `Parsed ${data.problems?.length || 0} statements from CSV`);
      return data.problems || [];
    } catch (err) {
      showToast('error', err.message);
      return [];
    } finally {
      setParsingFile(false);
    }
  };

  const handleSaveQueue = async (rows) => {
    const res = await runAction(
      'queue',
      () => apiRequest('/api/master/problems/queue', { method: 'POST', token, body: { problems: rows } }),
      'Queue updated'
    );
    if (res?.problems) setProblems(res.problems);
    return Boolean(res);
  };

  const handleReorderQueue = async (orderedIds) => {
    const res = await runAction(
      'reorder',
      () => apiRequest('/api/master/problems/reorder', { method: 'PUT', token, body: { orderedIds } })
    );
    if (res?.problems) setProblems(res.problems);
  };

  const handleDeleteProblem = async (problemId) => {
    const res = await runAction(
      'delete',
      () => apiRequest(`/api/master/problems/${encodeURIComponent(problemId)}`, { method: 'DELETE', token }),
      `Removed ${problemId}`
    );
    if (res?.problems) setProblems(res.problems);
  };

  const handleSaveConfig = async (lockAfterSave = false) => {
    const payload = {
      totalBudget: Number(config.totalBudget),
      baseBidAmount: Number(config.baseBidAmount),
      bidSlabs: config.bidSlabs,
      timerSeconds: Number(config.timerSeconds),
      timerMode: config.timerMode,
      bidExtensionSeconds: Number(config.bidExtensionSeconds),
      interLotCooldownSeconds: Number(config.interLotCooldownSeconds),
      autoCloseOnAllIgnored: Boolean(config.autoCloseOnAllIgnored),
      requireAuctioneerConfirmation: config.requireAuctioneerConfirmation !== false,
      minProblemsPerTeam: Number(config.minProblemsPerTeam ?? 2),
      maxProblemsPerTeam: Number(config.maxProblemsPerTeam ?? 3),
      minGoldPerTeam: Number(config.minGoldPerTeam ?? 1),
      maxGoldPerTeam: Number(config.maxGoldPerTeam ?? 2),
      reserveBudgetGuard: config.reserveBudgetGuard !== false,
      difficultyBasePrices: config.difficultyBasePrices,
      sheetUrl: config.sheetUrl,
      rulesLocked: lockAfterSave ? true : config.rulesLocked,
    };
    const res = await runAction(
      'config',
      () => apiRequest('/api/master/config', { method: 'PUT', token, body: payload }),
      lockAfterSave ? 'Rules saved and locked' : 'Draft saved'
    );
    if (res?.config) setConfig(res.config);
  };

  const handleUnlockRules = async () => {
    const res = await runAction(
      'config',
      () => apiRequest('/api/master/config', { method: 'PUT', token, body: { rulesLocked: false } }),
      'Rules unlocked'
    );
    if (res?.config) setConfig(res.config);
  };

  const handleToggleAutoPilot = async (enabled) => {
    const res = await runAction(
      'autopilot',
      () =>
        apiRequest('/api/master/autopilot', {
          method: 'POST',
          token,
          body: { enabled, interLotCooldownSeconds: Number(config.interLotCooldownSeconds || 10) },
        }),
      enabled ? 'Auto-pilot enabled' : 'Auto-pilot paused'
    );
    if (res?.config) setConfig(res.config);
  };

  const handleRegisterTeam = async (payload) => {
    const res = await runAction(
      'register',
      () => apiRequest('/api/master/teams/register', { method: 'POST', token, body: payload }),
      `Registered ${payload.teamName}`
    );
    if (res?.team) {
      setTeams((prev) => {
        const exists = prev.some((t) => t.teamId === res.team.teamId);
        if (exists) return prev;
        return [...prev, res.team].sort((a, b) => a.teamId.localeCompare(b.teamId));
      });
    }
    return res?.credentials || null;
  };

  const handleToggleVerify = async (teamId, isVerified) => {
    const res = await runAction(
      'verify',
      () => apiRequest(`/api/master/teams/${encodeURIComponent(teamId)}/verify`, { method: 'POST', token, body: { isVerified } }),
      isVerified ? `${teamId} verified` : `${teamId} set to pending`
    );
    if (res?.team) setTeams((prev) => prev.map((t) => (t.teamId === teamId ? { ...t, ...res.team } : t)));
  };

  const handleResetPasscode = async (teamId) => {
    const res = await runAction(
      'resetpass',
      () => apiRequest(`/api/master/teams/${encodeURIComponent(teamId)}/reset-passcode`, { method: 'POST', token }),
      `New passcode issued for ${teamId}`
    );
    return res?.credentials || null;
  };

  const handleResetSession = async (teamId) => {
    const res = await runAction(
      'resetsess',
      () => apiRequest(`/api/master/teams/${encodeURIComponent(teamId)}/reset-session`, { method: 'POST', token }),
      `Session reset for ${teamId}`
    );
    if (res?.team) setTeams((prev) => prev.map((t) => (t.teamId === teamId ? { ...t, ...res.team } : t)));
  };

  const handleDeleteTeam = async (teamId) => {
    const res = await runAction(
      'delteam',
      () => apiRequest(`/api/master/teams/${encodeURIComponent(teamId)}`, { method: 'DELETE', token }),
      `Deleted ${teamId}`
    );
    if (res?.deleted) setTeams((prev) => prev.filter((t) => t.teamId !== teamId));
  };

  const handleImportTeamsCsv = async (file) => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await runAction(
      'teams',
      () => apiRequest('/api/master/teams/import-csv', { method: 'POST', token, body: fd, isFormData: true }),
      'Teams imported'
    );
    if (res?.teams) setTeams(res.teams);
    return res?.credentials || [];
  };

  const handleAdjustBudget = async (teamId, payload) => {
    const res = await runAction(
      'budget',
      () => apiRequest(`/api/master/teams/${encodeURIComponent(teamId)}/budget`, { method: 'PUT', token, body: payload }),
      `Purse updated for ${teamId}`
    );
    if (res?.team) setTeams((prev) => prev.map((t) => (t.teamId === teamId ? { ...t, ...res.team } : t)));
    return Boolean(res);
  };

  const downloadCsvEndpoint = async (endpoint, filename) => {
    try {
      const csv = await apiRequest(endpoint, { token });
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleSyncGoogleSheet = async (sheetUrl) => {
    const res = await runAction(
      'sync',
      () => apiRequest('/api/master/sync-google-sheet', { method: 'POST', token, body: { sheetUrl } }),
      null
    );
    if (res?.problems) {
      setProblems(res.problems);
      if (res.config) setConfig(res.config);
      showToast('success', `Synced ${res.activeCount} Active + ${res.reserveCount} Reserve (${res.inserted} new, ${res.updated} updated)`);
    }
  };

  const handleMovePool = async (problemId, pool) => {
    const res = await runAction(
      'pool',
      () => apiRequest(`/api/master/problems/${encodeURIComponent(problemId)}/pool`, { method: 'POST', token, body: { pool } }),
      pool === 'ACTIVE' ? `Moved ${problemId} to Active Pool` : `Moved ${problemId} to Reserve Vault`
    );
    if (res?.problems) setProblems(res.problems);
  };

  const handleReviewRequest = async (requestId, action) => {
    const res = await runAction(
      'review',
      () => apiRequest(`/api/master/reserve-requests/${requestId}/review`, { method: 'POST', token, body: { action } }),
      action === 'APPROVE' ? 'Approved & moved to Active Pool!' : 'Request rejected'
    );
    if (res?.problems) setProblems(res.problems);
    if (res?.reserveRequests) setReserveRequests(res.reserveRequests);
  };

  const counts = {
    PENDING: problems.filter((p) => p.pool !== 'RESERVE' && p.status === 'PENDING').length,
    LIVE: problems.filter((p) => p.status === 'LIVE' || p.status === 'AWAITING_CONFIRMATION').length,
    SOLD: problems.filter((p) => p.status === 'SOLD').length,
    UNSOLD: problems.filter((p) => p.pool !== 'RESERVE' && p.status === 'UNSOLD').length,
  };

  const pendingReqCount = reserveRequests.filter((r) => r.status === 'PENDING').length;

  const verifiedCount = teams.filter((t) => t.isVerified !== false).length;
  const pendingVerifyCount = teams.length - verifiedCount;
  const totalSpent = teams.reduce((acc, t) => acc + (t.spentBudget || 0), 0);

  const navItems = [
    { id: 'stage', label: 'Stage', icon: Radio, badge: activeLot ? 'LIVE' : null, badgeLive: true },
    { id: 'queue', label: 'Problems', icon: ListOrdered, badge: pendingReqCount > 0 ? `${pendingReqCount} req` : problems.length || null, badgeLive: pendingReqCount > 0 },
    { id: 'teams', label: 'Teams', icon: Users, badge: pendingVerifyCount > 0 ? `${pendingVerifyCount}!` : teams.length || null },
    { id: 'rules', label: 'Rules & slabs', icon: Sliders, badge: config.rulesLocked ? 'Locked' : null },
    { id: 'logs', label: 'Logs & export', icon: History, badge: null },
  ];

  const activeNav = navItems.find((n) => n.id === activeTab);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-canvas text-ink">
      {/* Desktop Studio Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 flex-col justify-between border-r border-line bg-well p-4 sticky top-0 h-screen">
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2 pt-1">
            <BrandMark size={26} />
            <div className="leading-tight">
              <p className="font-display text-sm font-semibold text-ink">Abhinava</p>
              <p className="text-[11px] text-subtle">Organizer Studio</p>
            </div>
          </div>

          <nav className="space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id === 'logs') loadMasterState();
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium transition ${
                    active
                      ? 'bg-surface text-ink border border-lineStrong'
                      : 'text-muted hover:text-ink hover:bg-surface/50 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`h-4 w-4 ${active ? 'text-brass' : 'text-subtle'}`} />
                    {item.label}
                  </span>
                  {item.badge && (
                    <span
                      className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                        item.badgeLive
                          ? 'bg-signal-greenDim text-signal-green'
                          : 'text-subtle'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Compact Live Summary */}
          <div className="px-3 pt-4 border-t border-line space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-subtle">Online teams</span>
              <span className="font-mono text-ink tabular-nums">
                {presence.onlineTeamCount} / {teams.length}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-subtle">Verified</span>
              <span className="font-mono text-ink tabular-nums">
                {verifiedCount} / {teams.length}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-subtle">Credits spent</span>
              <span className="font-mono text-brass tabular-nums">{totalSpent.toLocaleString()}</span>
            </div>
          </div>
        </div>

        <div className="space-y-1 pt-4 border-t border-line">
          <button
            onClick={onOpenStage}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-muted hover:text-ink hover:bg-surface/60 transition"
          >
            <span>Open stage view</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
          <div className="flex items-center justify-between px-3 py-2 text-xs">
            <span className="flex items-center gap-2 text-subtle">
              <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-signal-green' : 'bg-signal-red'}`} />
              <span className="font-mono text-[11px]">{role}</span>
            </span>
            <button onClick={onLogout} className="text-subtle hover:text-ink transition" title="Sign out">
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Nav */}
      <header className="lg:hidden sticky top-0 z-30 border-b border-line bg-canvas/95 backdrop-blur-md">
        <div className="px-4 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <BrandMark size={24} />
            <span className="font-display text-sm font-semibold text-ink">Abhinava Studio</span>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={onOpenStage} className="btn-ghost h-8 px-2.5 rounded-lg text-xs inline-flex items-center gap-1">
              Stage <ExternalLink className="h-3 w-3" />
            </button>
            <button onClick={onLogout} className="btn-ghost h-8 w-8 rounded-lg inline-flex items-center justify-center">
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div className="flex overflow-x-auto px-3 pb-2 gap-1">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition ${
                  active ? 'bg-surface text-ink border border-lineStrong' : 'text-subtle'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0">
        {/* Desktop Context Header */}
        <div className="hidden lg:flex items-center justify-between h-14 px-8 border-b border-line bg-canvas/80 backdrop-blur-sm sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-base font-semibold text-ink">{activeNav?.label}</h1>
            <span className="text-subtle">·</span>
            <span className="font-mono text-xs text-muted">
              Win {config.minProblemsPerTeam ?? 2}–{config.maxProblemsPerTeam ?? 3} · Gold {config.minGoldPerTeam ?? 1}–{config.maxGoldPerTeam ?? 2}
            </span>
          </div>
          <div className="flex items-center gap-4 text-xs text-muted">
            <span className="font-mono tabular-nums">{counts.SOLD} sold · {counts.PENDING} queued</span>
            <span className="inline-flex items-center gap-1.5">
              <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-signal-green' : 'bg-signal-red'}`} />
              {connected ? 'Connected' : 'Offline'}
            </span>
          </div>
        </div>

        <div className="max-w-6xl mx-auto p-5 lg:p-8">
          {activeTab === 'stage' && (
            <StageTab
              config={config}
              activeLot={activeLot}
              bidHistory={bidHistory}
              secondsLeft={secondsLeft}
              nextLotSeconds={nextLotSeconds}
              eligibility={eligibility}
              presence={presence}
              counts={counts}
              teams={teams}
              busyAction={busyAction}
              onNavigate={setActiveTab}
              onPushNext={() => runAction('push', () => apiRequest('/api/master/lot/push-next', { method: 'POST', token }), 'Lot pushed live')}
              onPauseResume={() => runAction('pause', () => apiRequest('/api/master/lot/pause-resume', { method: 'POST', token }))}
              onForceClose={() => runAction('close', () => apiRequest('/api/master/lot/force-close', { method: 'POST', token }), 'Lot closed')}
              onUndoBid={() => runAction('undo', () => apiRequest('/api/master/lot/undo-bid', { method: 'POST', token }), 'Last bid reverted')}
              onConfirmSold={() => runAction('confirm', () => apiRequest('/api/master/lot/confirm-sold', { method: 'POST', token, body: { problemId: activeLot?.problemId } }), 'Sale confirmed — gavel down!')}
              onResumeFromConfirmation={(extraSeconds = 10) => runAction('resume', () => apiRequest('/api/master/lot/resume-from-confirmation', { method: 'POST', token, body: { problemId: activeLot?.problemId, extraSeconds } }), `Bidding resumed (+${extraSeconds}s)`)}
              onMarkUnsold={() => runAction('unsold', () => apiRequest('/api/master/lot/mark-unsold', { method: 'POST', token, body: { problemId: activeLot?.problemId } }), 'Lot marked unsold & purse unlocked')}
              onToggleAutoPilot={handleToggleAutoPilot}
            />
          )}

          {activeTab === 'queue' && (
            <QueueTab
              problems={problems}
              reserveRequests={reserveRequests}
              sheetUrl={config.sheetUrl}
              activeLot={activeLot}
              isSuperAdmin={isSuperAdmin}
              busyAction={busyAction}
              parsingFile={parsingFile}
              onSyncGoogleSheet={handleSyncGoogleSheet}
              onUploadCsv={handleUploadCsv}
              onSaveQueue={handleSaveQueue}
              onPushSpecific={(problemId) =>
                runAction('push', () => apiRequest('/api/master/lot/push-next', { method: 'POST', token, body: { problemId } }), `${problemId} is live`)
              }
              onMovePool={handleMovePool}
              onReviewRequest={handleReviewRequest}
              onReorderQueue={handleReorderQueue}
              onDeleteProblem={handleDeleteProblem}
              onReopenLot={async (problemId) => {
                const res = await runAction('reopen', () => apiRequest('/api/master/lot/reopen', { method: 'POST', token, body: { problemId } }), `Reopened ${problemId}`);
                if (res?.problems) setProblems(res.problems);
                loadMasterState();
              }}
              onRequeueUnsold={async (discountPercent) => {
                const res = await runAction('requeue', () => apiRequest('/api/master/lots/requeue-unsold', { method: 'POST', token, body: { discountPercent } }), 'Unsold lots re-queued');
                if (res?.problems) setProblems(res.problems);
              }}
            />
          )}

          {activeTab === 'teams' && (
            <TeamsTab
              teams={teams}
              config={config}
              presence={presence}
              isSuperAdmin={isSuperAdmin}
              busyAction={busyAction}
              onRegisterTeam={handleRegisterTeam}
              onToggleVerify={handleToggleVerify}
              onResetPasscode={handleResetPasscode}
              onResetSession={handleResetSession}
              onDeleteTeam={handleDeleteTeam}
              onImportTeamsCsv={handleImportTeamsCsv}
              onAdjustBudget={handleAdjustBudget}
            />
          )}

          {activeTab === 'rules' && (
            <RulesSlabsTab
              config={config}
              setConfig={setConfig}
              activeLot={activeLot}
              isSuperAdmin={isSuperAdmin}
              busyAction={busyAction}
              onSaveConfig={handleSaveConfig}
              onUnlockRules={handleUnlockRules}
            />
          )}

          {activeTab === 'logs' && (
            <LogsTab
              auditLogs={auditLogs}
              onExportAllocations={() => downloadCsvEndpoint('/api/master/export-csv', 'abhinava-final-allocations.csv')}
              onExportBids={() => downloadCsvEndpoint('/api/master/export-bids-csv', 'abhinava-bid-history.csv')}
            />
          )}
        </div>
      </main>

      {/* Hammer Drop SOLD Overlay */}
      <SoldHammerOverlay
        lot={soldCelebration}
        onClose={() => setSoldCelebration(null)}
        durationMs={3200}
      />

      {/* Floating Toast */}
      {toast.text && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-xl border border-lineStrong bg-surface px-4 py-2.5 text-xs font-medium text-ink shadow-xl">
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
