import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bookmark,
  Contrast,
  ListChecks,
  MessageSquare,
  Moon,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { ProviderId } from './config/models';
import { AmbientMesh, type AmbientMood } from './components/AmbientMesh';
import { ChatView, type TranscribeResult } from './components/ChatView';
import { MemoryView } from './components/MemoryView';
import { PlannerView } from './components/PlannerView';
import { SettingsView } from './components/SettingsView';
import { StatusView } from './components/StatusView';
import {
  cycleTheme,
  getThemeLabel,
  resolveTheme,
  triggerHaptic,
  type ResolvedTheme,
} from './utils/theme';
import {
  DEFAULT_REPUTATION,
  formatJakartaDateTime,
  propagateBlockedDependents,
  updateAgentReputation,
} from './core/logic';
import {
  executeTaskPlan,
  generatePromptSuggestion,
  generateTaskPlan,
  runMultiAgentPipeline,
  runProviderTestCall,
  runStartupModelDiscovery,
  runVisionQuery,
  transcribeAudioBlob,
  type PipelineProgress,
} from './core/orchestrator';
import { rateLimiter, type ModelRuntimeStatus } from './core/rateLimiter';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, storage } from './core/storage';
import type {
  AgentReputationMap,
  AppSettings,
  ChatMessage,
  FeedbackEntry,
  KnowledgeNote,
  PromptSuggestion,
  ProviderTestResult,
  ServerConfigStatus,
  TaskPlan,
  UserGoal,
} from './core/types';

type ActiveTab = 'chat' | 'plan' | 'memory' | 'status' | 'settings';

const NAV_ITEMS: { id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'chat', label: 'Obrolan', icon: MessageSquare },
  { id: 'plan', label: 'Rencana', icon: ListChecks },
  { id: 'memory', label: 'Memori', icon: Bookmark },
  { id: 'status', label: 'Status', icon: Activity },
  { id: 'settings', label: 'Pengaturan', icon: Settings },
];

function fileToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('chat');
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [notes, setNotes] = useState<KnowledgeNote[]>([]);
  const [goals, setGoals] = useState<UserGoal[]>([]);
  const [plans, setPlans] = useState<TaskPlan[]>([]);
  const [feedback, setFeedback] = useState<FeedbackEntry[]>([]);
  const [suggestions, setSuggestions] = useState<PromptSuggestion[]>([]);
  const [reputation, setReputation] = useState<AgentReputationMap>({ ...DEFAULT_REPUTATION });

  const [isChatBusy, setIsChatBusy] = useState(false);
  const [progress, setProgress] = useState<PipelineProgress | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);

  const [isPlanning, setIsPlanning] = useState(false);
  const [runningPlanId, setRunningPlanId] = useState<string | null>(null);

  const [serverConfig, setServerConfig] = useState<ServerConfigStatus>({
    geminiConfigured: true,
    groqConfigured: false,
    serverTimeJakarta: formatJakartaDateTime(),
  });
  const [modelStatuses, setModelStatuses] = useState<ModelRuntimeStatus[]>(() =>
    rateLimiter.getSnapshot()
  );
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discoveryInfo, setDiscoveryInfo] = useState<{
    geminiStatus: number | null;
    geminiCount: number;
    groqStatus: number | null;
    groqCount: number;
    lastRunAt: string | null;
  }>({
    geminiStatus: null,
    geminiCount: 0,
    groqStatus: null,
    groqCount: 0,
    lastRunAt: null,
  });
  const [testingProvider, setTestingProvider] = useState<ProviderId | null>(null);
  const [testResults, setTestResults] = useState<Partial<Record<ProviderId, ProviderTestResult>>>({});

  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    resolveTheme(loadSettings().theme),
  );
  const touchStartRef = useRef<{ x: number; y: number; ignore: boolean } | null>(null);

  // Sync resolved theme (.dark / .amoled) on <html>, listening to system & time of day
  useEffect(() => {
    const apply = () => {
      const next = resolveTheme(settings.theme);
      setResolvedTheme(next);
      const root = document.documentElement;
      root.classList.toggle('dark', next === 'dark' || next === 'amoled');
      root.classList.toggle('amoled', next === 'amoled');
    };
    apply();
    saveSettings(settings);

    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onMq = () => {
      if (settings.theme === 'auto') apply();
    };
    mq?.addEventListener?.('change', onMq);

    const timer =
      settings.theme === 'auto' ? window.setInterval(apply, 5 * 60 * 1000) : null;

    return () => {
      mq?.removeEventListener?.('change', onMq);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [settings]);

  // Ambient mesh mood follows real app state
  const ambientMood = useMemo<AmbientMood>(() => {
    if (errorBanner) return 'error';
    if (isChatBusy || isPlanning || Boolean(runningPlanId)) return 'thinking';
    const lastConfidenceMsg = [...messages]
      .reverse()
      .find(
        (m) =>
          m.role === 'assistant' &&
          m.trace?.mode !== 'fast_path' &&
          typeof m.confidence?.percent === 'number',
      );
    if (lastConfidenceMsg?.confidence) {
      if (lastConfidenceMsg.confidence.percent >= 70) return 'high';
      if (lastConfidenceMsg.confidence.percent < 55) return 'low';
    }
    return 'idle';
  }, [errorBanner, isChatBusy, isPlanning, runningPlanId, messages]);

  // Subscribe to rate limiter state changes
  useEffect(() => {
    const unsub = rateLimiter.subscribe(() => {
      setModelStatuses(rateLimiter.getSnapshot());
    });
    return unsub;
  }, []);

  const runDiscovery = useCallback(async () => {
    setIsDiscovering(true);
    try {
      const res = await runStartupModelDiscovery();
      setServerConfig(res.config);
      setDiscoveryInfo({
        geminiStatus: res.geminiStatus,
        geminiCount: res.geminiCount,
        groqStatus: res.groqStatus,
        groqCount: res.groqCount,
        lastRunAt: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      });
      setModelStatuses(rateLimiter.getSnapshot());
    } finally {
      setIsDiscovering(false);
    }
  }, []);

  // Load IndexedDB data & run automated startup model health check
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [m, n, g, p, f, s, r] = await Promise.all([
          storage.getMessages(),
          storage.getNotes(),
          storage.getGoals(),
          storage.getPlans(),
          storage.getFeedback(),
          storage.getSuggestions(),
          storage.getReputation(),
        ]);
        if (!alive) return;
        setMessages(m);
        setNotes(n);
        setGoals(g);
        setPlans(p);
        setFeedback(f);
        setSuggestions(s);
        setReputation(r);
      } catch {
        // IndexedDB blocked in private sandbox; keep in-memory state
      }
    })();
    void runDiscovery();
    return () => {
      alive = false;
    };
  }, [runDiscovery]);

  const handleCreatePlan = useCallback(async (goal: string) => {
    setIsPlanning(true);
    try {
      const plan = await generateTaskPlan(goal);
      await storage.putPlan(plan).catch(() => {});
      setPlans((prev) => [plan, ...prev]);
    } finally {
      setIsPlanning(false);
    }
  }, []);

  const handleSendText = useCallback(
    async (rawText: string, transcriptSource?: string) => {
      const text = rawText.trim();
      if (!text || isChatBusy) return;
      setErrorBanner(null);

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        content: text,
        transcript: transcriptSource,
        createdAt: Date.now(),
      };
      const nextHistory = [...messages, userMsg];
      setMessages(nextHistory);
      void storage.putMessage(userMsg).catch(() => {});

      setIsChatBusy(true);
      setProgress({ stage: 'Router', detail: 'Memulai orkestrasi…', callsUsed: 0, callsBudget: settings.maxLlmCalls });

      try {
        const out = await runMultiAgentPipeline({
          userText: text,
          history: messages,
          notes,
          goals,
          feedback,
          reputation,
          settings,
          onProgress: (p) => setProgress(p),
        });

        const botMsg: ChatMessage = {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          content: out.content,
          createdAt: Date.now(),
          confidence: out.confidence,
          trace: out.trace,
          rating: null,
        };
        setMessages((prev) => [...prev, botMsg]);
        void storage.putMessage(botMsg).catch(() => {});

        if (out.planGoalToTrigger) {
          setActiveTab('plan');
          void handleCreatePlan(out.planGoalToTrigger);
        }
      } catch {
        setErrorBanner('Terjadi kendala saat menjalankan pipeline. Silakan coba lagi atau periksa tab Status.');
      } finally {
        setIsChatBusy(false);
        setProgress(null);
      }
    },
    [isChatBusy, messages, notes, goals, feedback, reputation, settings, handleCreatePlan]
  );

  const handleSendImage = useCallback(
    async (file: File, question: string) => {
      if (isChatBusy) return;
      setErrorBanner(null);
      if (file.size > 8 * 1024 * 1024) {
        setErrorBanner('Ukuran gambar maksimal 8 MB.');
        return;
      }

      try {
        const base64 = await fileToBase64(file);
        const dataUrl = `data:${file.type};base64,${base64}`;
        const userMsg: ChatMessage = {
          id: `u-${Date.now()}`,
          role: 'user',
          content: question.trim() || 'Deskripsikan dan baca teks (OCR) pada gambar ini.',
          imagePreview: dataUrl,
          createdAt: Date.now(),
        };
        setMessages((prev) => [...prev, userMsg]);
        void storage.putMessage(userMsg).catch(() => {});

        setIsChatBusy(true);
        setProgress({ stage: 'Visi', detail: 'Menganalisis gambar & OCR…', callsUsed: 0, callsBudget: 1 });

        const out = await runVisionQuery({
          imageBase64: base64,
          mimeType: file.type || 'image/jpeg',
          question,
        });

        const botMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: out.content,
          createdAt: Date.now(),
          confidence: out.confidence,
          trace: out.trace,
          rating: null,
        };
        setMessages((prev) => [...prev, botMsg]);
        void storage.putMessage(botMsg).catch(() => {});
      } catch {
        setErrorBanner('Gagal membaca berkas gambar.');
      } finally {
        setIsChatBusy(false);
        setProgress(null);
      }
    },
    [isChatBusy]
  );

  const handleTranscribeAudio = useCallback(
    async (blob: Blob, mimeType: string): Promise<TranscribeResult> => {
      if (isChatBusy) {
        return { ok: false, transcript: '', reason: 'Sedang memproses pesan lain.' };
      }
      setErrorBanner(null);
      if (blob.size > 9 * 1024 * 1024) {
        const msg = 'Ukuran audio maksimal 9 MB.';
        setErrorBanner(msg);
        return { ok: false, transcript: '', reason: msg };
      }

      try {
        const base64 = await fileToBase64(blob);
        const res = await transcribeAudioBlob(base64, mimeType);
        if (!res.ok || !res.transcript) {
          const reason = res.reason || 'Audio hening atau gagal ditranskripsikan.';
          return { ok: false, transcript: '', reason };
        }
        return { ok: true, transcript: res.transcript, model: res.model || 'whisper' };
      } catch {
        return { ok: false, transcript: '', reason: 'Gagal memproses audio.' };
      }
    },
    [isChatBusy],
  );

  const handleRequestLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setErrorBanner('Browser ini tidak mendukung geolokasi.');
      return;
    }
    setLocationLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setSettings((prev) => ({
          ...prev,
          userCoords: { lat: pos.coords.latitude, lon: pos.coords.longitude },
        }));
        setLocationLoading(false);
      },
      () => {
        setErrorBanner('Izin lokasi ditolak atau tidak tersedia. Cuaca memakai default Jakarta.');
        setLocationLoading(false);
      },
      { timeout: 8000 }
    );
  }, []);

  const handleRateMessage = useCallback(
    async (messageId: string, rating: 'up' | 'down') => {
      const idx = messages.findIndex((m) => m.id === messageId);
      if (idx < 0) return;
      const target = messages[idx];
      if (target.rating === rating) return;

      const updatedMsg: ChatMessage = { ...target, rating };
      setMessages((prev) => prev.map((m) => (m.id === messageId ? updatedMsg : m)));
      void storage.putMessage(updatedMsg).catch(() => {});

      const prevUser = [...messages.slice(0, idx)].reverse().find((m) => m.role === 'user');
      const agentsInvolved = Array.from(
        new Set((target.trace?.claims ?? []).map((c) => c.agentId))
      );

      const entry: FeedbackEntry = {
        id: `fb-${messageId}`,
        messageId,
        rating,
        route: target.trace?.route ?? 'general',
        predictedConfidence: target.confidence?.score ?? 0.5,
        agentsInvolved,
        userPromptSnippet: (prevUser?.content ?? '').slice(0, 140),
        assistantSnippet: target.content.slice(0, 180),
        createdAt: Date.now(),
      };

      setFeedback((prev) => [entry, ...prev.filter((f) => f.id !== entry.id)]);
      void storage.putFeedback(entry).catch(() => {});

      if (agentsInvolved.length > 0) {
        const nextRep = updateAgentReputation(reputation, agentsInvolved, rating);
        setReputation(nextRep);
        void storage.saveReputation(nextRep).catch(() => {});
      }
    },
    [messages, reputation]
  );

  const handleClearChat = useCallback(async () => {
    setMessages([]);
    await storage.clearMessages().catch(() => {});
  }, []);

  const handleRunPlan = useCallback(
    async (planId: string) => {
      const target = plans.find((p) => p.id === planId);
      if (!target || runningPlanId) return;
      setRunningPlanId(planId);
      try {
        await executeTaskPlan(target, (updated) => {
          setPlans((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          void storage.putPlan(updated).catch(() => {});
        });
      } finally {
        setRunningPlanId(null);
      }
    },
    [plans, runningPlanId]
  );

  const handleRetryFailed = useCallback(
    async (planId: string) => {
      const target = plans.find((p) => p.id === planId);
      if (!target || runningPlanId) return;
      const resetTasks = target.tasks.map((t) =>
        t.status === 'failed' || (t.status === 'blocked' && t.risk !== 'blocked')
          ? { ...t, status: 'pending' as const, error: undefined }
          : t
      );
      const resetPlan: TaskPlan = {
        ...target,
        status: 'ready',
        tasks: propagateBlockedDependents(resetTasks),
        updatedAt: Date.now(),
      };
      setPlans((prev) => prev.map((p) => (p.id === planId ? resetPlan : p)));
      setRunningPlanId(planId);
      try {
        await executeTaskPlan(resetPlan, (updated) => {
          setPlans((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          void storage.putPlan(updated).catch(() => {});
        });
      } finally {
        setRunningPlanId(null);
      }
    },
    [plans, runningPlanId]
  );

  const handleDeletePlan = useCallback(async (planId: string) => {
    setPlans((prev) => prev.filter((p) => p.id !== planId));
    await storage.deletePlan(planId).catch(() => {});
  }, []);

  const handleAddNote = useCallback(async (title: string, content: string, tags: string[]) => {
    const now = Date.now();
    const note: KnowledgeNote = {
      id: `note-${now}-${Math.random().toString(36).slice(2, 5)}`,
      title,
      content,
      tags,
      createdAt: now,
      updatedAt: now,
    };
    setNotes((prev) => [note, ...prev]);
    await storage.putNote(note).catch(() => {});
  }, []);

  const handleDeleteNote = useCallback(async (id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
    await storage.deleteNote(id).catch(() => {});
  }, []);

  const handleAddGoal = useCallback(async (title: string, description: string) => {
    const now = Date.now();
    const goal: UserGoal = {
      id: `goal-${now}`,
      title,
      description,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    setGoals((prev) => [goal, ...prev]);
    await storage.putGoal(goal).catch(() => {});
  }, []);

  const handleToggleGoalStatus = useCallback(async (goal: UserGoal) => {
    const nextStatus: UserGoal['status'] =
      goal.status === 'active' ? 'done' : goal.status === 'done' ? 'paused' : 'active';
    const updated: UserGoal = { ...goal, status: nextStatus, updatedAt: Date.now() };
    setGoals((prev) => prev.map((g) => (g.id === goal.id ? updated : g)));
    await storage.putGoal(updated).catch(() => {});
  }, []);

  const handleDeleteGoal = useCallback(async (id: string) => {
    setGoals((prev) => prev.filter((g) => g.id !== id));
    await storage.deleteGoal(id).catch(() => {});
  }, []);

  const handleGenerateSuggestion = useCallback(async () => {
    const sug = await generatePromptSuggestion(feedback);
    if (!sug) return;
    setSuggestions((prev) => [sug, ...prev]);
    await storage.putSuggestion(sug).catch(() => {});
  }, [feedback]);

  const handleApproveSuggestion = useCallback(async (sug: PromptSuggestion) => {
    const updated: PromptSuggestion = { ...sug, status: 'approved' };
    setSuggestions((prev) => prev.map((s) => (s.id === sug.id ? updated : s)));
    await storage.putSuggestion(updated).catch(() => {});
    setSettings((prev) => ({
      ...prev,
      activePromptAddons: prev.activePromptAddons.includes(sug.instructionDelta)
        ? prev.activePromptAddons
        : [...prev.activePromptAddons, sug.instructionDelta],
    }));
  }, []);

  const handleRejectSuggestion = useCallback(async (sug: PromptSuggestion) => {
    const updated: PromptSuggestion = { ...sug, status: 'rejected' };
    setSuggestions((prev) => prev.map((s) => (s.id === sug.id ? updated : s)));
    await storage.putSuggestion(updated).catch(() => {});
  }, []);

  const handleRemoveAddon = useCallback((addon: string) => {
    setSettings((prev) => ({
      ...prev,
      activePromptAddons: prev.activePromptAddons.filter((a) => a !== addon),
    }));
  }, []);

  const handleExportJson = useCallback(async () => {
    const json = await storage.exportAllJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `xmint-989910-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, []);

  const handleForgetEverything = useCallback(async () => {
    await storage.forgetEverything().catch(() => {});
    setMessages([]);
    setNotes([]);
    setGoals([]);
    setPlans([]);
    setFeedback([]);
    setSuggestions([]);
    setReputation({ ...DEFAULT_REPUTATION });
    setSettings({ ...DEFAULT_SETTINGS });
  }, []);

  const handleTestProvider = useCallback(async (provider: ProviderId) => {
    setTestingProvider(provider);
    try {
      const res = await runProviderTestCall(provider);
      setTestResults((prev) => ({ ...prev, [provider]: res }));
      setModelStatuses(rateLimiter.getSnapshot());
    } finally {
      setTestingProvider(null);
    }
  }, []);

  const handleCycleTheme = () => {
    triggerHaptic('light');
    setSettings((prev) => ({ ...prev, theme: cycleTheme(prev.theme) }));
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    const ignore = Boolean(
      target?.closest('table, pre, code, input, textarea, select, [data-no-swipe]'),
    );
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      ignore,
    };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || start.ignore || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < 68 || Math.abs(dx) < Math.abs(dy) * 1.6) return;

    const currentIndex = NAV_ITEMS.findIndex((item) => item.id === activeTab);
    if (dx < 0 && currentIndex < NAV_ITEMS.length - 1) {
      triggerHaptic('light');
      setActiveTab(NAV_ITEMS[currentIndex + 1].id);
    } else if (dx > 0 && currentIndex > 0) {
      triggerHaptic('light');
      setActiveTab(NAV_ITEMS[currentIndex - 1].id);
    }
  };

  const ThemeIcon =
    settings.theme === 'auto'
      ? Sparkles
      : settings.theme === 'light'
        ? Sun
        : settings.theme === 'amoled'
          ? Contrast
          : Moon;

  return (
    <div className="relative min-h-dvh flex flex-col text-[var(--ink)]">
      {/* Living Glass 30fps Ambient Gradient Mesh */}
      <AmbientMesh mood={ambientMood} resolvedTheme={resolvedTheme} />

      {/* Compact 3-zone floating glass Top Bar (52px mobile -> combined sticky 116px <= 15% of 844px) */}
      <header className="sticky top-0 z-30 h-[52px] lg:h-14 pt-safe glass-strong border-x-0 border-t-0">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-6">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('chat');
            }}
            className="tap-spring font-display text-base sm:text-[17px] font-semibold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0"
          >
            xmint-989910
          </button>

          {/* Zone 2: Desktop single-line text nav links with spring layoutId */}
          <nav aria-label="Navigasi utama" className="hidden lg:flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setActiveTab(item.id);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`tap-spring relative px-3.5 py-2 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-xl bg-[var(--accent-soft)] -z-10"
                    />
                  )}
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single theme-cycle button (auto -> light -> dark -> amoled) */}
          <button
            type="button"
            onClick={handleCycleTheme}
            aria-label={`Ubah tema (saat ini ${getThemeLabel(settings.theme)})`}
            title={`Tema: ${getThemeLabel(settings.theme)} — ketuk untuk ganti`}
            className="tap-spring min-h-[40px] min-w-[40px] lg:px-3.5 inline-flex items-center justify-center gap-1.5 rounded-xl glass-inset text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)]/40 whitespace-nowrap shrink-0"
          >
            <ThemeIcon className="w-4 h-4 text-[var(--accent)]" />
            <span className="hidden lg:inline">{getThemeLabel(settings.theme)}</span>
          </button>
        </div>
      </header>

      {/* Main content with swipe left/right tab switching on mobile */}
      <main
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 pt-3.5 pb-[76px] lg:pb-8"
      >
        {activeTab === 'chat' && (
          <ChatView
            messages={messages}
            isBusy={isChatBusy}
            progress={progress}
            userCoords={settings.userCoords}
            onSendText={(t, src) => void handleSendText(t, src)}
            onSendImage={(file, q) => void handleSendImage(file, q)}
            onTranscribeAudio={handleTranscribeAudio}
            onRequestLocation={handleRequestLocation}
            locationLoading={locationLoading}
            onRateMessage={(id, r) => void handleRateMessage(id, r)}
            onClearChat={() => void handleClearChat()}
            onSwitchTab={setActiveTab}
            errorBanner={errorBanner}
            onDismissError={() => setErrorBanner(null)}
          />
        )}

        {activeTab === 'plan' && (
          <PlannerView
            plans={plans}
            isPlanning={isPlanning}
            runningPlanId={runningPlanId}
            onCreatePlan={handleCreatePlan}
            onRunPlan={handleRunPlan}
            onRetryFailed={handleRetryFailed}
            onDeletePlan={handleDeletePlan}
          />
        )}

        {activeTab === 'memory' && (
          <MemoryView
            notes={notes}
            goals={goals}
            suggestions={suggestions}
            activePromptAddons={settings.activePromptAddons}
            messageCount={messages.length}
            feedback={feedback}
            onAddNote={handleAddNote}
            onDeleteNote={handleDeleteNote}
            onAddGoal={handleAddGoal}
            onToggleGoalStatus={handleToggleGoalStatus}
            onDeleteGoal={handleDeleteGoal}
            onGenerateSuggestion={handleGenerateSuggestion}
            onApproveSuggestion={handleApproveSuggestion}
            onRejectSuggestion={handleRejectSuggestion}
            onRemoveAddon={handleRemoveAddon}
            onExportJson={handleExportJson}
            onForgetEverything={handleForgetEverything}
          />
        )}

        {activeTab === 'status' && (
          <StatusView
            serverConfig={serverConfig}
            modelStatuses={modelStatuses}
            discoveryInfo={discoveryInfo}
            isDiscovering={isDiscovering}
            onRunDiscovery={runDiscovery}
            onResetCooldowns={() => {
              rateLimiter.resetCooldowns();
              setModelStatuses(rateLimiter.getSnapshot());
            }}
            onTestProvider={handleTestProvider}
            testingProvider={testingProvider}
            testResults={testResults}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            serverConfig={serverConfig}
            reputation={reputation}
            feedback={feedback}
            onUpdateSettings={setSettings}
            onRequestLocation={handleRequestLocation}
            onClearLocation={() => setSettings((prev) => ({ ...prev, userCoords: null }))}
          />
        )}
      </main>

      {/* Mobile Floating Glass Bottom Dock (56px + 8px offset; total sticky = 116px <= 15% of 844px) */}
      <nav
        aria-label="Navigasi bawah"
        className="lg:hidden fixed bottom-2 left-3 right-3 z-40 pb-safe pointer-events-none"
      >
        <div className="pointer-events-auto mx-auto max-w-md glass-strong rounded-[26px] p-1 grid grid-cols-5 h-[56px] items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setActiveTab(item.id);
                }}
                aria-current={active ? 'page' : undefined}
                className={`tap-spring relative h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[20px] transition-colors ${
                  active ? 'text-[var(--accent)]' : 'text-[var(--ink-subtle)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-dock-active"
                    transition={{ type: 'spring', stiffness: 430, damping: 32 }}
                    className="absolute inset-0 rounded-[20px] bg-[var(--accent-soft)] -z-10"
                  />
                )}
                <Icon className="w-[18px] h-[18px]" />
                <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap leading-none">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
