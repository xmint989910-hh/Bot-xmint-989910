import React, { useMemo } from 'react';
import type { PlanTask, PlanTaskStatus } from '../core/types';
import { triggerHaptic } from '../utils/theme';

interface TaskDagGraphProps {
  tasks: PlanTask[];
  selectedTaskId?: string | null;
  onSelectTask?: (taskId: string) => void;
}

const STATUS_STYLE: Record<
  PlanTaskStatus,
  { stroke: string; fill: string; label: string; textClass: string }
> = {
  done: {
    stroke: '#10b981',
    fill: 'rgba(16, 185, 129, 0.14)',
    label: 'Selesai',
    textClass: 'fill-emerald-700 dark:fill-emerald-400',
  },
  running: {
    stroke: '#8b5cf6',
    fill: 'rgba(139, 92, 246, 0.18)',
    label: 'Berjalan',
    textClass: 'fill-violet-700 dark:fill-violet-300',
  },
  pending: {
    stroke: 'var(--accent)',
    fill: 'var(--glass-strong)',
    label: 'Menunggu',
    textClass: 'fill-[var(--ink-muted)]',
  },
  blocked: {
    stroke: 'var(--ink-subtle)',
    fill: 'var(--glass-inset)',
    label: 'Terblokir',
    textClass: 'fill-[var(--ink-subtle)]',
  },
  failed: {
    stroke: '#ef4444',
    fill: 'rgba(239, 68, 68, 0.14)',
    label: 'Gagal',
    textClass: 'fill-red-700 dark:fill-red-400',
  },
};

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const TaskDagGraph: React.FC<TaskDagGraphProps> = ({
  tasks,
  selectedTaskId,
  onSelectTask,
}) => {
  const layout = useMemo(() => {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const depthMemo = new Map<string, number>();

    const computeDepth = (id: string, visiting = new Set<string>()): number => {
      if (depthMemo.has(id)) return depthMemo.get(id)!;
      if (visiting.has(id)) return 0;
      visiting.add(id);
      const task = byId.get(id);
      if (!task || task.dependencies.length === 0) {
        depthMemo.set(id, 0);
        return 0;
      }
      let maxD = 0;
      for (const depId of task.dependencies) {
        if (byId.has(depId)) {
          maxD = Math.max(maxD, computeDepth(depId, new Set(visiting)) + 1);
        }
      }
      depthMemo.set(id, maxD);
      return maxD;
    };

    const layers = new Map<number, PlanTask[]>();
    for (const t of tasks) {
      const d = computeDepth(t.id);
      const list = layers.get(d) ?? [];
      list.push(t);
      layers.set(d, list);
    }

    const sortedDepths = Array.from(layers.keys()).sort((a, b) => a - b);
    const nodeW = 136;
    const nodeH = 50;
    const colGap = 44;
    const rowGap = 20;
    const padX = 20;
    const padY = 20;

    const maxRows = Math.max(1, ...Array.from(layers.values()).map((l) => l.length));
    const width = Math.max(320, padX * 2 + sortedDepths.length * nodeW + Math.max(0, sortedDepths.length - 1) * colGap);
    const height = Math.max(110, padY * 2 + maxRows * nodeH + Math.max(0, maxRows - 1) * rowGap);

    const nodes = new Map<string, { task: PlanTask; x: number; y: number; index: number }>();
    const indexById = new Map(tasks.map((t, i) => [t.id, i + 1]));

    sortedDepths.forEach((d, colIdx) => {
      const colTasks = layers.get(d) ?? [];
      const colHeight = colTasks.length * nodeH + Math.max(0, colTasks.length - 1) * rowGap;
      const startY = (height - colHeight) / 2;
      const x = padX + colIdx * (nodeW + colGap);
      colTasks.forEach((t, rowIdx) => {
        const y = startY + rowIdx * (nodeH + rowGap);
        nodes.set(t.id, { task: t, x, y, index: indexById.get(t.id) ?? 1 });
      });
    });

    const edges: Array<{
      key: string;
      from: { task: PlanTask; x: number; y: number };
      to: { task: PlanTask; x: number; y: number };
    }> = [];

    for (const t of tasks) {
      const toNode = nodes.get(t.id);
      if (!toNode) continue;
      for (const depId of t.dependencies) {
        const fromNode = nodes.get(depId);
        if (!fromNode) continue;
        edges.push({ key: `${depId}->${t.id}`, from: fromNode, to: toNode });
      }
    }

    return { width, height, nodeW, nodeH, nodes: Array.from(nodes.values()), edges };
  }, [tasks]);

  if (tasks.length === 0) return null;

  return (
    <div
      data-no-swipe="true"
      className="glass-inset overflow-x-auto rounded-2xl p-2"
      aria-label="Graf ketergantungan tugas (DAG)"
    >
      <div className="mb-1 flex items-center justify-between px-2 text-[10.5px] text-[var(--ink-subtle)]">
        <span>Graf ketergantungan (DAG)</span>
        <span>Geser horizontal jika lebar</span>
      </div>
      <svg
        width={layout.width}
        height={layout.height}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="mx-auto block select-none"
      >
        {/* Dependency curves */}
        {layout.edges.map(({ key, from, to }) => {
          const x1 = from.x + layout.nodeW;
          const y1 = from.y + layout.nodeH / 2;
          const x2 = to.x;
          const y2 = to.y + layout.nodeH / 2;
          const midX = (x1 + x2) / 2;
          const isCompletedFlow = from.task.status === 'done';
          const isActiveFlow = isCompletedFlow && to.task.status === 'running';
          const isDimmed = to.task.status === 'blocked';

          return (
            <path
              key={key}
              d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
              fill="none"
              stroke={
                isActiveFlow
                  ? '#8b5cf6'
                  : isCompletedFlow
                    ? '#10b981'
                    : 'var(--ink-subtle)'
              }
              strokeOpacity={isDimmed ? 0.25 : isCompletedFlow ? 0.8 : 0.4}
              strokeWidth={isActiveFlow ? 2 : isCompletedFlow ? 1.6 : 1.15}
              className={isActiveFlow || isCompletedFlow ? 'svg-dash-flow' : undefined}
            />
          );
        })}

        {/* Task nodes */}
        {layout.nodes.map(({ task, x, y, index }) => {
          const st = STATUS_STYLE[task.status];
          const isSelected = selectedTaskId === task.id;
          const isBlocked = task.status === 'blocked';
          const isRunning = task.status === 'running';

          return (
            <g
              key={task.id}
              onClick={() => {
                triggerHaptic('light');
                onSelectTask?.(task.id);
              }}
              className={`cursor-pointer transition-opacity ${isBlocked ? 'opacity-50' : 'opacity-100'}`}
              role="button"
              tabIndex={0}
              aria-label={`Tugas ${index}: ${task.title}, status ${st.label}`}
            >
              {isRunning && (
                <rect
                  x={x - 3}
                  y={y - 3}
                  width={layout.nodeW + 6}
                  height={layout.nodeH + 6}
                  rx="15"
                  fill="none"
                  stroke="#8b5cf6"
                  strokeWidth="1.5"
                  className="svg-pulse-ring"
                />
              )}
              <rect
                x={x}
                y={y}
                width={layout.nodeW}
                height={layout.nodeH}
                rx="12"
                fill={st.fill}
                stroke={st.stroke}
                strokeWidth={isSelected ? 2.2 : 1.25}
              />
              <text
                x={x + 10}
                y={y + 18}
                className="fill-[var(--ink-subtle)] font-mono text-[9px] font-semibold"
              >
                #{index} · P{task.priority}
              </text>
              <text
                x={x + layout.nodeW - 10}
                y={y + 18}
                textAnchor="end"
                className={`text-[9px] font-semibold ${st.textClass}`}
              >
                {st.label}
              </text>
              <text
                x={x + 10}
                y={y + 36}
                className="fill-[var(--ink)] text-[10.5px] font-medium"
              >
                {truncate(task.title, 19)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export default TaskDagGraph;
