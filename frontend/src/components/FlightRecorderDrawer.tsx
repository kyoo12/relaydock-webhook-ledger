import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  Check,
  RotateCcw,
  ShieldCheck,
  ShieldX,
  Terminal,
  X,
} from 'lucide-react';
import type { DeliveryAttemptDto, WebhookEventDetailDto } from '../types';
import {
  formatCountdown,
  formatFullUtcDateTime,
  parseJsonObject,
  prettyJson,
} from '../utils/format';
import {
  EVENT_STATUS_STYLES,
  TRIGGER_SOURCE_STYLES,
  getHttpStatusClass,
} from '../utils/statusStyles';

type InspectorTab = 'attempts' | 'payload' | 'security';

interface FlightRecorderDrawerProps {
  event: WebhookEventDetailDto | null;
  isLoading: boolean;
  error: string | null;
  pendingReplayIds: ReadonlySet<string>;
  nowMs: number;
  onClose: () => void;
  onReplay: (eventId: string, overridePayload?: Record<string, unknown>) => Promise<boolean>;
}

function AttemptStepCard({ attempt }: { attempt: DeliveryAttemptDto }) {
  const [expanded, setExpanded] = useState(false);
  const triggerStyle = TRIGGER_SOURCE_STYLES[attempt.triggerSource];
  const isSuccess =
    attempt.responseStatus !== null &&
    attempt.responseStatus >= 200 &&
    attempt.responseStatus < 300;

  return (
    <div className="relative pl-6">
      {/* Stepper rail */}
      <span
        className={`absolute left-1.5 top-3 h-2.5 w-2.5 rounded-full border ${
          isSuccess
            ? 'border-emerald-400 bg-emerald-500/30'
            : 'border-rose-400 bg-rose-500/30'
        }`}
      />
      <div className="rounded border border-zinc-800 bg-zinc-950/70 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold text-zinc-100 tabular-nums">
              #{attempt.attemptNumber}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${triggerStyle.badgeClass}`}
            >
              {triggerStyle.label}
            </span>
            <span
              className={`font-mono text-xs font-semibold tabular-nums ${getHttpStatusClass(attempt.responseStatus)}`}
            >
              {attempt.responseStatus !== null ? `HTTP ${attempt.responseStatus}` : 'NETWORK ERR'}
            </span>
            <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
              {attempt.latencyMs}ms
            </span>
          </div>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400 hover:text-zinc-200"
          >
            {expanded ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                <span>Hide trace</span>
              </>
            ) : (
              <>
                <ChevronRight className="h-3.5 w-3.5" />
                <span>Inspect</span>
              </>
            )}
          </button>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-zinc-500 tabular-nums">
          <span>{formatFullUtcDateTime(attempt.attemptedAt)}</span>
          <span className="truncate">
            task: {attempt.celeryTaskId ?? 'n/a'}
          </span>
        </div>

        {attempt.errorMessage && (
          <div className="mt-2 rounded border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 font-mono text-[11px] text-rose-300">
            {attempt.errorMessage}
          </div>
        )}

        {expanded && (
          <div className="mt-3 space-y-2.5 border-t border-zinc-800 pt-2.5">
            <div>
              <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Response Body
              </div>
              <pre className="max-h-40 overflow-auto rounded border border-zinc-800 bg-zinc-900 p-2 font-mono text-[11px] text-zinc-300">
                {attempt.responseBody !== null && attempt.responseBody.length > 0
                  ? attempt.responseBody
                  : '(empty response body)'}
              </pre>
            </div>
            <div>
              <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Dispatched Request Payload
              </div>
              <pre className="max-h-48 overflow-auto rounded border border-zinc-800 bg-zinc-900 p-2 font-mono text-[11px] text-zinc-300">
                {prettyJson(attempt.requestPayload)}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function FlightRecorderDrawer({
  event,
  isLoading,
  error,
  pendingReplayIds,
  nowMs,
  onClose,
  onReplay,
}: FlightRecorderDrawerProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('attempts');
  const [draftEventId, setDraftEventId] = useState<string | null>(null);
  const [overrideDraft, setOverrideDraft] = useState<string>('');
  const [isDraftDirty, setIsDraftDirty] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  // Sync draft only when switching selected event (never clobber on 3s polling updates)
  useEffect(() => {
    if (!event) {
      setDraftEventId(null);
      setOverrideDraft('');
      setIsDraftDirty(false);
      return;
    }
    if (event.id !== draftEventId) {
      setDraftEventId(event.id);
      setOverrideDraft(prettyJson(event.transformedPayload ?? event.rawPayload));
      setIsDraftDirty(false);
    }
  }, [event, draftEventId]);

  const jsonValidation = useMemo(() => parseJsonObject(overrideDraft), [overrideDraft]);

  if (!event && !isLoading && !error) {
    return null;
  }

  const isReplayLocked = event ? pendingReplayIds.has(event.id) : false;
  const isRejectedSignature = event?.status === 'REJECTED_SIGNATURE';
  const isReplayForbidden =
    event !== null &&
    (event.status === 'REJECTED_SIGNATURE' ||
      event.status === 'PROCESSING' ||
      event.status === 'PENDING');
  const canReplay = event !== null && !isReplayForbidden && !isReplayLocked;
  const canOverrideReplay = canReplay && jsonValidation.ok;
  const countdown =
    event?.status === 'RETRYING' ? formatCountdown(event.nextRetryAt, nowMs) : null;

  const handleCopyId = async () => {
    if (!event) return;
    try {
      await navigator.clipboard.writeText(event.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleResetDraft = () => {
    if (!event) return;
    setOverrideDraft(prettyJson(event.transformedPayload ?? event.rawPayload));
    setIsDraftDirty(false);
  };

  const handleSaveOverrideAndReplay = async () => {
    if (!event || !jsonValidation.ok || !jsonValidation.value) {
      return;
    }
    const ok = await onReplay(event.id, jsonValidation.value);
    if (ok) {
      setIsDraftDirty(false);
    }
  };

  return (
    <aside
      aria-label="Flight Recorder Inspector"
      className="flex h-full flex-col rounded border border-zinc-800 bg-zinc-900/95 shadow-2xl"
    >
      {/* Inspector Header */}
      <div className="flex items-start justify-between gap-3 border-b border-zinc-800 px-4 py-3">
        <div className="min-w-0 flex-1">
          {event ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${EVENT_STATUS_STYLES[event.status].pillClass}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${EVENT_STATUS_STYLES[event.status].dotClass}`}
                  />
                  {EVENT_STATUS_STYLES[event.status].label}
                </span>
                <span className="truncate text-sm font-semibold text-zinc-100">
                  {event.eventType}
                </span>
                {countdown && (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-amber-400 tabular-nums">
                    <Clock className="h-3 w-3" />
                    retry {countdown}
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex items-center gap-2 font-mono text-[11px] text-zinc-400">
                <span className="truncate">{event.id}</span>
                <button
                  type="button"
                  onClick={handleCopyId}
                  className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:text-zinc-200"
                  title="Copy full UUID"
                >
                  {copiedId ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
              </div>
            </>
          ) : (
            <div className="font-mono text-xs text-zinc-400">
              {isLoading ? 'Loading event trace...' : 'Event inspector'}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {event && (
            <button
              type="button"
              disabled={!canReplay}
              onClick={() => void onReplay(event.id)}
              title={
                event.status === 'REJECTED_SIGNATURE'
                  ? 'Replay blocked: invalid HMAC signature'
                  : event.status === 'PROCESSING'
                    ? 'Event is currently processing'
                    : event.status === 'PENDING'
                      ? 'Event is queued and awaiting worker pickup'
                      : isReplayLocked
                        ? 'Replay in progress'
                        : 'Replay current payload'
              }
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-xs font-medium transition-colors ${
                !canReplay
                  ? 'cursor-not-allowed border-zinc-800 bg-zinc-950 text-zinc-600'
                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              }`}
            >
              <RotateCcw
                className={`h-3.5 w-3.5 ${isReplayLocked ? 'animate-spin text-sky-400' : ''}`}
              />
              <span>{isReplayLocked ? 'QUEUING...' : 'Replay'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="rounded border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {error && (
        <div className="m-4 rounded border border-rose-500/30 bg-rose-500/10 px-3 py-2 font-mono text-xs text-rose-300">
          {error}
        </div>
      )}

      {event && (
        <>
          {/* Summary Metadata Strip */}
          <div className="grid grid-cols-3 gap-2 border-b border-zinc-800 bg-zinc-950/60 px-4 py-2 font-mono text-[11px] tabular-nums">
            <div>
              <span className="text-zinc-500">PIPELINE</span>
              <div className="truncate text-zinc-200">{event.endpointSlug}</div>
            </div>
            <div>
              <span className="text-zinc-500">ATTEMPTS</span>
              <div className="text-zinc-200">
                {event.attemptCount} / {event.maxRetries}
              </div>
            </div>
            <div>
              <span className="text-zinc-500">LAST HTTP</span>
              <div className={getHttpStatusClass(event.lastHttpStatus)}>
                {event.lastHttpStatus ?? '—'}{' '}
                {event.lastLatencyMs !== null ? `(${event.lastLatencyMs}ms)` : ''}
              </div>
            </div>
          </div>

          {/* Inspector Tabs */}
          <div className="flex border-b border-zinc-800 px-4">
            <button
              type="button"
              onClick={() => setActiveTab('attempts')}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 font-mono text-xs font-medium transition-colors ${
                activeTab === 'attempts'
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              <span>Attempts ({event.attempts.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('payload')}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 font-mono text-xs font-medium transition-colors ${
                activeTab === 'payload'
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Payload &amp; Override</span>
              {isDraftDirty && (
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="Unsaved draft" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('security')}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 font-mono text-xs font-medium transition-colors ${
                activeTab === 'security'
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {event.signatureValid ? (
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <ShieldX className="h-3.5 w-3.5 text-rose-400" />
              )}
              <span>Security &amp; Headers</span>
            </button>
          </div>

          {/* Tab Body */}
          <div className="flex-1 overflow-y-auto p-4">
            {activeTab === 'attempts' && (
              <div>
                {event.status === 'REJECTED_SIGNATURE' && (
                  <div className="mb-3 flex items-start gap-2 rounded border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-rose-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <div>
                      <div className="font-semibold">HMAC-SHA256 Verification Failed</div>
                      <p className="mt-0.5 text-rose-300/80">
                        Zero delivery tasks were queued. Events rejected at ingress cannot be replayed.
                      </p>
                    </div>
                  </div>
                )}

                {event.attempts.length === 0 ? (
                  <div className="rounded border border-zinc-800 bg-zinc-950/60 p-6 text-center font-mono text-xs text-zinc-500">
                    {event.status === 'PENDING' || event.status === 'PROCESSING'
                      ? 'Waiting for Celery worker delivery attempt...'
                      : 'No delivery attempts recorded.'}
                  </div>
                ) : (
                  <div className="relative space-y-3 before:absolute before:bottom-3 before:left-[10px] before:top-3 before:w-px before:bg-zinc-800">
                    {event.attempts.map((attempt) => (
                      <AttemptStepCard key={attempt.id} attempt={attempt} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'payload' && (
              <div className="space-y-4">
                {event.hasPayloadOverride && (
                  <div className="rounded border border-violet-500/30 bg-violet-500/10 px-3 py-2 font-mono text-xs text-violet-300">
                    Active transformed payload override is stored for this event.
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
                        Raw Inbound Payload (Immutable)
                      </span>
                    </div>
                    <pre className="h-64 overflow-auto rounded border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs text-zinc-300">
                      {prettyJson(event.rawPayload)}
                    </pre>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
                        Override Payload Editor (JSON Object)
                      </span>
                      {isDraftDirty && !isRejectedSignature && (
                        <button
                          type="button"
                          onClick={handleResetDraft}
                          className="font-mono text-[11px] text-zinc-400 underline hover:text-zinc-200"
                        >
                          Reset Draft
                        </button>
                      )}
                    </div>
                    <textarea
                      value={overrideDraft}
                      readOnly={isRejectedSignature}
                      disabled={isRejectedSignature}
                      onChange={(e) => {
                        if (isRejectedSignature) return;
                        setOverrideDraft(e.target.value);
                        setIsDraftDirty(true);
                      }}
                      spellCheck={false}
                      className={`h-64 w-full resize-none rounded border bg-zinc-950 p-3 font-mono text-xs focus:outline-none ${
                        isRejectedSignature
                          ? 'cursor-not-allowed border-zinc-800/80 text-zinc-500 opacity-70'
                          : jsonValidation.ok
                            ? 'border-zinc-800 text-zinc-100 focus:border-emerald-500/60'
                            : 'border-rose-500/60 text-zinc-100 focus:border-rose-400'
                      }`}
                    />
                    {isRejectedSignature && (
                      <p className="mt-1.5 font-mono text-[11px] text-zinc-500">
                        Cannot override or replay events with rejected HMAC signatures
                      </p>
                    )}
                  </div>
                </div>

                {!jsonValidation.ok && (
                  <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 font-mono text-xs text-rose-300">
                    JSON Error: {jsonValidation.error}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3">
                  <span className="font-mono text-[11px] text-zinc-500">
                    {isDraftDirty
                      ? 'Draft preserved during live 3s telemetry polling.'
                      : 'Synced with stored payload.'}
                  </span>
                  <button
                    type="button"
                    disabled={!canOverrideReplay}
                    onClick={() => void handleSaveOverrideAndReplay()}
                    className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 font-mono text-xs font-medium transition-colors ${
                      !canOverrideReplay
                        ? 'cursor-not-allowed border-zinc-800 bg-zinc-950 text-zinc-600'
                        : 'border-violet-500/40 bg-violet-500/15 text-violet-200 hover:bg-violet-500/25'
                    }`}
                  >
                    <RotateCcw
                      className={`h-3.5 w-3.5 ${isReplayLocked ? 'animate-spin text-sky-400' : ''}`}
                    />
                    <span>
                      {isReplayLocked ? 'Queuing Replay...' : 'Save Override & Replay'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'security' && (
              <div className="space-y-4">
                <div className="rounded border border-zinc-800 bg-zinc-950/70 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-zinc-400">
                      HMAC-SHA256 Signature
                    </span>
                    {event.signatureValid ? (
                      <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        VERIFIED
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 font-mono text-[11px] text-rose-300">
                        <ShieldX className="h-3.5 w-3.5" />
                        SIGNATURE MISMATCH
                      </span>
                    )}
                  </div>

                  <dl className="mt-3 space-y-2 border-t border-zinc-800 pt-3 font-mono text-xs">
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                      <dt className="text-zinc-500">Idempotency Key</dt>
                      <dd className="break-all text-zinc-200">{event.idempotencyKey}</dd>
                    </div>
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                      <dt className="text-zinc-500">Signing Secret</dt>
                      <dd className="text-zinc-300">{event.endpoint.signingSecretMasked}</dd>
                    </div>
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                      <dt className="text-zinc-500">Target URL</dt>
                      <dd className="break-all text-zinc-300">{event.endpoint.targetUrl}</dd>
                    </div>
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                      <dt className="text-zinc-500">Received At</dt>
                      <dd className="text-zinc-300 tabular-nums">
                        {formatFullUtcDateTime(event.receivedAt)}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div>
                  <h4 className="mb-2 font-mono text-[11px] uppercase tracking-wider text-zinc-400">
                    Inbound Request Headers ({Object.keys(event.requestHeaders).length})
                  </h4>
                  <div className="overflow-hidden rounded border border-zinc-800 bg-zinc-950">
                    <table className="w-full border-collapse text-left font-mono text-xs">
                      <tbody className="divide-y divide-zinc-800/80">
                        {Object.entries(event.requestHeaders).map(([key, val]) => (
                          <tr key={key}>
                            <td className="w-1/3 px-3 py-2 align-top text-zinc-400">
                              {key}
                            </td>
                            <td className="break-all px-3 py-2 text-zinc-200">{val}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
