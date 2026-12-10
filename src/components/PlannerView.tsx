import React, { Suspense, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { PlanTaskStatus, TaskPlan } from '../core/types';
import { triggerHaptic } from '../utils/theme';
import { PlannerEmptyGraph } from './EmptyIllustrations';
import { MarkdownRenderer } from './MarkdownRenderer';

const TaskDagGraph = React.lazy(() => import('./TaskDagGraph'));

interface PlannerViewProps {
  plans: TaskPlan[];
  isPlanning: boolean;
  runningPlanId: string | null;
  onCreatePlan: (goal: string) => Promise<void>;
  onRunPlan: (planId: string) => Promise<void>;
  onRetryFailed: (planId: string) => Promise<void>;
  onDeletePlan: (planId: string) => Promise<void>;
}

const STATUS_META: Record<PlanTaskStatus, { label: string; className: string }> = {
  pending: { label: 'Menunggu', className: 'text-[var(--ink-subtle)]' },
  running: { label: 'Berjalan', className: 'text-violet-700 dark:text-violet-300' },
  done: { label: 'Selesai', className: 'text-emerald-700 dark:text-emerald-400' },
  failed: { label: 'Gagal', className: 'text-rose-700 dark:text-rose-400' },
  blocked: { label: 'Terblokir', className: 'text-amber-700 dark:text-amber-400' },
};

function StatusIcon({ status }: { status: PlanTaskStatus }) {
  if (status === 'done')
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />;
  if (status === 'running')
    return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-violet-600 dark:text-violet-300" />;
  if (status === 'failed')
    return <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />;
  if (status === 'blocked')
    return <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />;
  return <Clock className="h-4 w-4 shrink-0 text-[var(--ink-subtle)]" />;
}

function DagSkeleton() {
  return (
    <div className="glass-inset h-32 rounded-2xl p-4 flex items-center justify-center">
      <div className="skeleton-line h-3 w-48" />
    </div>
  );
}

export function PlannerView({
  plans,
  isPlanning,
  runningPlanId,
  onCreatePlan,
  onRunPlan,
  onRetryFailed,
  onDeletePlan,
}: PlannerViewProps) {
  const [goalInput, setGoalInput] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const activePlan = plans.find((p) => p.id === selectedPlanId) ?? plans[0] ?? null;
  const isRunningThis = activePlan ? runningPlanId === activePlan.id : false;
  const hasFailed = activePlan ? activePlan.tasks.some((t) => t.status === 'failed') : false;
  const hasRunnable = activePlan
    ? activePlan.tasks.some((t) => t.status === 'pending' && t.risk !== 'blocked')
    : false;

  const doneCount = activePlan ? activePlan.tasks.filter((t) => t.status === 'done').length : 0;
  const totalCount = activePlan ? activePlan.tasks.length : 0;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = goalInput.trim();
    if (trimmed.length < 4) {
      setFormError('Tulis tujuan minimal 4 karakter.');
      return;
    }
    triggerHaptic('light');
    setFormError(null);
    setGoalInput('');
    await onCreatePlan(trimmed);
    setSelectedPlanId(null);
    setSelectedTaskId(null);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left column: Create goal + saved plans */}
      <div className="lg:col-span-4 space-y-4">
        <section className="glass-surface rounded-3xl p-5">
          <h1 className="font-display text-lg font-semibold tracking-tight text-[var(--ink)]">
            Perencana Tugas
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
            Pecah tujuan menjadi 2–7 tugas baca-saja dengan validasi DAG, pemutusan siklus otomatis, dan eksekusi berurutan.
          </p>

          <form onSubmit={handleCreate} className="mt-4 space-y-3">
            <div>
              <label
                htmlFor="plan-goal-input"
                className="mb-1.5 block text-xs font-medium text-[var(--ink)]"
              >
                Tujuan baru (atau ketik /plan di Obrolan)
              </label>
              <textarea
                id="plan-goal-input"
                rows={3}
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
                placeholder="Contoh: Siapkan audit keamanan dan performa web app dalam 5 hari"
                disabled={isPlanning}
                className="glass-inset w-full rounded-2xl px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
              />
              {formError && (
                <p className="mt-1 text-xs text-rose-700 dark:text-rose-400" role="alert">
                  {formError}
                </p>
              )}
            </div>
            <button
              type="submit"
              disabled={isPlanning || !goalInput.trim()}
              className="tap-spring inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-45"
            >
              {isPlanning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Menyusun graf tugas…</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Buat Rencana DAG</span>
                </>
              )}
            </button>
          </form>
        </section>

        {plans.length > 0 && (
          <section className="glass-surface rounded-3xl p-4 space-y-2">
            <h2 className="px-1 font-display text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
              Riwayat Rencana ({plans.length})
            </h2>
            <div className="space-y-1.5">
              {plans.map((p) => {
                const active = activePlan?.id === p.id;
                const pDone = p.tasks.filter((t) => t.status === 'done').length;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setSelectedPlanId(p.id);
                      setSelectedTaskId(null);
                    }}
                    className={`tap-spring flex min-h-[48px] w-full flex-col rounded-2xl px-3 py-2.5 text-left transition-colors ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--ink)]'
                        : 'text-[var(--ink-muted)] hover:bg-[var(--glass-inset)]'
                    }`}
                  >
                    <span className="line-clamp-2 text-xs font-semibold text-[var(--ink)]">
                      {p.goal}
                    </span>
                    <span className="mt-0.5 font-mono text-[10.5px] text-[var(--ink-subtle)]">
                      {pDone}/{p.tasks.length} selesai
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* Right column: Active plan DAG + ordered task list */}
      <div className="lg:col-span-8">
        {!activePlan ? (
          <section className="glass-surface flex min-h-[340px] flex-col items-center justify-center rounded-3xl p-8 text-center">
            <PlannerEmptyGraph className="h-24 w-40" />
            <h2 className="mt-3 font-display text-base font-semibold text-[var(--ink)]">
              Belum ada rencana tugas
            </h2>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--ink-muted)]">
              Buat tujuan di panel samping atau kirim perintah{' '}
              <code className="font-mono text-[var(--accent)]">/plan</code> di tab Obrolan untuk memvisualisasikan graf ketergantungan (DAG).
            </p>
          </section>
        ) : (
          <section className="glass-surface rounded-3xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-[var(--glass-border)]">
              <div className="min-w-0">
                <div className="font-mono text-[11px] text-[var(--ink-subtle)]">
                  {doneCount}/{totalCount} tugas selesai · status {activePlan.status}
                </div>
                <h2 className="mt-1 font-display text-lg font-semibold text-[var(--ink)] leading-snug">
                  {activePlan.goal}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {hasRunnable && (
                  <button
                    type="button"
                    disabled={Boolean(runningPlanId)}
                    onClick={() => {
                      triggerHaptic('medium');
                      void onRunPlan(activePlan.id);
                    }}
                    className="tap-spring inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-45"
                  >
                    {isRunningThis ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                    <span>{isRunningThis ? 'Menjalankan…' : 'Jalankan'}</span>
                  </button>
                )}

                {hasFailed && !isRunningThis && (
                  <button
                    type="button"
                    disabled={Boolean(runningPlanId)}
                    onClick={() => {
                      triggerHaptic('light');
                      void onRetryFailed(activePlan.id);
                    }}
                    className="tap-spring inline-flex min-h-[44px] items-center gap-1.5 rounded-xl glass-inset px-3 text-xs font-semibold text-[var(--ink)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Ulangi gagal</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isRunningThis}
                  onClick={() => {
                    triggerHaptic('medium');
                    void onDeletePlan(activePlan.id);
                  }}
                  aria-label="Hapus rencana ini"
                  className="tap-spring flex h-11 w-11 items-center justify-center rounded-xl text-[var(--ink-subtle)] hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            {activePlan.removedCycleEdges.length > 0 && (
              <div className="glass-inset rounded-2xl px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-400">
                Siklus dependensi otomatis diputus: {activePlan.removedCycleEdges.join(', ')}.
              </div>
            )}

            {/* Lazy-loaded SVG DAG Node Graph */}
            <Suspense fallback={<DagSkeleton />}>
              <TaskDagGraph
                tasks={activePlan.tasks}
                selectedTaskId={selectedTaskId}
                onSelectTask={(id) => {
                  setSelectedTaskId((prev) => (prev === id ? null : id));
                  const el = document.getElementById(`plan-task-${id}`);
                  el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }}
              />
            </Suspense>

            {/* Ordered task cards */}
            <ol className="space-y-3">
              {activePlan.tasks.map((task, idx) => {
                const st = STATUS_META[task.status];
                const isSelected = selectedTaskId === task.id;
                const depLabels = task.dependencies
                  .map((depId) => {
                    const depIdx = activePlan.tasks.findIndex((t) => t.id === depId);
                    return depIdx >= 0 ? `#${depIdx + 1}` : null;
                  })
                  .filter(Boolean);

                return (
                  <li
                    key={task.id}
                    id={`plan-task-${task.id}`}
                    className={`glass-inset rounded-2xl p-4 transition-all ${
                      task.status === 'blocked' ? 'opacity-60' : ''
                    } ${isSelected ? 'ring-2 ring-[var(--accent)]/60' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="mt-0.5">
                          <StatusIcon status={task.status} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--ink-subtle)] font-mono">
                            <span>#{idx + 1}</span>
                            <span>· P{task.priority}</span>
                            {depLabels.length > 0 && <span>· butuh {depLabels.join(', ')}</span>}
                            {task.attempts > 0 && <span>· percobaan {task.attempts}</span>}
                          </div>
                          <h3 className="mt-0.5 font-display text-sm font-semibold text-[var(--ink)]">
                            {task.title}
                          </h3>
                          <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                            {task.description}
                          </p>
                        </div>
                      </div>
                      <span className={`shrink-0 text-[11px] font-semibold ${st.className}`}>
                        {st.label}
                      </span>
                    </div>

                    {task.error && (
                      <p className="mt-2.5 pt-2 border-t border-[var(--glass-border)] text-xs text-rose-700 dark:text-rose-400">
                        {task.error}
                      </p>
                    )}

                    {task.result && (
                      <div className="mt-3 pt-2.5 border-t border-[var(--glass-border)]">
                        <MarkdownRenderer content={task.result} compact />
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        )}
      </div>
    </div>
  );
}
