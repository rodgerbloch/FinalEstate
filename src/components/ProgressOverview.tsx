import { useState } from 'react';
import type { TaskStatusBucket, TaskStatusFilter } from '../types/estate';

export type SimpleChecklistFilter = TaskStatusFilter | 'high_priority';

interface ProgressOverviewProps {
  totalCount: number;
  completedCount: number;
  pastDueCount: number;
  upcomingCount: number;
  outstandingCount: number;
  highPriorityCount?: number;
  activeFilter: SimpleChecklistFilter;
  onSelectFilter: (filter: SimpleChecklistFilter) => void;
  isDraggingTask?: boolean;
  canEdit?: boolean;
  onDropStatus?: (status: TaskStatusBucket) => void;
}

export function ProgressOverview({
  totalCount,
  completedCount,
  pastDueCount,
  upcomingCount,
  highPriorityCount = 0,
  activeFilter,
  onSelectFilter,
  isDraggingTask = false,
  canEdit = false,
  onDropStatus,
}: ProgressOverviewProps) {
  const [dragOverStatus, setDragOverStatus] = useState<TaskStatusBucket | null>(null);
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const filterTabs: Array<{
    id: SimpleChecklistFilter;
    dropBucket?: TaskStatusBucket;
    label: string;
    count: number;
    toneClass?: string;
  }> = [
    { id: 'all', label: 'All Tasks', count: totalCount },
    {
      id: 'high_priority',
      label: 'High Priority',
      count: highPriorityCount,
      toneClass: highPriorityCount > 0 ? 'text-[#B42318]' : undefined,
    },
    {
      id: 'past_due',
      dropBucket: 'past_due',
      label: 'Past Due',
      count: pastDueCount,
      toneClass: pastDueCount > 0 ? 'text-[#B42318]' : undefined,
    },
    {
      id: 'upcoming',
      dropBucket: 'upcoming',
      label: 'Due Soon',
      count: upcomingCount,
      toneClass: upcomingCount > 0 ? 'text-[#B45309]' : undefined,
    },
    {
      id: 'completed',
      dropBucket: 'completed',
      label: 'Completed',
      count: completedCount,
      toneClass: 'text-[#1B5E3A]',
    },
  ];

  return (
    <section
      data-tour="progress-overview"
      aria-label="Checklist progress and quick triage"
      className="bg-white border border-[#E4DFD3] rounded-xl px-5 py-4 space-y-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#1C2420]">
            Estate Checklist
          </h1>
          <p className="text-xs sm:text-sm text-[#56635C] tabular-nums">
            {completedCount} of {totalCount} tasks complete
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="w-28 sm:w-40 h-2 bg-[#EFE9DC] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#1B4332] transition-all duration-300 rounded-full"
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="font-mono text-sm font-semibold text-[#1B4332] tabular-nums">
            {pct}%
          </span>
        </div>
      </div>

      {/* Single Unified Triage Filter Row */}
      <div className="flex items-center gap-1.5 overflow-x-auto pt-1 border-t border-[#EFECE4]">
        {filterTabs.map((item) => {
          const isSelected = activeFilter === item.id;
          const isDragHover =
            Boolean(item.dropBucket) &&
            isDraggingTask &&
            canEdit &&
            dragOverStatus === item.dropBucket;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectFilter(isSelected && item.id !== 'all' ? 'all' : item.id)}
              onDragOver={(e) => {
                if (!canEdit || !isDraggingTask || !item.dropBucket) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverStatus !== item.dropBucket) setDragOverStatus(item.dropBucket);
              }}
              onDragLeave={() => {
                if (item.dropBucket && dragOverStatus === item.dropBucket) {
                  setDragOverStatus(null);
                }
              }}
              onDrop={(e) => {
                if (!canEdit || !isDraggingTask || !item.dropBucket) return;
                e.preventDefault();
                setDragOverStatus(null);
                onDropStatus?.(item.dropBucket);
              }}
              className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isDragHover
                  ? 'bg-[#EAF2EE] text-[#1B4332] border border-dashed border-[#1B4332]'
                  : isSelected
                  ? 'bg-[#1B4332] text-white'
                  : 'text-[#4F5B54] hover:text-[#1C2420] hover:bg-[#F4EFE4]'
              }`}
            >
              <span>{item.label}</span>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  isSelected ? 'text-white/85' : item.toneClass || 'text-[#78827B]'
                }`}
              >
                {item.count}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
