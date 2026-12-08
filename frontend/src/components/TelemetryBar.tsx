import {
  Activity,
  Cpu,
  Database,
  Flame,
  Pause,
  Play,
  RefreshCw,
  Server,
  SlidersHorizontal,
} from 'lucide-react';
import type { HealthResponseDto } from '../types';
import { formatUtcTimestamp } from '../utils/format';

interface TelemetryBarProps {
  health: HealthResponseDto | null;
  healthError: string | null;
  isLivePolling: boolean;
  isRefreshing: boolean;
  onToggleLivePolling: () => void;
  onManualRefresh: () => void;
  onOpenSimulator: () => void;
  onOpenPipelines: () => void;
}

function ServicePill({
  label,
  detail,
  healthy,
  icon,
}: {
  label: string;
  detail: string;
  healthy: boolean | null;
  icon: React.ReactNode;
}) {
  const pillStyle =
    healthy === null
      ? 'border-zinc-800 bg-zinc-900/80 text-zinc-400'
      : healthy
        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
        : 'border-rose-500/40 bg-rose-500/10 text-rose-300';

  const dotStyle =
    healthy === null
      ? 'bg-zinc-500'
      : healthy
        ? 'bg-emerald-400'
        : 'bg-rose-400 animate-pulse';

  return (
    <div
      className={`flex items-center gap-2 rounded border px-2.5 py-1 text-xs font-mono tabular-nums ${pillStyle}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotStyle}`} />
      <span className="text-zinc-400">{icon}</span>
      <span className="font-medium">{label}</span>
      <span className="text-[11px] opacity-85">{detail}</span>
    </div>
  );
}

export function TelemetryBar({
  health,
  healthError,
  isLivePolling,
  isRefreshing,
  onToggleLivePolling,
  onManualRefresh,
  onOpenSimulator,
  onOpenPipelines,
}: TelemetryBarProps) {
  const overallStatus = health?.status ?? (healthError ? 'degraded' : null);

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded border border-zinc-700 bg-zinc-900 text-emerald-400">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-tight text-zinc-100">
                  RELAYDOCK
                </h1>
                <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  FLIGHT RECORDER
                </span>
                {overallStatus && (
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                      overallStatus === 'ok'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                    }`}
                  >
                    {overallStatus === 'ok' ? 'NOMINAL' : 'DEGRADED'}
                  </span>
                )}
              </div>
              <p className="font-mono text-[11px] text-zinc-500 tabular-nums">
                {health
                  ? `TELEMETRY SYNC ${formatUtcTimestamp(health.timestamp)}`
                  : healthError
                    ? `TELEMETRY ERROR: ${healthError}`
                    : 'CONNECTING TO CONTROL PLANE...'}
              </p>
            </div>
          </div>

          <div className="hidden items-center gap-2 xl:flex">
            <ServicePill
              label="MySQL 8.0"
              detail={health ? (health.mysql ? 'UP' : 'DOWN') : '...'}
              healthy={health ? health.mysql : null}
              icon={<Database className="h-3.5 w-3.5" />}
            />
            <ServicePill
              label="Redis 7"
              detail={health ? (health.redis ? 'UP' : 'DOWN') : '...'}
              healthy={health ? health.redis : null}
              icon={<Server className="h-3.5 w-3.5" />}
            />
            <ServicePill
              label="Celery Workers"
              detail={health ? `${health.celeryWorkers} ACTIVE` : '...'}
              healthy={health ? health.celeryWorkers >= 1 : null}
              icon={<Cpu className="h-3.5 w-3.5" />}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleLivePolling}
            aria-pressed={isLivePolling}
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 font-mono text-xs tabular-nums transition-colors ${
              isLivePolling
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15'
                : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
            title="Toggle 3-second live polling"
          >
            {isLivePolling ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                <span>LIVE 3s</span>
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                <span>PAUSED</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onManualRefresh}
            className="inline-flex items-center gap-1.5 rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-300 transition-colors hover:border-zinc-700 hover:bg-zinc-800"
            title="Refresh telemetry and events now"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-sky-400' : ''}`} />
            <span className="hidden sm:inline">SYNC</span>
          </button>

          <button
            type="button"
            onClick={onOpenPipelines}
            className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
            <span>Pipelines</span>
          </button>

          <button
            type="button"
            onClick={onOpenSimulator}
            className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 transition-colors hover:bg-emerald-500/25"
          >
            <Flame className="h-3.5 w-3.5 text-emerald-400" />
            <span>Simulate Webhook</span>
          </button>
        </div>
      </div>

      {/* Compact health strip on smaller viewports */}
      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-900 px-4 py-1.5 xl:hidden">
        <ServicePill
          label="MySQL 8.0"
          detail={health ? (health.mysql ? 'UP' : 'DOWN') : '...'}
          healthy={health ? health.mysql : null}
          icon={<Database className="h-3 w-3" />}
        />
        <ServicePill
          label="Redis 7"
          detail={health ? (health.redis ? 'UP' : 'DOWN') : '...'}
          healthy={health ? health.redis : null}
          icon={<Server className="h-3 w-3" />}
        />
        <ServicePill
          label="Celery"
          detail={health ? `${health.celeryWorkers}` : '...'}
          healthy={health ? health.celeryWorkers >= 1 : null}
          icon={<Cpu className="h-3 w-3" />}
        />
      </div>
    </header>
  );
}
