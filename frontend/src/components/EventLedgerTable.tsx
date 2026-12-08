import { ArrowLeft, ArrowRight, RotateCcw, ShieldAlert } from 'lucide-react';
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
  totalCount: number;
  offset: number;
  pageSize: number;
  selectedEventId: string | null;
  pendingReplayIds: ReadonlySet<string>;
  nowMs: number;
  isLoading: boolean;
  onSelectEvent: (eventId: string) => void;
  onReplayEvent: (eventId: string) => void;
  onPageChange: (nextOffset: number) => void;
  onOpenSimulator: () => void;
}

export function EventLedgerTable({
  events,
  totalCount,
  offset,
  pageSize,
  selectedEventId,
  pendingReplayIds,
  nowMs,
  isLoading,
  onSelectEvent,
  onReplayEvent,
  onPageChange,
  onOpenSimulator,
}: EventLedgerTableProps) {
  if (isLoading && events.length === 0) {
    return (
      <div className="brutal-panel p-10 text-center font-mono text-xs font-semibold uppercase text-[#0F0F0F]">
        LOADING WEBHOOK FLIGHT LEDGER...
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className="brutal-panel flex flex-col items-center justify-center px-6 py-14 text-center">
        <p className="font-display text-base font-extrabold uppercase text-[#0F0F0F]">
          No webhook events match the current filter
        </p>
        <p className="mt-2 max-w-md text-xs font-medium text-[#0F0F0F]/75">
          Ingest a signed webhook to{' '}
          <code className="border border-[#0F0F0F] bg-[#EAE4D3] px-1 py-0.5 font-mono text-[#0F0F0F]">
            /api/v1/ingest/&lt;slug&gt;
          </code>{' '}
          or launch the Chaos Simulator to test retries, dead-lettering, and HMAC rejection.
        </p>
        <button
          type="button"
          onClick={onOpenSimulator}
          className="brutal-btn mt-4 inline-flex items-center gap-1.5 bg-[#FFD43B] px-4 py-2 font-display text-xs font-extrabold uppercase text-[#0F0F0F]"
        >
          Open Chaos Simulator
        </button>
      </div>
    );
  }

  const rangeStart = totalCount === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + events.length, totalCount);
  const canPrev = offset > 0;
  const canNext = offset + pageSize < totalCount;
  const isSplitView = selectedEventId !== null;

  return (
    <div className="brutal-panel overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b-[3px] border-[#0F0F0F] bg-[#EAE4D3] font-sans text-[11px] font-bold uppercase tracking-wider text-[#0F0F0F]">
              <th className="px-2 py-2.5 sm:px-3">Status</th>
              <th className="px-2 py-2.5 sm:px-3">Event / ID</th>
              <th
                className={`px-3 py-2.5 ${
                  isSplitView ? 'hidden 2xl:table-cell' : 'hidden md:table-cell'
                }`}
              >
                Pipeline
              </th>
              <th
                className={`px-3 py-2.5 ${
                  isSplitView ? 'hidden xl:table-cell' : 'hidden sm:table-cell'
                }`}
              >
                HTTP &amp; Latency
              </th>
              <th
                className={`px-3 py-2.5 ${
                  isSplitView ? 'hidden 2xl:table-cell' : 'hidden xl:table-cell'
                }`}
              >
                Attempts &amp; Retry
              </th>
              <th
                className={`px-3 py-2.5 ${
                  isSplitView ? 'hidden 2xl:table-cell' : 'hidden xl:table-cell'
                }`}
              >
                Received (UTC)
              </th>
              <th className="px-2 py-2.5 text-right sm:px-3">Action</th>
            </tr>
          </thead>
          <tbody className="text-xs text-[#0F0F0F]">
            {events.map((ev, index) => {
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
              const isLastRow = index === events.length - 1;

              return (
                <tr
                  key={ev.id}
                  onClick={() => onSelectEvent(ev.id)}
                  className={`cursor-pointer transition-colors ${
                    !isLastRow ? 'border-b-2 border-[#0F0F0F]' : ''
                  } ${
                    isSelected
                      ? 'bg-[#FFF3B0] shadow-[inset_4px_0_0_0_#0F0F0F]'
                      : 'bg-white hover:bg-[#FAF7EE]'
                  }`}
                >
                  <td className="whitespace-nowrap px-2 py-2.5 align-middle sm:px-3">
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase sm:gap-1.5 sm:px-2 sm:text-[11px] ${statusStyle.pillClass}`}
                    >
                      <span className={`h-2 w-2 shrink-0 ${statusStyle.dotClass}`} />
                      {statusStyle.label}
                    </span>
                  </td>

                  <td className="px-2 py-2.5 align-middle sm:px-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="break-all font-sans font-bold text-[#0F0F0F] sm:break-normal">
                        {ev.eventType}
                      </span>
                      {ev.hasPayloadOverride && (
                        <span
                          title="Payload override applied"
                          className="inline-flex items-center border border-[#0F0F0F] bg-[#38BDF8] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#0F0F0F]"
                        >
                          OVERRIDE
                        </span>
                      )}
                      {!ev.signatureValid && (
                        <span
                          title="Invalid HMAC-SHA256 signature"
                          className="inline-flex items-center border border-[#0F0F0F] bg-[#C4B5FD] p-0.5 text-[#0F0F0F]"
                        >
                          <ShieldAlert className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] font-medium text-[#0F0F0F]/65 tabular-nums">
                      {shortId(ev.id)}
                    </div>
                  </td>

                  <td
                    className={`whitespace-nowrap px-3 py-2.5 align-middle ${
                      isSplitView ? 'hidden 2xl:table-cell' : 'hidden md:table-cell'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 text-[10px] ${getProviderBadgeClass(ev.providerType)} ${
                          isSplitView ? 'hidden 2xl:inline-block' : ''
                        }`}
                      >
                        {ev.providerType}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#0F0F0F]">
                        {ev.endpointSlug}
                      </span>
                    </div>
                  </td>

                  <td
                    className={`whitespace-nowrap px-3 py-2.5 align-middle ${
                      isSplitView ? 'hidden xl:table-cell' : 'hidden sm:table-cell'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span
                        className={`inline-block min-w-[42px] px-1.5 py-0.5 text-center text-[11px] font-bold ${getHttpStatusClass(ev.lastHttpStatus)}`}
                      >
                        {ev.lastHttpStatus !== null ? ev.lastHttpStatus : '—'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <div
                          className={`h-2 w-16 overflow-hidden border border-[#0F0F0F] bg-[#EAE4D3] ${
                            isSplitView ? 'hidden 2xl:block' : ''
                          }`}
                        >
                          <div
                            className={`h-full transition-all ${getLatencyBarColor(ev.lastLatencyMs)}`}
                            style={{ width: `${latencyPct}%` }}
                          />
                        </div>
                        <span className="w-12 text-right text-[11px] font-semibold text-[#0F0F0F]/80">
                          {ev.lastLatencyMs !== null ? `${ev.lastLatencyMs}ms` : '—'}
                        </span>
                      </div>
                    </div>
                  </td>

                  <td
                    className={`whitespace-nowrap px-3 py-2.5 align-middle font-mono tabular-nums ${
                      isSplitView ? 'hidden 2xl:table-cell' : 'hidden xl:table-cell'
                    }`}
                  >
                    <div className="text-xs font-bold text-[#0F0F0F]">
                      {ev.attemptCount} / {ev.maxRetries}
                    </div>
                    {countdown ? (
                      <div className="mt-0.5 inline-block border border-[#0F0F0F] bg-[#FFD43B] px-1 text-[10px] font-bold text-[#0F0F0F]">
                        RETRY {countdown.toUpperCase()}
                      </div>
                    ) : ev.lastError ? (
                      <div
                        className="mt-0.5 max-w-[190px] truncate text-[11px] font-medium text-[#0F0F0F]/75"
                        title={ev.lastError}
                      >
                        {ev.lastError}
                      </div>
                    ) : (
                      <div className="mt-0.5 text-[11px] text-[#0F0F0F]/45">—</div>
                    )}
                  </td>

                  <td
                    className={`whitespace-nowrap px-3 py-2.5 align-middle font-mono tabular-nums ${
                      isSplitView ? 'hidden 2xl:table-cell' : 'hidden xl:table-cell'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#0F0F0F]">
                      {formatUtcTimestamp(ev.receivedAt)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#0F0F0F]/65">
                      {formatRelativeAge(ev.receivedAt, nowMs)}
                    </div>
                  </td>

                  <td
                    className="whitespace-nowrap px-2 py-2.5 text-right align-middle sm:px-3"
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
                      className={
                        replayDisabled
                          ? 'brutal-btn-locked inline-flex items-center gap-1 px-2 py-1 font-mono text-[10px] font-semibold sm:px-2.5 sm:text-[11px]'
                          : 'brutal-btn-sm inline-flex items-center gap-1 bg-white px-2 py-1 text-[10px] text-[#0F0F0F] hover:bg-[#FFD43B] sm:px-2.5 sm:text-[11px]'
                      }
                    >
                      <RotateCcw
                        className={`h-3 w-3 ${isReplayLocked ? 'animate-spin' : ''}`}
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

      <div className="flex flex-wrap items-center justify-between gap-2 border-t-[3px] border-[#0F0F0F] bg-[#EAE4D3] px-4 py-2.5">
        <span className="font-mono text-xs font-semibold uppercase text-[#0F0F0F] tabular-nums">
          SHOWING {rangeStart}–{rangeEnd} OF {totalCount} EVENTS
        </span>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canPrev}
            onClick={() => onPageChange(Math.max(0, offset - pageSize))}
            className={
              canPrev
                ? 'brutal-btn-sm inline-flex items-center gap-1 bg-white px-3 py-1 text-xs text-[#0F0F0F] hover:bg-[#FFD43B]'
                : 'brutal-btn-locked inline-flex items-center gap-1 px-3 py-1 font-mono text-xs font-semibold'
            }
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>← PREV</span>
          </button>

          <button
            type="button"
            disabled={!canNext}
            onClick={() => onPageChange(offset + pageSize)}
            className={
              canNext
                ? 'brutal-btn-sm inline-flex items-center gap-1 bg-white px-3 py-1 text-xs text-[#0F0F0F] hover:bg-[#FFD43B]'
                : 'brutal-btn-locked inline-flex items-center gap-1 px-3 py-1 font-mono text-xs font-semibold'
            }
          >
            <span>NEXT →</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
