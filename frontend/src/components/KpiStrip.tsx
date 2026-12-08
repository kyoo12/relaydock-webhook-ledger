import {
  AlertOctagon,
  CheckCircle2,
  Gauge,
  Layers,
  RotateCw,
} from 'lucide-react';
import type { EventMetricsDto } from '../types';

interface KpiStripProps {
  metrics: EventMetricsDto;
  scopedEndpointSlug: string;
}

interface KpiCardConfig {
  label: string;
  value: string;
  sublabel: string;
  accentClass: string;
  valueClass: string;
  icon: React.ReactNode;
}

export function KpiStrip({ metrics, scopedEndpointSlug }: KpiStripProps) {
  const deliveryRate =
    metrics.totalCount > 0
      ? Math.round((metrics.deliveredCount / metrics.totalCount) * 100)
      : 0;

  const cards: KpiCardConfig[] = [
    {
      label: 'TOTAL INGESTED',
      value: metrics.totalCount.toLocaleString(),
      sublabel: scopedEndpointSlug ? `scope: ${scopedEndpointSlug}` : 'all pipelines',
      accentClass: 'border-t-zinc-600',
      valueClass: 'text-zinc-100',
      icon: <Layers className="h-4 w-4 text-zinc-400" />,
    },
    {
      label: 'DELIVERED',
      value: metrics.deliveredCount.toLocaleString(),
      sublabel: `${deliveryRate}% success rate`,
      accentClass: 'border-t-emerald-500/70',
      valueClass: 'text-emerald-400',
      icon: <CheckCircle2 className="h-4 w-4 text-emerald-400" />,
    },
    {
      label: 'RETRYING',
      value: metrics.retryingCount.toLocaleString(),
      sublabel: 'scheduled in celery backoff',
      accentClass: 'border-t-amber-500/70',
      valueClass: metrics.retryingCount > 0 ? 'text-amber-400' : 'text-zinc-200',
      icon: <RotateCw className="h-4 w-4 text-amber-400" />,
    },
    {
      label: 'DEAD-LETTER QUEUE',
      value: metrics.deadLetterCount.toLocaleString(),
      sublabel: `${metrics.rejectedCount} sig rejected`,
      accentClass: 'border-t-rose-500/70',
      valueClass: metrics.deadLetterCount > 0 ? 'text-rose-400' : 'text-zinc-200',
      icon: <AlertOctagon className="h-4 w-4 text-rose-400" />,
    },
    {
      label: 'P95 LATENCY',
      value: `${metrics.p95LatencyMs.toLocaleString()} ms`,
      sublabel: 'downstream delivery p95',
      accentClass: 'border-t-sky-500/70',
      valueClass:
        metrics.p95LatencyMs >= 1500
          ? 'text-rose-400'
          : metrics.p95LatencyMs >= 400
            ? 'text-amber-400'
            : 'text-sky-400',
      icon: <Gauge className="h-4 w-4 text-sky-400" />,
    },
  ];

  return (
    <section
      aria-label="Key Performance Indicators"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
    >
      {cards.map((card) => (
        <div
          key={card.label}
          className={`rounded border border-zinc-800 border-t-2 ${card.accentClass} bg-zinc-900/90 px-4 py-3`}
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] font-medium tracking-wider text-zinc-400">
              {card.label}
            </span>
            {card.icon}
          </div>
          <div
            className={`mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums ${card.valueClass}`}
          >
            {card.value}
          </div>
          <div className="mt-1 truncate font-mono text-[11px] text-zinc-500">
            {card.sublabel}
          </div>
        </div>
      ))}
    </section>
  );
}
