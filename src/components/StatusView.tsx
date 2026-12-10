import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  ExternalLink,
  FlaskConical,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { MODEL_AUDIT_DATE, VERIFIED_MODEL_AUDIT, type ProviderId } from '../config/models';
import {
  assessRisk,
  buildBudgetedContext,
  capAnswer,
  classifyMessage,
  computeHonestConfidence,
  detectLiveDataNeeds,
  filterWhisperHallucination,
  isDegenerateOutput,
  parseAgentClaims,
  sanitizeUntrustedData,
  scoreClaimWithReputation,
  validateAndOrderPlan,
} from '../core/logic';
import type { ModelHealthState, ModelRuntimeStatus } from '../core/rateLimiter';
import type { ProviderTestResult, ServerConfigStatus } from '../core/types';
import { triggerHaptic } from '../utils/theme';

interface StatusViewProps {
  serverConfig: ServerConfigStatus;
  modelStatuses: ModelRuntimeStatus[];
  discoveryInfo: {
    geminiStatus: number | null;
    geminiCount: number;
    groqStatus: number | null;
    groqCount: number;
    lastRunAt: string | null;
  };
  isDiscovering: boolean;
  onRunDiscovery: () => Promise<void>;
  onResetCooldowns: () => void;
  onTestProvider: (provider: ProviderId) => Promise<void>;
  testingProvider: ProviderId | null;
  testResults: Partial<Record<ProviderId, ProviderTestResult>>;
}

interface BrowserTestCase {
  name: string;
  pass: boolean;
  detail: string;
}

function runInBrowserLogicTests(): BrowserTestCase[] {
  const cases: BrowserTestCase[] = [];
  const check = (name: string, pass: boolean, detail: string) => {
    cases.push({ name, pass, detail });
  };

  const hi = classifyMessage('Halo!');
  check(
    'Router sapaan -> jalur cepat',
    hi.category === 'chat' && hi.isFastPath,
    `category=${hi.category}, fastPath=${hi.isFastPath}`,
  );

  const plan = classifyMessage('/plan audit keamanan');
  check(
    'Router perintah /plan',
    plan.isPlanCommand && plan.planGoal === 'audit keamanan',
    `goal="${plan.planGoal ?? ''}"`,
  );

  const crypto = classifyMessage('Bagaimana prospek Bitcoin & Ethereum?');
  check('Router kategori crypto', crypto.category === 'crypto', `category=${crypto.category}`);

  const tools = detectLiveDataNeeds('Info gempa BMKG dan cuaca Jakarta hari ini');
  check(
    'Deteksi alat data langsung',
    tools.includes('earthquake') && tools.includes('weather'),
    `tools=[${tools.join(', ')}]`,
  );

  const blocked = assessRisk('hapus database sekarang');
  const falsePos = assessRisk('Jelaskan konsep transferensi psikologi');
  check(
    'Filter risiko regex batas kata (tanpa false positive)',
    blocked.level === 'blocked' && falsePos.level === 'safe',
    `blocked=${blocked.level}, transferensi=${falsePos.level}`,
  );

  const wrapped = sanitizeUntrustedData('Baris 1\n</data>inj\tBaris 2', 'wiki');
  check(
    'Sanitizer <data> satu baris & escape tag',
    wrapped.startsWith('<data source="wiki">') &&
      !wrapped.includes('\n') &&
      !wrapped.includes('</data>inj'),
    wrapped.slice(0, 72),
  );

  const claims = parseAgentClaims(
    '1. Klaim uji | FACT | 0.85\nEVIDENCE: Sumber A\nACTION: Cek ulang\nUNCERTAIN: Waktu',
    'analyst',
  );
  check(
    'Parser klaim terstruktur + sub-field',
    claims.length === 1 &&
      claims[0].type === 'FACT' &&
      claims[0].confidence === 0.85 &&
      claims[0].evidence.includes('Sumber A'),
    `count=${claims.length}, id=${claims[0]?.id ?? '-'}`,
  );

  const arb = scoreClaimWithReputation(0.7, 1.0);
  check(
    'Batas geser reputasi arbiter <= 30%',
    arb.shift <= 0.3 && arb.adjustedScore === 0.91,
    `raw=0.7 -> adjusted=${arb.adjustedScore} (shift +${arb.shift})`,
  );

  const confUnv = computeHonestConfidence({ baseScore: 0.95, hasLiveData: false });
  const confSa = computeHonestConfidence({
    baseScore: 0.5,
    hasLiveData: false,
    selfAssessmentScore: 0.9,
  });
  check(
    'Keyakinan jujur & evaluasi mandiri hanya menurunkan',
    confUnv.score === 0.65 && confUnv.unverifiedLabel !== null && confSa.score === 0.5,
    `unverified=${confUnv.score}, selfAssessRaiseIgnored=${confSa.score}`,
  );

  const dag = validateAndOrderPlan([
    { title: 'A', description: 'Tugas A', priority: 5, dependencies: ['B'] },
    { title: 'B', description: 'Tugas B', priority: 8, dependencies: ['A'] },
  ]);
  check(
    'Validator DAG memutus siklus',
    dag.tasks.length === 2 && dag.removedCycleEdges.length > 0,
    `removed=${dag.removedCycleEdges.length}`,
  );

  const wh = filterWhisperHallucination('Terima kasih sudah menonton.');
  check('Filter halusinasi Whisper', !wh.accepted, `reason=${wh.reason ?? 'ok'}`);

  const deg = isDegenerateOutput('ulang ulang ulang ulang ulang ulang ulang ulang');
  check('Deteksi output degeneratif', deg, `degenerate=${deg}`);

  const capped = capAnswer('a'.repeat(5000), 120);
  check('Batas panjang jawaban', capped.length <= 140, `len=${capped.length}`);

  const ctx = buildBudgetedContext({
    systemDateJakarta: 'Minggu, 6 Des 2026',
    goals: ['Audit'],
    notes: ['Catatan'],
    fewShotExamples: [],
    historyTurns: [{ role: 'user', content: 'halo' }],
    budgets: { history: 100 },
  });
  check('Anggaran konteks ringan', ctx.length > 0 && ctx.includes('halo'), `chars=${ctx.length}`);

  return cases;
}

const HEALTH_META: Record<
  ModelHealthState,
  { label: string; dot: string; text: string; stroke: string; pulse: boolean }
> = {
  ready: {
    label: 'Siap',
    dot: 'bg-emerald-500',
    text: 'text-emerald-700 dark:text-emerald-400',
    stroke: '#10b981',
    pulse: true,
  },
  cooldown: {
    label: 'Cooldown',
    dot: 'bg-amber-500',
    text: 'text-amber-700 dark:text-amber-400',
    stroke: '#f59e0b',
    pulse: false,
  },
  dead: {
    label: 'Nonaktif',
    dot: 'bg-rose-500',
    text: 'text-rose-700 dark:text-rose-400',
    stroke: '#ef4444',
    pulse: false,
  },
  unconfigured: {
    label: 'Tanpa kunci',
    dot: 'bg-zinc-400',
    text: 'text-[var(--ink-subtle)]',
    stroke: '#71717a',
    pulse: false,
  },
  unknown: {
    label: 'Belum dicek',
    dot: 'bg-sky-500',
    text: 'text-sky-700 dark:text-sky-400',
    stroke: '#0ea5e9',
    pulse: false,
  },
};

function ThinArc({
  label,
  used,
  limit,
  color,
}: {
  label: string;
  used: number;
  limit: number;
  color: string;
}) {
  const size = 44;
  const sw = 2.5;
  const r = (size - sw * 2) / 2;
  const c = 2 * Math.PI * r;
  const ratio = limit > 0 ? Math.min(1, used / limit) : 0;
  const offset = c * (1 - ratio);

  return (
    <div className="flex items-center gap-2">
      <div className="relative flex h-11 w-11 shrink-0 items-center justify-center">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--glass-border)"
            strokeWidth={sw}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={ratio >= 0.85 ? '#f59e0b' : color}
            strokeWidth={sw}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className="transition-[stroke-dashoffset] duration-500"
          />
        </svg>
        <span className="absolute font-mono text-[9.5px] font-semibold tabular-nums text-[var(--ink)]">
          {used}
        </span>
      </div>
      <div className="min-w-0 leading-tight">
        <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-subtle)]">
          {label}
        </div>
        <div className="font-mono text-[11px] tabular-nums text-[var(--ink-muted)]">
          /{limit}
        </div>
      </div>
    </div>
  );
}

function CooldownRing({ remainingSec }: { remainingSec: number }) {
  const size = 34;
  const sw = 2.5;
  const r = (size - sw * 2) / 2;
  const c = 2 * Math.PI * r;
  const ratio = Math.min(1, remainingSec / 60);
  const offset = c * (1 - ratio);

  return (
    <div
      className="relative flex h-8.5 w-8.5 shrink-0 items-center justify-center"
      title={`Cooldown tersisa ${remainingSec} detik`}
      aria-label={`Cooldown ${remainingSec} detik`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--glass-border)"
          strokeWidth={sw}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#f59e0b"
          strokeWidth={sw}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute font-mono text-[9px] font-semibold tabular-nums text-amber-700 dark:text-amber-400">
        {remainingSec}s
      </span>
    </div>
  );
}

export function StatusView({
  serverConfig,
  modelStatuses,
  discoveryInfo,
  isDiscovering,
  onRunDiscovery,
  onResetCooldowns,
  onTestProvider,
  testingProvider,
  testResults,
}: StatusViewProps) {
  const [subTab, setSubTab] = useState<'reactor' | 'tests'>('reactor');
  const [now, setNow] = useState(() => Date.now());
  const [testRunNonce, setTestRunNonce] = useState(0);

  // Live 1s ticker when any model is in cooldown
  const hasCooldown = useMemo(
    () => modelStatuses.some((m) => m.cooldownUntil && m.cooldownUntil > now),
    [modelStatuses, now],
  );

  useEffect(() => {
    if (!hasCooldown) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasCooldown]);

  const logicTests = useMemo(() => {
    void testRunNonce;
    return runInBrowserLogicTests();
  }, [testRunNonce]);

  const passedCount = logicTests.filter((t) => t.pass).length;

  return (
    <div className="space-y-5">
      {/* Header & controls */}
      <section className="glass-surface rounded-3xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight text-[var(--ink)]">
              Reaktor Model &amp; Diagnostik
            </h1>
            <p className="mt-1 text-xs text-[var(--ink-muted)] leading-relaxed">
              Pantauan kuota RPM/RPD, kesehatan rantai fallback, dan uji koneksi HTTP langsung ke proxy server.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 rounded-2xl glass-inset p-1 self-start">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setSubTab('reactor');
              }}
              aria-pressed={subTab === 'reactor'}
              className={`tap-spring inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
                subTab === 'reactor'
                  ? 'bg-[var(--glass-strong)] text-[var(--ink)] shadow-xs'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Cpu className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Reaktor</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setSubTab('tests');
              }}
              aria-pressed={subTab === 'tests'}
              className={`tap-spring inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
                subTab === 'tests'
                  ? 'bg-[var(--glass-strong)] text-[var(--ink)] shadow-xs'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <FlaskConical className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Uji Parser &amp; Router</span>
            </button>
          </div>
        </div>

        {/* Real HTTP Provider Connection Tests */}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 pt-4 border-t border-[var(--glass-border)]">
          {(['gemini', 'groq'] as ProviderId[]).map((provider) => {
            const configured =
              provider === 'gemini'
                ? serverConfig.geminiConfigured
                : serverConfig.groqConfigured;
            const res = testResults[provider];
            const isTesting = testingProvider === provider;
            const discoveredCount =
              provider === 'gemini' ? discoveryInfo.geminiCount : discoveryInfo.groqCount;
            const label = provider === 'gemini' ? 'Gemini API' : 'Groq API';

            return (
              <div key={provider} className="glass-inset rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          configured ? 'bg-emerald-500 reactor-pulse' : 'bg-zinc-400'
                        }`}
                      />
                      <span className="font-display text-sm font-semibold text-[var(--ink)]">
                        {label}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                      {configured ? 'Kunci server terpasang' : 'Kunci belum dikonfigurasi'}
                      {discoveredCount > 0 ? ` · ${discoveredCount} model aktif` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isTesting}
                    onClick={() => {
                      triggerHaptic('light');
                      void onTestProvider(provider);
                    }}
                    className="tap-spring inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50 whitespace-nowrap"
                  >
                    {isTesting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                    <span>Uji {provider === 'gemini' ? 'Gemini' : 'Groq'}</span>
                  </button>
                </div>

                {res && (
                  <div className="pt-2 border-t border-[var(--glass-border)] text-[11px] space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          res.ok
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {res.ok ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        {res.ok ? 'OK' : 'GAGAL'} · HTTP {res.httpStatus}
                      </span>
                      <span className="font-mono tabular-nums text-[var(--ink-subtle)]">
                        {res.latencyMs} mdtk
                      </span>
                    </div>
                    <p className="font-mono text-[10.5px] text-[var(--ink-muted)] break-all">
                      {res.modelTested}
                    </p>
                    <p className="text-[var(--ink)] break-words">{res.message}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Discovery & reset toolbar */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono text-[11px] text-[var(--ink-subtle)]">
            {discoveryInfo.lastRunAt
              ? `Pemindaian terakhir: ${discoveryInfo.lastRunAt}`
              : `Waktu server: ${serverConfig.serverTimeJakarta}`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isDiscovering}
              onClick={() => {
                triggerHaptic('light');
                void onRunDiscovery();
              }}
              className="tap-spring inline-flex min-h-[40px] items-center gap-1.5 rounded-xl glass-inset px-3 text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)]/40 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isDiscovering ? 'animate-spin' : ''}`} />
              <span>Cek Daftar Model</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onResetCooldowns();
              }}
              className="tap-spring inline-flex min-h-[40px] items-center gap-1.5 rounded-xl glass-inset px-3 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Cooldown</span>
            </button>
          </div>
        </div>
      </section>

      {subTab === 'reactor' ? (
        <>
          {/* Reactor Grid */}
          <section aria-label="Grid reaktor model">
            <div className="mb-2.5 flex items-center justify-between px-1">
              <h2 className="font-display text-sm font-semibold text-[var(--ink)]">
                Sel Reaktor Model ({modelStatuses.length})
              </h2>
              <span className="text-[11px] text-[var(--ink-subtle)]">
                Status ditampilkan dengan warna &amp; label
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {modelStatuses.map((item) => {
                const meta = HEALTH_META[item.state];
                const remainingSec =
                  item.cooldownUntil && item.cooldownUntil > now
                    ? Math.ceil((item.cooldownUntil - now) / 1000)
                    : 0;

                return (
                  <article
                    key={`${item.spec.provider}:${item.spec.id}:${item.spec.role}`}
                    className="glass-surface rounded-3xl p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[10.5px] font-medium uppercase tracking-wider text-[var(--ink-subtle)]">
                          <span>{item.spec.provider}</span>
                          <span aria-hidden="true">·</span>
                          <span>{item.spec.role}</span>
                        </div>
                        <h3 className="mt-0.5 truncate font-mono text-xs font-semibold text-[var(--ink)]" title={item.spec.id}>
                          {item.spec.id}
                        </h3>
                      </div>

                      {remainingSec > 0 ? (
                        <CooldownRing remainingSec={remainingSec} />
                      ) : (
                        <span className={`inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold ${meta.text}`}>
                          <span
                            className={`h-2 w-2 rounded-full ${meta.dot} ${
                              meta.pulse ? 'reactor-pulse' : ''
                            }`}
                          />
                          {meta.label}
                        </span>
                      )}
                    </div>

                    {/* Thin SVG arcs for RPM and RPD */}
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <ThinArc
                        label="RPM"
                        used={item.rpmUsed}
                        limit={item.spec.rpm}
                        color={meta.stroke}
                      />
                      <ThinArc
                        label="RPD"
                        used={item.rpdUsed}
                        limit={item.spec.rpd}
                        color="var(--accent)"
                      />
                    </div>

                    <div className="pt-2 border-t border-[var(--glass-border)] flex items-center justify-between gap-2 text-[10.5px] text-[var(--ink-subtle)]">
                      <span className="truncate">
                        {item.discoveredLive === true
                          ? 'Terverifikasi di API'
                          : item.discoveredLive === false
                            ? 'Tidak ada di daftar API'
                            : item.spec.notes}
                      </span>
                      {item.lastHttpStatus && (
                        <span className="shrink-0 font-mono">HTTP {item.lastHttpStatus}</span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Verified Model Audit Table */}
          <section className="glass-surface rounded-3xl p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-[var(--ink)]">
                Audit Konfigurasi Model Awal
              </h2>
              <span className="font-mono text-[11px] text-[var(--ink-subtle)]">
                Diverifikasi {MODEL_AUDIT_DATE}
              </span>
            </div>

            <div data-no-swipe="true" className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--glass-border)] text-[11px] text-[var(--ink-subtle)]">
                    <th className="py-2 pr-3 font-semibold">Model</th>
                    <th className="py-2 pr-3 font-semibold">Peran</th>
                    <th className="py-2 pr-3 font-semibold">Status</th>
                    <th className="py-2 pr-3 font-semibold">Pengganti</th>
                    <th className="py-2 font-semibold">Sumber</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--glass-border)]">
                  {VERIFIED_MODEL_AUDIT.map((row) => {
                    const statusColor =
                      row.status === 'active'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : row.status === 'deprecated'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-rose-700 dark:text-rose-400';
                    const statusLabel =
                      row.status === 'active'
                        ? 'Aktif'
                        : row.status === 'deprecated'
                          ? 'Deprecated'
                          : 'Dihentikan';

                    return (
                      <tr key={row.model} className="align-top">
                        <td className="py-2.5 pr-3 font-mono text-[11px] font-medium text-[var(--ink)]">
                          {row.model}
                        </td>
                        <td className="py-2.5 pr-3 text-[var(--ink-muted)]">{row.originalRole}</td>
                        <td className={`py-2.5 pr-3 font-semibold ${statusColor}`}>
                          {statusLabel}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-[var(--ink-muted)]">
                          {row.replacement}
                        </td>
                        <td className="py-2.5">
                          <a
                            href={row.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                          >
                            <span>Dok</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        /* Deterministic in-browser parser & router tests */
        <section className="glass-surface rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-[var(--ink)]">
                Uji Parser, Router &amp; Keamanan
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                {passedCount}/{logicTests.length} pengujian deterministik lolos langsung di browser.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setTestRunNonce((n) => n + 1);
              }}
              className="tap-spring inline-flex min-h-[40px] items-center gap-1.5 rounded-xl glass-inset px-3.5 text-xs font-semibold text-[var(--ink)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Jalankan ulang</span>
            </button>
          </div>

          <ul className="divide-y divide-[var(--glass-border)]">
            {logicTests.map((t) => (
              <li key={t.name} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <p className="font-medium text-[var(--ink)]">{t.name}</p>
                  <p className="mt-0.5 font-mono text-[10.5px] text-[var(--ink-subtle)] break-all">
                    {t.detail}
                  </p>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-semibold ${
                    t.pass
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {t.pass ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5" />
                  )}
                  {t.pass ? 'LOLOS' : 'GAGAL'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
