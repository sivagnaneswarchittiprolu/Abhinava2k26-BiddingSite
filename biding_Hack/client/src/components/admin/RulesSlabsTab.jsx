import { Lock, Unlock, Plus, Trash2 } from 'lucide-react';
import { DEFAULT_SLAB_PRESETS, simulateBidSequence } from '../../lib/slabs';

export default function RulesSlabsTab({
  config,
  setConfig,
  activeLot,
  isSuperAdmin,
  busyAction,
  onSaveConfig,
  onUnlockRules,
}) {
  const locked = config.rulesLocked || !isSuperAdmin;
  const slabs = config.bidSlabs || [];

  const applyPreset = (preset) => {
    setConfig((prev) => ({
      ...prev,
      totalBudget: preset.totalBudget,
      baseBidAmount: preset.baseBidAmount,
      bidSlabs: preset.bidSlabs.map((s) => ({ ...s })),
    }));
  };

  const updateSlab = (idx, field, raw) => {
    setConfig((prev) => ({
      ...prev,
      bidSlabs: (prev.bidSlabs || []).map((s, i) => {
        if (i !== idx) return s;
        if (field === 'maxBid') return { ...s, maxBid: raw === '' ? null : Number(raw) };
        return { ...s, [field]: Number(raw) };
      }),
    }));
  };

  const addSlab = () => {
    const last = slabs[slabs.length - 1];
    const nextMin = last ? (last.maxBid ?? last.minBid + 500) : Number(config.baseBidAmount || 500);
    const updated =
      last && last.maxBid === null
        ? [...slabs.slice(0, -1), { ...last, maxBid: nextMin + 1000 }]
        : [...slabs];
    setConfig((prev) => ({
      ...prev,
      bidSlabs: [...updated, { minBid: nextMin, maxBid: null, increment: last ? last.increment * 2 : 50 }],
    }));
  };

  const removeSlab = (idx) => {
    if (slabs.length <= 1) return;
    setConfig((prev) => ({
      ...prev,
      bidSlabs: (prev.bidSlabs || []).filter((_, i) => i !== idx),
    }));
  };

  const simSteps = simulateBidSequence(config, 14);
  const maxInc = Math.max(1, ...slabs.map((s) => Number(s.increment || 0)));

  return (
    <div className="grid gap-6 lg:grid-cols-12 items-start">
      {/* Left: Global Rules */}
      <section className="lg:col-span-5 panel p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-ink">Auction parameters</h2>
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted">
            {config.rulesLocked ? <Lock className="h-3 w-3 text-brass" /> : <Unlock className="h-3 w-3 text-signal-green" />}
            {config.rulesLocked ? 'Locked' : 'Editable'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-[11px] text-muted mb-1">Default purse</label>
            <input
              type="number"
              disabled={locked}
              value={config.totalBudget}
              onChange={(e) => setConfig({ ...config, totalBudget: Number(e.target.value) })}
              className="input-field w-full px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] text-muted mb-1">Opening base bid</label>
            <input
              type="number"
              disabled={locked}
              value={config.baseBidAmount}
              onChange={(e) => setConfig({ ...config, baseBidAmount: Number(e.target.value) })}
              className="input-field w-full px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] text-muted mb-1">Lot timer (sec)</label>
            <input
              type="number"
              disabled={locked}
              value={config.timerSeconds}
              onChange={(e) => setConfig({ ...config, timerSeconds: Number(e.target.value) })}
              className="input-field w-full px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] text-muted mb-1">Anti-snipe floor (sec)</label>
            <input
              type="number"
              disabled={locked}
              value={config.bidExtensionSeconds ?? 10}
              onChange={(e) => setConfig({ ...config, bidExtensionSeconds: Number(e.target.value) })}
              className="input-field w-full px-3 py-2 font-mono text-sm"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] text-muted mb-1">Timer behavior</label>
            <select
              disabled={locked}
              value={config.timerMode || 'anti_snipe'}
              onChange={(e) => setConfig({ ...config, timerMode: e.target.value })}
              className="input-field w-full px-3 py-2 text-xs"
            >
              <option value="anti_snipe">IPL anti-snipe — extend only if remaining &lt; floor</option>
              <option value="full_reset">Full reset — restart full timer on every bid</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-muted mb-1">Auto-pilot gap (sec)</label>
            <input
              type="number"
              disabled={!isSuperAdmin}
              value={config.interLotCooldownSeconds ?? 10}
              onChange={(e) => setConfig({ ...config, interLotCooldownSeconds: Number(e.target.value) })}
              className="input-field w-full px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] text-muted mb-1">Gold Base</label>
            <input
              type="number"
              disabled={locked}
              value={config.difficultyBasePrices?.Gold ?? 500}
              onChange={(e) => setConfig({ ...config, difficultyBasePrices: { ...(config.difficultyBasePrices || {}), Gold: Number(e.target.value) } })}
              className="input-field w-full px-3 py-2 font-mono text-sm text-[#F2C166]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-muted mb-1">Silver Base</label>
            <input
              type="number"
              disabled={locked}
              value={config.difficultyBasePrices?.Silver ?? 1000}
              onChange={(e) => setConfig({ ...config, difficultyBasePrices: { ...(config.difficultyBasePrices || {}), Silver: Number(e.target.value) } })}
              className="input-field w-full px-3 py-2 font-mono text-sm text-slate-200"
            />
          </div>
          <div>
            <label className="block text-[11px] text-muted mb-1">Bronze Base</label>
            <input
              type="number"
              disabled={locked}
              value={config.difficultyBasePrices?.Bronze ?? 1500}
              onChange={(e) => setConfig({ ...config, difficultyBasePrices: { ...(config.difficultyBasePrices || {}), Bronze: Number(e.target.value) } })}
              className="input-field w-full px-3 py-2 font-mono text-sm text-[#E0A176]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-muted mb-1">Min / Max PS</label>
            <div className="flex gap-1.5">
              <input
                type="number"
                disabled={locked}
                value={config.minProblemsPerTeam ?? 2}
                onChange={(e) => setConfig({ ...config, minProblemsPerTeam: Number(e.target.value) })}
                className="input-field w-full px-2 py-2 font-mono text-xs text-center"
              />
              <input
                type="number"
                disabled={locked}
                value={config.maxProblemsPerTeam ?? 3}
                onChange={(e) => setConfig({ ...config, maxProblemsPerTeam: Number(e.target.value) })}
                className="input-field w-full px-2 py-2 font-mono text-xs text-center"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-muted mb-1">Min / Max Gold</label>
            <div className="flex gap-1.5">
              <input
                type="number"
                disabled={locked}
                value={config.minGoldPerTeam ?? 1}
                onChange={(e) => setConfig({ ...config, minGoldPerTeam: Number(e.target.value) })}
                className="input-field w-full px-2 py-2 font-mono text-xs text-center"
              />
              <input
                type="number"
                disabled={locked}
                value={config.maxGoldPerTeam ?? 2}
                onChange={(e) => setConfig({ ...config, maxGoldPerTeam: Number(e.target.value) })}
                className="input-field w-full px-2 py-2 font-mono text-xs text-center"
              />
            </div>
          </div>
          <div className="col-span-2">
            <label className="input-field flex items-center gap-2 px-3 py-2 text-xs text-muted w-full cursor-pointer">
              <input
                type="checkbox"
                disabled={!isSuperAdmin}
                checked={config.reserveBudgetGuard !== false}
                onChange={(e) => setConfig({ ...config, reserveBudgetGuard: e.target.checked })}
                className="accent-brass"
              />
              <span>Reserve minimum credits for mandatory picks (prevents self-lockout)</span>
            </label>
          </div>
          <div className="col-span-2 flex flex-wrap gap-2">
            <label className="input-field flex items-center gap-2 px-3 py-2 text-xs text-muted flex-1 min-w-[160px] cursor-pointer">
              <input
                type="checkbox"
                disabled={!isSuperAdmin}
                checked={config.requireAuctioneerConfirmation !== false}
                onChange={(e) => setConfig({ ...config, requireAuctioneerConfirmation: e.target.checked })}
                className="accent-brass"
              />
              <span>Require auctioneer confirmation before selling</span>
            </label>
            <label className="input-field flex items-center gap-2 px-3 py-2 text-xs text-muted cursor-pointer">
              <input
                type="checkbox"
                disabled={!isSuperAdmin}
                checked={config.autoCloseOnAllIgnored !== false}
                onChange={(e) => setConfig({ ...config, autoCloseOnAllIgnored: e.target.checked })}
                className="accent-brass"
              />
              <span>Close if all pass</span>
            </label>
          </div>
        </div>

        {isSuperAdmin && (
          <div className="flex gap-2 pt-2 border-t border-line">
            {!config.rulesLocked ? (
              <>
                <button
                  onClick={() => onSaveConfig(false)}
                  disabled={busyAction === 'config'}
                  className="btn-ghost flex-1 rounded-lg px-3 py-2.5 text-xs"
                >
                  Save draft
                </button>
                <button
                  onClick={() => onSaveConfig(true)}
                  disabled={busyAction === 'config'}
                  className="btn-brass flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-xs"
                >
                  <Lock className="h-3.5 w-3.5" /> Lock rules
                </button>
              </>
            ) : (
              <button
                onClick={onUnlockRules}
                disabled={Boolean(activeLot) || busyAction === 'config'}
                className="btn-ghost w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-xs"
              >
                <Unlock className="h-3.5 w-3.5" /> Unlock rules (when stage idle)
              </button>
            )}
          </div>
        )}
      </section>

      {/* Right: IPL Slab Ladder */}
      <section className="lg:col-span-7 panel p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h2 className="font-display text-sm font-semibold text-ink">IPL-style increment slabs</h2>
            <p className="text-xs text-muted">
              Bid step automatically escalates as lot price crosses each threshold.
            </p>
          </div>
          {!locked && (
            <button onClick={addSlab} className="btn-ghost inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs">
              <Plus className="h-3.5 w-3.5" /> Add slab
            </button>
          )}
        </div>

        {!locked && (
          <div className="grid sm:grid-cols-2 gap-3">
            {DEFAULT_SLAB_PRESETS.map((preset) => (
              <button
                key={preset.id}
                onClick={() => applyPreset(preset)}
                className="panel-subtle p-3.5 text-left hover:border-brass-border transition"
              >
                <p className="text-xs font-medium text-ink">{preset.label}</p>
                <p className="font-mono text-[10px] text-subtle mt-1">{preset.description}</p>
              </button>
            ))}
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-left text-xs">
            <thead className="bg-well text-subtle border-b border-line">
              <tr>
                <th className="px-4 py-2.5 font-medium">From (≥)</th>
                <th className="px-3 py-2.5 font-medium">Up to (&lt;)</th>
                <th className="px-3 py-2.5 font-medium">Increment</th>
                <th className="px-3 py-2.5 font-medium hidden sm:table-cell">Scale</th>
                <th className="px-4 py-2.5 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {slabs.map((slab, idx) => (
                <tr key={idx}>
                  <td className="px-4 py-2.5">
                    <input
                      type="number"
                      disabled={locked}
                      value={slab.minBid}
                      onChange={(e) => updateSlab(idx, 'minBid', e.target.value)}
                      className="input-field w-24 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <input
                      type="number"
                      disabled={locked}
                      placeholder="∞"
                      value={slab.maxBid ?? ''}
                      onChange={(e) => updateSlab(idx, 'maxBid', e.target.value)}
                      className="input-field w-24 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <input
                      type="number"
                      disabled={locked}
                      value={slab.increment}
                      onChange={(e) => updateSlab(idx, 'increment', e.target.value)}
                      className="input-field w-24 px-2.5 py-1.5 font-mono text-xs font-semibold text-brass"
                    />
                  </td>
                  <td className="px-3 py-2.5 hidden sm:table-cell w-28">
                    <div className="h-1.5 w-full rounded-full bg-well overflow-hidden">
                      <div
                        className="h-full bg-brass rounded-full"
                        style={{ width: `${Math.max(8, Math.round((slab.increment / maxInc) * 100))}%` }}
                      />
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {!locked && slabs.length > 1 && (
                      <button onClick={() => removeSlab(idx)} className="text-subtle hover:text-signal-red transition">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="panel-subtle p-4 space-y-2.5">
          <p className="text-[11px] font-medium text-subtle">Simulated sequence (first 14 bids)</p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 font-mono text-xs tabular-nums">
            {simSteps.map((st, i) => (
              <span key={st.step} className="inline-flex items-center gap-1.5">
                <span className={i === 0 ? 'text-ink font-semibold' : 'text-brass font-medium'}>
                  {st.bid.toLocaleString()}
                </span>
                {i < simSteps.length - 1 && <span className="text-subtle/50">→</span>}
              </span>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
