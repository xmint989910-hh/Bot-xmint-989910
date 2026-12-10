import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  MapPin,
  Orbit,
  SendHorizontal,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ChatMessage } from '../core/types';
import type { PipelineProgress } from '../core/orchestrator';
import { triggerHaptic } from '../utils/theme';
import { CommandPalette, filterSlashCommands, type SlashCommandItem } from './CommandPalette';
import { ConfidenceRing } from './ConfidenceRing';
import { ChatEmptyOrb, InspectorEmptyOrbit } from './EmptyIllustrations';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ParticleBurst } from './ParticleBurst';
import { VoiceOrb } from './VoiceOrb';

const DebateOrbit = React.lazy(() => import('./DebateOrbit'));

export interface TranscribeResult {
  ok: boolean;
  transcript: string;
  model?: string;
  reason?: string;
}

interface ChatViewProps {
  messages: ChatMessage[];
  isBusy: boolean;
  progress: PipelineProgress | null;
  userCoords: { lat: number; lon: number; label?: string } | null;
  onSendText: (text: string, transcriptSource?: string) => void;
  onSendImage: (file: File, question: string) => void;
  onTranscribeAudio: (blob: Blob, mimeType: string) => Promise<TranscribeResult>;
  onRequestLocation: () => void;
  locationLoading: boolean;
  onRateMessage: (messageId: string, rating: 'up' | 'down') => void;
  onClearChat: () => void;
  onSwitchTab: (tab: 'chat' | 'plan' | 'memory' | 'status' | 'settings') => void;
  errorBanner: string | null;
  onDismissError: () => void;
}

const EXAMPLE_PROMPTS = [
  {
    label: 'Debat strategi',
    text: 'Apakah lebih baik membangun aplikasi mobile dengan React PWA atau native untuk tim kecil berisi 2 orang?',
  },
  {
    label: 'Data langsung',
    text: 'Bagaimana cuaca Jakarta hari ini dan info gempa terbaru BMKG?',
  },
  {
    label: 'Perencana /plan',
    text: '/plan menyusun audit performa dan keamanan web app dalam 5 hari',
  },
];

function OrbitSkeleton() {
  return (
    <div className="space-y-3 p-1" aria-label="Memuat diagram orbit">
      <div className="glass-inset flex h-52 items-center justify-center rounded-2xl">
        <div className="h-24 w-24 rounded-full border border-[var(--glass-border)] skeleton-line" />
      </div>
      <div className="skeleton-line h-3 w-2/3" />
      <div className="skeleton-line h-3 w-1/2" />
      <div className="skeleton-line h-12 w-full rounded-xl" />
    </div>
  );
}

function formatTimeShort(ts: number): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

export function ChatView({
  messages,
  isBusy,
  progress,
  userCoords,
  onSendText,
  onSendImage,
  onTranscribeAudio,
  onRequestLocation,
  locationLoading,
  onRateMessage,
  onClearChat,
  onSwitchTab,
  errorBanner,
  onDismissError,
}: ChatViewProps) {
  const [draft, setDraft] = useState('');
  const [pendingImage, setPendingImage] = useState<{ file: File; previewUrl: string } | null>(null);
  const [pendingTranscript, setPendingTranscript] = useState<{
    text: string;
    model?: string;
  } | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingState, setRecordingState] = useState<{
    active: boolean;
    level: number;
    seconds: number;
  }>({ active: false, level: 0, seconds: 0 });
  const [localError, setLocalError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  // Slash command palette state
  const [paletteIndex, setPaletteIndex] = useState(0);

  // Desktop inspector & mobile inline accordion
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [mobileOpenIds, setMobileOpenIds] = useState<Record<string, boolean>>({});

  // Particle burst counters per message & side
  const [burstMap, setBurstMap] = useState<Record<string, number>>({});

  // Track which message IDs arrived during this session for smooth paragraph reveal
  const mountTimeRef = useRef(Date.now());
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showPalette = useMemo(() => {
    const trimmed = draft.trimStart();
    if (!trimmed.startsWith('/')) return false;
    // Hide palette once user has typed a space + arguments (e.g. "/plan buat jadwal")
    return !/\s/.test(trimmed);
  }, [draft]);

  const filteredCommands = useMemo(
    () => (showPalette ? filterSlashCommands(draft.trim()) : []),
    [showPalette, draft],
  );

  useEffect(() => {
    setPaletteIndex(0);
  }, [draft]);

  // Auto-select latest debate message for desktop inspector
  const debateMessages = useMemo(
    () =>
      messages.filter(
        (m) =>
          m.role === 'assistant' &&
          m.trace &&
          m.trace.mode !== 'fast_path' &&
          m.trace.mode !== 'plan_redirect',
      ),
    [messages],
  );

  useEffect(() => {
    if (debateMessages.length > 0) {
      const latest = debateMessages[debateMessages.length - 1];
      setInspectedId(latest.id);
    } else {
      setInspectedId(null);
    }
  }, [debateMessages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const inspectedMessage = useMemo(
    () => debateMessages.find((m) => m.id === inspectedId) ?? debateMessages[debateMessages.length - 1] ?? null,
    [debateMessages, inspectedId],
  );

  // Smooth scroll to bottom on new message or busy start
  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isBusy, pendingTranscript]);

  // Clean up object URL for pending image
  useEffect(() => {
    return () => {
      if (pendingImage) URL.revokeObjectURL(pendingImage.previewUrl);
    };
  }, [pendingImage]);

  const attachImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setLocalError('Hanya berkas gambar (PNG, JPG, WebP) yang didukung.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setLocalError('Ukuran gambar maksimal 6 MB.');
      return;
    }
    setLocalError(null);
    if (pendingImage) URL.revokeObjectURL(pendingImage.previewUrl);
    setPendingImage({ file, previewUrl: URL.createObjectURL(file) });
    textareaRef.current?.focus();
  };

  const handleAudioCaptured = async (blob: Blob, mimeType: string) => {
    setLocalError(null);
    setIsTranscribing(true);
    try {
      const res = await onTranscribeAudio(blob, mimeType);
      if (res.ok && res.transcript.trim()) {
        setPendingTranscript({ text: res.transcript.trim(), model: res.model });
      } else if (res.reason) {
        setLocalError(res.reason);
      }
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleConfirmTranscript = () => {
    if (!pendingTranscript) return;
    const text = pendingTranscript.text.trim();
    if (!text) return;
    triggerHaptic('light');
    const model = pendingTranscript.model;
    setPendingTranscript(null);
    onSendText(text, model || 'whisper');
  };

  const executeSlashCommand = (cmd: SlashCommandItem) => {
    triggerHaptic('light');
    if (cmd.action === 'tasks_tab') {
      setDraft('');
      onSwitchTab('plan');
      return;
    }
    if (cmd.action === 'set_location') {
      setDraft('');
      onRequestLocation();
      return;
    }
    if (cmd.action === 'send_immediate') {
      setDraft('');
      onSendText(cmd.template);
      return;
    }
    setDraft(cmd.template);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(cmd.template.length, cmd.template.length);
      }
    });
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isBusy || isTranscribing) return;
    setLocalError(null);

    if (pendingImage) {
      triggerHaptic('light');
      const { file, previewUrl } = pendingImage;
      const question = draft.trim() || 'Jelaskan apa yang terlihat di gambar ini secara rinci.';
      setPendingImage(null);
      setDraft('');
      onSendImage(file, question);
      setTimeout(() => URL.revokeObjectURL(previewUrl), 4000);
      return;
    }

    const trimmed = draft.trim();
    if (!trimmed) return;

    // Handle direct exact slash invocations if user presses Enter
    if (trimmed === '/tasks') {
      setDraft('');
      onSwitchTab('plan');
      return;
    }
    if (trimmed === '/setlocation') {
      setDraft('');
      onRequestLocation();
      return;
    }
    if (trimmed === '/time') {
      setDraft('');
      onSendText('Jam berapa sekarang di Jakarta (WIB)?');
      return;
    }
    if (trimmed === '/quake') {
      setDraft('');
      onSendText('Apakah ada gempa terbaru dari BMKG hari ini?');
      return;
    }

    triggerHaptic('light');
    setDraft('');
    onSendText(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showPalette && filteredCommands.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setPaletteIndex((prev) => (prev + 1) % filteredCommands.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setPaletteIndex((prev) => (prev - 1 + filteredCommands.length) % filteredCommands.length);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const chosen = filteredCommands[paletteIndex];
        if (chosen) executeSlashCommand(chosen);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setDraft('');
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleRate = (msgId: string, rating: 'up' | 'down') => {
    triggerHaptic(rating === 'up' ? 'light' : 'medium');
    const key = `${msgId}:${rating}`;
    setBurstMap((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
    onRateMessage(msgId, rating);
  };

  const toggleMobileDebate = (msgId: string) => {
    triggerHaptic('light');
    setMobileOpenIds((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const combinedError = localError || errorBanner;

  return (
    <div
      className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch h-[calc(100dvh-142px)] lg:h-[calc(100dvh-96px)] min-h-[460px]"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        const f = e.dataTransfer.files?.[0];
        if (f) attachImageFile(f);
      }}
    >
      {/* Drag overlay */}
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs">
          <div className="glass-strong flex flex-col items-center gap-2 rounded-3xl px-8 py-6 text-center">
            <Upload className="h-7 w-7 text-[var(--accent)]" />
            <p className="font-display text-sm font-semibold text-[var(--ink)]">
              Lepaskan gambar untuk dianalisis
            </p>
          </div>
        </div>
      )}

      {/* Left/Center: Conversation Stream + Composer */}
      <section
        aria-label="Percakapan xmint-989910"
        className="lg:col-span-8 flex min-h-0 flex-col"
      >
        {/* Subtle top actions row when messages exist */}
        {messages.length > 0 && (
          <div className="mb-2 flex items-center justify-between px-1 text-xs text-[var(--ink-subtle)]">
            <span className="font-mono tabular-nums">{messages.length} pesan</span>
            {confirmClear ? (
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[var(--ink-muted)]">Hapus riwayat?</span>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('medium');
                    setConfirmClear(false);
                    onClearChat();
                  }}
                  className="tap-spring min-h-[32px] rounded-lg px-2.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                >
                  Ya, hapus
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="tap-spring min-h-[32px] rounded-lg px-2 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--glass-inset)]"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="tap-spring inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 text-[11px] text-[var(--ink-subtle)] hover:text-[var(--ink)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Bersihkan</span>
              </button>
            )}
          </div>
        )}

        {/* Error banner */}
        {combinedError && (
          <div
            role="alert"
            className="glass-surface mb-2.5 flex items-start justify-between gap-3 rounded-2xl border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
          >
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="leading-relaxed">{combinedError}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                onDismissError();
              }}
              aria-label="Tutup pesan galat"
              className="shrink-0 rounded-lg p-1 hover:bg-rose-500/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Scrollable message list */}
        <div className="flex-1 min-h-0 overflow-y-auto px-0.5 pb-3 space-y-3.5">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-3 py-8 text-center">
              <ChatEmptyOrb className="h-28 w-28" />
              <h1 className="mt-3 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--ink)]">
                Tanyakan apa saja
              </h1>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--ink-muted)]">
                Sapaan dijawab instan. Pertanyaan mendalam diperdebatkan oleh agen Gemini &amp; Groq dengan skor keyakinan yang jujur. Ketik{' '}
                <code className="font-mono text-xs text-[var(--accent)]">/</code> untuk perintah cepat.
              </p>

              <div className="mt-6 grid w-full max-w-xl grid-cols-1 sm:grid-cols-3 gap-2.5">
                {EXAMPLE_PROMPTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      triggerHaptic('light');
                      onSendText(item.text);
                    }}
                    className="glass-surface tap-spring flex min-h-[76px] flex-col justify-between rounded-2xl p-3.5 text-left transition-colors hover:border-[var(--accent)]/40"
                  >
                    <span className="font-display text-[11px] font-semibold text-[var(--accent)]">
                      {item.label}
                    </span>
                    <span className="mt-1 line-clamp-2 text-xs leading-snug text-[var(--ink-muted)]">
                      {item.text}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isFastPath = msg.trace?.mode === 'fast_path';
              const hasDebateMeta =
                !isUser &&
                !isFastPath &&
                msg.trace &&
                msg.trace.mode !== 'plan_redirect' &&
                msg.trace.mode !== 'blocked';
              const showConfidence = !isUser && !isFastPath && Boolean(msg.confidence);
              const isNew = msg.createdAt >= mountTimeRef.current;
              const isMobileExpanded = Boolean(mobileOpenIds[msg.id]);
              const isInspected = inspectedMessage?.id === msg.id;

              if (isUser) {
                return (
                  <article key={msg.id} className="flex justify-end">
                    <div className="max-w-[86%] sm:max-w-[76%] rounded-3xl rounded-br-lg bg-[var(--accent)] px-4 py-3 text-sm font-medium leading-relaxed text-[var(--accent-fg)] shadow-sm">
                      {msg.imagePreview && (
                        <img
                          src={msg.imagePreview}
                          alt="Lampiran pengguna"
                          className="mb-2 max-h-52 w-auto rounded-2xl object-cover"
                        />
                      )}
                      {msg.transcript && (
                        <p className="mb-1 font-mono text-[10px] opacity-80">
                          Transkrip suara · {msg.transcript}
                        </p>
                      )}
                      <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                      <div className="mt-1 text-right font-mono text-[10px] opacity-70">
                        {formatTimeShort(msg.createdAt)}
                      </div>
                    </div>
                  </article>
                );
              }

              return (
                <article key={msg.id} className="flex items-start gap-2.5 sm:gap-3">
                  <div className="pt-1">
                    <ConfidenceRing
                      confidence={showConfidence ? msg.confidence : undefined}
                      size={38}
                    />
                  </div>

                  <div
                    className={`glass-surface min-w-0 flex-1 rounded-3xl rounded-tl-lg px-4 py-3.5 transition-colors ${
                      hasDebateMeta && isInspected
                        ? 'lg:border-[var(--accent)]/40'
                        : ''
                    }`}
                  >
                    {/* Header metadata row ONLY for non-fast-path debate/vision answers */}
                    {showConfidence && msg.confidence && (
                      <div className="mb-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--ink-muted)]">
                        <span className="font-mono font-semibold tabular-nums text-[var(--ink)]">
                          Keyakinan {msg.confidence.percent}%
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{msg.confidence.verdict}</span>
                        {msg.confidence.unverifiedLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 dark:text-amber-400">
                              {msg.confidence.unverifiedLabel}
                            </span>
                          </>
                        )}
                      </div>
                    )}

                    {/* Markdown formatted answer */}
                    <MarkdownRenderer content={msg.content} animateReveal={isNew} />

                    {/* Action footer: rating + debate trigger (hidden on fast-path greetings) */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--glass-border)]">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleRate(msg.id, 'up')}
                          aria-label="Nilai jawaban bagus"
                          aria-pressed={msg.rating === 'up'}
                          className={`tap-spring relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                            msg.rating === 'up'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : 'text-[var(--ink-subtle)] hover:bg-[var(--glass-inset)] hover:text-[var(--ink)]'
                          }`}
                        >
                          <ThumbsUp className="h-4 w-4" />
                          <ParticleBurst burstKey={burstMap[`${msg.id}:up`] ?? 0} tone="up" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRate(msg.id, 'down')}
                          aria-label="Nilai jawaban kurang baik"
                          aria-pressed={msg.rating === 'down'}
                          className={`tap-spring relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                            msg.rating === 'down'
                              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
                              : 'text-[var(--ink-subtle)] hover:bg-[var(--glass-inset)] hover:text-[var(--ink)]'
                          }`}
                        >
                          <ThumbsDown className="h-4 w-4" />
                          <ParticleBurst burstKey={burstMap[`${msg.id}:down`] ?? 0} tone="down" />
                        </button>
                        <span className="ml-1 font-mono text-[10px] text-[var(--ink-subtle)]">
                          {formatTimeShort(msg.createdAt)}
                        </span>
                      </div>

                      {hasDebateMeta && msg.trace && (
                        <div className="flex items-center gap-1.5">
                          {/* Desktop: select for right-side Orbit Inspector */}
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('light');
                              setInspectedId(msg.id);
                            }}
                            className={`tap-spring hidden lg:inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-2.5 text-[11.5px] font-medium transition-colors ${
                              isInspected
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'text-[var(--ink-muted)] hover:bg-[var(--glass-inset)] hover:text-[var(--ink)]'
                            }`}
                          >
                            <Orbit className="h-3.5 w-3.5" />
                            <span>
                              Detail debat · {msg.trace.llmCallsUsed}/{msg.trace.llmCallBudget} ·{' '}
                              {(msg.trace.durationMs / 1000).toFixed(1)} dtk
                            </span>
                          </button>

                          {/* Mobile: toggle inline Orbit diagram */}
                          <button
                            type="button"
                            onClick={() => toggleMobileDebate(msg.id)}
                            aria-expanded={isMobileExpanded}
                            className="tap-spring inline-flex lg:hidden min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 text-[11.5px] font-medium text-[var(--ink-muted)] hover:bg-[var(--glass-inset)] hover:text-[var(--ink)]"
                          >
                            <Orbit className="h-3.5 w-3.5 text-[var(--accent)]" />
                            <span>Detail debat</span>
                            {isMobileExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Mobile inline lazy-loaded Orbit inspector */}
                    {hasDebateMeta && msg.trace && isMobileExpanded && (
                      <div className="mt-3 pt-3 border-t border-[var(--glass-border)] lg:hidden">
                        <Suspense fallback={<OrbitSkeleton />}>
                          <DebateOrbit trace={msg.trace} confidence={msg.confidence} />
                        </Suspense>
                      </div>
                    )}
                  </div>
                </article>
              );
            })
          )}

          {/* Active thinking skeleton card */}
          {isBusy && (
            <div className="flex items-start gap-2.5 sm:gap-3" aria-live="polite">
              <div className="pt-1">
                <ConfidenceRing isLive size={38} />
              </div>
              <div className="glass-surface flex-1 rounded-3xl rounded-tl-lg px-4 py-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-display font-medium text-violet-700 dark:text-violet-300">
                    {progress?.stage || 'Memproses'}
                  </span>
                  {progress && progress.callsBudget > 1 && (
                    <span className="font-mono text-[11px] tabular-nums text-[var(--ink-subtle)]">
                      {progress.callsUsed}/{progress.callsBudget}
                    </span>
                  )}
                </div>
                {progress?.detail && (
                  <p className="text-xs text-[var(--ink-muted)]">{progress.detail}</p>
                )}
                <div className="space-y-2 pt-0.5">
                  <div className="skeleton-line h-2.5 w-11/12" />
                  <div className="skeleton-line h-2.5 w-4/5" />
                  <div className="skeleton-line h-2.5 w-3/5" />
                </div>
              </div>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Bottom Composer Dock */}
        <div className="pt-1.5">
          {/* Slash command palette */}
          {showPalette && (
            <CommandPalette
              query={draft.trim()}
              activeIndex={paletteIndex}
              onHoverIndex={setPaletteIndex}
              onSelect={executeSlashCommand}
            />
          )}

          {/* Live recording waveform bar */}
          {recordingState.active && (
            <div className="glass-strong mb-2 flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500 reactor-pulse" />
                <span className="font-medium text-[var(--ink)]">Merekam suara…</span>
              </div>
              <div className="flex flex-1 items-center justify-center gap-1 h-5 max-w-[140px]" aria-hidden="true">
                {[0.5, 0.85, 1, 0.7, 0.95, 0.6, 0.45].map((mul, i) => {
                  const h = Math.max(4, Math.min(20, 4 + recordingState.level * 18 * mul));
                  return (
                    <span
                      key={i}
                      className="w-1 rounded-full bg-rose-500/80 transition-[height] duration-75"
                      style={{ height: `${h}px` }}
                    />
                  );
                })}
              </div>
              <span className="font-mono tabular-nums text-[var(--ink-muted)]">
                {recordingState.seconds} dtk
              </span>
            </div>
          )}

          {/* Transcribing status */}
          {isTranscribing && (
            <div className="glass-strong mb-2 flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-xs text-[var(--ink-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              <span>Mentranskripsikan audio dengan Whisper…</span>
            </div>
          )}

          {/* Inline transcript preview/edit bar before sending */}
          {pendingTranscript && (
            <div className="glass-strong mb-2 rounded-2xl p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                <span className="font-semibold text-[var(--ink)]">
                  Periksa transkrip suara sebelum kirim
                </span>
                {pendingTranscript.model && (
                  <span className="font-mono text-[10px]">{pendingTranscript.model}</span>
                )}
              </div>
              <textarea
                rows={2}
                value={pendingTranscript.text}
                onChange={(e) =>
                  setPendingTranscript((prev) => (prev ? { ...prev, text: e.target.value } : null))
                }
                aria-label="Edit transkrip suara"
                className="glass-inset w-full resize-none rounded-xl px-3 py-2 text-sm text-[var(--ink)] focus:outline-none"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingTranscript(null)}
                  className="tap-spring min-h-[38px] rounded-xl px-3 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--glass-inset)]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmTranscript}
                  className="tap-spring inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                >
                  <SendHorizontal className="h-3.5 w-3.5" />
                  <span>Kirim transkrip</span>
                </button>
              </div>
            </div>
          )}

          {/* Pending image preview */}
          {pendingImage && (
            <div className="glass-strong mb-2 flex items-center gap-3 rounded-2xl p-2.5">
              <img
                src={pendingImage.previewUrl}
                alt="Pratinjau gambar"
                className="h-12 w-12 rounded-xl object-cover"
              />
              <div className="min-w-0 flex-1 text-xs">
                <p className="truncate font-medium text-[var(--ink)]">{pendingImage.file.name}</p>
                <p className="text-[11px] text-[var(--ink-muted)]">
                  Tambahkan pertanyaan lalu tekan kirim
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(pendingImage.previewUrl);
                  setPendingImage(null);
                }}
                aria-label="Hapus lampiran gambar"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-muted)] hover:bg-[var(--glass-inset)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Floating glass input bar */}
          <form
            onSubmit={handleSubmit}
            className="glass-strong flex items-end gap-1 rounded-[26px] p-1.5 pl-2.5"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) attachImageFile(f);
                e.currentTarget.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isBusy || isTranscribing}
              aria-label="Lampirkan gambar"
              title="Lampirkan gambar"
              className="tap-spring flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--glass-inset)] hover:text-[var(--ink)] disabled:opacity-45"
            >
              <ImagePlus className="h-4.5 w-4.5" />
            </button>

            <button
              type="button"
              onClick={onRequestLocation}
              disabled={locationLoading}
              aria-label={userCoords ? 'Lokasi GPS aktif' : 'Aktifkan lokasi untuk cuaca'}
              title={
                userCoords
                  ? `Lokasi aktif (${userCoords.lat.toFixed(2)}, ${userCoords.lon.toFixed(2)})`
                  : 'Gunakan lokasi GPS untuk cuaca'
              }
              className={`tap-spring hidden sm:flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors ${
                userCoords
                  ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--glass-inset)] hover:text-[var(--ink)]'
              }`}
            >
              {locationLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <MapPin className="h-4.5 w-4.5" />
              )}
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isBusy}
              placeholder={
                pendingImage
                  ? 'Tanya soal gambar…'
                  : 'Tulis pesan atau /…'
              }
              aria-label="Kolom pesan"
              className="max-h-32 min-h-[44px] flex-1 resize-none bg-transparent px-2 py-2.5 text-sm leading-[24px] text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
            />

            <VoiceOrb
              disabled={isBusy}
              isTranscribing={isTranscribing}
              onAudioCaptured={(b, m) => void handleAudioCaptured(b, m)}
              onError={(msg) => setLocalError(msg)}
              onRecordingChange={(active, level, seconds) =>
                setRecordingState({ active, level, seconds })
              }
            />

            <button
              type="submit"
              disabled={isBusy || isTranscribing || (!draft.trim() && !pendingImage)}
              aria-label="Kirim pesan"
              className="tap-spring flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-35"
            >
              {isBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <SendHorizontal className="h-4.5 w-4.5" />
              )}
            </button>
          </form>
        </div>
      </section>

      {/* Right Column (Desktop): Living Orbit Debate Inspector */}
      <aside
        aria-label="Inspektor Debat dan Data"
        className="hidden lg:flex lg:col-span-4 min-h-0 flex-col glass-surface rounded-3xl p-4"
      >
        <div className="mb-3 flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--glass-border)]">
          <div className="flex items-center gap-2">
            <Orbit className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="font-display text-sm font-semibold text-[var(--ink)]">
              Inspektor Debat &amp; Data
            </h2>
          </div>
          {inspectedMessage?.trace && (
            <span className="font-mono text-[11px] tabular-nums text-[var(--ink-subtle)]">
              {inspectedMessage.trace.llmCallsUsed}/{inspectedMessage.trace.llmCallBudget}
            </span>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
          {isBusy ? (
            <Suspense fallback={<OrbitSkeleton />}>
              <DebateOrbit
                trace={{
                  route: 'general',
                  mode: 'debate',
                  llmCallsUsed: progress?.callsUsed ?? 0,
                  llmCallBudget: progress?.callsBudget ?? 12,
                  hadRebuttal: false,
                  hadSelfAssessment: false,
                  liveToolsUsed: [],
                  claims: [],
                  critiques: [],
                  modelsUsed: [],
                  risk: { level: 'safe', matchedRule: null, reason: '' },
                  calibrationOffsetApplied: 0,
                  durationMs: 0,
                }}
                isLive
                liveStep={progress?.detail || progress?.stage || 'Menjalankan debat multi-agen…'}
              />
            </Suspense>
          ) : inspectedMessage?.trace ? (
            <Suspense fallback={<OrbitSkeleton />}>
              <DebateOrbit
                trace={inspectedMessage.trace}
                confidence={inspectedMessage.confidence}
              />
            </Suspense>
          ) : (
            <div className="flex h-full flex-col items-center justify-center px-4 py-10 text-center">
              <InspectorEmptyOrbit className="h-24 w-24" />
              <p className="mt-3 font-display text-sm font-medium text-[var(--ink)]">
                Orbit debat siap
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                Kirim pertanyaan analitis untuk melihat simpul agen, pulsa kritik, skor arbiter, dan linimasa waktu di sini. Sapaan ringan memakai jalur cepat tanpa debat.
              </p>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
