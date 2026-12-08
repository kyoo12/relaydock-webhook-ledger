import { RotateCcw, ShieldAlert, Sparkles } from 'lucide-react';
import type { WebhookEventSummaryDto } from '../types';
import {
  computeLatencyBarPercent,
  formatCountdown,
  formatRelativeAge,
  formatUtcTimestamp,
  shortId,
} from '../utils/format';
import {
  EVENT_STATUS_STYLES,
  getHttpStatusClass,
  getLatencyBarColor,
  getProviderBadgeClass,
} from '../utils/statusStyles';

interface EventLedgerTableProps {
  events: WebhookEventSummaryDto[];
  selectedEventId: string | null;
  pendingReplayIds: ReadonlySet<string>;
  nowMs: number;
  isLoading: boolean;
  onSelectEvent: (eventId: string) => void;
  onReplayEvent: (eventId: string) => void;
  onOpenSimulator: () => void;
}

export function EventLedgerTable({
  events,
  selectedEventId,
  pendingReplayIds,
  nowMs,
  isLoading,
  onSelectEvent,
  onReplayEvent,
  onOpenSimulator,
}: EventLedgerTableProps) {
  if (isLoading && events.length === 0) {
    return (
      <div className="rounded border border-zinc-800 bg-zinc-900/90 p-10 text-center font-mono text-xs text-zinc-400">
        Loading webhook ledger...
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded border border-zinc-800 bg-zinc-900/90 px-6 py-14 text-center">
        <p className="font-mono text-sm font-medium text-zinc-200">
          No webhook events match the current filter
        </p>
        <p className="mt-1.5 max-w-md text-xs text-zinc-400">
          Ingest a signed webhook to <code className="font-mono text-zinc-300">/api/v1/ingest/&lt;slug&gt;</code> or launch the Chaos Simulator to test retries, dead-lettering, and HMAC rejection.
        </p>
        <button
          type="button"
          onClick={onOpenSimulator}
          className="mt-4 inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
        >
          Open Chaos Simulator
        </button>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded border border-zinc-800 bg-zinc-900/90">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-zinc-800 bg-zinc-950/70 font-mono text-[11px] uppercase tracking-wider text-zinc-500">
              <th className="px-3 py-2.5 font-medium">Status</th>
              <th className="px-3 py-2.5 font-medium">Event / ID</th>
              <th className="px-3 py-2.5 font-medium">Pipeline</th>
              <th className="px-3 py-2.5 font-medium">HTTP &amp; Latency</th>
              <th className="px-3 py-2.5 font-medium">Attempts &amp; Retry</th>
              <th className="px-3 py-2.5 font-medium">Received (UTC)</th>
              <th className="px-3 py-2.5 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/80 text-xs">
            {events.map((ev) => {
              const statusStyle = EVENT_STATUS_STYLES[ev.status];
              const isSelected = selectedEventId === ev.id;
              const isReplayLocked = pendingReplayIds.has(ev.id);
              const isReplayForbidden =
                ev.status === 'REJECTED_SIGNATURE' ||
                ev.status === 'PROCESSING' ||
                ev.status === 'PENDING';
              const replayDisabled = isReplayForbidden || isReplayLocked;
              const countdown =
                ev.status === 'RETRYING' ? formatCountdown(ev.nextRetryAt, nowMs) : null;
              const latencyPct = computeLatencyBarPercent(ev.lastLatencyMs);

              return (
                <tr
                  key={ev.id}
                  onClick={() => onSelectEvent(ev.id)}
                  className={`cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-zinc-800/80'
                      : 'hover:bg-zinc-800/40'
                  }`}
                >
                  <td className="whitespace-nowrap px-3 py-2.5 align-middle">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${statusStyle.pillClass}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${statusStyle.dotClass}`} />
                      {statusStyle.label}
                    </span>
                  </td>

                  <td className="px-3 py-2.5 align-middle">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-zinc-100">{ev.eventType}</span>
                      {ev.hasPayloadOverride && (
                        <span
                          title="Payload override applied"
                          className="inline-flex items-center gap-0.5 rounded border border-violet-500/30 bg-violet-500/10 px-1.5 py-0.5 font-mono text-[10px] text-violet-300"
                        >
                          <Sparkles className="h-2.5 w-2.5" />
                          MOD
                        </span>
                      )}
                      {!ev.signatureValid && (
                        <span
                          title="Invalid HMAC-SHA256 signature"
                          className="inline-flex items-center text-rose-400"
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-zinc-500 tabular-nums">
                      {shortId(ev.id)}
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-3 py-2.5 align-middle">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${getProviderBadgeClass(ev.providerType)}`}
                      >
                        {ev.providerType}
                      </span>
                      <span className="font-mono text-xs text-zinc-300">
                        {ev.endpointSlug}
                      </span>
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-3 py-2.5 align-middle">
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span
                        className={`w-9 font-semibold ${getHttpStatusClass(ev.lastHttpStatus)}`}
                      >
                        {ev.lastHttpStatus !== null ? ev.lastHttpStatus : '—'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <div className="h-1.5 w-16 overflow-hidden rounded-sm bg-zinc-800">
                          <div
                            className={`h-full transition-all ${getLatencyBarColor(ev.lastLatencyMs)}`}
                            style={{ width: `${latencyPct}%` }}
                          />
                        </div>
                        <span className="w-14 text-right text-[11px] text-zinc-400">
                          {ev.lastLatencyMs !== null ? `${ev.lastLatencyMs}ms` : '—'}
                        </span>
                      </div>
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-3 py-2.5 align-middle font-mono tabular-nums">
                    <div className="text-xs text-zinc-200">
                      {ev.attemptCount} / {ev.maxRetries}
                    </div>
                    {countdown ? (
                      <div className="mt-0.5 text-[11px] text-amber-400">
                        retry {countdown}
                      </div>
                    ) : ev.lastError ? (
                      <div
                        className="mt-0.5 max-w-[180px] truncate text-[11px] text-rose-400/90"
                        title={ev.lastError}
                      >
                        {ev.lastError}
                      </div>
                    ) : (
                      <div className="mt-0.5 text-[11px] text-zinc-600">—</div>
                    )}
                  </td>

                  <td className="whitespace-nowrap px-3 py-2.5 align-middle font-mono tabular-nums">
                    <div className="text-xs text-zinc-300">
                      {formatUtcTimestamp(ev.receivedAt)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">
                      {formatRelativeAge(ev.receivedAt, nowMs)}
                    </div>
                  </td>

                  <td
                    className="whitespace-nowrap px-3 py-2.5 text-right align-middle"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      disabled={replayDisabled}
                      onClick={() => onReplayEvent(ev.id)}
                      title={
                        ev.status === 'REJECTED_SIGNATURE'
                          ? 'Cannot replay events with invalid HMAC signature'
                          : ev.status === 'PROCESSING'
                            ? 'Event is currently processing'
                            : ev.status === 'PENDING'
                              ? 'Event is queued and awaiting worker pickup'
                              : isReplayLocked
                                ? 'Replay in progress'
                                : 'Replay webhook delivery'
                      }
                      className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                        replayDisabled
                          ? 'cursor-not-allowed border-zinc-800 bg-zinc-950/60 text-zinc-600'
                          : 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:border-emerald-500/40 hover:bg-emerald-500/15 hover:text-emerald-300'
                      }`}
                    >
                      <RotateCcw
                        className={`h-3 w-3 ${isReplayLocked ? 'animate-spin text-sky-400' : ''}`}
                      />
                      <span>{isReplayLocked ? 'QUEUING' : 'Replay'}</span>
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
