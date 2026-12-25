import { useState } from 'react';
import {
  Upload,
  Plus,
  Trash2,
  Save,
  Play,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  FileSpreadsheet,
} from 'lucide-react';

const STATUS_DOT = {
  PENDING: 'bg-subtle',
  LIVE: 'bg-signal-green',
  AWAITING_CONFIRMATION: 'bg-brass animate-pulse',
  SOLD: 'bg-brass',
  UNSOLD: 'bg-signal-red',
};

let rowSeq = 1;
const withRowKey = (row) => ({ ...row, _key: row._key || `row-${rowSeq++}` });

export default function QueueTab({
  problems,
  activeLot,
  isSuperAdmin,
  busyAction,
  parsingFile,
  onUploadPdf,
  onUploadCsv,
  onSaveQueue,
  onPushSpecific,
  onReorderQueue,
  onDeleteProblem,
  onReopenLot,
  onRequeueUnsold,
}) {
  const [previewRows, setPreviewRows] = useState([]);
  const [editingKey, setEditingKey] = useState(null);
  const [discountPct, setDiscountPct] = useState(20);

  const unsoldCount = problems.filter((p) => p.status === 'UNSOLD').length;

  const handleFile = async (e, uploader) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const rows = await uploader(file);
    if (rows?.length) {
      setPreviewRows(rows.map(withRowKey));
      setEditingKey(null);
    }
    e.target.value = '';
  };

  const addEmptyRow = () => {
    const nextIdx = previewRows.length + 1;
    const row = withRowKey({
      problemId: `PS-${String(nextIdx).padStart(2, '0')}`,
      domainTag: 'General',
      baseBidOverride: '',
      statement: '',
    });
    setPreviewRows((prev) => [...prev, row]);
    setEditingKey(row._key);
  };

  const updateRow = (key, field, value) => {
    setPreviewRows((prev) => prev.map((r) => (r._key === key ? { ...r, [field]: value } : r)));
  };

  const deletePreviewRow = (key) => {
    setPreviewRows((prev) => prev.filter((r) => r._key !== key));
    if (editingKey === key) setEditingKey(null);
  };

  const handleSave = async () => {
    const payload = previewRows.map(({ _key, ...rest }) => rest);
    const ok = await onSaveQueue(payload);
    if (ok) {
      setPreviewRows([]);
      setEditingKey(null);
    }
  };

  const moveProblem = (idx, dir) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= problems.length) return;
    const copy = [...problems];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    onReorderQueue(copy.map((p) => p.problemId));
  };

  return (
    <div className="space-y-6">
      {isSuperAdmin && (
        <section className="panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <h2 className="font-display text-sm font-semibold text-ink">Import problem statements</h2>
              <p className="text-xs text-muted">
                Upload PDF or CSV (<span className="font-mono text-subtle">problemId,statement,domainTag,baseBid</span>), review inline, then commit to queue.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="btn-brass cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs">
                <Upload className="h-3.5 w-3.5" />
                {parsingFile ? 'Parsing…' : 'Upload PDF'}
                <input type="file" accept="application/pdf" onChange={(e) => handleFile(e, onUploadPdf)} className="hidden" />
              </label>
              <label className="btn-ghost cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Upload CSV
                <input type="file" accept=".csv,text/csv" onChange={(e) => handleFile(e, onUploadCsv)} className="hidden" />
              </label>
              <button
                onClick={addEmptyRow}
                className="btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs"
              >
                <Plus className="h-3.5 w-3.5" /> Add row
              </button>
              {previewRows.length > 0 && (
                <button
                  onClick={handleSave}
                  disabled={busyAction === 'queue'}
                  className="btn-brass inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs"
                >
                  <Save className="h-3.5 w-3.5" /> Save {previewRows.length} to queue
                </button>
              )}
            </div>
          </div>

          {previewRows.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="w-full text-left text-xs">
                <thead className="bg-well text-subtle border-b border-line">
                  <tr>
                    <th className="px-4 py-2.5 font-medium w-28">ID</th>
                    <th className="px-3 py-2.5 font-medium w-28">Domain</th>
                    <th className="px-3 py-2.5 font-medium w-24">Base bid</th>
                    <th className="px-3 py-2.5 font-medium">Statement</th>
                    <th className="px-4 py-2.5 font-medium w-28 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {previewRows.map((row) => {
                    const editing = editingKey === row._key;
                    return (
                      <tr key={row._key} className="hover:bg-surfaceHover/40">
                        <td className="px-4 py-2.5 align-top">
                          {editing ? (
                            <input
                              value={row.problemId}
                              onChange={(e) => updateRow(row._key, 'problemId', e.target.value)}
                              className="input-field w-full px-2 py-1 font-mono text-xs"
                            />
                          ) : (
                            <span className="font-mono font-medium text-brass">{row.problemId}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          {editing ? (
                            <input
                              value={row.domainTag || 'General'}
                              onChange={(e) => updateRow(row._key, 'domainTag', e.target.value)}
                              className="input-field w-full px-2 py-1 text-xs"
                            />
                          ) : (
                            <span className="text-muted">{row.domainTag || 'General'}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          {editing ? (
                            <input
                              type="number"
                              placeholder="Global"
                              value={row.baseBidOverride ?? ''}
                              onChange={(e) => updateRow(row._key, 'baseBidOverride', e.target.value)}
                              className="input-field w-full px-2 py-1 font-mono text-xs"
                            />
                          ) : (
                            <span className="font-mono text-subtle">{row.baseBidOverride || 'Default'}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          {editing ? (
                            <textarea
                              rows={2}
                              value={row.statement}
                              onChange={(e) => updateRow(row._key, 'statement', e.target.value)}
                              className="input-field w-full px-2 py-1 text-xs"
                            />
                          ) : (
                            <span className="text-ink/90 leading-relaxed">{row.statement}</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 align-top text-right whitespace-nowrap space-x-2">
                          <button onClick={() => setEditingKey(editing ? null : row._key)} className="text-brass font-medium">
                            {editing ? 'Done' : 'Edit'}
                          </button>
                          <button onClick={() => deletePreviewRow(row._key)} className="inline-flex text-subtle hover:text-signal-red">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {isSuperAdmin && unsoldCount > 0 && (
        <div className="panel px-5 py-4 border-brass-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-ink">
              {unsoldCount} unsold lot{unsoldCount > 1 ? 's' : ''} ready for accelerated round
            </p>
            <p className="text-xs text-muted">
              Re-queue all unsold statements with an optional base-bid discount.
            </p>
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
            <button
              onClick={() => onRequeueUnsold(discountPct)}
              disabled={busyAction === 'requeue'}
              className="btn-brass rounded-lg px-3.5 py-2 text-xs"
            >
              Re-queue all
            </button>
          </div>
        </div>
      )}

      <section className="panel overflow-hidden">
        <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
          <h3 className="text-xs font-medium text-muted">Auction queue</h3>
          <span className="font-mono text-xs text-subtle tabular-nums">{problems.length} statements</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-well text-subtle border-b border-line">
              <tr>
                <th className="px-5 py-2.5 font-medium w-16">#</th>
                <th className="px-3 py-2.5 font-medium w-24">ID</th>
                <th className="px-3 py-2.5 font-medium w-28">Domain</th>
                <th className="px-3 py-2.5 font-medium">Statement</th>
                <th className="px-3 py-2.5 font-medium w-24">Status</th>
                <th className="px-3 py-2.5 font-medium w-36 text-right">Winner / Bid</th>
                <th className="px-5 py-2.5 font-medium w-36 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {problems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-14 text-center text-subtle">
                    No problem statements queued yet. Upload a PDF or CSV above to start.
                  </td>
                </tr>
              ) : (
                problems.map((p, idx) => (
                  <tr key={p._id || p.problemId} className="hover:bg-surfaceHover/40 transition">
                    <td className="px-5 py-3 font-mono text-subtle whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="tabular-nums">{idx + 1}</span>
                        {isSuperAdmin && p.status === 'PENDING' && (
                          <div className="flex flex-col">
                            <button onClick={() => moveProblem(idx, -1)} className="text-subtle hover:text-ink">
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button onClick={() => moveProblem(idx, 1)} className="text-subtle hover:text-ink">
                              <ArrowDown className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-mono font-medium text-brass whitespace-nowrap">
                      {p.problemId}
                      {p.roundNumber > 1 && <span className="ml-1 text-[10px] text-subtle">R{p.roundNumber}</span>}
                    </td>
                    <td className="px-3 py-3 text-muted whitespace-nowrap">{p.domainTag || 'General'}</td>
                    <td className="px-3 py-3 text-ink/90 max-w-md leading-relaxed">{p.statement}</td>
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
                      ) : p.baseBidOverride ? (
                        <span className="text-subtle">Base {p.baseBidOverride}</span>
                      ) : (
                        <span className="text-subtle">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap space-x-1.5">
                      {p.status === 'PENDING' && (
                        <>
                          <button
                            onClick={() => onPushSpecific(p.problemId)}
                            disabled={Boolean(activeLot)}
                            className="btn-ghost inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px]"
                          >
                            <Play className="h-3 w-3" /> Push
                          </button>
                          {isSuperAdmin && (
                            <button
                              onClick={() => onDeleteProblem(p.problemId)}
                              className="inline-flex p-1 text-subtle hover:text-signal-red transition"
                              title="Delete"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </>
                      )}
                      {isSuperAdmin && (p.status === 'SOLD' || p.status === 'UNSOLD') && (
                        <button
                          onClick={() => onReopenLot(p.problemId)}
                          className="btn-ghost inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px]"
                        >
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
    </div>
  );
}
