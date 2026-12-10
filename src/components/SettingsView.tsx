import React from 'react';
import { Contrast, MapPin, Moon, ShieldCheck, Sparkles, Sun, Trash2 } from 'lucide-react';
import { AGENT_ROSTER, CALIBRATION_MIN_RATINGS, HARD_LLM_CALL_BUDGET } from '../config/models';
import { computeCalibrationOffset } from '../core/logic';
import type {
  AgentReputationMap,
  AppSettings,
  FeedbackEntry,
  ServerConfigStatus,
  ThemePreference,
} from '../core/types';
import { triggerHaptic } from '../utils/theme';

interface SettingsViewProps {
  settings: AppSettings;
  serverConfig: ServerConfigStatus;
  reputation: AgentReputationMap;
  feedback: FeedbackEntry[];
  onUpdateSettings: (next: AppSettings) => void;
  onRequestLocation: () => void;
  onClearLocation: () => void;
}

const THEME_OPTIONS: Array<{
  id: ThemePreference;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'auto', label: 'Otomatis', hint: 'Jam & sistem', icon: Sparkles },
  { id: 'light', label: 'Terang', hint: 'Kaca cerah', icon: Sun },
  { id: 'dark', label: 'Gelap', hint: 'Kaca malam', icon: Moon },
  { id: 'amoled', label: 'AMOLED', hint: 'Hitam pekat', icon: Contrast },
];

export function SettingsView({
  settings,
  serverConfig,
  reputation,
  feedback,
  onUpdateSettings,
  onRequestLocation,
  onClearLocation,
}: SettingsViewProps) {
  const calibrationOffset = computeCalibrationOffset(feedback);
  const upCount = feedback.filter((f) => f.rating === 'up').length;
  const downCount = feedback.filter((f) => f.rating === 'down').length;
  const calReady = feedback.length >= CALIBRATION_MIN_RATINGS;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <div className="lg:col-span-7 space-y-5">
        <section className="glass-surface rounded-3xl p-5 space-y-5">
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight text-[var(--ink)]">
              Pengaturan xmint-989910
            </h1>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Aplikasi pengguna tunggal. Preferensi disimpan lokal dengan awalan{' '}
              <code className="font-mono text-[var(--accent)]">xmint-989910:</code>.
            </p>
          </div>

          {/* 4-mode Living Glass Theme Selector */}
          <div className="pt-4 border-t border-[var(--glass-border)] space-y-2.5">
            <div>
              <div className="font-display text-sm font-semibold text-[var(--ink)]">
                Tampilan &amp; Suasana Kaca
              </div>
              <p className="text-xs text-[var(--ink-muted)]">
                Mode Otomatis mengikuti jam lokal (06–18 Terang, 19–22 Gelap, 23–05 AMOLED) dan preferensi sistem.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = settings.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      triggerHaptic('light');
                      onUpdateSettings({ ...settings, theme: opt.id });
                    }}
                    className={`tap-spring flex min-h-[64px] flex-col items-start justify-between rounded-2xl p-3 text-left transition-all ${
                      active
                        ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent)] text-[var(--ink)]'
                        : 'glass-inset text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <Icon className={`h-4 w-4 ${active ? 'text-[var(--accent)]' : ''}`} />
                    <div>
                      <div className="text-xs font-semibold text-[var(--ink)]">{opt.label}</div>
                      <div className="text-[10px] text-[var(--ink-subtle)]">{opt.hint}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* LLM Call Budget */}
          <div className="pt-4 border-t border-[var(--glass-border)] space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="budget-range"
                className="font-display text-sm font-semibold text-[var(--ink)]"
              >
                Anggaran panggilan LLM per pesan
              </label>
              <span className="font-mono text-sm font-semibold tabular-nums text-[var(--accent)]">
                {settings.maxLlmCalls} / {HARD_LLM_CALL_BUDGET}
              </span>
            </div>
            <input
              id="budget-range"
              type="range"
              min={2}
              max={HARD_LLM_CALL_BUDGET}
              step={1}
              value={settings.maxLlmCalls}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  maxLlmCalls: Math.min(HARD_LLM_CALL_BUDGET, Math.max(2, Number(e.target.value))),
                })
              }
              className="w-full accent-[var(--accent)] cursor-pointer"
            />
            <p className="text-xs text-[var(--ink-muted)]">
              Batas keras pipeline adalah {HARD_LLM_CALL_BUDGET} panggilan. Debat tipikal memakai 5–7 panggilan.
            </p>
          </div>

          {/* Ambiguity classifier toggle */}
          <div className="pt-4 border-t border-[var(--glass-border)] flex items-center justify-between gap-4">
            <div>
              <div className="font-display text-sm font-semibold text-[var(--ink)]">
                Klasifikasi pesan ambigu
              </div>
              <p className="text-xs text-[var(--ink-muted)]">
                Gunakan 1 panggilan model kecil jika aturan kata kunci belum yakin dengan kategori pesan.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.enableAmbiguityClassifier}
              onClick={() => {
                triggerHaptic('light');
                onUpdateSettings({
                  ...settings,
                  enableAmbiguityClassifier: !settings.enableAmbiguityClassifier,
                });
              }}
              className={`tap-spring relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                settings.enableAmbiguityClassifier
                  ? 'bg-[var(--accent)]'
                  : 'bg-[var(--glass-border)]'
              }`}
            >
              <span
                className={`block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                  settings.enableAmbiguityClassifier ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* GPS Location */}
          <div className="pt-4 border-t border-[var(--glass-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-display text-sm font-semibold text-[var(--ink)]">
                Lokasi cuaca (GPS)
              </div>
              <p className="text-xs text-[var(--ink-muted)]">
                {settings.userCoords
                  ? `Aktif: ${settings.userCoords.lat.toFixed(3)}, ${settings.userCoords.lon.toFixed(3)}`
                  : 'Default: Jakarta (hanya dipakai saat Anda menanyakan cuaca).'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onRequestLocation();
                }}
                className="tap-spring inline-flex min-h-[42px] items-center gap-1.5 rounded-xl glass-inset px-3.5 text-xs font-semibold text-[var(--ink)]"
              >
                <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>{settings.userCoords ? 'Perbarui' : 'Aktifkan'}</span>
              </button>
              {settings.userCoords && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onClearLocation();
                  }}
                  aria-label="Hapus koordinat lokasi"
                  className="tap-spring flex h-[42px] w-[42px] items-center justify-center rounded-xl text-[var(--ink-subtle)] hover:bg-rose-500/10 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Server-side security note */}
        <section className="glass-surface rounded-3xl p-5 flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
          <div className="text-xs leading-relaxed text-[var(--ink-muted)] space-y-1">
            <p className="font-display text-sm font-semibold text-[var(--ink)]">
              Keamanan kunci API di server
            </p>
            <p>
              Semua kunci penyedia (<code className="font-mono">GEMINI_API_KEY</code>:{' '}
              {serverConfig.geminiConfigured ? 'aktif' : 'kosong'},{' '}
              <code className="font-mono">GROQ_API_KEY</code>:{' '}
              {serverConfig.groqConfigured ? 'aktif' : 'kosong'}) disimpan di server proxy{' '}
              <code className="font-mono">/api/*</code> dan tidak pernah dikirim ke browser.
            </p>
          </div>
        </section>
      </div>

      {/* Right column: Agent reputation & calibration */}
      <div className="lg:col-span-5 space-y-5">
        <section className="glass-surface rounded-3xl p-5 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--ink)]">
              Reputasi Agen Debat
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              Diperbarui hanya dari rating 👍/👎 Anda. Pengaruh ke skor arbiter dibatasi maks ±30%.
            </p>
          </div>

          <div className="space-y-3">
            {AGENT_ROSTER.map((agent) => {
              const score = reputation[agent.id] ?? 0.5;
              const pct = Math.round(score * 100);
              return (
                <div key={agent.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--ink)]">
                      {agent.label}{' '}
                      <span className="font-mono text-[10px] text-[var(--ink-subtle)]">
                        · {agent.provider}
                      </span>
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[var(--accent)]">
                      {score.toFixed(2)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--glass-border)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-all duration-500"
                      style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="glass-surface rounded-3xl p-5 space-y-2.5 text-xs">
          <h2 className="font-display text-base font-semibold text-[var(--ink)]">
            Kalibrasi Keyakinan
          </h2>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[var(--ink-muted)]">Total penilaian</span>
            <span className="font-mono font-semibold tabular-nums text-[var(--ink)]">
              👍 {upCount} · 👎 {downCount} ({feedback.length})
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--ink-muted)]">Offset kalibrasi</span>
            <span className="font-mono font-semibold tabular-nums text-[var(--accent)]">
              {calReady
                ? `${calibrationOffset >= 0 ? '+' : ''}${(calibrationOffset * 100).toFixed(1)}%`
                : `Butuh ${CALIBRATION_MIN_RATINGS - feedback.length} rating lagi`}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
