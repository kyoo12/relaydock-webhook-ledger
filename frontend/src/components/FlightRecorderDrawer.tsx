import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  GitCompareArrows,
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
import { computePayloadFieldMutations } from '../utils/schemaDiff';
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
    <div className="relative pl-9">
      <span
        className={`absolute left-0 top-2.5 flex h-6 w-6 items-center justify-center border-2 border-[#0F0F0F] font-mono text-[11px] font-bold text-[#0F0F0F] tabular-nums ${
          isSuccess ? 'bg-[#2EE59D]' : 'bg-[#FF6B6B]'
        }`}
      >
        #{attempt.attemptNumber}
      </span>

      <div className="brutal-card bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${triggerStyle.badgeClass}`}
            >
              {triggerStyle.label}
            </span>
            <span
              className={`px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${getHttpStatusClass(attempt.responseStatus)}`}
            >
              {attempt.responseStatus !== null ? `HTTP ${attempt.responseStatus}` : 'NETWORK ERR'}
            </span>
            <span className="border border-[#0F0F0F] bg-[#EAE4D3] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#0F0F0F] tabular-nums">
              {attempt.latencyMs}ms
            </span>
          </div>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="brutal-btn-sm inline-flex items-center gap-1 bg-[#EAE4D3] px-2 py-0.5 text-[11px] text-[#0F0F0F] hover:bg-[#FFD43B]"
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

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] font-medium text-[#0F0F0F]/70 tabular-nums">
          <span>{formatFullUtcDateTime(attempt.attemptedAt)}</span>
          <span className="truncate">task: {attempt.celeryTaskId ?? 'n/a'}</span>
        </div>

        {attempt.errorMessage && (
          <div className="mt-2 border-2 border-[#0F0F0F] bg-[#FF6B6B] px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#0F0F0F]">
            {attempt.errorMessage}
          </div>
        )}

        {expanded && (
          <div className="mt-3 space-y-2.5 border-t-2 border-[#0F0F0F] pt-2.5">
            <div>
              <div className="mb-1 font-mono text-[10px] font-bold uppercase tracking-wider text-[#0F0F0F]">
                Response Body
              </div>
              <pre className="max-h-36 overflow-auto border-2 border-[#0F0F0F] bg-[#121212] p-2.5 font-mono text-[11px] text-[#F4F0E6] shadow-brutal-xs">
                {attempt.responseBody !== null && attempt.responseBody.length > 0
                  ? attempt.responseBody
                  : '(empty response body)'}
              </pre>
            </div>
            <div>
              <div className="mb-1 font-mono text-[10px] font-bold uppercase tracking-wider text-[#0F0F0F]">
                Dispatched Request Payload
              </div>
              <pre className="max-h-44 overflow-auto border-2 border-[#0F0F0F] bg-[#121212] p-2.5 font-mono text-[11px] text-[#F4F0E6] shadow-brutal-xs">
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

  const fieldMutations = useMemo(() => {
    if (!event) return [];
    const targetObj = jsonValidation.ok
      ? jsonValidation.value
      : event.transformedPayload;
    return computePayloadFieldMutations(event.rawPayload, targetObj);
  }, [event, jsonValidation]);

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
      className="flex h-full flex-col border-[3px] border-[#0F0F0F] bg-[#F4F0E6] shadow-brutal-lg"
    >
      {/* Inspector Header */}
      <div className="flex items-start justify-between gap-3 border-b-[3px] border-[#0F0F0F] bg-white px-4 py-3">
        <div className="min-w-0 flex-1">
          {event ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 font-mono text-[11px] font-bold uppercase ${EVENT_STATUS_STYLES[event.status].pillClass}`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 ${EVENT_STATUS_STYLES[event.status].dotClass}`}
                  />
                  {EVENT_STATUS_STYLES[event.status].label}
                </span>
                <span className="truncate font-display text-base font-extrabold text-[#0F0F0F]">
                  {event.eventType}
                </span>
                {countdown && (
                  <span className="inline-flex items-center gap-1 border border-[#0F0F0F] bg-[#FFD43B] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#0F0F0F] tabular-nums">
                    <Clock className="h-3 w-3" />
                    RETRY {countdown.toUpperCase()}
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex items-center gap-2 font-mono text-[11px] font-medium text-[#0F0F0F]/75">
                <span className="truncate">{event.id}</span>
                <button
                  type="button"
                  onClick={() => void handleCopyId()}
                  className="brutal-btn-sm inline-flex items-center gap-1 bg-[#EAE4D3] px-1.5 py-0.5 text-[10px] text-[#0F0F0F] hover:bg-[#FFD43B]"
                  title="Copy full UUID"
                >
                  {copiedId ? (
                    <Check className="h-3 w-3 text-[#0F0F0F]" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
              </div>
            </>
          ) : (
            <div className="font-mono text-xs font-bold uppercase text-[#0F0F0F]">
              {isLoading ? 'LOADING EVENT TRACE...' : 'EVENT INSPECTOR'}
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
              className={
                !canReplay
                  ? 'brutal-btn-locked inline-flex items-center gap-1.5 px-2.5 py-1 font-mono text-xs font-semibold'
                  : 'brutal-btn-sm inline-flex items-center gap-1.5 bg-[#FFD43B] px-2.5 py-1 text-xs text-[#0F0F0F] hover:bg-[#FFE066]'
              }
            >
              <RotateCcw
                className={`h-3.5 w-3.5 ${isReplayLocked ? 'animate-spin' : ''}`}
              />
              <span>{isReplayLocked ? 'QUEUING...' : 'Replay'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="brutal-btn-sm bg-white p-1.5 text-[#0F0F0F] hover:bg-[#FF6B6B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {error && (
        <div className="m-4 border-2 border-[#0F0F0F] bg-[#FF6B6B] px-3 py-2 font-mono text-xs font-bold text-[#0F0F0F] shadow-brutal-xs">
          {error}
        </div>
      )}

      {event && (
        <>
          {/* Summary Metadata Strip */}
          <div className="grid grid-cols-3 gap-2 border-b-2 border-[#0F0F0F] bg-[#EAE4D3] px-4 py-2 font-mono text-[11px] tabular-nums">
            <div>
              <span className="font-bold text-[#0F0F0F]/65">PIPELINE</span>
              <div className="truncate font-bold text-[#0F0F0F]">{event.endpointSlug}</div>
            </div>
            <div>
              <span className="font-bold text-[#0F0F0F]/65">ATTEMPTS</span>
              <div className="font-bold text-[#0F0F0F]">
                {event.attemptCount} / {event.maxRetries}
              </div>
            </div>
            <div>
              <span className="font-bold text-[#0F0F0F]/65">LAST HTTP</span>
              <div className="mt-0.5">
                <span className={`px-1.5 py-0.5 text-[10px] font-bold ${getHttpStatusClass(event.lastHttpStatus)}`}>
                  {event.lastHttpStatus ?? '—'}
                </span>{' '}
                {event.lastLatencyMs !== null ? (
                  <span className="font-bold text-[#0F0F0F]">({event.lastLatencyMs}ms)</span>
                ) : null}
              </div>
            </div>
          </div>

          {/* Inspector Tabs */}
          <div className="grid grid-cols-3 border-b-[3px] border-[#0F0F0F] bg-white font-mono text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('attempts')}
              className={`inline-flex items-center justify-center gap-1.5 border-r-2 border-[#0F0F0F] px-2 py-2.5 font-bold transition-colors ${
                activeTab === 'attempts'
                  ? 'bg-[#FFD43B] text-[#0F0F0F]'
                  : 'bg-white text-[#0F0F0F]/75 hover:bg-[#FAF7EE]'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              <span>Attempts ({event.attempts.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('payload')}
              className={`inline-flex items-center justify-center gap-1.5 border-r-2 border-[#0F0F0F] px-2 py-2.5 font-bold transition-colors ${
                activeTab === 'payload'
                  ? 'bg-[#FFD43B] text-[#0F0F0F]'
                  : 'bg-white text-[#0F0F0F]/75 hover:bg-[#FAF7EE]'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Payload &amp; Override</span>
              {isDraftDirty && (
                <span
                  className="h-2 w-2 border border-[#0F0F0F] bg-[#FF6B6B]"
                  title="Unsaved draft"
                />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('security')}
              className={`inline-flex items-center justify-center gap-1.5 px-2 py-2.5 font-bold transition-colors ${
                activeTab === 'security'
                  ? 'bg-[#FFD43B] text-[#0F0F0F]'
                  : 'bg-white text-[#0F0F0F]/75 hover:bg-[#FAF7EE]'
              }`}
            >
              {event.signatureValid ? (
                <ShieldCheck className="h-3.5 w-3.5 text-[#0F0F0F]" />
              ) : (
                <ShieldX className="h-3.5 w-3.5 text-[#0F0F0F]" />
              )}
              <span>Security &amp; Headers</span>
            </button>
          </div>

          {/* Tab Body */}
          <div className="flex-1 overflow-y-auto p-3.5">
            {activeTab === 'attempts' && (
              <div>
                {event.status === 'REJECTED_SIGNATURE' && (
                  <div className="mb-3 flex items-start gap-2 border-2 border-[#0F0F0F] bg-[#C4B5FD] p-3 text-xs text-[#0F0F0F] shadow-brutal-xs">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#0F0F0F]" />
                    <div>
                      <div className="font-display font-extrabold uppercase">
                        HMAC-SHA256 Verification Failed
                      </div>
                      <p className="mt-0.5 font-medium">
                        Zero delivery tasks were queued. Events rejected at ingress cannot be replayed.
                      </p>
                    </div>
                  </div>
                )}

                {event.attempts.length === 0 ? (
                  <div className="brutal-card bg-white p-6 text-center font-mono text-xs font-semibold text-[#0F0F0F]/75">
                    {event.status === 'PENDING' || event.status === 'PROCESSING'
                      ? 'WAITING FOR CELERY WORKER DELIVERY ATTEMPT...'
                      : 'NO DELIVERY ATTEMPTS RECORDED.'}
                  </div>
                ) : (
                  <div className="relative space-y-3 before:absolute before:bottom-3 before:left-[11px] before:top-3 before:w-[2px] before:bg-[#0F0F0F]">
                    {event.attempts.map((attempt) => (
                      <AttemptStepCard key={attempt.id} attempt={attempt} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'payload' && (
              <div className="space-y-3">
                {event.hasPayloadOverride && (
                  <div className="border-2 border-[#0F0F0F] bg-[#38BDF8] px-3 py-1.5 font-mono text-xs font-bold text-[#0F0F0F] shadow-brutal-xs">
                    ACTIVE TRANSFORMED PAYLOAD OVERRIDE STORED FOR THIS EVENT
                  </div>
                )}

                {/* Visual Schema Diff Strip */}
                <div className="brutal-card bg-[#EAE4D3] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-[#0F0F0F]">
                      <GitCompareArrows className="h-3.5 w-3.5" />
                      <span>SCHEMA DIFF // DETECTED FIELD MUTATIONS</span>
                    </div>
                    <span className="border border-[#0F0F0F] bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0F0F0F] tabular-nums">
                      {fieldMutations.length} DELTA{fieldMutations.length === 1 ? '' : 'S'}
                    </span>
                  </div>

                  {fieldMutations.length === 0 ? (
                    <div className="mt-2 font-mono text-[11px] font-semibold text-[#0F0F0F]/70">
                      NO PAYLOAD MUTATIONS — IDENTICAL TO RAW INBOUND
                    </div>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {fieldMutations.map((m) => {
                        if (m.kind === 'added') {
                          return (
                            <span
                              key={`+${m.path}`}
                              className="border border-[#0F0F0F] bg-[#2EE59D] px-2 py-0.5 font-mono text-[11px] font-bold text-[#0F0F0F]"
                            >
                              + {m.path}: {m.after}
                            </span>
                          );
                        }
                        if (m.kind === 'removed') {
                          return (
                            <span
                              key={`-${m.path}`}
                              className="border border-[#0F0F0F] bg-[#FF6B6B] px-2 py-0.5 font-mono text-[11px] font-bold text-[#0F0F0F]"
                            >
                              - {m.path}
                            </span>
                          );
                        }
                        return (
                          <span
                            key={`~${m.path}`}
                            className="border border-[#0F0F0F] bg-[#FFD43B] px-2 py-0.5 font-mono text-[11px] font-bold text-[#0F0F0F]"
                          >
                            ~ {m.path}: {m.before} -&gt; {m.after}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4">
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#0F0F0F]">
                        Raw Inbound Payload (Immutable)
                      </span>
                    </div>
                    <pre className="h-36 overflow-auto border-2 border-[#0F0F0F] bg-[#121212] p-3 font-mono text-xs text-[#F4F0E6] shadow-brutal-xs">
                      {prettyJson(event.rawPayload)}
                    </pre>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#0F0F0F]">
                        Override Payload Editor (JSON Object)
                      </span>
                      {isDraftDirty && !isRejectedSignature && (
                        <button
                          type="button"
                          onClick={handleResetDraft}
                          className="brutal-btn-sm bg-white px-2 py-0.5 text-[10px] text-[#0F0F0F] hover:bg-[#FFD43B]"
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
                      className={`h-36 w-full resize-none border-2 bg-[#121212] p-3 font-mono text-xs shadow-brutal-xs focus:outline-none ${
                        isRejectedSignature
                          ? 'cursor-not-allowed border-[#0F0F0F]/60 text-[#F4F0E6]/55'
                          : jsonValidation.ok
                            ? 'border-[#0F0F0F] text-[#F4F0E6] focus:border-[#0F0F0F] focus:ring-2 focus:ring-[#FFD43B]'
                            : 'border-[#FF6B6B] text-[#F4F0E6] focus:ring-2 focus:ring-[#FF6B6B]'
                      }`}
                    />
                    {isRejectedSignature && (
                      <p className="mt-1.5 font-mono text-[11px] font-semibold text-[#0F0F0F]/75">
                        Cannot override or replay events with rejected HMAC signatures
                      </p>
                    )}
                  </div>
                </div>

                {!jsonValidation.ok && (
                  <div className="border-2 border-[#0F0F0F] bg-[#FF6B6B] px-3 py-2 font-mono text-xs font-bold text-[#0F0F0F] shadow-brutal-xs">
                    JSON Error: {jsonValidation.error}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-[#0F0F0F] pt-2.5">
                  <span className="font-mono text-[11px] font-semibold text-[#0F0F0F]/75">
                    {isDraftDirty
                      ? 'Draft preserved during live 3s telemetry polling.'
                      : 'Synced with stored payload.'}
                  </span>
                  <button
                    type="button"
                    disabled={!canOverrideReplay}
                    onClick={() => void handleSaveOverrideAndReplay()}
                    className={
                      !canOverrideReplay
                        ? 'brutal-btn-locked inline-flex items-center gap-1.5 px-3 py-1.5 font-mono text-xs font-semibold'
                        : 'brutal-btn-sm inline-flex items-center gap-1.5 bg-[#2EE59D] px-3 py-1.5 text-xs text-[#0F0F0F] hover:bg-[#52F2B2]'
                    }
                  >
                    <RotateCcw
                      className={`h-3.5 w-3.5 ${isReplayLocked ? 'animate-spin' : ''}`}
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
                <div className="brutal-card bg-white p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold uppercase text-[#0F0F0F]">
                      HMAC-SHA256 Signature
                    </span>
                    {event.signatureValid ? (
                      <span className="inline-flex items-center gap-1.5 border-2 border-[#0F0F0F] bg-[#2EE59D] px-2 py-0.5 font-mono text-[11px] font-bold text-[#0F0F0F]">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        VERIFIED
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 border-2 border-[#0F0F0F] bg-[#C4B5FD] px-2 py-0.5 font-mono text-[11px] font-bold text-[#0F0F0F]">
                        <ShieldX className="h-3.5 w-3.5" />
                        SIGNATURE MISMATCH
                      </span>
                    )}
                  </div>

                  <dl className="mt-3 space-y-2 border-t-2 border-[#0F0F0F] pt-3 font-mono text-xs">
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                      <dt className="font-bold text-[#0F0F0F]/65">Idempotency Key</dt>
                      <dd className="break-all font-semibold text-[#0F0F0F]">
                        {event.idempotencyKey}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                      <dt className="font-bold text-[#0F0F0F]/65">Signing Secret</dt>
                      <dd className="font-semibold text-[#0F0F0F]">
                        {event.endpoint.signingSecretMasked}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                      <dt className="font-bold text-[#0F0F0F]/65">Target URL</dt>
                      <dd className="break-all font-semibold text-[#0F0F0F]">
                        {event.endpoint.targetUrl}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                      <dt className="font-bold text-[#0F0F0F]/65">Received At</dt>
                      <dd className="font-semibold text-[#0F0F0F] tabular-nums">
                        {formatFullUtcDateTime(event.receivedAt)}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div>
                  <h4 className="mb-2 font-mono text-[11px] font-bold uppercase tracking-wider text-[#0F0F0F]">
                    Inbound Request Headers ({Object.keys(event.requestHeaders).length})
                  </h4>
                  <div className="brutal-card overflow-hidden bg-white">
                    <table className="w-full border-collapse text-left font-mono text-xs">
                      <tbody>
                        {Object.entries(event.requestHeaders).map(([key, val], idx, arr) => (
                          <tr
                            key={key}
                            className={idx < arr.length - 1 ? 'border-b-2 border-[#0F0F0F]' : ''}
                          >
                            <td className="w-1/3 bg-[#EAE4D3] px-3 py-2 align-top font-bold text-[#0F0F0F]">
                              {key}
                            </td>
                            <td className="break-all bg-white px-3 py-2 font-medium text-[#0F0F0F]">
                              {val}
                            </td>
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
