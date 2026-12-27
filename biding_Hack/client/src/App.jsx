import { useCallback, useEffect, useState } from 'react';
import ErrorBoundary from './components/ErrorBoundary';
import LoginScreen from './components/LoginScreen';
import MasterDashboard from './components/MasterDashboard';
import ParticipantConsole from './components/ParticipantConsole';
import StageView from './components/StageView';
import { apiRequest } from './lib/api';
import { createAuctionSocket } from './lib/socket';

const TOKEN_STORAGE_KEY = 'hackbid_jwt';

function normalizeRole(role) {
  return role === 'MASTER' ? 'SUPER_ADMIN' : role;
}

function AppInner() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY) || '');
  const [user, setUser] = useState(null);
  const [hydrating, setHydrating] = useState(Boolean(localStorage.getItem(TOKEN_STORAGE_KEY)));
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [reconnectTick, setReconnectTick] = useState(0);
  const [stageMode, setStageMode] = useState(() => window.location.pathname === '/stage');
  const [loginNotice, setLoginNotice] = useState('');

  const clearLocalSession = useCallback((noticeMessage = '') => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setSocket((prev) => {
      if (prev) prev.disconnect();
      return null;
    });
    setConnected(false);
    setToken('');
    setUser(null);
    if (noticeMessage) setLoginNotice(noticeMessage);
  }, []);

  const handleLogout = useCallback(async () => {
    const currentToken = token || localStorage.getItem(TOKEN_STORAGE_KEY);
    if (currentToken) {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST', token: currentToken });
      } catch {
        // Proceed with local sign-out even if token already expired/revoked
      }
    }
    clearLocalSession('');
  }, [token, clearLocalSession]);

  // Sync logout / login across tabs in the same browser
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== TOKEN_STORAGE_KEY) return;
      if (!e.newValue) {
        clearLocalSession('You were signed out in another tab.');
      } else if (e.newValue !== token) {
        setToken(e.newValue);
        setLoginNotice('');
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [token, clearLocalSession]);

  useEffect(() => {
    const onPop = () => setStageMode(window.location.pathname === '/stage');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const toggleStageView = (show) => {
    const nextPath = show ? '/stage' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setStageMode(show);
  };

  useEffect(() => {
    if (!token) {
      setHydrating(false);
      return;
    }

    let cancelled = false;
    apiRequest('/api/auth/me', { token })
      .then((data) => {
        if (!cancelled) setUser(data.user);
      })
      .catch((err) => {
        if (!cancelled) {
          clearLocalSession(
            err?.code === 'SESSION_REVOKED' || err?.code === 'TEAM_NOT_VERIFIED'
              ? err.message
              : ''
          );
        }
      })
      .finally(() => {
        if (!cancelled) setHydrating(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!token || !user) return undefined;

    const s = createAuctionSocket(token);
    setSocket(s);
    let sawConnectOnce = false;

    const onConnect = () => {
      setConnected(true);
      // Force full state re-hydration after a Wi-Fi drop/reconnect
      if (sawConnectOnce) setReconnectTick((t) => t + 1);
      sawConnectOnce = true;
    };
    const onDisconnect = () => setConnected(false);
    const onSessionRevoked = (payload) => {
      clearLocalSession(
        payload?.reason || 'Your session was reset by an organizer. Please sign in again.'
      );
    };
    const onConnectError = (err) => {
      if (err?.message === 'SESSION_REVOKED') {
        clearLocalSession('Your session was signed out or reset by an organizer. Please sign in again.');
      }
    };

    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('session:revoked', onSessionRevoked);
    s.on('connect_error', onConnectError);

    return () => {
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.off('session:revoked', onSessionRevoked);
      s.off('connect_error', onConnectError);
      s.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [token, user?.teamId, clearLocalSession]);

  const handleLoginSuccess = (newToken, newUser) => {
    setLoginNotice('');
    localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    setToken(newToken);
    setUser(newUser);
    if (normalizeRole(newUser?.role) === 'DISPLAY') {
      toggleStageView(true);
    }
  };

  if (hydrating) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas text-muted text-xs font-mono tracking-wide">
        Restoring session…
      </div>
    );
  }

  if (!token || !user) {
    return <LoginScreen onSuccess={handleLoginSuccess} notice={loginNotice} />;
  }

  const role = normalizeRole(user.role);
  const isAdmin = role === 'SUPER_ADMIN' || role === 'AUCTIONEER';

  if (role === 'DISPLAY' || (stageMode && isAdmin)) {
    return (
      <StageView
        token={token}
        socket={socket}
        connected={connected}
        reconnectTick={reconnectTick}
        canReturnToAdmin={isAdmin}
        onBackToAdmin={() => toggleStageView(false)}
        onLogout={handleLogout}
      />
    );
  }

  if (isAdmin) {
    return (
      <MasterDashboard
        token={token}
        user={user}
        socket={socket}
        connected={connected}
        reconnectTick={reconnectTick}
        onOpenStage={() => toggleStageView(true)}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <ParticipantConsole
      token={token}
      initialUser={user}
      socket={socket}
      connected={connected}
      reconnectTick={reconnectTick}
      onLogout={handleLogout}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppInner />
    </ErrorBoundary>
  );
}
