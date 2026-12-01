import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Columns3,
  Compass,
  FileSpreadsheet,
  GripVertical,
  Landmark,
  List,
  ListTodo,
  Loader2,
  Lock,
  MoreHorizontal,
  Pin,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  TASK_CATEGORIES,
  type EstateTask,
  type StageFilter,
  type TaskCategory,
  type TaskPriority,
  type TaskStatusBucket,
  type VaultDocument,
  type ViewMode,
} from '../types/estate';
import {
  computeTaskStatus,
  formatShortDate,
  getBlockingPrerequisites,
  getTodayIso,
  isTaskBlocked,
} from '../utils/taskHelpers';
import { ProgressOverview, type SimpleChecklistFilter } from './ProgressOverview';
import { CsvTasksModal } from './CsvTasksModal';
import { TaskAnalyticsOverlay } from './TaskAnalyticsOverlay';
import { CashflowProjectionModal } from './CashflowProjectionModal';
import type { CsvImportTaskInput } from '../utils/csvTasks';
import type { CreateTaskInput } from '../services/estateService';
import { getQuickActionTemplates, type QuickTaskTemplate } from '../utils/quickTaskTemplates';

interface TaskWorkspaceProps {
  estateTitle: string;
  principalName: string;
  activeStage: string;
  estateNotes?: string;
  tasks: EstateTask[];
  documents: VaultDocument[];
  selectedTaskId: string | null;
  canEdit: boolean;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (task: EstateTask) => Promise<void>;
  onUpdateTaskPriority?: (task: EstateTask, priority: TaskPriority) => Promise<void>;
  onOpenNewTask: (defaultCategory?: TaskCategory) => void;
  onQuickCreateTask: (input: CreateTaskInput) => Promise<string>;
  onMoveTaskCategory: (task: EstateTask, targetCategory: TaskCategory) => Promise<void>;
  onMoveTaskStatus: (task: EstateTask, targetStatus: TaskStatusBucket) => Promise<void>;
  onImportTasks: (items: CsvImportTaskInput[]) => Promise<number>;
  showTourBanner?: boolean;
  onStartTour: () => void;
  onDismissTourBanner?: () => void;
}

export function TaskWorkspace({
  estateTitle,
  principalName,
  activeStage,
  estateNotes = '',
  tasks,
  documents,
  selectedTaskId,
  canEdit,
  onSelectTask,
  onToggleComplete,
  onUpdateTaskPriority,
  onOpenNewTask,
  onQuickCreateTask,
  onMoveTaskCategory,
  onMoveTaskStatus,
  onImportTasks,
  showTourBanner = false,
  onStartTour,
  onDismissTourBanner,
}: TaskWorkspaceProps) {
  const [activeCategory, setActiveCategory] = useState<'all' | TaskCategory>('all');
  const [activeFilter, setActiveFilter] = useState<SimpleChecklistFilter>('all');
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('buckets');
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedBuckets, setCollapsedBuckets] = useState<Record<string, boolean>>({});

  // Menus & Modals
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [cashflowModalOpen, setCashflowModalOpen] = useState(false);

  const [creatingTemplateKey, setCreatingTemplateKey] = useState<string | null>(null);
  const [quickActionNotice, setQuickActionNotice] = useState<{
    taskId: string;
    title: string;
    isError?: boolean;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const quickAddRef = useRef<HTMLDivElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);

  // Drag-and-drop state
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dragOverCategory, setDragOverCategory] = useState<TaskCategory | null>(null);
  const [dragOverStatusCol, setDragOverStatusCol] = useState<TaskStatusBucket | null>(null);
  const [moveNotice, setMoveNotice] = useState<string | null>(null);

  const todayIso = getTodayIso();

  // Keyboard "/" search focus & click-outside dropdown closing
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setQuickAddOpen(false);
        setToolsOpen(false);
      }
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    };

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (quickAddRef.current && !quickAddRef.current.contains(target)) {
        setQuickAddOpen(false);
      }
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(target)) {
        setToolsOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handleMouseDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handleMouseDown);
    };
  }, []);

  const stats = useMemo(() => {
    let completed = 0;
    let pastDue = 0;
    let upcoming = 0;
    let outstanding = 0;
    let highPriority = 0;
    for (const t of tasks) {
      const s = computeTaskStatus(t, todayIso);
      if (s === 'completed') completed += 1;
      else if (s === 'past_due') pastDue += 1;
      else if (s === 'upcoming') upcoming += 1;
      else outstanding += 1;

      if (!t.completed && t.priority === 'High') highPriority += 1;
    }
    return { total: tasks.length, completed, pastDue, upcoming, outstanding, highPriority };
  }, [tasks, todayIso]);

  const docsByTask = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of documents) {
      if (d.taskId) {
        map.set(d.taskId, (map.get(d.taskId) || 0) + 1);
      }
    }
    return map;
  }, [documents]);

  const filteredTasks = useMemo(() => {
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return tasks
      .filter((t) => {
        if (activeCategory !== 'all' && t.category !== activeCategory) return false;
        if (stageFilter !== 'all' && t.stage !== stageFilter) return false;
        const s = computeTaskStatus(t, todayIso);
        if (activeFilter === 'high_priority') {
          if (t.completed || t.priority !== 'High') return false;
        } else if (activeFilter !== 'all' && s !== activeFilter) {
          return false;
        }
        if (tokens.length > 0) {
          const hay = [
            t.title,
            t.executorNotes,
            ...(t.instructions || []),
          ]
            .join(' ')
            .toLowerCase();
          if (!tokens.every((tok) => hay.includes(tok))) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        const aHigh = a.priority === 'High';
        const bHigh = b.priority === 'High';
        if (aHigh !== bHigh) return aHigh ? -1 : 1;
        const prioOrder: Record<TaskPriority, number> = { High: 0, Medium: 1, Low: 2 };
        if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
          return a.dueDate.localeCompare(b.dueDate);
        }
        if (a.dueDate && !b.dueDate) return -1;
        if (!a.dueDate && b.dueDate) return 1;
        if (prioOrder[a.priority] !== prioOrder[b.priority]) {
          return prioOrder[a.priority] - prioOrder[b.priority];
        }
        return a.title.localeCompare(b.title);
      });
  }, [tasks, activeCategory, stageFilter, activeFilter, searchQuery, todayIso]);

  const getSearchMatchSnippet = (task: EstateTask): { source: string; text: string } | null => {
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return null;
    const titleLower = task.title.toLowerCase();
    if (tokens.every((tok) => titleLower.includes(tok))) return null;

    if (task.executorNotes) {
      const notesLower = task.executorNotes.toLowerCase();
      if (tokens.some((tok) => notesLower.includes(tok))) {
        return { source: 'Notes', text: task.executorNotes };
      }
    }
    for (const step of task.instructions || []) {
      const stepLower = step.toLowerCase();
      if (tokens.some((tok) => stepLower.includes(tok))) {
        return { source: 'Step', text: step };
      }
    }
    return null;
  };

  const draggingTask = useMemo(
    () => (draggingTaskId ? tasks.find((t) => t.id === draggingTaskId) || null : null),
    [draggingTaskId, tasks]
  );

  const showMoveConfirmation = (message: string) => {
    setMoveNotice(message);
    window.setTimeout(() => {
      setMoveNotice((prev) => (prev === message ? null : prev));
    }, 2600);
  };

  const resetDragState = () => {
    setDraggingTaskId(null);
    setDragOverCategory(null);
    setDragOverStatusCol(null);
  };

  const handleDropToCategory = async (targetCategory: TaskCategory, transferredTaskId?: string) => {
    const taskId = transferredTaskId || draggingTaskId;
    resetDragState();
    if (!canEdit || !taskId) return;
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.category === targetCategory) return;
    await onMoveTaskCategory(task, targetCategory);
    showMoveConfirmation(`Moved "${task.title}" to ${targetCategory}`);
  };

  const handleDropToStatus = async (targetStatus: TaskStatusBucket, transferredTaskId?: string) => {
    const taskId = transferredTaskId || draggingTaskId;
    resetDragState();
    if (!canEdit || !taskId) return;
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    const currentStatus = computeTaskStatus(task, todayIso);
    if (currentStatus === targetStatus) return;
    if (targetStatus === 'completed' && isTaskBlocked(task, tasks)) {
      const blockingCount = getBlockingPrerequisites(task, tasks).length;
      onSelectTask(task.id);
      showMoveConfirmation(
        `Cannot complete "${task.title}" — ${blockingCount} pre-requisite ${
          blockingCount === 1 ? 'task' : 'tasks'
        } must be resolved first.`
      );
      return;
    }
    await onMoveTaskStatus(task, targetStatus);
    const labelMap: Record<TaskStatusBucket, string> = {
      past_due: 'Past Due',
      upcoming: 'Due Soon',
      outstanding: 'Open',
      completed: 'Completed',
    };
    showMoveConfirmation(`Updated "${task.title}" to ${labelMap[targetStatus]}`);
  };

  const toggleBucket = (key: string) => {
    setCollapsedBuckets((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const quickActionTemplates = useMemo(
    () => getQuickActionTemplates(activeCategory),
    [activeCategory]
  );

  const handleQuickAddTemplate = async (template: QuickTaskTemplate) => {
    if (!canEdit || creatingTemplateKey) return;
    setCreatingTemplateKey(template.key);
    try {
      const createdId = await onQuickCreateTask(template.task);
      setQuickAddOpen(false);
      const notice = { taskId: createdId, title: template.label, isError: false };
      setQuickActionNotice(notice);
      window.setTimeout(() => {
        setQuickActionNotice((prev) => (prev?.taskId === createdId ? null : prev));
      }, 4500);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create task';
      setQuickActionNotice({ taskId: '', title: msg, isError: true });
      window.setTimeout(() => {
        setQuickActionNotice((prev) => (prev?.isError ? null : prev));
      }, 4500);
    } finally {
      setCreatingTemplateKey(null);
    }
  };

  const renderTaskRow = (task: EstateTask) => {
    const status = computeTaskStatus(task, todayIso);
    const selected = selectedTaskId === task.id;
    const docCount = docsByTask.get(task.id) || 0;
    const isBeingDragged = draggingTaskId === task.id;
    const blockingPrereqs = getBlockingPrerequisites(task, tasks);
    const isBlocked = !task.completed && blockingPrereqs.length > 0;
    const isPinnedHigh = !task.completed && task.priority === 'High';
    const canTogglePriority = canEdit && Boolean(onUpdateTaskPriority) && !task.completed;
    const snippet = getSearchMatchSnippet(task);

    return (
      <div
        key={task.id}
        draggable={canEdit}
        onDragStart={(e) => {
          if (!canEdit) return;
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', task.id);
          setDraggingTaskId(task.id);
        }}
        onDragEnd={resetDragState}
        onClick={() => onSelectTask(task.id)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectTask(task.id);
          }
        }}
        className={`group px-4 py-3.5 transition-colors flex items-center justify-between gap-4 cursor-pointer ${
          isBeingDragged
            ? 'opacity-45 bg-[#F4EFE4]'
            : selected
            ? 'bg-[#EAF2EE]/70'
            : isPinnedHigh
            ? 'bg-[#FFFCFB] hover:bg-[#FEF8F7]'
            : 'hover:bg-[#FBF9F4]'
        } ${task.completed && !isBeingDragged ? 'opacity-65' : ''}`}
      >
        {/* Left: Grip (on hover) + Checkbox + Title */}
        <div className="flex items-start gap-3 min-w-0 flex-1">
          {canEdit && (
            <GripVertical
              className="w-3.5 h-3.5 mt-1 text-[#9BA39D] opacity-0 group-hover:opacity-100 transition-opacity shrink-0 cursor-grab"
              aria-hidden="true"
            />
          )}

          <button
            type="button"
            disabled={!canEdit || isBlocked}
            onClick={(e) => {
              e.stopPropagation();
              if (isBlocked) {
                onSelectTask(task.id);
                return;
              }
              if (canEdit) onToggleComplete(task);
            }}
            title={
              isBlocked
                ? `Blocked by ${blockingPrereqs.length} pre-requisite task(s)`
                : undefined
            }
            aria-label={
              isBlocked
                ? `${task.title} is blocked`
                : task.completed
                ? `Mark ${task.title} incomplete`
                : `Mark ${task.title} complete`
            }
            className={`mt-0.5 w-5 h-5 rounded border flex items-center justify-center transition-colors shrink-0 ${
              isBlocked
                ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318] cursor-not-allowed'
                : task.completed
                ? 'bg-[#1B4332] border-[#1B4332] text-white'
                : 'bg-[#FBF9F4] border-[#C6BFAE] hover:border-[#1B4332]'
            } ${canEdit && !isBlocked ? 'cursor-pointer' : 'cursor-not-allowed'}`}
          >
            {isBlocked ? (
              <Lock className="w-3 h-3" />
            ) : (
              task.completed && <Check className="w-3.5 h-3.5" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5">
              <span
                className={`text-sm font-medium leading-snug ${
                  task.completed ? 'line-through text-[#56635C]' : 'text-[#1C2420]'
                }`}
              >
                {task.title}
              </span>

              {isPinnedHigh && (
                <button
                  type="button"
                  disabled={!canTogglePriority}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (canTogglePriority) onUpdateTaskPriority?.(task, 'Medium');
                  }}
                  title={canTogglePriority ? 'Pinned High Priority — click to unpin' : 'High Priority'}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B42318] hover:underline whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default"
                >
                  <Pin className="w-3 h-3 shrink-0" />
                  High Priority
                </button>
              )}
            </div>

            {snippet && (
              <p className="text-xs text-[#56635C] line-clamp-1 mt-0.5">
                <span className="font-medium text-[#1B4332]">{snippet.source}:</span> {snippet.text}
              </p>
            )}
          </div>
        </div>

        {/* Right: Quiet Essential Info + Pin Hover + Inspect Chevron */}
        <div className="flex items-center gap-3 shrink-0 text-xs text-[#56635C]">
          {!isPinnedHigh && canTogglePriority && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onUpdateTaskPriority?.(task, 'High');
              }}
              title="Flag as High Priority"
              aria-label={`Flag ${task.title} as High Priority`}
              className="p-1 rounded text-[#9BA39D] hover:text-[#B42318] hover:bg-[#FEF3F2] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
            >
              <Pin className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="hidden sm:flex items-center gap-2.5 tabular-nums">
            {isBlocked ? (
              <span className="font-medium text-[#B42318]">Blocked</span>
            ) : status === 'past_due' ? (
              <span className="font-medium text-[#B42318]">Past Due</span>
            ) : status === 'upcoming' ? (
              <span className="font-medium text-[#B45309]">Due Soon</span>
            ) : null}

            {task.dueDate && (
              <span
                className={`inline-flex items-center gap-1 font-mono text-xs ${
                  status === 'past_due' ? 'text-[#B42318] font-medium' : 'text-[#56635C]'
                }`}
              >
                <Calendar className="w-3 h-3" />
                {formatShortDate(task.dueDate)}
              </span>
            )}

            {docCount > 0 && (
              <span className="font-mono text-[11px] text-[#1B4332]">
                {docCount} {docCount === 1 ? 'file' : 'files'}
              </span>
            )}
          </div>

          <ChevronRight className="w-4 h-4 text-[#9BA39D] group-hover:text-[#1B4332] transition-colors" />
        </div>
      </div>
    );
  };

  const renderBoardCard = (task: EstateTask) => {
    const status = computeTaskStatus(task, todayIso);
    const selected = selectedTaskId === task.id;
    const isBeingDragged = draggingTaskId === task.id;
    const blockingPrereqs = getBlockingPrerequisites(task, tasks);
    const isBlocked = !task.completed && blockingPrereqs.length > 0;
    const isPinnedHigh = !task.completed && task.priority === 'High';

    return (
      <div
        key={task.id}
        draggable={canEdit}
        onDragStart={(e) => {
          if (!canEdit) return;
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', task.id);
          setDraggingTaskId(task.id);
        }}
        onDragEnd={resetDragState}
        onClick={() => onSelectTask(task.id)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectTask(task.id);
          }
        }}
        className={`group rounded-xl border p-3.5 transition-all space-y-2 ${
          isPinnedHigh ? 'bg-[#FFFCFB]' : 'bg-white'
        } ${
          isBeingDragged
            ? 'opacity-45 border-dashed border-[#1B4332]'
            : selected
            ? 'border-[#1B4332] ring-2 ring-[#1B4332]/15'
            : isPinnedHigh
            ? 'border-[#EBC3BE] hover:border-[#D99B94]'
            : 'border-[#E4DFD3] hover:border-[#B9B09E]'
        } ${canEdit ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} ${
          task.completed && !isBeingDragged ? 'opacity-70' : ''
        }`}
      >
        <div className="flex items-start gap-2.5">
          <button
            type="button"
            disabled={!canEdit || isBlocked}
            onClick={(e) => {
              e.stopPropagation();
              if (isBlocked) {
                onSelectTask(task.id);
                return;
              }
              if (canEdit) onToggleComplete(task);
            }}
            aria-label={task.completed ? `Mark ${task.title} incomplete` : `Mark ${task.title} complete`}
            className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
              isBlocked
                ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
                : task.completed
                ? 'bg-[#1B4332] border-[#1B4332] text-white'
                : 'bg-[#FBF9F4] border-[#C6BFAE] hover:border-[#1B4332]'
            } ${canEdit && !isBlocked ? 'cursor-pointer' : 'cursor-not-allowed'}`}
          >
            {isBlocked ? <Lock className="w-2.5 h-2.5" /> : task.completed && <Check className="w-3 h-3" />}
          </button>
          <span
            className={`text-sm font-medium leading-snug ${
              task.completed ? 'line-through text-[#56635C]' : 'text-[#1C2420]'
            }`}
          >
            {task.title}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#56635C] pl-6">
          <span className="font-medium text-[#1B4332]">{task.category}</span>
          {isPinnedHigh && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#B42318]">High Priority</span>
            </>
          )}
          {task.dueDate && (
            <>
              <span aria-hidden="true">·</span>
              <span className={`font-mono tabular-nums ${status === 'past_due' ? 'text-[#B42318]' : ''}`}>
                {formatShortDate(task.dueDate)}
              </span>
            </>
          )}
        </div>
      </div>
    );
  };

  const visibleCategories = activeCategory === 'all' ? TASK_CATEGORIES : [activeCategory];

  const statusColumns: Array<{
    key: TaskStatusBucket;
    label: string;
    icon: typeof AlertCircle;
    accentClass: string;
    items: EstateTask[];
  }> = useMemo(() => {
    const groups: Record<TaskStatusBucket, EstateTask[]> = {
      past_due: [],
      upcoming: [],
      outstanding: [],
      completed: [],
    };
    for (const t of filteredTasks) {
      groups[computeTaskStatus(t, todayIso)].push(t);
    }
    return [
      { key: 'past_due', label: 'Past Due', icon: AlertCircle, accentClass: 'text-[#B42318]', items: groups.past_due },
      { key: 'upcoming', label: 'Due Soon (14d)', icon: Clock, accentClass: 'text-[#B45309]', items: groups.upcoming },
      { key: 'outstanding', label: 'Open', icon: ListTodo, accentClass: 'text-[#4F5B54]', items: groups.outstanding },
      { key: 'completed', label: 'Completed', icon: CheckCircle2, accentClass: 'text-[#1B5E3A]', items: groups.completed },
    ];
  }, [filteredTasks, todayIso]);

  const timelineGroups = useMemo(() => {
    const pastDueList: EstateTask[] = [];
    const upcomingList: EstateTask[] = [];
    const scheduledLaterList: EstateTask[] = [];
    const unscheduledList: EstateTask[] = [];
    const completedList: EstateTask[] = [];

    for (const t of filteredTasks) {
      const s = computeTaskStatus(t, todayIso);
      if (s === 'completed') completedList.push(t);
      else if (s === 'past_due') pastDueList.push(t);
      else if (s === 'upcoming') upcomingList.push(t);
      else if (t.dueDate) scheduledLaterList.push(t);
      else unscheduledList.push(t);
    }

    return [
      { key: 'past_due' as TaskStatusBucket, label: 'Past Due', items: pastDueList },
      { key: 'upcoming' as TaskStatusBucket, label: 'Due Within 14 Days', items: upcomingList },
      { key: 'later' as const, targetStatus: 'outstanding' as TaskStatusBucket, label: 'Scheduled Later', items: scheduledLaterList },
      { key: 'unscheduled' as const, targetStatus: 'outstanding' as TaskStatusBucket, label: 'Ongoing Planning', items: unscheduledList },
      { key: 'completed' as TaskStatusBucket, label: 'Completed', items: completedList },
    ];
  }, [filteredTasks, todayIso]);

  return (
    <div className="space-y-5 pb-24 md:pb-10">
      {/* Compact Welcome / Tour Tip */}
      {showTourBanner && (
        <section
          aria-label="Executor Onboarding Orientation"
          className="bg-[#F4EFE4] border border-[#D7CFC0] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-xs text-[#1C2420]">
            <Compass className="w-4 h-4 text-[#1B4332] shrink-0" />
            <span>
              <strong>New to Estate Ledger?</strong> Take a brief walkthrough to see how planning and executor administration work.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onDismissTourBanner && (
              <button
                type="button"
                onClick={onDismissTourBanner}
                className="px-2.5 py-1 text-xs font-medium text-[#56635C] hover:text-[#1C2420] cursor-pointer"
              >
                Dismiss
              </button>
            )}
            <button
              type="button"
              onClick={onStartTour}
              className="px-3 py-1.5 text-xs font-medium text-white bg-[#1B4332] hover:bg-[#255742] rounded-lg whitespace-nowrap cursor-pointer"
            >
              Start Tour
            </button>
          </div>
        </section>
      )}

      {/* Top Real-Time Search Bar */}
      <div className="bg-white border border-[#E4DFD3] rounded-xl px-4 py-2.5 flex items-center gap-3 focus-within:border-[#1B4332] focus-within:ring-2 focus-within:ring-[#1B4332]/15">
        <Search className="w-4 h-4 text-[#56635C] shrink-0" aria-hidden="true" />
        <input
          ref={searchInputRef}
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && searchQuery) {
              setSearchQuery('');
            }
          }}
          aria-label="Search tasks by title or description"
          placeholder="Search tasks by title or description..."
          className="flex-1 min-w-0 text-sm text-[#1C2420] placeholder:text-[#78827B] bg-transparent focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {searchQuery.trim() ? (
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs font-mono text-[#56635C] tabular-nums whitespace-nowrap">
              {filteredTasks.length} {filteredTasks.length === 1 ? 'match' : 'matches'}
            </span>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="p-1 text-[#56635C] hover:text-[#1C2420] hover:bg-[#F4EFE4] rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-[#78827B] bg-[#FBF9F4] border border-[#E4DFD3] rounded shrink-0">
            /
          </kbd>
        )}
      </div>

      {/* Top Category Filter Bar */}
      <nav
        aria-label="Filter tasks by category"
        className="bg-white border border-[#E4DFD3] rounded-xl px-3 py-2 flex items-center gap-1.5 overflow-x-auto"
      >
        <button
          type="button"
          aria-pressed={activeCategory === 'all'}
          onClick={() => setActiveCategory('all')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeCategory === 'all'
              ? 'bg-[#1B4332] text-white'
              : 'text-[#4F5B54] hover:text-[#1C2420] hover:bg-[#F4EFE4]'
          }`}
        >
          <span>All Tasks</span>
          <span
            className={`font-mono text-[11px] tabular-nums ${
              activeCategory === 'all' ? 'text-white/85' : 'text-[#78827B]'
            }`}
          >
            {tasks.length}
          </span>
        </button>

        <span className="h-4 w-px bg-[#E4DFD3] mx-0.5 shrink-0" aria-hidden="true" />

        {TASK_CATEGORIES.map((cat) => {
          const count = tasks.filter((t) => t.category === cat).length;
          const active = activeCategory === cat;
          const isTabDropHover =
            Boolean(draggingTaskId) &&
            canEdit &&
            dragOverCategory === cat &&
            draggingTask?.category !== cat;
          return (
            <button
              key={cat}
              type="button"
              aria-pressed={active}
              onClick={() => setActiveCategory((prev) => (prev === cat ? 'all' : cat))}
              onDragOver={(e) => {
                if (!canEdit || !draggingTaskId || draggingTask?.category === cat) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverCategory !== cat) setDragOverCategory(cat);
              }}
              onDragLeave={() => {
                if (dragOverCategory === cat) setDragOverCategory(null);
              }}
              onDrop={(e) => {
                if (!canEdit) return;
                e.preventDefault();
                const tid = e.dataTransfer.getData('text/plain');
                handleDropToCategory(cat, tid);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isTabDropHover
                  ? 'bg-[#EAF2EE] text-[#1B4332] border border-dashed border-[#1B4332]'
                  : active
                  ? 'bg-[#1B4332] text-white'
                  : 'text-[#4F5B54] hover:text-[#1C2420] hover:bg-[#F4EFE4]'
              }`}
            >
              <span>{cat}</span>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  active ? 'text-white/85' : 'text-[#78827B]'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Slim Readiness & Triage Strip */}
      <ProgressOverview
        totalCount={stats.total}
        completedCount={stats.completed}
        pastDueCount={stats.pastDue}
        upcomingCount={stats.upcoming}
        outstandingCount={stats.outstanding}
        highPriorityCount={stats.highPriority}
        activeFilter={activeFilter}
        onSelectFilter={setActiveFilter}
        isDraggingTask={Boolean(draggingTaskId)}
        canEdit={canEdit}
        onDropStatus={(target) => handleDropToStatus(target)}
      />

      {/* View Mode, Phase Filter & Actions Bar */}
      <div
        data-tour="task-toolbar"
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          {/* View Switcher */}
          <div className="flex items-center gap-0.5 p-1 bg-[#EFE9DC] rounded-lg border border-[#E4DFD3]">
            <button
              type="button"
              onClick={() => setViewMode('buckets')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'buckets'
                  ? 'bg-white text-[#1B4332]'
                  : 'text-[#56635C] hover:text-[#1C2420]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              List
            </button>
            <button
              type="button"
              onClick={() => setViewMode('status')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'status'
                  ? 'bg-white text-[#1B4332]'
                  : 'text-[#56635C] hover:text-[#1C2420]'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              Board
            </button>
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'timeline'
                  ? 'bg-white text-[#1B4332]'
                  : 'text-[#56635C] hover:text-[#1C2420]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              Timeline
            </button>
          </div>

          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value as StageFilter)}
            aria-label="Filter by phase"
            className="px-2.5 py-2 text-xs font-medium text-[#4F5B54] bg-white border border-[#E4DFD3] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1B4332]/20"
          >
            <option value="all">All Phases</option>
            <option value="Pre-Need Planning">Pre-Need</option>
            <option value="Executor Action">Executor</option>
          </select>
        </div>

        {/* Right Controls: Quick Add Menu, Tools Menu */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">

          {/* Quick Add Templates Menu */}
          {canEdit && (
            <div ref={quickAddRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setToolsOpen(false);
                  setQuickAddOpen((prev) => !prev);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1B4332] bg-white hover:bg-[#F4EFE4] border border-[#E4DFD3] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Quick Add
                <ChevronDown className="w-3.5 h-3.5 text-[#56635C]" />
              </button>

              {quickAddOpen && (
                <div className="absolute right-0 mt-1.5 w-64 bg-white border border-[#E4DFD3] rounded-xl shadow-md p-1.5 z-30 space-y-0.5">
                  <div className="px-2.5 py-1.5 text-[11px] font-medium text-[#78827B]">
                    Common {activeCategory === 'all' ? 'Essential' : activeCategory} Tasks
                  </div>
                  {quickActionTemplates.map((template) => {
                    const isCreating = creatingTemplateKey === template.key;
                    return (
                      <button
                        key={template.key}
                        type="button"
                        disabled={Boolean(creatingTemplateKey)}
                        onClick={() => handleQuickAddTemplate(template)}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-left text-xs font-medium text-[#1C2420] hover:bg-[#F4EFE4] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          {isCreating ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1B4332] shrink-0" />
                          ) : (
                            <Plus className="w-3.5 h-3.5 text-[#1B4332] shrink-0" />
                          )}
                          <span className="truncate">{template.label}</span>
                        </span>
                      </button>
                    );
                  })}
                  <div className="pt-1 mt-1 border-t border-[#EFECE4]">
                    <button
                      type="button"
                      onClick={() => {
                        setQuickAddOpen(false);
                        onOpenNewTask(activeCategory === 'all' ? 'Assets' : activeCategory);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-[#1B4332] hover:bg-[#EAF2EE] rounded-lg transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create Custom Task...
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Tools Menu (Analytics, Cashflow Projection, CSV) */}
          <div ref={toolsMenuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setQuickAddOpen(false);
                setToolsOpen((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1C2420] bg-white hover:bg-[#F4EFE4] border border-[#E4DFD3] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <MoreHorizontal className="w-4 h-4 text-[#56635C]" />
              Tools
            </button>

            {toolsOpen && (
              <div className="absolute right-0 mt-1.5 w-56 bg-white border border-[#E4DFD3] rounded-xl shadow-md p-1.5 z-30 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    setCashflowModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[#1C2420] hover:bg-[#F4EFE4] rounded-lg transition-colors cursor-pointer"
                >
                  <Landmark className="w-4 h-4 text-[#1B4332]" />
                  Cashflow Projection
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    setAnalyticsOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[#1C2420] hover:bg-[#F4EFE4] rounded-lg transition-colors cursor-pointer"
                >
                  <BarChart3 className="w-4 h-4 text-[#1B4332]" />
                  Analytics &amp; Charts
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    setCsvModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[#1C2420] hover:bg-[#F4EFE4] rounded-lg transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-[#1B4332]" />
                  Import / Export CSV
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Inline Feedback Strip (Drag-and-drop or Quick Add Confirmation) */}
      {(draggingTask || moveNotice || quickActionNotice) && (
        <div className="px-4 py-2.5 bg-[#F4EFE4] border border-[#D7CFC0] rounded-lg flex items-center justify-between gap-3 text-xs text-[#1C2420]">
          {draggingTask ? (
            <span>
              Dragging <strong className="font-semibold">{draggingTask.title}</strong> — drop onto a category or status tab to move it.
            </span>
          ) : moveNotice ? (
            <span className="font-medium text-[#1B4332]">{moveNotice}</span>
          ) : quickActionNotice?.isError ? (
            <span className="text-[#B42318]">{quickActionNotice.title}</span>
          ) : quickActionNotice ? (
            <div className="flex items-center gap-2">
              <Check className="w-3.5 h-3.5 text-[#1B5E3A]" />
              <span>Added "{quickActionNotice.title}"</span>
              <button
                type="button"
                onClick={() => onSelectTask(quickActionNotice.taskId)}
                className="font-semibold text-[#1B4332] underline cursor-pointer"
              >
                Open Task
              </button>
            </div>
          ) : null}
        </div>
      )}

      {/* Main Content */}
      {filteredTasks.length === 0 && viewMode !== 'status' && !draggingTaskId ? (
        <div className="bg-white border border-[#E4DFD3] rounded-xl p-10 text-center space-y-3">
          <p className="font-display text-lg font-semibold text-[#1C2420]">
            No matching tasks
          </p>
          <p className="text-sm text-[#56635C] max-w-md mx-auto">
            Clear your search or filters, or add a new task to this section.
          </p>
          <div className="pt-2 flex items-center justify-center gap-3">
            {(activeFilter !== 'all' || stageFilter !== 'all' || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setActiveFilter('all');
                  setStageFilter('all');
                  setSearchQuery('');
                }}
                className="px-4 py-2 text-xs font-medium text-[#1C2420] border border-[#E4DFD3] rounded-lg hover:bg-[#F4EFE4] cursor-pointer"
              >
                Reset Filters
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() =>
                  onOpenNewTask(activeCategory === 'all' ? 'Assets' : activeCategory)
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1B4332] hover:bg-[#255742] rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Task
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'buckets' ? (
        /* Clean Archival Ledger List by Category */
        <div className="space-y-6">
          {visibleCategories.map((category) => {
            const bucketTasks = filteredTasks.filter((t) => t.category === category);
            const showEmptyBucketWhileDragging =
              Boolean(draggingTaskId) && canEdit && draggingTask?.category !== category;
            if (bucketTasks.length === 0 && activeCategory === 'all' && !showEmptyBucketWhileDragging) {
              return null;
            }

            const catAll = tasks.filter((t) => t.category === category);
            const catDone = catAll.filter((t) => t.completed).length;
            const isCollapsed = Boolean(collapsedBuckets[category]);
            const isDropTarget =
              Boolean(draggingTaskId) &&
              canEdit &&
              dragOverCategory === category &&
              draggingTask?.category !== category;

            return (
              <section
                key={category}
                onDragOver={(e) => {
                  if (!canEdit || !draggingTaskId || draggingTask?.category === category) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverCategory !== category) setDragOverCategory(category);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    if (dragOverCategory === category) setDragOverCategory(null);
                  }
                }}
                onDrop={(e) => {
                  if (!canEdit) return;
                  e.preventDefault();
                  const tid = e.dataTransfer.getData('text/plain');
                  handleDropToCategory(category, tid);
                }}
                className="space-y-2.5"
              >
                <div className="flex items-center justify-between gap-4 px-1">
                  <button
                    type="button"
                    onClick={() => toggleBucket(category)}
                    className="flex items-center gap-2 text-left group cursor-pointer"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="w-4 h-4 text-[#56635C]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#56635C]" />
                    )}
                    <h2 className="font-display text-base font-semibold text-[#1C2420] group-hover:text-[#1B4332] transition-colors">
                      {category}
                    </h2>
                    <span className="font-mono text-xs text-[#78827B] tabular-nums">
                      {catDone}/{catAll.length}
                    </span>
                  </button>

                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => onOpenNewTask(category)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4332] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  )}
                </div>

                {!isCollapsed && (
                  <div
                    className={`bg-white border rounded-xl divide-y divide-[#EFECE4] overflow-hidden transition-colors ${
                      isDropTarget
                        ? 'border-2 border-dashed border-[#1B4332] bg-[#EAF2EE]/40'
                        : 'border-[#E4DFD3]'
                    }`}
                  >
                    {bucketTasks.length > 0 ? (
                      bucketTasks.map((task) => renderTaskRow(task))
                    ) : (
                      <div className="py-5 text-center text-xs text-[#56635C]">
                        Drop a task here to move it into {category}
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : viewMode === 'status' ? (
        /* 4-Column Status Board */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {statusColumns.map((col) => {
            const Icon = col.icon;
            const isDropTarget =
              Boolean(draggingTaskId) &&
              canEdit &&
              dragOverStatusCol === col.key &&
              draggingTask &&
              computeTaskStatus(draggingTask, todayIso) !== col.key;

            return (
              <section
                key={col.key}
                onDragOver={(e) => {
                  if (!canEdit || !draggingTaskId) return;
                  if (draggingTask && computeTaskStatus(draggingTask, todayIso) === col.key) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverStatusCol !== col.key) setDragOverStatusCol(col.key);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    if (dragOverStatusCol === col.key) setDragOverStatusCol(null);
                  }
                }}
                onDrop={(e) => {
                  if (!canEdit) return;
                  e.preventDefault();
                  const tid = e.dataTransfer.getData('text/plain');
                  handleDropToStatus(col.key, tid);
                }}
                className={`rounded-xl border p-3.5 space-y-3 min-h-[240px] transition-colors ${
                  isDropTarget
                    ? 'bg-[#EAF2EE]/70 border-2 border-dashed border-[#1B4332]'
                    : 'bg-[#F4EFE4]/60 border-[#E4DFD3]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E4DFD3]">
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${col.accentClass}`} />
                    <h2 className="text-sm font-semibold text-[#1C2420] truncate">{col.label}</h2>
                  </div>
                  <span className="font-mono text-xs font-semibold text-[#56635C] tabular-nums shrink-0">
                    {col.items.length}
                  </span>
                </div>

                {col.items.length === 0 ? (
                  <div className="py-8 px-3 text-center text-xs text-[#78827B]">
                    {isDropTarget ? `Release to move to ${col.label}` : `No tasks`}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {col.items.map((task) => renderBoardCard(task))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        /* Timeline View */
        <div className="space-y-6">
          {timelineGroups
            .filter((g) => g.items.length > 0 || (Boolean(draggingTaskId) && canEdit))
            .map((group) => {
              const targetStatus: TaskStatusBucket =
                'targetStatus' in group && group.targetStatus ? group.targetStatus : group.key;
              const isDropTarget =
                Boolean(draggingTaskId) &&
                canEdit &&
                dragOverStatusCol === targetStatus &&
                draggingTask &&
                computeTaskStatus(draggingTask, todayIso) !== targetStatus;

              return (
                <section
                  key={group.key}
                  onDragOver={(e) => {
                    if (!canEdit || !draggingTaskId) return;
                    if (draggingTask && computeTaskStatus(draggingTask, todayIso) === targetStatus) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverStatusCol !== targetStatus) setDragOverStatusCol(targetStatus);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      if (dragOverStatusCol === targetStatus) setDragOverStatusCol(null);
                    }
                  }}
                  onDrop={(e) => {
                    if (!canEdit) return;
                    e.preventDefault();
                    const tid = e.dataTransfer.getData('text/plain');
                    handleDropToStatus(targetStatus, tid);
                  }}
                  className="space-y-2.5"
                >
                  <div className="flex items-center justify-between px-1">
                    <h2 className="font-display text-base font-semibold text-[#1C2420]">
                      {group.label}
                    </h2>
                    <span className="font-mono text-xs text-[#78827B] tabular-nums">
                      {group.items.length}
                    </span>
                  </div>

                  <div
                    className={`bg-white border rounded-xl divide-y divide-[#EFECE4] overflow-hidden ${
                      isDropTarget
                        ? 'border-2 border-dashed border-[#1B4332] bg-[#EAF2EE]/40'
                        : 'border-[#E4DFD3]'
                    }`}
                  >
                    {group.items.length > 0 ? (
                      group.items.map((task) => renderTaskRow(task))
                    ) : (
                      <div className="py-4 text-center text-xs text-[#56635C]">Drop task here</div>
                    )}
                  </div>
                </section>
              );
            })}
        </div>
      )}

      {csvModalOpen && (
        <CsvTasksModal
          estateTitle={estateTitle}
          allTasks={tasks}
          filteredTasks={filteredTasks}
          hasActiveFilters={Boolean(
            activeCategory !== 'all' ||
              activeFilter !== 'all' ||
              stageFilter !== 'all' ||
              searchQuery.trim()
          )}
          canEdit={canEdit}
          onImportTasks={onImportTasks}
          onClose={() => setCsvModalOpen(false)}
        />
      )}

      {analyticsOpen && (
        <TaskAnalyticsOverlay
          estateTitle={estateTitle}
          allTasks={tasks}
          filteredTasks={filteredTasks}
          hasActiveFilters={Boolean(
            activeCategory !== 'all' ||
              activeFilter !== 'all' ||
              stageFilter !== 'all' ||
              searchQuery.trim()
          )}
          activeCategoryFilter={activeCategory}
          onFilterByCategory={(cat) => setActiveCategory(cat)}
          onClose={() => setAnalyticsOpen(false)}
        />
      )}

      {cashflowModalOpen && (
        <CashflowProjectionModal
          estateTitle={estateTitle}
          principalName={principalName}
          activeStage={activeStage}
          estateNotes={estateNotes}
          tasks={tasks}
          onSelectTask={onSelectTask}
          onClose={() => setCashflowModalOpen(false)}
        />
      )}
    </div>
  );
}
