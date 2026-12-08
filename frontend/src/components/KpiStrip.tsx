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
  stampCode: string;
  value: string;
  sublabel: string;
  bandBgClass: string;
  icon: React.ReactNode;
}

export function KpiStrip({ metrics, scopedEndpointSlug }: KpiStripProps) {
  const deliveryRate =
    metrics.totalCount > 0
      ? Math.round((metrics.deliveredCount / metrics.totalCount) * 100)
      : 0;

  const cards: KpiCardConfig[] = [
    {
      stampCode: '01 // INGESTED',
      value: metrics.totalCount.toLocaleString(),
      sublabel: scopedEndpointSlug ? `SCOPE: ${scopedEndpointSlug}` : 'ALL PIPELINES (90D)',
      bandBgClass: 'bg-[#EAE4D3]',
      icon: <Layers className="h-4 w-4 text-[#0F0F0F]" />,
    },
    {
      stampCode: '02 // DELIVERED',
      value: metrics.deliveredCount.toLocaleString(),
      sublabel: `${deliveryRate}% DELIVERY RATE`,
      bandBgClass: 'bg-[#2EE59D]',
      icon: <CheckCircle2 className="h-4 w-4 text-[#0F0F0F]" />,
    },
    {
      stampCode: '03 // RETRYING',
      value: metrics.retryingCount.toLocaleString(),
      sublabel: 'CELERY BACKOFF BUFFER',
      bandBgClass: 'bg-[#FFD43B]',
      icon: <RotateCw className="h-4 w-4 text-[#0F0F0F]" />,
    },
    {
      stampCode: '04 // DEAD-LETTER',
      value: metrics.deadLetterCount.toLocaleString(),
      sublabel: `${metrics.rejectedCount} SIG REJECTED`,
      bandBgClass: 'bg-[#FF6B6B]',
      icon: <AlertOctagon className="h-4 w-4 text-[#0F0F0F]" />,
    },
    {
      stampCode: '05 // P95 LATENCY',
      value: `${metrics.p95LatencyMs.toLocaleString()} ms`,
      sublabel: 'DOWNSTREAM HTTP P95',
      bandBgClass: 'bg-[#38BDF8]',
      icon: <Gauge className="h-4 w-4 text-[#0F0F0F]" />,
    },
  ];

  return (
    <section
      aria-label="Key Performance Indicators"
      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5"
    >
      {cards.map((card) => (
        <div key={card.stampCode} className="brutal-panel flex flex-col overflow-hidden">
          <div
            className={`flex items-center justify-between border-b-2 border-[#0F0F0F] px-3.5 py-1.5 ${card.bandBgClass}`}
          >
            <span className="font-mono text-[11px] font-bold tracking-wider text-[#0F0F0F]">
              {card.stampCode}
            </span>
            {card.icon}
          </div>
          <div className="px-4 py-3">
            <div className="font-display text-3xl font-black tracking-tight text-[#0F0F0F] tabular-nums">
              {card.value}
            </div>
            <div className="mt-1 truncate font-mono text-[11px] font-semibold uppercase text-[#0F0F0F]/70">
              {card.sublabel}
            </div>
          </div>
        </div>
      ))}
    </section>
  );
}
