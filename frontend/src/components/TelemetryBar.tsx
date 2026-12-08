import {
  Cpu,
  Database,
  Pause,
  Play,
  Plus,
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

function RelayCircuitEmblem() {
  return (
    <div
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center border-2 border-[#0F0F0F] bg-[#FFD43B] shadow-brutal-xs"
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <rect
          x="2.5"
          y="2.5"
          width="6"
          height="6"
          fill="#0F0F0F"
          stroke="#0F0F0F"
          strokeWidth="2"
        />
        <rect
          x="15.5"
          y="15.5"
          width="6"
          height="6"
          fill="#2EE59D"
          stroke="#0F0F0F"
          strokeWidth="2"
        />
        <path
          d="M8.5 5.5H15.5V12H8.5V18.5H15.5"
          stroke="#0F0F0F"
          strokeWidth="2.2"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
        <rect x="13.5" y="10" width="4" height="4" fill="#0F0F0F" />
      </svg>
    </div>
  );
}

function HardwareStatusStamp({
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
  const ledClass =
    healthy === null
      ? 'bg-[#FFF3B0]'
      : healthy
        ? 'bg-[#2EE59D]'
        : 'bg-[#FF6B6B] animate-pulse';

  return (
    <div className="inline-flex items-center gap-1.5 border-2 border-[#0F0F0F] bg-[#EAE4D3] px-2 py-1 font-mono text-[11px] font-semibold text-[#0F0F0F] tabular-nums">
      <span className={`h-2 w-2 shrink-0 border border-[#0F0F0F] ${ledClass}`} />
      <span className="text-[#0F0F0F]">{icon}</span>
      <span className="uppercase tracking-tight">{label}</span>
      <span className="border-l border-[#0F0F0F]/40 pl-1.5 font-bold">{detail}</span>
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
    <header className="sticky top-0 z-30 border-b-[3px] border-[#0F0F0F] bg-white">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <RelayCircuitEmblem />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-xl font-black uppercase tracking-tight text-[#0F0F0F]">
                  RELAYDOCK
                </h1>
                <span className="border-2 border-[#0F0F0F] bg-[#EAE4D3] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0F0F0F]">
                  WEBHOOK FLIGHT RECORDER
                </span>
                {overallStatus === 'degraded' && (
                  <span className="border-2 border-[#0F0F0F] bg-[#FF6B6B] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#0F0F0F]">
                    DEGRADED
                  </span>
                )}
              </div>
              <p className="mt-0.5 font-mono text-[11px] font-medium text-[#0F0F0F]/75 tabular-nums">
                {health
                  ? `TELEMETRY SYNC // ${formatUtcTimestamp(health.timestamp)}`
                  : healthError
                    ? `TELEMETRY FAULT // ${healthError}`
                    : 'CONNECTING TO CONTROL PLANE...'}
              </p>
            </div>
          </div>

          <div className="hidden items-center gap-1.5 xl:flex">
            <HardwareStatusStamp
              label="MYSQL 8.0"
              detail={health ? (health.mysql ? 'UP' : 'DOWN') : '...'}
              healthy={health ? health.mysql : null}
              icon={<Database className="h-3.5 w-3.5" />}
            />
            <HardwareStatusStamp
              label="REDIS 7"
              detail={health ? (health.redis ? 'UP' : 'DOWN') : '...'}
              healthy={health ? health.redis : null}
              icon={<Server className="h-3.5 w-3.5" />}
            />
            <HardwareStatusStamp
              label="WORKERS"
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
            className={
              isLivePolling
                ? 'inline-flex items-center gap-1.5 border-2 border-[#0F0F0F] bg-[#2EE59D] px-2.5 py-1.5 font-mono text-xs font-semibold text-[#0F0F0F] tabular-nums shadow-none translate-x-[2px] translate-y-[2px] rounded-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F0F0F]'
                : 'brutal-btn-sm inline-flex items-center gap-1.5 bg-white px-2.5 py-1.5 text-xs text-[#0F0F0F] tabular-nums'
            }
            title="Toggle 3-second live polling"
          >
            {isLivePolling ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                <span>LIVE 3S</span>
                <span className="h-2 w-2 border border-[#0F0F0F] bg-[#0F0F0F] animate-pulse" />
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
            aria-label="Sync telemetry now"
            className="brutal-btn-sm inline-flex items-center gap-1.5 bg-white px-2.5 py-1.5 text-xs text-[#0F0F0F] hover:bg-[#FAF7EE]"
            title="Refresh telemetry and events now"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span className="hidden 2xl:inline">SYNC</span>
          </button>

          <button
            type="button"
            onClick={onOpenPipelines}
            className="brutal-btn inline-flex items-center gap-1.5 bg-white px-3 py-1.5 text-xs uppercase tracking-wide text-[#0F0F0F] hover:bg-[#FAF7EE]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>PIPELINES</span>
          </button>

          <button
            type="button"
            onClick={onOpenSimulator}
            className="brutal-btn inline-flex items-center gap-1.5 bg-[#FFD43B] px-3 py-1.5 font-display text-xs font-extrabold uppercase tracking-wide text-[#0F0F0F] hover:bg-[#FFE066]"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            <span>SIMULATE WEBHOOK</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t-2 border-[#0F0F0F] bg-[#FAF7EE] px-4 py-1.5 xl:hidden">
        <HardwareStatusStamp
          label="MYSQL 8.0"
          detail={health ? (health.mysql ? 'UP' : 'DOWN') : '...'}
          healthy={health ? health.mysql : null}
          icon={<Database className="h-3 w-3" />}
        />
        <HardwareStatusStamp
          label="REDIS 7"
          detail={health ? (health.redis ? 'UP' : 'DOWN') : '...'}
          healthy={health ? health.redis : null}
          icon={<Server className="h-3 w-3" />}
        />
        <HardwareStatusStamp
          label="WORKERS"
          detail={health ? `${health.celeryWorkers} ACTIVE` : '...'}
          healthy={health ? health.celeryWorkers >= 1 : null}
          icon={<Cpu className="h-3 w-3" />}
        />
      </div>
    </header>
  );
}
