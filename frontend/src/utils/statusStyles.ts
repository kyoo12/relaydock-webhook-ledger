import type { EventStatus, TriggerSource } from '../types';

export interface StatusStyle {
  label: string;
  pillClass: string;
  dotClass: string;
}

export const EVENT_STATUS_STYLES: Record<EventStatus, StatusStyle> = {
  DELIVERED: {
    label: 'DELIVERED',
    pillClass: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
    dotClass: 'bg-emerald-400',
  },
  RETRYING: {
    label: 'RETRYING',
    pillClass: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
    dotClass: 'bg-amber-400 animate-pulse',
  },
  DEAD_LETTER: {
    label: 'DEAD_LETTER',
    pillClass: 'bg-rose-500/10 text-rose-400 border-rose-500/30',
    dotClass: 'bg-rose-400',
  },
  REJECTED_SIGNATURE: {
    label: 'REJECTED_SIG',
    pillClass: 'bg-rose-950/60 text-rose-300 border-rose-500/40',
    dotClass: 'bg-rose-500',
  },
  PENDING: {
    label: 'PENDING',
    pillClass: 'bg-sky-500/10 text-sky-400 border-sky-500/30',
    dotClass: 'bg-sky-400',
  },
  PROCESSING: {
    label: 'PROCESSING',
    pillClass: 'bg-violet-500/10 text-violet-400 border-violet-500/30',
    dotClass: 'bg-violet-400 animate-ping',
  },
};

export const TRIGGER_SOURCE_STYLES: Record<
  TriggerSource,
  { label: string; badgeClass: string }
> = {
  AUTO_INGEST: {
    label: 'AUTO_INGEST',
    badgeClass: 'bg-sky-500/10 text-sky-300 border-sky-500/30',
  },
  CELERY_RETRY: {
    label: 'CELERY_RETRY',
    badgeClass: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  },
  MANUAL_REPLAY: {
    label: 'MANUAL_REPLAY',
    badgeClass: 'bg-violet-500/10 text-violet-300 border-violet-500/30',
  },
};

export function getHttpStatusClass(code: number | null): string {
  if (code === null) {
    return 'text-zinc-500';
  }
  if (code >= 200 && code < 300) {
    return 'text-emerald-400';
  }
  if (code >= 500) {
    return 'text-rose-400';
  }
  if (code >= 400) {
    return 'text-amber-400';
  }
  return 'text-sky-400';
}

export function getLatencyBarColor(latencyMs: number | null): string {
  if (latencyMs === null) {
    return 'bg-zinc-700';
  }
  if (latencyMs < 250) {
    return 'bg-emerald-500';
  }
  if (latencyMs < 1500) {
    return 'bg-amber-500';
  }
  return 'bg-rose-500';
}

export function getProviderBadgeClass(providerType: string): string {
  switch (providerType.toLowerCase()) {
    case 'mollie':
      return 'bg-sky-500/10 text-sky-300 border-sky-500/25';
    case 'hubspot':
      return 'bg-amber-500/10 text-amber-300 border-amber-500/25';
    case 'exact':
      return 'bg-violet-500/10 text-violet-300 border-violet-500/25';
    case 'stripe':
      return 'bg-indigo-500/10 text-indigo-300 border-indigo-500/25';
    default:
      return 'bg-zinc-800 text-zinc-300 border-zinc-700';
  }
}
