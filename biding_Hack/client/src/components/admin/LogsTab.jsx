import { Download } from 'lucide-react';

export default function LogsTab({ auditLogs, onExportAllocations, onExportBids }) {
  return (
    <div className="space-y-6">
      <div className="panel p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h2 className="font-display text-sm font-semibold text-ink">Export auction records</h2>
          <p className="text-xs text-muted">
            Formula-safe CSV snapshots. Download final allocations every 10 lots as a live backup.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={onExportAllocations}
            className="btn-brass inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs"
          >
            <Download className="h-3.5 w-3.5" /> Final allocations CSV
          </button>
          <button
            onClick={onExportBids}
            className="btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs"
          >
            <Download className="h-3.5 w-3.5" /> Bid history CSV
          </button>
        </div>
      </div>

      <section className="panel overflow-hidden">
        <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
          <h3 className="text-xs font-medium text-muted">Organizer activity log</h3>
          <span className="font-mono text-xs text-subtle tabular-nums">{auditLogs.length} events</span>
        </div>
        <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-well text-subtle border-b border-line">
              <tr>
                <th className="px-5 py-2.5 font-medium">Time</th>
                <th className="px-4 py-2.5 font-medium">Actor</th>
                <th className="px-4 py-2.5 font-medium">Action</th>
                <th className="px-4 py-2.5 font-medium">Target</th>
                <th className="px-5 py-2.5 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-subtle">
                    No activity recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log._id} className="hover:bg-surfaceHover/50 transition">
                    <td className="px-5 py-3 font-mono text-subtle whitespace-nowrap tabular-nums">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-3 font-mono text-ink whitespace-nowrap">
                      {log.actorId}
                    </td>
                    <td className="px-4 py-3 font-mono text-brass whitespace-nowrap">{log.action}</td>
                    <td className="px-4 py-3 font-mono text-muted whitespace-nowrap">{log.target || '—'}</td>
                    <td className="px-5 py-3 font-mono text-[11px] text-subtle">
                      {Object.keys(log.details || {}).length > 0 ? JSON.stringify(log.details) : '—'}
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
