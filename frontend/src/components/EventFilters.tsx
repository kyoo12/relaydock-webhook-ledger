import { Search, X } from 'lucide-react';
import type { EndpointDto, EventStatus } from '../types';

export type StatusFilterValue = EventStatus | 'ALL';

const STATUS_TABS: Array<{ value: StatusFilterValue; label: string }> = [
  { value: 'ALL', label: 'ALL' },
  { value: 'DELIVERED', label: 'DELIVERED' },
  { value: 'RETRYING', label: 'RETRYING' },
  { value: 'DEAD_LETTER', label: 'DEAD_LETTER' },
  { value: 'REJECTED_SIGNATURE', label: 'REJECTED_SIGNATURE' },
  { value: 'PENDING', label: 'PENDING' },
];

interface EventFiltersProps {
  statusFilter: StatusFilterValue;
  endpointSlug: string;
  searchQuery: string;
  endpoints: EndpointDto[];
  totalMatched: number;
  onStatusChange: (status: StatusFilterValue) => void;
  onEndpointSlugChange: (slug: string) => void;
  onSearchChange: (search: string) => void;
}

export function EventFilters({
  statusFilter,
  endpointSlug,
  searchQuery,
  endpoints,
  totalMatched,
  onStatusChange,
  onEndpointSlugChange,
  onSearchChange,
}: EventFiltersProps) {
  return (
    <div className="flex flex-col gap-3 rounded border border-zinc-800 bg-zinc-900/90 p-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Status filter">
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onStatusChange(tab.value)}
              className={`rounded border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                active
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Filter by pipeline"
          value={endpointSlug}
          onChange={(e) => onEndpointSlugChange(e.target.value)}
          className="h-8 rounded border border-zinc-800 bg-zinc-950 px-2.5 font-mono text-xs text-zinc-200 focus:border-emerald-500/50 focus:outline-none"
        >
          <option value="">All Pipelines ({endpoints.length})</option>
          {endpoints.map((ep) => (
            <option key={ep.id} value={ep.slug}>
              {ep.slug} ({ep.providerType})
            </option>
          ))}
        </select>

        <div className="relative flex-1 sm:w-64 sm:flex-none">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search UUID, eventType, key..."
            className="h-8 w-full rounded border border-zinc-800 bg-zinc-950 pl-8 pr-7 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-emerald-500/50 focus:outline-none"
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
          {totalMatched} MATCHED
        </span>
      </div>
    </div>
  );
}
