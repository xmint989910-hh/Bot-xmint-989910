import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Download,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import type { FeedbackEntry, KnowledgeNote, PromptSuggestion, UserGoal } from '../core/types';
import { triggerHaptic } from '../utils/theme';
import { MemoryEmptyTimeline } from './EmptyIllustrations';

interface MemoryViewProps {
  notes: KnowledgeNote[];
  goals: UserGoal[];
  suggestions: PromptSuggestion[];
  activePromptAddons: string[];
  messageCount: number;
  feedback: FeedbackEntry[];
  onAddNote: (title: string, content: string, tags: string[]) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
  onAddGoal: (title: string, description: string) => Promise<void>;
  onToggleGoalStatus: (goal: UserGoal) => Promise<void>;
  onDeleteGoal: (id: string) => Promise<void>;
  onGenerateSuggestion: () => Promise<void>;
  onApproveSuggestion: (sug: PromptSuggestion) => Promise<void>;
  onRejectSuggestion: (sug: PromptSuggestion) => Promise<void>;
  onRemoveAddon: (addon: string) => void;
  onExportJson: () => Promise<void>;
  onForgetEverything: () => Promise<void>;
}

type MemorySubTab = 'notes' | 'goals' | 'prompts';

function getDayGroupLabel(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return 'Hari ini';
  if (diffDays === 1) return 'Kemarin';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

function formatClock(ts: number): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

function groupByDay<T extends { createdAt: number }>(items: T[]): Array<{ label: string; items: T[] }> {
  const sorted = [...items].sort((a, b) => b.createdAt - a.createdAt);
  const map = new Map<string, T[]>();
  for (const item of sorted) {
    const label = getDayGroupLabel(item.createdAt);
    const list = map.get(label) ?? [];
    list.push(item);
    map.set(label, list);
  }
  return Array.from(map.entries()).map(([label, grouped]) => ({ label, items: grouped }));
}

export function MemoryView({
  notes,
  goals,
  suggestions,
  activePromptAddons,
  messageCount,
  feedback,
  onAddNote,
  onDeleteNote,
  onAddGoal,
  onToggleGoalStatus,
  onDeleteGoal,
  onGenerateSuggestion,
  onApproveSuggestion,
  onRejectSuggestion,
  onRemoveAddon,
  onExportJson,
  onForgetEverything,
}: MemoryViewProps) {
  const [subTab, setSubTab] = useState<MemorySubTab>('notes');
  const [searchQuery, setSearchQuery] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteTags, setNoteTags] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);

  const [goalTitle, setGoalTitle] = useState('');
  const [goalDesc, setGoalDesc] = useState('');
  const [goalError, setGoalError] = useState<string | null>(null);

  const [genBusy, setGenBusy] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return notes;
    const terms = q.split(/\s+/).filter(Boolean);
    return notes.filter((n) => {
      const hay = `${n.title} ${n.content} ${n.tags.join(' ')}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [notes, searchQuery]);

  const noteGroups = useMemo(() => groupByDay(filteredNotes), [filteredNotes]);
  const goalGroups = useMemo(() => groupByDay(goals), [goals]);

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteContent.trim()) {
      setNoteError('Judul dan isi catatan wajib diisi.');
      return;
    }
    triggerHaptic('light');
    setNoteError(null);
    const tags = noteTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 6);
    await onAddNote(noteTitle.trim(), noteContent.trim(), tags);
    setNoteTitle('');
    setNoteContent('');
    setNoteTags('');
    setNotice('Catatan disimpan ke IndexedDB perangkat.');
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) {
      setGoalError('Judul tujuan wajib diisi.');
      return;
    }
    triggerHaptic('light');
    setGoalError(null);
    await onAddGoal(goalTitle.trim(), goalDesc.trim());
    setGoalTitle('');
    setGoalDesc('');
    setNotice('Tujuan ditambahkan ke linimasa.');
  };

  const handleGen = async () => {
    triggerHaptic('light');
    setGenBusy(true);
    setNotice(null);
    try {
      await onGenerateSuggestion();
      setNotice('Saran prompt baru siap ditinjau (menunggu persetujuan Anda).');
    } finally {
      setGenBusy(false);
    }
  };

  const pendingSuggestions = suggestions.filter((s) => s.status === 'pending');

  return (
    <div className="space-y-5">
      {/* Header & data controls */}
      <section className="glass-surface rounded-3xl p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight text-[var(--ink)]">
              Linimasa Memori &amp; Tujuan
            </h1>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Disimpan lokal di perangkat Anda ({messageCount} pesan · {notes.length} catatan ·{' '}
              {goals.length} tujuan · {feedback.length} penilaian).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                void onExportJson();
              }}
              className="tap-spring inline-flex min-h-[42px] items-center gap-1.5 rounded-xl glass-inset px-3.5 text-xs font-semibold text-[var(--ink)]"
            >
              <Download className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Ekspor JSON</span>
            </button>

            {confirmForget ? (
              <div className="inline-flex items-center gap-1.5 rounded-xl glass-inset px-2.5 py-1">
                <span className="text-[11px] text-rose-700 dark:text-rose-400">Hapus semua?</span>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('heavy');
                    setConfirmForget(false);
                    void onForgetEverything();
                  }}
                  className="tap-spring min-h-[34px] rounded-lg bg-rose-600 px-2.5 text-[11px] font-semibold text-white"
                >
                  Ya
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmForget(false)}
                  className="tap-spring min-h-[34px] rounded-lg px-2 text-[11px] text-[var(--ink-muted)]"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmForget(true)}
                className="tap-spring inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Lupakan semua</span>
              </button>
            )}
          </div>
        </div>

        {notice && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl glass-inset px-3.5 py-2 text-xs text-[var(--accent)]">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Tutup pemberitahuan"
              className="p-1 text-[var(--ink-subtle)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Sub-tab switch */}
        <div className="mt-4 inline-flex items-center gap-1 rounded-2xl glass-inset p-1">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setSubTab('notes');
            }}
            aria-pressed={subTab === 'notes'}
            className={`tap-spring inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
              subTab === 'notes'
                ? 'bg-[var(--glass-strong)] text-[var(--ink)] shadow-xs'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Catatan ({notes.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setSubTab('goals');
            }}
            aria-pressed={subTab === 'goals'}
            className={`tap-spring inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
              subTab === 'goals'
                ? 'bg-[var(--glass-strong)] text-[var(--ink)] shadow-xs'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Target className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Tujuan ({goals.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setSubTab('prompts');
            }}
            aria-pressed={subTab === 'prompts'}
            className={`tap-spring inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
              subTab === 'prompts'
                ? 'bg-[var(--glass-strong)] text-[var(--ink)] shadow-xs'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Saran Prompt ({pendingSuggestions.length})</span>
          </button>
        </div>
      </section>

      {subTab === 'notes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Add Note form */}
          <form onSubmit={handleSaveNote} className="lg:col-span-4 glass-surface rounded-3xl p-5 space-y-3">
            <h2 className="font-display text-sm font-semibold text-[var(--ink)]">
              Tambah Catatan Pengetahuan
            </h2>
            <input
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Judul singkat"
              aria-label="Judul catatan"
              className="glass-inset min-h-[44px] w-full rounded-2xl px-3.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
            />
            <textarea
              rows={3}
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              placeholder="Isi fakta, preferensi, atau referensi kerja…"
              aria-label="Isi catatan"
              className="glass-inset w-full rounded-2xl px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
            />
            <input
              type="text"
              value={noteTags}
              onChange={(e) => setNoteTags(e.target.value)}
              placeholder="Tag (pisahkan koma, mis. proyek, api)"
              aria-label="Tag catatan"
              className="glass-inset min-h-[44px] w-full rounded-2xl px-3.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
            />
            {noteError && (
              <p className="text-xs text-rose-700 dark:text-rose-400" role="alert">
                {noteError}
              </p>
            )}
            <button
              type="submit"
              className="tap-spring inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-2xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
            >
              <Plus className="h-4 w-4" />
              <span>Simpan Catatan</span>
            </button>
          </form>

          {/* Vertical timeline grouped by day */}
          <div className="lg:col-span-8 space-y-4">
            <div className="glass-surface flex items-center gap-2 rounded-2xl px-3.5">
              <Search className="h-4 w-4 shrink-0 text-[var(--ink-subtle)]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari catatan berdasarkan judul, isi, atau tag…"
                aria-label="Cari catatan"
                className="min-h-[44px] w-full bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
              />
            </div>

            {noteGroups.length === 0 ? (
              <div className="glass-surface flex min-h-[260px] flex-col items-center justify-center rounded-3xl p-8 text-center">
                <MemoryEmptyTimeline className="h-24 w-24" />
                <p className="mt-2 font-display text-sm font-semibold text-[var(--ink)]">
                  {searchQuery.trim() ? 'Catatan tidak ditemukan' : 'Linimasa catatan masih kosong'}
                </p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Catatan yang Anda simpan akan dikelompokkan otomatis per hari dan dapat dicari cepat.
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {noteGroups.map((group) => (
                  <section key={group.label} aria-label={group.label}>
                    <h3 className="mb-3 px-1 font-display text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
                      {group.label}
                    </h3>
                    <div className="relative space-y-3 pl-6">
                      <span
                        aria-hidden="true"
                        className="absolute bottom-2 left-2 top-2 w-px bg-[var(--glass-border)]"
                      />
                      {group.items.map((note) => (
                        <article
                          key={note.id}
                          className="glass-surface relative rounded-3xl p-4"
                        >
                          <span
                            aria-hidden="true"
                            className="absolute -left-[21px] top-5 h-2.5 w-2.5 rounded-full bg-[var(--accent)] ring-4 ring-[var(--canvas)]"
                          />
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h4 className="font-display text-sm font-semibold text-[var(--ink)]">
                                {note.title}
                              </h4>
                              <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[var(--ink-muted)]">
                                {note.content}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic('medium');
                                void onDeleteNote(note.id);
                              }}
                              aria-label={`Hapus catatan ${note.title}`}
                              className="tap-spring flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--ink-subtle)] hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[var(--ink-subtle)]">
                            <span className="font-mono">
                              {note.tags.length > 0
                                ? note.tags.map((t) => `#${t}`).join('  ')
                                : 'tanpa tag'}
                            </span>
                            <span className="font-mono tabular-nums">
                              {formatClock(note.createdAt)}
                            </span>
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'goals' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form onSubmit={handleSaveGoal} className="lg:col-span-4 glass-surface rounded-3xl p-5 space-y-3">
            <h2 className="font-display text-sm font-semibold text-[var(--ink)]">
              Tambah Tujuan Jangka Panjang
            </h2>
            <input
              type="text"
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              placeholder="Judul tujuan"
              aria-label="Judul tujuan"
              className="glass-inset min-h-[44px] w-full rounded-2xl px-3.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
            />
            <textarea
              rows={3}
              value={goalDesc}
              onChange={(e) => setGoalDesc(e.target.value)}
              placeholder="Konteks atau kriteria keberhasilan (opsional)…"
              aria-label="Deskripsi tujuan"
              className="glass-inset w-full rounded-2xl px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
            />
            {goalError && (
              <p className="text-xs text-rose-700 dark:text-rose-400" role="alert">
                {goalError}
              </p>
            )}
            <button
              type="submit"
              className="tap-spring inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-2xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
            >
              <Plus className="h-4 w-4" />
              <span>Simpan Tujuan</span>
            </button>
          </form>

          <div className="lg:col-span-8">
            {goalGroups.length === 0 ? (
              <div className="glass-surface flex min-h-[260px] flex-col items-center justify-center rounded-3xl p-8 text-center">
                <MemoryEmptyTimeline className="h-24 w-24" />
                <p className="mt-2 font-display text-sm font-semibold text-[var(--ink)]">
                  Belum ada tujuan tersimpan
                </p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Catat target Anda agar xmint-989910 menjaga konteks yang relevan.
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {goalGroups.map((group) => (
                  <section key={group.label} aria-label={group.label}>
                    <h3 className="mb-3 px-1 font-display text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
                      {group.label}
                    </h3>
                    <div className="relative space-y-3 pl-6">
                      <span
                        aria-hidden="true"
                        className="absolute bottom-2 left-2 top-2 w-px bg-[var(--glass-border)]"
                      />
                      {group.items.map((goal) => {
                        const done = goal.status === 'done';
                        return (
                          <article
                            key={goal.id}
                            className={`glass-surface relative rounded-3xl p-4 ${
                              done ? 'opacity-70' : ''
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`absolute -left-[21px] top-5 h-2.5 w-2.5 rounded-full ring-4 ring-[var(--canvas)] ${
                                done ? 'bg-emerald-500' : 'bg-[var(--accent)]'
                              }`}
                            />
                            <div className="flex items-start justify-between gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic('light');
                                  void onToggleGoalStatus(goal);
                                }}
                                aria-label={done ? 'Tandai tujuan aktif' : 'Tandai tujuan selesai'}
                                className={`tap-spring mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                                  done
                                    ? 'border-emerald-500 bg-emerald-500 text-white'
                                    : 'border-[var(--glass-border)] bg-[var(--glass-inset)]'
                                }`}
                              >
                                {done && <Check className="h-3.5 w-3.5" />}
                              </button>
                              <div className="min-w-0 flex-1">
                                <h4
                                  className={`font-display text-sm font-semibold text-[var(--ink)] ${
                                    done ? 'line-through' : ''
                                  }`}
                                >
                                  {goal.title}
                                </h4>
                                {goal.description && (
                                  <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                                    {goal.description}
                                  </p>
                                )}
                                <p className="mt-1.5 font-mono text-[10.5px] text-[var(--ink-subtle)]">
                                  {done ? 'Selesai' : 'Aktif'} · {formatClock(goal.createdAt)}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic('medium');
                                  void onDeleteGoal(goal.id);
                                }}
                                aria-label={`Hapus tujuan ${goal.title}`}
                                className="tap-spring flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--ink-subtle)] hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'prompts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <section className="lg:col-span-5 glass-surface rounded-3xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-[var(--ink)]">
                Perbaikan Prompt (Hanya atas Persetujuan)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                xmint-989910 hanya belajar dari rating 👍/👎 Anda. Saran tidak pernah aktif otomatis tanpa klik Setujui.
              </p>
            </div>
            <button
              type="button"
              disabled={genBusy || feedback.length === 0}
              onClick={() => void handleGen()}
              className="tap-spring inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-45"
            >
              {genBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              <span>Buat Saran dari Rating ({feedback.length})</span>
            </button>

            <div className="pt-3 border-t border-[var(--glass-border)] space-y-2">
              <h3 className="text-xs font-semibold text-[var(--ink)]">
                Instruksi Tambahan Aktif ({activePromptAddons.length})
              </h3>
              {activePromptAddons.length === 0 ? (
                <p className="text-xs text-[var(--ink-subtle)]">
                  Belum ada instruksi tambahan yang disetujui.
                </p>
              ) : (
                <ul className="space-y-2">
                  {activePromptAddons.map((addon, idx) => (
                    <li
                      key={idx}
                      className="glass-inset flex items-start justify-between gap-2 rounded-2xl p-3 text-xs text-[var(--ink)]"
                    >
                      <span className="leading-relaxed">{addon}</span>
                      <button
                        type="button"
                        onClick={() => onRemoveAddon(addon)}
                        aria-label="Hapus instruksi aktif"
                        className="shrink-0 rounded-lg p-1 text-[var(--ink-subtle)] hover:text-rose-500"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section className="lg:col-span-7 glass-surface rounded-3xl p-5 space-y-3">
            <h2 className="font-display text-sm font-semibold text-[var(--ink)]">
              Antrean Tinjauan ({pendingSuggestions.length})
            </h2>
            {pendingSuggestions.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--ink-muted)]">
                Tidak ada saran prompt yang menunggu persetujuan.
              </p>
            ) : (
              pendingSuggestions.map((sug) => (
                <article key={sug.id} className="glass-inset rounded-2xl p-4 space-y-2 text-xs">
                  <h3 className="font-display font-semibold text-[var(--ink)]">{sug.title}</h3>
                  <p className="text-[var(--ink-muted)] leading-relaxed">{sug.rationale}</p>
                  <p className="rounded-xl bg-[var(--glass)] p-2.5 font-mono text-[11px] text-[var(--ink)]">
                    {sug.instructionDelta}
                  </p>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        void onRejectSuggestion(sug);
                      }}
                      className="tap-spring min-h-[38px] rounded-xl px-3 font-medium text-[var(--ink-muted)] hover:bg-[var(--glass)]"
                    >
                      Tolak
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('medium');
                        void onApproveSuggestion(sug);
                      }}
                      className="tap-spring inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[var(--accent)] px-3.5 font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Setujui</span>
                    </button>
                  </div>
                </article>
              ))
            )}
          </section>
        </div>
      )}
    </div>
  );
}
