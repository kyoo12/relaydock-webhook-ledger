import type { EventStatus, TriggerSource } from '../types';

export interface StatusStyle {
  label: string;
  pillClass: string;
  dotClass: string;
}

export const EVENT_STATUS_STYLES: Record<EventStatus, StatusStyle> = {
  DELIVERED: {
    label: 'DELIVERED',
    pillClass: 'bg-[#2EE59D] text-[#0F0F0F] border-2 border-[#0F0F0F]',
    dotClass: 'bg-[#0F0F0F]',
  },
  RETRYING: {
    label: 'RETRYING',
    pillClass: 'bg-[#FFD43B] text-[#0F0F0F] border-2 border-[#0F0F0F]',
    dotClass: 'bg-[#0F0F0F] animate-pulse',
  },
  DEAD_LETTER: {
    label: 'DEAD_LETTER',
    pillClass: 'bg-[#FF6B6B] text-[#0F0F0F] border-2 border-[#0F0F0F]',
    dotClass: 'bg-[#0F0F0F]',
  },
  REJECTED_SIGNATURE: {
    label: 'REJECTED_SIG',
    pillClass: 'bg-[#C4B5FD] text-[#0F0F0F] border-2 border-[#0F0F0F]',
    dotClass: 'bg-[#0F0F0F]',
  },
  PENDING: {
    label: 'PENDING',
    pillClass: 'bg-[#38BDF8] text-[#0F0F0F] border-2 border-[#0F0F0F]',
    dotClass: 'bg-[#0F0F0F]',
  },
  PROCESSING: {
    label: 'PROCESSING',
    pillClass: 'bg-[#38BDF8] text-[#0F0F0F] border-2 border-[#0F0F0F]',
    dotClass: 'bg-[#0F0F0F] animate-ping',
  },
};

export const TRIGGER_SOURCE_STYLES: Record<
  TriggerSource,
  { label: string; badgeClass: string }
> = {
  AUTO_INGEST: {
    label: 'AUTO_INGEST',
    badgeClass: 'bg-[#EAE4D3] text-[#0F0F0F] border-2 border-[#0F0F0F]',
  },
  CELERY_RETRY: {
    label: 'CELERY_RETRY',
    badgeClass: 'bg-[#FFD43B] text-[#0F0F0F] border-2 border-[#0F0F0F]',
  },
  MANUAL_REPLAY: {
    label: 'MANUAL_REPLAY',
    badgeClass: 'bg-[#38BDF8] text-[#0F0F0F] border-2 border-[#0F0F0F]',
  },
};

export function getHttpStatusClass(code: number | null): string {
  if (code === null) {
    return 'bg-[#EAE4D3] text-[#0F0F0F] border-2 border-[#0F0F0F]';
  }
  if (code >= 200 && code < 300) {
    return 'bg-[#2EE59D] text-[#0F0F0F] border-2 border-[#0F0F0F]';
  }
  if (code === 401 || code === 403) {
    return 'bg-[#C4B5FD] text-[#0F0F0F] border-2 border-[#0F0F0F]';
  }
  if (code >= 500) {
    return 'bg-[#FF6B6B] text-[#0F0F0F] border-2 border-[#0F0F0F]';
  }
  if (code >= 400) {
    return 'bg-[#FFD43B] text-[#0F0F0F] border-2 border-[#0F0F0F]';
  }
  return 'bg-[#38BDF8] text-[#0F0F0F] border-2 border-[#0F0F0F]';
}

export function getLatencyBarColor(latencyMs: number | null): string {
  if (latencyMs === null) {
    return 'bg-[#EAE4D3]';
  }
  if (latencyMs < 250) {
    return 'bg-[#2EE59D]';
  }
  if (latencyMs < 1500) {
    return 'bg-[#FFD43B]';
  }
  return 'bg-[#FF6B6B]';
}

export function getProviderBadgeClass(providerType: string): string {
  switch (providerType.toLowerCase()) {
    case 'mollie':
      return 'bg-white text-[#0F0F0F] border-2 border-[#0F0F0F] font-mono font-semibold uppercase';
    case 'hubspot':
      return 'bg-[#EAE4D3] text-[#0F0F0F] border-2 border-[#0F0F0F] font-mono font-semibold uppercase';
    case 'exact':
      return 'bg-white text-[#0F0F0F] border-2 border-[#0F0F0F] font-mono font-semibold uppercase';
    case 'stripe':
      return 'bg-[#EAE4D3] text-[#0F0F0F] border-2 border-[#0F0F0F] font-mono font-semibold uppercase';
    default:
      return 'bg-[#EAE4D3] text-[#0F0F0F] border-2 border-[#0F0F0F] font-mono font-semibold uppercase';
  }
}
