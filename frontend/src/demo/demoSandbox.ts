import { ApiError } from '../api/client';
import type {
  CreateEndpointRequestDto,
  DeliveryAttemptDto,
  EndpointDto,
  EndpointsListResponseDto,
  EventMetricsDto,
  EventQueryParams,
  EventsListResponseDto,
  HealthResponseDto,
  ReplayRequestDto,
  SimulatorEmitRequestDto,
  SimulatorEmitResponseDto,
  UpdateEndpointRequestDto,
  WebhookEventDetailDto,
  WebhookEventSummaryDto,
} from '../types';
import rawSeedSnapshot from './seedSnapshot.json';

const STORAGE_KEY = 'relaydock_browser_demo_v1';

interface DemoSeedSnapshot {
  version: number;
  endpoints: EndpointDto[];
  total: number;
  metrics: EventMetricsDto;
  events: WebhookEventDetailDto[];
}

interface DemoSandboxState {
  version: number;
  nextEndpointId: number;
  nextAttemptId: number;
  endpoints: EndpointDto[];
  events: WebhookEventDetailDto[];
}

const SEED_SNAPSHOT = rawSeedSnapshot as unknown as DemoSeedSnapshot;

const PROVIDER_KEY_PREFIX: Record<string, string> = {
  mollie: 'tr_mol',
  hubspot: 'evt_hs',
  exact: 'gl_ex',
  stripe: 'evt_st',
  generic: 'shp_bnl',
};

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const activeSimulationTimers = new Set<number>();
let memoryFallbackState: DemoSandboxState | null = null;

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }
}

function randomHex(length: number): string {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, length);
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${randomHex(8)}-${randomHex(4)}-4${randomHex(3)}-a${randomHex(3)}-${randomHex(12)}`;
}

function maskSecret(secret: string): string {
  const suffix = secret.slice(-4);
  return `****************${suffix}`;
}

function makeProviderIdempotencyKey(providerType: string): string {
  const prefix = PROVIDER_KEY_PREFIX[providerType.toLowerCase()] ?? 'evt_ext';
  return `${prefix}_${randomHex(24)}`;
}

function buildInitialState(): DemoSandboxState {
  const endpoints = deepClone(SEED_SNAPSHOT.endpoints).map((ep) => ({
    ...ep,
    signingSecretRevealed: null,
  }));

  const events = deepClone(SEED_SNAPSHOT.events).map((ev) => ({
    ...ev,
    endpoint: {
      ...ev.endpoint,
      signingSecretRevealed: null,
    },
  }));

  let maxEndpointId = 0;
  for (const ep of endpoints) {
    if (ep.id > maxEndpointId) {
      maxEndpointId = ep.id;
    }
  }

  let maxAttemptId = 0;
  for (const ev of events) {
    for (const att of ev.attempts) {
      if (att.id > maxAttemptId) {
        maxAttemptId = att.id;
      }
    }
  }

  return {
    version: 1,
    nextEndpointId: maxEndpointId + 1,
    nextAttemptId: maxAttemptId + 1,
    endpoints,
    events,
  };
}

function loadState(): DemoSandboxState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DemoSandboxState>;
      if (
        parsed &&
        parsed.version === 1 &&
        Array.isArray(parsed.endpoints) &&
        Array.isArray(parsed.events) &&
        typeof parsed.nextEndpointId === 'number' &&
        typeof parsed.nextAttemptId === 'number'
      ) {
        return parsed as DemoSandboxState;
      }
    }
  } catch {
    if (memoryFallbackState) {
      return deepClone(memoryFallbackState);
    }
  }

  const initial = buildInitialState();
  saveState(initial);
  return initial;
}

function saveState(state: DemoSandboxState): void {
  memoryFallbackState = deepClone(state);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Fallback remains in memoryFallbackState when storage quota/privacy blocks writes
  }
}

function scheduleTimer(callback: () => void, delayMs: number): void {
  const timerId = window.setTimeout(() => {
    activeSimulationTimers.delete(timerId);
    callback();
  }, delayMs);
  activeSimulationTimers.add(timerId);
}

function toSummaryDto(ev: WebhookEventDetailDto): WebhookEventSummaryDto {
  return {
    id: ev.id,
    endpointId: ev.endpointId,
    endpointSlug: ev.endpointSlug,
    endpointName: ev.endpointName,
    providerType: ev.providerType,
    maxRetries: ev.maxRetries,
    idempotencyKey: ev.idempotencyKey,
    eventType: ev.eventType,
    signatureValid: ev.signatureValid,
    status: ev.status,
    attemptCount: ev.attemptCount,
    nextRetryAt: ev.nextRetryAt,
    deliveredAt: ev.deliveredAt,
    lastHttpStatus: ev.lastHttpStatus,
    lastLatencyMs: ev.lastLatencyMs,
    lastError: ev.lastError,
    hasPayloadOverride: ev.hasPayloadOverride,
    receivedAt: ev.receivedAt,
    updatedAt: ev.updatedAt,
  };
}

function computeMetrics(scopedEvents: readonly WebhookEventDetailDto[]): EventMetricsDto {
  let deliveredCount = 0;
  let retryingCount = 0;
  let deadLetterCount = 0;
  let rejectedCount = 0;
  const latencies: number[] = [];

  for (const ev of scopedEvents) {
    if (ev.status === 'DELIVERED') deliveredCount += 1;
    else if (ev.status === 'RETRYING') retryingCount += 1;
    else if (ev.status === 'DEAD_LETTER') deadLetterCount += 1;
    else if (ev.status === 'REJECTED_SIGNATURE') rejectedCount += 1;

    if (typeof ev.lastLatencyMs === 'number') {
      latencies.push(ev.lastLatencyMs);
    }
  }

  latencies.sort((a, b) => a - b);
  const p95Index = latencies.length > 0 ? Math.floor(0.95 * (latencies.length - 1)) : -1;
  const p95LatencyMs = p95Index >= 0 ? (latencies[p95Index] ?? 0) : 0;

  return {
    totalCount: scopedEvents.length,
    deliveredCount,
    retryingCount,
    deadLetterCount,
    rejectedCount,
    p95LatencyMs,
  };
}

export function resetDemoSandbox(): void {
  for (const timerId of activeSimulationTimers) {
    window.clearTimeout(timerId);
  }
  activeSimulationTimers.clear();

  const fresh = buildInitialState();
  saveState(fresh);
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponseDto> {
  assertNotAborted(signal);
  return {
    status: 'ok',
    mysql: true,
    redis: true,
    celeryWorkers: 1,
    timestamp: new Date().toISOString(),
  };
}

export async function fetchEndpoints(
  signal?: AbortSignal,
): Promise<EndpointsListResponseDto> {
  assertNotAborted(signal);
  const state = loadState();
  return {
    items: state.endpoints.map((ep) => ({
      ...ep,
      signingSecretRevealed: null,
    })),
  };
}

export async function createEndpoint(
  payload: CreateEndpointRequestDto,
): Promise<EndpointDto> {
  const state = loadState();
  const slug = payload.slug.trim().toLowerCase();
  const name = payload.name.trim();
  const targetUrl = payload.targetUrl.trim();

  if (!slug || !SLUG_PATTERN.test(slug)) {
    throw new ApiError(
      400,
      'slug must contain only lowercase letters, numbers, and single hyphens',
    );
  }
  if (!name) {
    throw new ApiError(400, 'name is required');
  }
  if (!targetUrl) {
    throw new ApiError(400, 'targetUrl is required');
  }

  const duplicate = state.endpoints.some((ep) => ep.slug.toLowerCase() === slug);
  if (duplicate) {
    throw new ApiError(409, `Endpoint with slug '${slug}' already exists`);
  }

  let rawSecret: string;
  if (payload.signingSecret !== undefined && payload.signingSecret.trim().length > 0) {
    const candidate = payload.signingSecret.trim();
    if (candidate.length < 8) {
      throw new ApiError(400, 'signingSecret must be at least 8 characters');
    }
    rawSecret = candidate;
  } else {
    rawSecret = `whsec_${randomHex(32)}`;
  }

  const maxRetries = payload.maxRetries ?? 5;
  const timeoutMs = payload.timeoutMs ?? 5000;
  if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > 20) {
    throw new ApiError(400, 'maxRetries must be an integer between 0 and 20');
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 500 || timeoutMs > 25000) {
    throw new ApiError(400, 'timeoutMs must be an integer between 500 and 25000');
  }

  const storedEndpoint: EndpointDto = {
    id: state.nextEndpointId,
    slug,
    name,
    providerType: payload.providerType,
    signingSecretMasked: maskSecret(rawSecret),
    signingSecretRevealed: null,
    targetUrl,
    maxRetries,
    timeoutMs,
    isActive: payload.isActive ?? true,
    createdAt: new Date().toISOString(),
  };

  state.nextEndpointId += 1;
  state.endpoints.push(storedEndpoint);
  saveState(state);

  return {
    ...storedEndpoint,
    signingSecretRevealed: rawSecret,
  };
}

export async function updateEndpoint(
  endpointId: number,
  payload: UpdateEndpointRequestDto,
): Promise<EndpointDto> {
  const state = loadState();
  const target = state.endpoints.find((ep) => ep.id === endpointId);
  if (!target) {
    throw new ApiError(404, 'Endpoint not found');
  }

  if (payload.name !== undefined) {
    const trimmedName = payload.name.trim();
    if (!trimmedName) {
      throw new ApiError(400, 'name cannot be empty');
    }
    target.name = trimmedName;
  }

  if (payload.providerType !== undefined) {
    target.providerType = payload.providerType;
  }

  if (payload.targetUrl !== undefined) {
    const trimmedUrl = payload.targetUrl.trim();
    if (!trimmedUrl) {
      throw new ApiError(400, 'targetUrl cannot be empty');
    }
    target.targetUrl = trimmedUrl;
  }

  if (payload.maxRetries !== undefined) {
    if (
      !Number.isInteger(payload.maxRetries) ||
      payload.maxRetries < 0 ||
      payload.maxRetries > 20
    ) {
      throw new ApiError(400, 'maxRetries must be an integer between 0 and 20');
    }
    target.maxRetries = payload.maxRetries;
  }

  if (payload.timeoutMs !== undefined) {
    if (
      !Number.isInteger(payload.timeoutMs) ||
      payload.timeoutMs < 500 ||
      payload.timeoutMs > 25000
    ) {
      throw new ApiError(400, 'timeoutMs must be an integer between 500 and 25000');
    }
    target.timeoutMs = payload.timeoutMs;
  }

  if (payload.isActive !== undefined) {
    target.isActive = payload.isActive;
  }

  let revealedSecret: string | null = null;
  if (payload.signingSecret !== undefined && payload.signingSecret.trim().length > 0) {
    const candidate = payload.signingSecret.trim();
    if (candidate.length < 8) {
      throw new ApiError(400, 'signingSecret must be at least 8 characters');
    }
    revealedSecret = candidate;
    target.signingSecretMasked = maskSecret(candidate);
  } else if (payload.rotateSecret === true) {
    revealedSecret = `whsec_${randomHex(32)}`;
    target.signingSecretMasked = maskSecret(revealedSecret);
  }

  target.signingSecretRevealed = null;

  for (const ev of state.events) {
    if (ev.endpointId === target.id) {
      ev.endpointName = target.name;
      ev.providerType = target.providerType;
      ev.maxRetries = target.maxRetries;
      ev.endpoint = { ...target, signingSecretRevealed: null };
    }
  }

  saveState(state);

  return {
    ...target,
    signingSecretRevealed: revealedSecret,
  };
}

export async function fetchEvents(
  params: EventQueryParams = {},
  signal?: AbortSignal,
): Promise<EventsListResponseDto> {
  assertNotAborted(signal);
  const state = loadState();

  const endpointFilter = params.endpointSlug?.trim() || '';
  const scopedEvents = endpointFilter
    ? state.events.filter((ev) => ev.endpointSlug === endpointFilter)
    : state.events;

  // KPI metrics are scoped ONLY by endpointSlug (invariant across status & search filters)
  const metrics = computeMetrics(scopedEvents);

  let filtered = scopedEvents;
  if (params.status && params.status !== 'ALL') {
    filtered = filtered.filter((ev) => ev.status === params.status);
  }

  const search = params.search?.trim().toLowerCase() || '';
  if (search.length > 0) {
    filtered = filtered.filter(
      (ev) =>
        ev.id.toLowerCase().includes(search) ||
        ev.eventType.toLowerCase().includes(search) ||
        ev.idempotencyKey.toLowerCase().includes(search) ||
        ev.endpointSlug.toLowerCase().includes(search),
    );
  }

  const offset = Math.max(0, params.offset ?? 0);
  const limit = Math.max(1, params.limit ?? 50);
  const sliced = filtered.slice(offset, offset + limit).map(toSummaryDto);

  return {
    items: sliced,
    total: filtered.length,
    metrics,
  };
}

export async function fetchEventDetail(
  eventId: string,
  signal?: AbortSignal,
): Promise<WebhookEventDetailDto> {
  assertNotAborted(signal);
  const state = loadState();
  const found = state.events.find((ev) => ev.id === eventId);
  if (!found) {
    throw new ApiError(404, 'Event not found');
  }
  return deepClone({
    ...found,
    endpoint: {
      ...found.endpoint,
      signingSecretRevealed: null,
    },
  });
}

export async function replayEvent(
  eventId: string,
  body?: ReplayRequestDto,
): Promise<WebhookEventDetailDto> {
  const state = loadState();
  const found = state.events.find((ev) => ev.id === eventId);
  if (!found) {
    throw new ApiError(404, 'Event not found');
  }

  if (found.status === 'REJECTED_SIGNATURE') {
    throw new ApiError(422, 'Cannot replay events with rejected HMAC signatures');
  }
  if (found.status === 'PROCESSING' || found.status === 'PENDING') {
    throw new ApiError(
      409,
      `Event is currently ${found.status} and cannot be replayed right now`,
    );
  }

  if (body?.overridePayload !== undefined) {
    found.transformedPayload = deepClone(body.overridePayload);
    found.hasPayloadOverride = true;
  }

  const nowIso = new Date().toISOString();
  const payloadToSend = deepClone(found.transformedPayload ?? found.rawPayload);
  const nextAttemptNumber = found.attempts.length + 1;
  const attempt: DeliveryAttemptDto = {
    id: state.nextAttemptId,
    eventId: found.id,
    attemptNumber: nextAttemptNumber,
    celeryTaskId: generateUuid(),
    triggerSource: 'MANUAL_REPLAY',
    requestPayload: payloadToSend,
    responseStatus: 200,
    responseBody: JSON.stringify({ status: 'accepted', replayed: true }),
    latencyMs: 42,
    errorMessage: null,
    attemptedAt: nowIso,
  };
  state.nextAttemptId += 1;

  found.attempts.push(attempt);
  found.attemptCount = found.attempts.length;
  found.status = 'DELIVERED';
  found.deliveredAt = nowIso;
  found.nextRetryAt = null;
  found.lastHttpStatus = 200;
  found.lastLatencyMs = 42;
  found.lastError = null;
  found.updatedAt = nowIso;

  saveState(state);
  return deepClone(found);
}

export async function emitSimulatedWebhook(
  payload: SimulatorEmitRequestDto,
): Promise<SimulatorEmitResponseDto> {
  const state = loadState();
  const endpoint = state.endpoints.find((ep) => ep.slug === payload.endpointSlug);
  if (!endpoint) {
    throw new ApiError(404, 'Endpoint not found');
  }
  if (!endpoint.isActive) {
    throw new ApiError(403, 'Endpoint is inactive');
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const eventId = generateUuid();
  const eventType = payload.eventType.trim() || 'webhook.simulated';
  const idempotencyKey = makeProviderIdempotencyKey(endpoint.providerType);
  const rawPayload: Record<string, unknown> = payload.customPayload
    ? deepClone(payload.customPayload)
    : { eventType, simulated: true };

  const signature = `sha256=${randomHex(64)}`;
  const requestHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': `RelayDock-Simulator/${endpoint.providerType}-1.0`,
    'X-Idempotency-Key': idempotencyKey,
    'X-RelayDock-Event-Type': eventType,
    'X-RelayDock-Sim-Behavior': payload.behaviorMode,
    'X-RelayDock-Signature': signature,
  };

  const baseEvent: WebhookEventDetailDto = {
    id: eventId,
    endpointId: endpoint.id,
    endpointSlug: endpoint.slug,
    endpointName: endpoint.name,
    providerType: endpoint.providerType,
    maxRetries: endpoint.maxRetries,
    idempotencyKey,
    eventType,
    signatureValid: true,
    status: 'PENDING',
    attemptCount: 0,
    nextRetryAt: null,
    deliveredAt: null,
    lastHttpStatus: null,
    lastLatencyMs: null,
    lastError: null,
    hasPayloadOverride: false,
    receivedAt: nowIso,
    updatedAt: nowIso,
    endpoint: { ...endpoint, signingSecretRevealed: null },
    requestHeaders,
    rawPayload,
    transformedPayload: null,
    attempts: [],
  };

  if (payload.behaviorMode === 'invalid_signature') {
    baseEvent.status = 'REJECTED_SIGNATURE';
    baseEvent.signatureValid = false;
    baseEvent.lastError = 'HMAC-SHA256 signature mismatch';
  } else if (payload.behaviorMode === 'healthy_200') {
    const attempt: DeliveryAttemptDto = {
      id: state.nextAttemptId,
      eventId,
      attemptNumber: 1,
      celeryTaskId: generateUuid(),
      triggerSource: 'AUTO_INGEST',
      requestPayload: deepClone(rawPayload),
      responseStatus: 200,
      responseBody: JSON.stringify({
        ok: true,
        behavior: 'healthy_200',
        attempt: 1,
      }),
      latencyMs: 44,
      errorMessage: null,
      attemptedAt: nowIso,
    };
    state.nextAttemptId += 1;

    baseEvent.attempts.push(attempt);
    baseEvent.attemptCount = 1;
    baseEvent.status = 'DELIVERED';
    baseEvent.deliveredAt = nowIso;
    baseEvent.lastHttpStatus = 200;
    baseEvent.lastLatencyMs = 44;
  } else if (payload.behaviorMode === 'flaky_recover_on_3') {
    const taskUuid = generateUuid();
    const attempt1: DeliveryAttemptDto = {
      id: state.nextAttemptId,
      eventId,
      attemptNumber: 1,
      celeryTaskId: taskUuid,
      triggerSource: 'AUTO_INGEST',
      requestPayload: deepClone(rawPayload),
      responseStatus: 503,
      responseBody: JSON.stringify({
        ok: false,
        error: 'Simulated upstream 503',
        attempt: 1,
      }),
      latencyMs: 54,
      errorMessage: 'Upstream returned HTTP 503',
      attemptedAt: nowIso,
    };
    state.nextAttemptId += 1;

    baseEvent.attempts.push(attempt1);
    baseEvent.attemptCount = 1;
    baseEvent.status = 'RETRYING';
    baseEvent.nextRetryAt = new Date(nowMs + 2000).toISOString();
    baseEvent.lastHttpStatus = 503;
    baseEvent.lastLatencyMs = 54;
    baseEvent.lastError = 'Upstream returned HTTP 503';

    scheduleTimer(() => {
      const s2 = loadState();
      const ev2 = s2.events.find((e) => e.id === eventId);
      if (!ev2 || ev2.status !== 'RETRYING' || ev2.attemptCount !== 1) return;

      const t2Ms = Date.now();
      const t2Iso = new Date(t2Ms).toISOString();
      const attempt2: DeliveryAttemptDto = {
        id: s2.nextAttemptId,
        eventId,
        attemptNumber: 2,
        celeryTaskId: taskUuid,
        triggerSource: 'CELERY_RETRY',
        requestPayload: deepClone(ev2.transformedPayload ?? ev2.rawPayload),
        responseStatus: 503,
        responseBody: JSON.stringify({
          ok: false,
          error: 'Simulated upstream 503',
          attempt: 2,
        }),
        latencyMs: 58,
        errorMessage: 'Upstream returned HTTP 503',
        attemptedAt: t2Iso,
      };
      s2.nextAttemptId += 1;

      ev2.attempts.push(attempt2);
      ev2.attemptCount = 2;
      ev2.nextRetryAt = new Date(t2Ms + 4000).toISOString();
      ev2.lastHttpStatus = 503;
      ev2.lastLatencyMs = 58;
      ev2.lastError = 'Upstream returned HTTP 503';
      ev2.updatedAt = t2Iso;
      saveState(s2);
    }, 2000);

    scheduleTimer(() => {
      const s3 = loadState();
      const ev3 = s3.events.find((e) => e.id === eventId);
      if (!ev3 || ev3.status !== 'RETRYING') return;

      const t3Iso = new Date().toISOString();
      const attempt3: DeliveryAttemptDto = {
        id: s3.nextAttemptId,
        eventId,
        attemptNumber: ev3.attempts.length + 1,
        celeryTaskId: taskUuid,
        triggerSource: 'CELERY_RETRY',
        requestPayload: deepClone(ev3.transformedPayload ?? ev3.rawPayload),
        responseStatus: 200,
        responseBody: JSON.stringify({
          ok: true,
          behavior: 'flaky_recover_on_3',
          attempt: 3,
        }),
        latencyMs: 47,
        errorMessage: null,
        attemptedAt: t3Iso,
      };
      s3.nextAttemptId += 1;

      ev3.attempts.push(attempt3);
      ev3.attemptCount = ev3.attempts.length;
      ev3.status = 'DELIVERED';
      ev3.deliveredAt = t3Iso;
      ev3.nextRetryAt = null;
      ev3.lastHttpStatus = 200;
      ev3.lastLatencyMs = 47;
      ev3.lastError = null;
      ev3.updatedAt = t3Iso;
      saveState(s3);
    }, 5500);
  } else {
    const isTimeout = payload.behaviorMode === 'slow_timeout';
    const totalAttempts = Math.max(1, endpoint.maxRetries);
    const taskUuid = generateUuid();
    const httpCode = isTimeout ? 504 : 500;
    const latency = isTimeout ? Math.max(5000, endpoint.timeoutMs) : 71;
    const errText = isTimeout
      ? `Timeout after ${Math.max(5000, endpoint.timeoutMs)}ms`
      : 'Upstream returned HTTP 500';
    const bodyText = isTimeout
      ? JSON.stringify({ ok: false, error: 'Simulated upstream gateway timeout' })
      : JSON.stringify({ ok: false, error: 'Simulated permanent 500' });

    for (let num = 1; num <= totalAttempts; num += 1) {
      const attIso = new Date(
        nowMs - (totalAttempts - num) * 1000,
      ).toISOString();
      baseEvent.attempts.push({
        id: state.nextAttemptId,
        eventId,
        attemptNumber: num,
        celeryTaskId: taskUuid,
        triggerSource: num === 1 ? 'AUTO_INGEST' : 'CELERY_RETRY',
        requestPayload: deepClone(rawPayload),
        responseStatus: httpCode,
        responseBody: bodyText,
        latencyMs: latency,
        errorMessage: errText,
        attemptedAt: attIso,
      });
      state.nextAttemptId += 1;
    }

    baseEvent.attemptCount = totalAttempts;
    baseEvent.status = 'DEAD_LETTER';
    baseEvent.nextRetryAt = null;
    baseEvent.lastHttpStatus = httpCode;
    baseEvent.lastLatencyMs = latency;
    baseEvent.lastError = errText;
  }

  state.events.unshift(baseEvent);
  saveState(state);

  return {
    eventId,
    status: baseEvent.status,
  };
}
