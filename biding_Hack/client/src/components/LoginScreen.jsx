import { useState } from 'react';
import { ArrowRight, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api';
import BrandMark from './BrandMark';

const SLAB_PREVIEW = [
  { range: '500 – 999', step: '+50' },
  { range: '1k – 2.49k', step: '+100' },
  { range: '2.5k – 4.99k', step: '+200' },
  { range: '5k – 9.99k', step: '+400' },
  { range: '10k – 14.99k', step: '+750' },
  { range: '15k+', step: '+1,000' },
];

const DEVICE_STORAGE_KEY = 'hackbid_device_id';

function getOrCreateClientDeviceId() {
  try {
    let existing = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{12,128}$/.test(existing)) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
    localStorage.setItem(DEVICE_STORAGE_KEY, generated);
    return generated;
  } catch {
    return undefined;
  }
}

export default function LoginScreen({ onSuccess, notice = '' }) {
  const [teamId, setTeamId] = useState('');
  const [passcode, setPasscode] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const deviceId = getOrCreateClientDeviceId();
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { teamId: teamId.trim(), passcode: passcode.trim(), deviceId },
      });
      if (data.deviceId) {
        try {
          localStorage.setItem(DEVICE_STORAGE_KEY, data.deviceId);
        } catch {
          // ignore storage restrictions
        }
      }
      onSuccess(data.token, data.user);
    } catch (err) {
      setError(err.message || 'Invalid credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-canvas">
      {/* Left Editorial Poster Column */}
      <aside className="hidden lg:flex lg:col-span-7 flex-col justify-between p-12 xl:p-16 border-r border-line bg-well">
        <div className="flex items-center gap-3">
          <BrandMark size={30} />
          <div className="leading-tight">
            <p className="font-display text-sm font-semibold tracking-tight text-ink">
              Abhinava
            </p>
            <p className="text-xs text-muted">ISTE Student Chapter · VIT Bhimavaram</p>
          </div>
        </div>

        <div className="max-w-xl space-y-8">
          <div className="space-y-4">
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-brass">
              Live Auction Desk
            </p>
            <h1 className="font-display text-5xl xl:text-[56px] font-semibold leading-[1.06] tracking-[-0.025em] text-ink">
              Claim the problem worth building.
            </h1>
            <p className="text-base text-muted leading-relaxed max-w-md">
              Every verified team starts with <span className="text-ink font-medium font-mono">20,000</span> credits. Win <span className="text-ink font-medium">2–3 statements</span> (mandatory 2, optional 3rd · <span className="text-ink font-medium">min 1 Gold, max 2 Gold</span>).
            </p>
          </div>

          {/* Inverted Base Price + Bid Slab Strip */}
          <div className="pt-6 border-t border-line space-y-4">
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Gold', sub: 'Hardest build', price: '500', color: 'text-[#F2C166]' },
                { label: 'Silver', sub: 'Moderate', price: '1,000', color: 'text-slate-200' },
                { label: 'Bronze', sub: 'Backup build', price: '1,500', color: 'text-[#E0A176]' },
              ].map((d) => (
                <div key={d.label} className="rounded-lg border border-line bg-surface/60 px-3 py-2.5">
                  <p className={`font-mono text-xs font-semibold ${d.color}`}>{d.label}</p>
                  <p className="font-mono text-lg font-semibold text-ink tabular-nums mt-0.5">{d.price}</p>
                  <p className="text-[10px] text-subtle">{d.sub}</p>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-muted">IPL bid increment ladder</p>
                <p className="font-mono text-xs text-subtle">15s lot timer</p>
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {SLAB_PREVIEW.map((s) => (
                  <div
                    key={s.range}
                    className="rounded-lg border border-line bg-surface/60 px-2.5 py-2"
                  >
                    <p className="font-mono text-xs font-semibold text-brass tabular-nums">{s.step}</p>
                    <p className="font-mono text-[10px] text-subtle mt-0.5 tabular-nums">{s.range}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-8 text-xs text-subtle">
          <div className="flex items-center gap-2">
            <span className="font-mono text-ink">01</span>
            <span>Verify at desk</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-ink">02</span>
            <span>Bid on ID & difficulty</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-ink">03</span>
            <span>Unlock full brief on win</span>
          </div>
        </div>
      </aside>

      {/* Right Sign-In Desk */}
      <main className="lg:col-span-5 flex flex-col justify-center px-6 py-12 sm:px-12 xl:px-16">
        <div className="w-full max-w-sm mx-auto space-y-8">
          {/* Mobile Brand Header */}
          <div className="flex items-center gap-3 lg:hidden">
            <BrandMark size={28} />
            <div>
              <p className="font-display text-sm font-semibold text-ink">Abhinava Auction</p>
              <p className="text-xs text-muted">ISTE · VIT Bhimavaram</p>
            </div>
          </div>

          <div className="space-y-1.5">
            <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
              Sign in to arena
            </h2>
            <p className="text-sm text-muted">
              Enter the credentials issued at the registration desk.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="teamId" className="block text-xs font-medium text-muted">
                Email, Team ID, or Role ID
              </label>
              <input
                id="teamId"
                type="text"
                required
                autoFocus
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="leader@email.com or TEAM_001"
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                className="input-field w-full px-3.5 py-2.5 text-sm font-mono tracking-wide"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="passcode" className="block text-xs font-medium text-muted">
                Password (Team Name)
              </label>
              <div className="relative">
                <input
                  id="passcode"
                  type={showPass ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  className="input-field w-full px-3.5 py-2.5 pr-10 text-sm font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-3 top-2.5 text-subtle hover:text-ink transition"
                  aria-label="Toggle passcode visibility"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {!error && notice && (
              <div className="flex items-start gap-2.5 rounded-lg border border-brass-border bg-brass-dim px-3.5 py-2.5 text-xs text-amber-100 leading-relaxed">
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-brass" />
                <span>{notice}</span>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2.5 rounded-lg border border-signal-red/30 bg-signal-redDim px-3.5 py-2.5 text-xs text-red-200 leading-relaxed">
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-signal-red" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn-brass mt-2 flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm"
            >
              <span>{loading ? 'Signing in…' : 'Enter arena'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <p className="pt-4 border-t border-line text-xs text-subtle leading-relaxed">
            Strict single-session access: <span className="text-muted">one active login per team</span> and <span className="text-muted">one login per device</span>. Visit the ISTE check-in desk if your passcode is missing or your session needs a reset.
          </p>
        </div>
      </main>
    </div>
  );
}
