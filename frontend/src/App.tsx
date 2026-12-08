import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Info, RotateCcw, X } from 'lucide-react';
import {
  ApiError,
  IS_DEMO_SANDBOX,
  createEndpoint,
  emitSimulatedWebhook,
  fetchEndpoints,
  fetchEventDetail,
  fetchEvents,
  fetchHealth,
  replayEvent,
  resetDemoSandboxData,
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

const PAGE_SIZE = 50;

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
  const [pageOffset, setPageOffset] = useState<number>(0);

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
          limit: PAGE_SIZE,
          offset: pageOffset,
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
    [statusFilter, endpointSlug, searchQuery, pageOffset],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadEndpoints(controller.signal);
    return () => controller.abort();
  }, [loadEndpoints]);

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

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleCloseInspector = useCallback(() => {
    setSelectedEventId(null);
    setSelectedEventDetail(null);
    setDetailError(null);
  }, []);

  // Global Escape key listener closing top-most modal/drawer first
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isSimulatorOpen) {
        setIsSimulatorOpen(false);
        return;
      }
      if (isPipelinesOpen) {
        setIsPipelinesOpen(false);
        return;
      }
      if (selectedEventIdRef.current !== null) {
        handleCloseInspector();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSimulatorOpen, isPipelinesOpen, handleCloseInspector]);

  const handleStatusFilterChange = useCallback((nextStatus: StatusFilterValue) => {
    setStatusFilter(nextStatus);
    setPageOffset(0);
  }, []);

  const handleEndpointSlugChange = useCallback((nextSlug: string) => {
    setEndpointSlug(nextSlug);
    setPageOffset(0);
  }, []);

  const handleSearchQueryChange = useCallback((nextSearch: string) => {
    setSearchQuery(nextSearch);
    setPageOffset(0);
  }, []);

  const handleResetFilters = useCallback(() => {
    setStatusFilter('ALL');
    setEndpointSlug('');
    setSearchQuery('');
    setPageOffset(0);
  }, []);

  const handleResetDemoSandbox = useCallback(async () => {
    await resetDemoSandboxData();
    handleCloseInspector();
    setStatusFilter('ALL');
    setEndpointSlug('');
    setSearchQuery('');
    setPageOffset(0);
    setActionBanner(null);
    await loadEndpoints();
    const res = await fetchEvents({ limit: PAGE_SIZE, offset: 0 });
    setEvents(res.items);
    setTotalMatched(res.total);
    setMetrics(res.metrics);
    setEventsError(null);
  }, [handleCloseInspector, loadEndpoints]);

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
            ? `OVERRIDE SAVED & REPLAY QUEUED FOR ${eventId.slice(0, 8)}`
            : `REPLAY QUEUED FOR ${eventId.slice(0, 8)}`,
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
        setPageOffset(0);
        setActionBanner({
          kind: 'info',
          text: `EMITTED ${payload.behaviorMode.toUpperCase()} -> ${res.status} (${res.eventId.slice(0, 8)})`,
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
        text: `PIPELINE "${payload.slug}" CREATED`,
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
    <div className="min-h-screen text-[#0F0F0F]">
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
        {IS_DEMO_SANDBOX && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-[#0F0F0F] bg-[#EAE4D3] px-3 py-1.5 font-mono text-xs font-semibold text-[#0F0F0F]">
            <span>
              INTERACTIVE BROWSER SANDBOX // 180-EVENT 90-DAY SNAPSHOT (LOCALSTORAGE)
            </span>
            <button
              type="button"
              onClick={() => void handleResetDemoSandbox()}
              className="brutal-btn-sm inline-flex items-center gap-1.5 bg-white px-2.5 py-1 text-xs text-[#0F0F0F] hover:bg-[#FFD43B]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>RESET DEMO DATA</span>
            </button>
          </div>
        )}

        <KpiStrip metrics={metrics} scopedEndpointSlug={endpointSlug} />

        {(eventsError || actionBanner) && (
          <div className="space-y-2.5">
            {eventsError && (
              <div className="flex items-center justify-between border-2 border-[#0F0F0F] bg-[#FF6B6B] px-3.5 py-2 font-mono text-xs font-bold text-[#0F0F0F] shadow-brutal-sm">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>LEDGER API ERROR // {eventsError}</span>
                </div>
              </div>
            )}
            {actionBanner && (
              <div
                className={`flex items-center justify-between border-2 border-[#0F0F0F] px-3.5 py-2 font-mono text-xs font-bold text-[#0F0F0F] shadow-brutal-sm ${
                  actionBanner.kind === 'error' ? 'bg-[#FF6B6B]' : 'bg-[#FFD43B]'
                }`}
              >
                <div className="flex items-center gap-2">
                  {actionBanner.kind === 'error' ? (
                    <AlertCircle className="h-4 w-4 shrink-0" />
                  ) : (
                    <Info className="h-4 w-4 shrink-0" />
                  )}
                  <span>{actionBanner.text}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActionBanner(null)}
                  aria-label="Dismiss message"
                  className="border border-[#0F0F0F] bg-white p-0.5 text-[#0F0F0F] hover:bg-[#EAE4D3]"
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
          onStatusChange={handleStatusFilterChange}
          onEndpointSlugChange={handleEndpointSlugChange}
          onSearchChange={handleSearchQueryChange}
          onResetFilters={handleResetFilters}
        />

        <div
          className={`grid gap-4 ${
            selectedEventId
              ? 'grid-cols-1 lg:grid-cols-[minmax(0,1fr)_480px] xl:grid-cols-[minmax(0,1fr)_540px]'
              : 'grid-cols-1'
          }`}
        >
          <div className="min-w-0">
            <EventLedgerTable
              events={events}
              totalCount={totalMatched}
              offset={pageOffset}
              pageSize={PAGE_SIZE}
              selectedEventId={selectedEventId}
              pendingReplayIds={pendingReplayIds}
              nowMs={nowMs}
              isLoading={eventsLoading}
              onSelectEvent={(id) => void handleSelectEvent(id)}
              onReplayEvent={(id) => void handleReplayEvent(id)}
              onPageChange={setPageOffset}
              onOpenSimulator={() => {
                setSimulatorError(null);
                setIsSimulatorOpen(true);
              }}
            />
          </div>

          {selectedEventId && (
            <div
              onClick={handleCloseInspector}
              className="fixed inset-0 z-40 bg-[#0F0F0F]/55 p-2.5 sm:p-4 lg:inset-auto lg:z-auto lg:min-w-0 lg:bg-transparent lg:p-0 lg:sticky lg:top-[86px] lg:h-[calc(100vh-102px)]"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="h-full w-full"
              >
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
