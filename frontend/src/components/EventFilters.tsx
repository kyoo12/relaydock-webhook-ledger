import { RotateCcw, Search, X } from 'lucide-react';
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
  onResetFilters: () => void;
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
  onResetFilters,
}: EventFiltersProps) {
  const hasNonDefaultFilter =
    statusFilter !== 'ALL' || endpointSlug !== '' || searchQuery.trim().length > 0;

  return (
    <div className="brutal-panel flex flex-col gap-3 p-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Status filter">
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onStatusChange(tab.value)}
              className={
                active
                  ? 'border-2 border-[#0F0F0F] bg-[#0F0F0F] px-2.5 py-1 font-mono text-[11px] font-bold text-[#FFD43B] shadow-none translate-x-[2px] translate-y-[2px] rounded-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F0F0F]'
                  : 'brutal-btn-sm bg-white px-2.5 py-1 text-[11px] text-[#0F0F0F] hover:bg-[#FAF7EE]'
              }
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
          className="brutal-input h-8 max-w-full px-2.5 font-mono text-xs font-medium"
        >
          <option value="">All Pipelines ({endpoints.length})</option>
          {endpoints.map((ep) => (
            <option key={ep.id} value={ep.slug}>
              {ep.slug} ({ep.providerType})
            </option>
          ))}
        </select>

        <div className="relative flex-1 sm:w-64 sm:flex-none">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#0F0F0F]/70" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search UUID, eventType, key..."
            className="brutal-input h-8 w-full pl-8 pr-7 font-mono text-xs"
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#0F0F0F]/70 hover:text-[#0F0F0F]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {hasNonDefaultFilter && (
          <button
            type="button"
            onClick={onResetFilters}
            className="brutal-btn-sm inline-flex h-8 items-center gap-1 bg-[#EAE4D3] px-2.5 text-[11px] text-[#0F0F0F] hover:bg-[#FFD43B]"
          >
            <RotateCcw className="h-3 w-3" />
            <span>RESET</span>
          </button>
        )}

        <span className="border-2 border-[#0F0F0F] bg-[#EAE4D3] px-2.5 py-1 font-mono text-[11px] font-bold text-[#0F0F0F] tabular-nums">
          {totalMatched} MATCHED
        </span>
      </div>
    </div>
  );
}
