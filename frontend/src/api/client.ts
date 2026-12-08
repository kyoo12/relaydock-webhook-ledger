import type {
  CreateEndpointRequestDto,
  EndpointDto,
  EndpointsListResponseDto,
  EventQueryParams,
  EventsListResponseDto,
  HealthResponseDto,
  ReplayRequestDto,
  SimulatorEmitRequestDto,
  SimulatorEmitResponseDto,
  UpdateEndpointRequestDto,
  WebhookEventDetailDto,
} from '../types';

export const IS_DEMO_SANDBOX = import.meta.env.VITE_DEMO_SANDBOX === 'true';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

type DemoSandboxModule = typeof import('../demo/demoSandbox');
let sandboxModulePromise: Promise<DemoSandboxModule> | null = null;

function loadDemoSandbox(): Promise<DemoSandboxModule> {
  if (!sandboxModulePromise) {
    sandboxModulePromise = import('../demo/demoSandbox');
  }
  return sandboxModulePromise;
}

export async function resetDemoSandboxData(): Promise<void> {
  if (import.meta.env.VITE_DEMO_SANDBOX === 'true') {
    const mod = await loadDemoSandbox();
    mod.resetDemoSandbox();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const text = await response.text();
  let parsed: unknown = null;

  if (text.trim().length > 0) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      if (!response.ok) {
        throw new ApiError(response.status, `HTTP ${response.status}: ${text.slice(0, 200)}`);
      }
      throw new ApiError(response.status, 'Invalid JSON response from server');
    }
  }

  if (!response.ok) {
    const serverMsg =
      isRecord(parsed) && typeof parsed['error'] === 'string'
        ? parsed['error']
        : `Request failed with status ${response.status}`;
    throw new ApiError(response.status, serverMsg);
  }

  return parsed as T;
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponseDto> {
  if (import.meta.env.VITE_DEMO_SANDBOX === 'true') {
    const mod = await loadDemoSandbox();
    return mod.fetchHealth(signal);
  }
  return requestJson<HealthResponseDto>('/api/v1/health', { signal });
}

export async function fetchEvents(
  params: EventQueryParams = {},
  signal?: AbortSignal,
): Promise<EventsListResponseDto> {
  if (import.meta.env.VITE_DEMO_SANDBOX === 'true') {
    const mod = await loadDemoSandbox();
    return mod.fetchEvents(params, signal);
  }

  const qs = new URLSearchParams();
  if (params.status && params.status !== 'ALL') {
    qs.set('status', params.status);
  }
  if (params.endpointSlug) {
    qs.set('endpointSlug', params.endpointSlug);
  }
  if (params.search && params.search.trim().length > 0) {
    qs.set('search', params.search.trim());
  }
  if (params.limit !== undefined) {
    qs.set('limit', String(params.limit));
  }
  if (params.offset !== undefined) {
    qs.set('offset', String(params.offset));
  }

  const query = qs.toString();
  return requestJson<EventsListResponseDto>(
    query.length > 0 ? `/api/v1/events?${query}` : '/api/v1/events',
    { signal },
  );
}

export async function fetchEventDetail(
  eventId: string,
  signal?: AbortSignal,
): Promise<WebhookEventDetailDto> {
  if (import.meta.env.VITE_DEMO_SANDBOX === 'true') {
    const mod = await loadDemoSandbox();
    return mod.fetchEventDetail(eventId, signal);
  }
  return requestJson<WebhookEventDetailDto>(
    `/api/v1/events/${encodeURIComponent(eventId)}`,
    { signal },
  );
}

export async function replayEvent(
  eventId: string,
  body?: ReplayRequestDto,
): Promise<WebhookEventDetailDto> {
  if (import.meta.env.VITE_DEMO_SANDBOX === 'true') {
    const mod = await loadDemoSandbox();
    return mod.replayEvent(eventId, body);
  }
  return requestJson<WebhookEventDetailDto>(
    `/api/v1/events/${encodeURIComponent(eventId)}/replay`,
    {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    },
  );
}

export async function fetchEndpoints(signal?: AbortSignal): Promise<EndpointsListResponseDto> {
  if (import.meta.env.VITE_DEMO_SANDBOX === 'true') {
    const mod = await loadDemoSandbox();
    return mod.fetchEndpoints(signal);
  }
  return requestJson<EndpointsListResponseDto>('/api/v1/endpoints', { signal });
}

export async function createEndpoint(payload: CreateEndpointRequestDto): Promise<EndpointDto> {
  if (import.meta.env.VITE_DEMO_SANDBOX === 'true') {
    const mod = await loadDemoSandbox();
    return mod.createEndpoint(payload);
  }
  return requestJson<EndpointDto>('/api/v1/endpoints', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateEndpoint(
  endpointId: number,
  payload: UpdateEndpointRequestDto,
): Promise<EndpointDto> {
  if (import.meta.env.VITE_DEMO_SANDBOX === 'true') {
    const mod = await loadDemoSandbox();
    return mod.updateEndpoint(endpointId, payload);
  }
  return requestJson<EndpointDto>(`/api/v1/endpoints/${endpointId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function emitSimulatedWebhook(
  payload: SimulatorEmitRequestDto,
): Promise<SimulatorEmitResponseDto> {
  if (import.meta.env.VITE_DEMO_SANDBOX === 'true') {
    const mod = await loadDemoSandbox();
    return mod.emitSimulatedWebhook(payload);
  }
  return requestJson<SimulatorEmitResponseDto>('/api/v1/simulator/emit', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
