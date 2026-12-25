import { useEffect, useState } from 'react';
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

  const handleLogout = () => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    if (socket) socket.disconnect();
    setSocket(null);
    setConnected(false);
    setToken('');
    setUser(null);
  };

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
      .catch(() => {
        if (!cancelled) {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setToken('');
          setUser(null);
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

    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);

    return () => {
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [token, user?.teamId]);

  const handleLoginSuccess = (newToken, newUser) => {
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
    return <LoginScreen onSuccess={handleLoginSuccess} />;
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
