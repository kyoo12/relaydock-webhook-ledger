import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import {
  ApiError,
  createEndpoint,
  emitSimulatedWebhook,
  fetchEndpoints,
  fetchEventDetail,
  fetchEvents,
  fetchHealth,
  replayEvent,
  updateEndpoint,
} from './api/client';
import { EventFilters, type StatusFilterValue } from './components/EventFilters';
import { EventLedgerTable } from './components/EventLedgerTable';
import { FlightRecorderDrawer } from './components/FlightRecorderDrawer';
import { KpiStrip } from './components/KpiStrip';
import { PipelinesDrawer } from './components/PipelinesDrawer';
import { SimulatorModal } from './components/SimulatorModal';
import { TelemetryBar } from './components/TelemetryBar';
import type {
  CreateEndpointRequestDto,
  EndpointDto,
  EventMetricsDto,
  HealthResponseDto,
  SimulatorEmitRequestDto,
  UpdateEndpointRequestDto,
  WebhookEventDetailDto,
  WebhookEventSummaryDto,
} from './types';

const EMPTY_METRICS: EventMetricsDto = {
  totalCount: 0,
  deliveredCount: 0,
  retryingCount: 0,
  deadLetterCount: 0,
  rejectedCount: 0,
  p95LatencyMs: 0,
};

export function App() {
  const [health, setHealth] = useState<HealthResponseDto | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [endpoints, setEndpoints] = useState<EndpointDto[]>([]);
  const [events, setEvents] = useState<WebhookEventSummaryDto[]>([]);
  const [totalMatched, setTotalMatched] = useState<number>(0);
  const [metrics, setMetrics] = useState<EventMetricsDto>(EMPTY_METRICS);
  const [eventsLoading, setEventsLoading] = useState<boolean>(true);
  const [eventsError, setEventsError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('ALL');
  const [endpointSlug, setEndpointSlug] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [selectedEventDetail, setSelectedEventDetail] =
    useState<WebhookEventDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [pendingReplayIds, setPendingReplayIds] = useState<Set<string>>(() => new Set());

  const [isLivePolling, setIsLivePolling] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [isSimulatorOpen, setIsSimulatorOpen] = useState<boolean>(false);
  const [simulatorSubmitting, setSimulatorSubmitting] = useState<boolean>(false);
  const [simulatorError, setSimulatorError] = useState<string | null>(null);

  const [isPipelinesOpen, setIsPipelinesOpen] = useState<boolean>(false);
  const [actionBanner, setActionBanner] = useState<{
    kind: 'error' | 'info';
    text: string;
  } | null>(null);

  const selectedEventIdRef = useRef<string | null>(selectedEventId);
  selectedEventIdRef.current = selectedEventId;

  const loadEndpoints = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetchEndpoints(signal);
      setEndpoints(res.items);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
  }, []);

  const refreshControlPlane = useCallback(
    async (signal?: AbortSignal) => {
      setIsRefreshing(true);
      const currentSelectedId = selectedEventIdRef.current;

      const healthTask = fetchHealth(signal)
        .then((res) => {
          setHealth(res);
          setHealthError(null);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setHealthError(err instanceof Error ? err.message : 'Health check failed');
        });

      const eventsTask = fetchEvents(
        {
          status: statusFilter,
          endpointSlug: endpointSlug || undefined,
          search: searchQuery || undefined,
          limit: 100,
          offset: 0,
        },
        signal,
      )
        .then((res) => {
          setEvents(res.items);
          setTotalMatched(res.total);
          setMetrics(res.metrics);
          setEventsError(null);
          setEventsLoading(false);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setEventsError(err instanceof Error ? err.message : 'Failed to load events');
          setEventsLoading(false);
        });

      const detailTask = currentSelectedId
        ? fetchEventDetail(currentSelectedId, signal)
            .then((detail) => {
              if (selectedEventIdRef.current === detail.id) {
                setSelectedEventDetail(detail);
                setDetailError(null);
              }
            })
            .catch((err: unknown) => {
              if (err instanceof DOMException && err.name === 'AbortError') return;
              setDetailError(
                err instanceof Error ? err.message : 'Failed to load event trace',
              );
            })
        : Promise.resolve();

      await Promise.allSettled([healthTask, eventsTask, detailTask]);
      setIsRefreshing(false);
    },
    [statusFilter, endpointSlug, searchQuery],
  );

  // Initial endpoints load
  useEffect(() => {
    const controller = new AbortController();
    void loadEndpoints(controller.signal);
    return () => controller.abort();
  }, [loadEndpoints]);

  // Refresh immediately when filters change + poll every 3s if live polling enabled
  useEffect(() => {
    const controller = new AbortController();
    void refreshControlPlane(controller.signal);

    if (!isLivePolling) {
      return () => controller.abort();
    }

    const intervalId = window.setInterval(() => {
      void refreshControlPlane();
    }, 3000);

    return () => {
      controller.abort();
      window.clearInterval(intervalId);
    };
  }, [refreshControlPlane, isLivePolling]);

  // 1s UI clock tick for live nextRetryAt countdowns
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Load event detail immediately when user selects a row
  const handleSelectEvent = useCallback(async (eventId: string) => {
    setSelectedEventId(eventId);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const detail = await fetchEventDetail(eventId);
      if (selectedEventIdRef.current === eventId) {
        setSelectedEventDetail(detail);
      }
    } catch (err) {
      if (selectedEventIdRef.current === eventId) {
        setDetailError(err instanceof Error ? err.message : 'Failed to load event trace');
      }
    } finally {
      if (selectedEventIdRef.current === eventId) {
        setDetailLoading(false);
      }
    }
  }, []);

  const handleCloseInspector = useCallback(() => {
    setSelectedEventId(null);
    setSelectedEventDetail(null);
    setDetailError(null);
  }, []);

  const handleReplayEvent = useCallback(
    async (eventId: string, overridePayload?: Record<string, unknown>): Promise<boolean> => {
      setPendingReplayIds((prev) => {
        const next = new Set(prev);
        next.add(eventId);
        return next;
      });
      setActionBanner(null);

      try {
        const updatedDetail = await replayEvent(
          eventId,
          overridePayload ? { overridePayload } : undefined,
        );
        if (selectedEventIdRef.current === eventId) {
          setSelectedEventDetail(updatedDetail);
          setDetailError(null);
        }
        setActionBanner({
          kind: 'info',
          text: overridePayload
            ? `Override saved & replay queued for ${eventId.slice(0, 8)}`
            : `Replay queued for ${eventId.slice(0, 8)}`,
        });
        await refreshControlPlane();
        return true;
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Replay request failed';
        setActionBanner({ kind: 'error', text: msg });
        return false;
      } finally {
        setPendingReplayIds((prev) => {
          const next = new Set(prev);
          next.delete(eventId);
          return next;
        });
      }
    },
    [refreshControlPlane],
  );

  const handleEmitSimulated = useCallback(
    async (payload: SimulatorEmitRequestDto) => {
      setSimulatorSubmitting(true);
      setSimulatorError(null);
      try {
        const res = await emitSimulatedWebhook(payload);
        setIsSimulatorOpen(false);
        setActionBanner({
          kind: 'info',
          text: `Emitted ${payload.behaviorMode} -> ${res.status} (${res.eventId.slice(0, 8)})`,
        });
        await refreshControlPlane();
        await handleSelectEvent(res.eventId);
      } catch (err) {
        setSimulatorError(
          err instanceof Error ? err.message : 'Failed to emit simulated webhook',
        );
      } finally {
        setSimulatorSubmitting(false);
      }
    },
    [refreshControlPlane, handleSelectEvent],
  );

  const handleCreateEndpoint = useCallback(
    async (payload: CreateEndpointRequestDto): Promise<EndpointDto> => {
      const created = await createEndpoint(payload);
      await loadEndpoints();
      setActionBanner({
        kind: 'info',
        text: `Pipeline "${payload.slug}" created`,
      });
      return created;
    },
    [loadEndpoints],
  );

  const handleUpdateEndpoint = useCallback(
    async (id: number, payload: UpdateEndpointRequestDto): Promise<EndpointDto> => {
      const updated = await updateEndpoint(id, payload);
      await loadEndpoints();
      await refreshControlPlane();
      return updated;
    },
    [loadEndpoints, refreshControlPlane],
  );

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <TelemetryBar
        health={health}
        healthError={healthError}
        isLivePolling={isLivePolling}
        isRefreshing={isRefreshing}
        onToggleLivePolling={() => setIsLivePolling((prev) => !prev)}
        onManualRefresh={() => void refreshControlPlane()}
        onOpenSimulator={() => {
          setSimulatorError(null);
          setIsSimulatorOpen(true);
        }}
        onOpenPipelines={() => setIsPipelinesOpen(true)}
      />

      <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-4 sm:px-6">
        <KpiStrip metrics={metrics} scopedEndpointSlug={endpointSlug} />

        {(eventsError || actionBanner) && (
          <div className="space-y-2">
            {eventsError && (
              <div className="flex items-center justify-between rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 font-mono text-xs text-rose-300">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>Ledger API Error: {eventsError}</span>
                </div>
              </div>
            )}
            {actionBanner && (
              <div
                className={`flex items-center justify-between rounded border px-3 py-2 font-mono text-xs ${
                  actionBanner.kind === 'error'
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                }`}
              >
                <span>{actionBanner.text}</span>
                <button
                  type="button"
                  onClick={() => setActionBanner(null)}
                  aria-label="Dismiss message"
                  className="text-zinc-400 hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        <EventFilters
          statusFilter={statusFilter}
          endpointSlug={endpointSlug}
          searchQuery={searchQuery}
          endpoints={endpoints}
          totalMatched={totalMatched}
          onStatusChange={setStatusFilter}
          onEndpointSlugChange={setEndpointSlug}
          onSearchChange={setSearchQuery}
        />

        <div
          className={`grid gap-4 ${
            selectedEventId
              ? 'grid-cols-1 lg:grid-cols-[minmax(0,1fr)_500px] xl:grid-cols-[minmax(0,1fr)_580px]'
              : 'grid-cols-1'
          }`}
        >
          <div className="min-w-0">
            <EventLedgerTable
              events={events}
              selectedEventId={selectedEventId}
              pendingReplayIds={pendingReplayIds}
              nowMs={nowMs}
              isLoading={eventsLoading}
              onSelectEvent={(id) => void handleSelectEvent(id)}
              onReplayEvent={(id) => void handleReplayEvent(id)}
              onOpenSimulator={() => {
                setSimulatorError(null);
                setIsSimulatorOpen(true);
              }}
            />
          </div>

          {selectedEventId && (
            <div className="min-w-0 lg:sticky lg:top-[76px] lg:h-[calc(100vh-96px)]">
              <FlightRecorderDrawer
                event={selectedEventDetail}
                isLoading={detailLoading}
                error={detailError}
                pendingReplayIds={pendingReplayIds}
                nowMs={nowMs}
                onClose={handleCloseInspector}
                onReplay={handleReplayEvent}
              />
            </div>
          )}
        </div>
      </main>

      <SimulatorModal
        isOpen={isSimulatorOpen}
        endpoints={endpoints}
        isSubmitting={simulatorSubmitting}
        error={simulatorError}
        onClose={() => setIsSimulatorOpen(false)}
        onEmit={handleEmitSimulated}
      />

      <PipelinesDrawer
        isOpen={isPipelinesOpen}
        endpoints={endpoints}
        onClose={() => setIsPipelinesOpen(false)}
        onCreateEndpoint={handleCreateEndpoint}
        onUpdateEndpoint={handleUpdateEndpoint}
      />
    </div>
  );
}

export default App;
