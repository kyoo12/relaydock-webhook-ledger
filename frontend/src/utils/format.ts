export function shortId(id: string): string {
  if (id.length <= 13) {
    return id;
  }
  return `${id.slice(0, 8)}…${id.slice(-4)}`;
}

export function formatUtcTimestamp(iso: string | null): string {
  if (!iso) {
    return '—';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const pad = (n: number, width = 2): string => String(n).padStart(width, '0');
  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}.${pad(date.getUTCMilliseconds(), 3)}Z`;
}

export function formatFullUtcDateTime(iso: string | null): string {
  if (!iso) {
    return '—';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toISOString().replace('T', ' ');
}

export function formatRelativeAge(iso: string, nowMs: number): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) {
    return '—';
  }
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) {
    return `${diffSec}s ago`;
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin}m ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return `${diffHr}h ago`;
  }
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function formatCountdown(nextRetryAt: string | null, nowMs: number): string | null {
  if (!nextRetryAt) {
    return null;
  }
  const targetMs = Date.parse(nextRetryAt);
  if (Number.isNaN(targetMs)) {
    return null;
  }
  const diffSec = Math.ceil((targetMs - nowMs) / 1000);
  if (diffSec <= 0) {
    return 'due now';
  }
  if (diffSec < 60) {
    return `in ${diffSec}s`;
  }
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `in ${mins}m ${secs}s`;
}

export function computeLatencyBarPercent(latencyMs: number | null): number {
  if (latencyMs === null || latencyMs <= 0) {
    return 0;
  }
  // Log-like clamped visual scale up to 5000ms
  return Math.min(100, Math.max(6, Math.round((latencyMs / 2500) * 100)));
}

export interface JsonObjectParseResult {
  ok: boolean;
  value: Record<string, unknown> | null;
  error: string | null;
}

export function parseJsonObject(input: string): JsonObjectParseResult {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return { ok: false, value: null, error: 'JSON payload cannot be empty' };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {
        ok: false,
        value: null,
        error: 'Payload root must be a JSON object ({ ... })',
      };
    }
    return { ok: true, value: parsed as Record<string, unknown>, error: null };
  } catch (err) {
    return {
      ok: false,
      value: null,
      error: err instanceof Error ? err.message : 'Invalid JSON syntax',
    };
  }
}

export function prettyJson(obj: Record<string, unknown>): string {
  return JSON.stringify(obj, null, 2);
}
