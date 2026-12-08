export type EventStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'DELIVERED'
  | 'RETRYING'
  | 'DEAD_LETTER'
  | 'REJECTED_SIGNATURE';

export type TriggerSource = 'AUTO_INGEST' | 'CELERY_RETRY' | 'MANUAL_REPLAY';

export type ProviderType = 'mollie' | 'hubspot' | 'exact' | 'stripe' | 'generic';

export type SimulatorBehaviorMode =
  | 'healthy_200'
  | 'flaky_recover_on_3'
  | 'permanent_500_dlq'
  | 'slow_timeout'
  | 'invalid_signature';

export interface EndpointDto {
  id: number;
  slug: string;
  name: string;
  providerType: string;
  signingSecretMasked: string;
  signingSecretRevealed?: string | null;
  targetUrl: string;
  maxRetries: number;
  timeoutMs: number;
  isActive: boolean;
  createdAt: string;
}

export interface DeliveryAttemptDto {
  id: number;
  eventId: string;
  attemptNumber: number;
  celeryTaskId: string | null;
  triggerSource: TriggerSource;
  requestPayload: Record<string, unknown>;
  responseStatus: number | null;
  responseBody: string | null;
  latencyMs: number;
  errorMessage: string | null;
  attemptedAt: string;
}

export interface WebhookEventSummaryDto {
  id: string;
  endpointId: number;
  endpointSlug: string;
  endpointName: string;
  providerType: string;
  maxRetries: number;
  idempotencyKey: string;
  eventType: string;
  signatureValid: boolean;
  status: EventStatus;
  attemptCount: number;
  nextRetryAt: string | null;
  deliveredAt: string | null;
  lastHttpStatus: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  hasPayloadOverride: boolean;
  receivedAt: string;
  updatedAt: string;
}

export interface WebhookEventDetailDto extends WebhookEventSummaryDto {
  endpoint: EndpointDto;
  requestHeaders: Record<string, string>;
  rawPayload: Record<string, unknown>;
  transformedPayload: Record<string, unknown> | null;
  attempts: DeliveryAttemptDto[];
}

export interface EventMetricsDto {
  totalCount: number;
  deliveredCount: number;
  retryingCount: number;
  deadLetterCount: number;
  rejectedCount: number;
  p95LatencyMs: number;
}

export interface EventsListResponseDto {
  items: WebhookEventSummaryDto[];
  total: number;
  metrics: EventMetricsDto;
}

export interface HealthResponseDto {
  status: 'ok' | 'degraded';
  mysql: boolean;
  redis: boolean;
  celeryWorkers: number;
  timestamp: string;
}

export interface ReplayRequestDto {
  overridePayload?: Record<string, unknown>;
}

export interface SimulatorEmitRequestDto {
  endpointSlug: string;
  eventType: string;
  behaviorMode: SimulatorBehaviorMode;
  customPayload?: Record<string, unknown>;
}

export interface SimulatorEmitResponseDto {
  eventId: string;
  status: string;
}

export interface EndpointsListResponseDto {
  items: EndpointDto[];
}

export interface CreateEndpointRequestDto {
  slug: string;
  name: string;
  providerType: ProviderType;
  targetUrl: string;
  signingSecret?: string;
  maxRetries?: number;
  timeoutMs?: number;
  isActive?: boolean;
}

export interface UpdateEndpointRequestDto {
  name?: string;
  providerType?: ProviderType;
  targetUrl?: string;
  maxRetries?: number;
  timeoutMs?: number;
  isActive?: boolean;
  rotateSecret?: boolean;
  signingSecret?: string;
}

export interface EventQueryParams {
  status?: EventStatus | 'ALL';
  endpointSlug?: string;
  search?: string;
  limit?: number;
  offset?: number;
}
