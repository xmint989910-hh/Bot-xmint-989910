import {
  ALL_UNIQUE_MODELS,
  MODEL_CHAINS,
  type ModelRole,
  type ModelSpec,
  type ProviderId,
} from '../config/models';

export type ModelHealthState = 'ready' | 'cooldown' | 'dead' | 'unconfigured' | 'unknown';

export interface ModelRuntimeStatus {
  spec: ModelSpec;
  state: ModelHealthState;
  rpmUsed: number;
  rpdUsed: number;
  cooldownUntil: number | null;
  lastHttpStatus: number | null;
  lastError: string | null;
  lastCheckedAt: number | null;
  discoveredLive: boolean | null;
}

class ModelRateLimiter {
  private minuteHits = new Map<string, number[]>();
  private dayHits = new Map<string, { day: string; count: number }>();
  private cooldownUntil = new Map<string, number>();
  private deadModels = new Set<string>();
  private discovered = new Map<ProviderId, Set<string>>();
  private lastHttp = new Map<string, number>();
  private lastError = new Map<string, string>();
  private lastChecked = new Map<string, number>();
  private providerConfigured: Record<ProviderId, boolean> = {
    gemini: true,
    groq: false,
  };
  private listeners = new Set<() => void>();

  private key(provider: ProviderId, modelId: string): string {
    return `${provider}:${modelId}`;
  }

  private todayKey(): string {
    return new Date().toISOString().slice(0, 10);
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  setProviderConfigured(provider: ProviderId, configured: boolean) {
    this.providerConfigured[provider] = configured;
    this.emit();
  }

  isProviderConfigured(provider: ProviderId): boolean {
    return this.providerConfigured[provider];
  }

  /** Record the live list of model IDs returned by a provider's model listing endpoint. */
  setDiscoveredModels(provider: ProviderId, ids: string[], httpStatus: number) {
    const normalized = new Set(
      ids.map((id) => id.replace(/^models\//, '').trim()).filter(Boolean)
    );
    this.discovered.set(provider, normalized);
    const now = Date.now();
    for (const spec of ALL_UNIQUE_MODELS) {
      if (spec.provider !== provider) continue;
      const k = this.key(provider, spec.id);
      this.lastChecked.set(k, now);
      this.lastHttp.set(k, httpStatus);
      if (normalized.size > 0 && !normalized.has(spec.id)) {
        this.deadModels.add(k);
        this.lastError.set(k, 'Tidak ditemukan pada daftar model aktif penyedia.');
      } else if (normalized.has(spec.id)) {
        this.deadModels.delete(k);
        this.lastError.delete(k);
      }
    }
    this.emit();
  }

  /** Parse HTTP Retry-After header (seconds or HTTP date) into milliseconds. */
  parseRetryAfterMs(retryAfter: string | number | null | undefined, defaultMs = 30000): number {
    if (retryAfter == null || retryAfter === '') return defaultMs;
    if (typeof retryAfter === 'number' && Number.isFinite(retryAfter)) {
      return Math.max(5000, Math.min(retryAfter * 1000, 15 * 60 * 1000));
    }
    const str = String(retryAfter).trim();
    const secs = Number.parseFloat(str);
    if (Number.isFinite(secs)) {
      return Math.max(5000, Math.min(secs * 1000, 15 * 60 * 1000));
    }
    const parsedDate = Date.parse(str);
    if (Number.isFinite(parsedDate)) {
      return Math.max(5000, Math.min(parsedDate - Date.now(), 15 * 60 * 1000));
    }
    return defaultMs;
  }

  recordAttempt(provider: ProviderId, modelId: string) {
    const k = this.key(provider, modelId);
    const now = Date.now();
    const recent = (this.minuteHits.get(k) ?? []).filter((t) => now - t < 60_000);
    recent.push(now);
    this.minuteHits.set(k, recent);

    const today = this.todayKey();
    const dayRec = this.dayHits.get(k);
    if (!dayRec || dayRec.day !== today) {
      this.dayHits.set(k, { day: today, count: 1 });
    } else {
      this.dayHits.set(k, { day: today, count: dayRec.count + 1 });
    }
    this.lastChecked.set(k, now);
    this.emit();
  }

  recordSuccess(provider: ProviderId, modelId: string, httpStatus = 200) {
    const k = this.key(provider, modelId);
    this.lastHttp.set(k, httpStatus);
    this.lastError.delete(k);
    this.cooldownUntil.delete(k);
    this.deadModels.delete(k);
    this.lastChecked.set(k, Date.now());
    this.emit();
  }

  recordFailure(
    provider: ProviderId,
    modelId: string,
    httpStatus: number,
    message: string,
    retryAfter?: string | number | null
  ) {
    const k = this.key(provider, modelId);
    const now = Date.now();
    this.lastHttp.set(k, httpStatus);
    this.lastError.set(k, message.slice(0, 160));
    this.lastChecked.set(k, now);

    if (httpStatus === 404 || httpStatus === 410) {
      this.deadModels.add(k);
    } else if (httpStatus === 429 || httpStatus === 503 || httpStatus === 500 || httpStatus === 502) {
      const waitMs = this.parseRetryAfterMs(retryAfter, httpStatus === 429 ? 45_000 : 15_000);
      this.cooldownUntil.set(k, now + waitMs);
    } else if (httpStatus === 401 || httpStatus === 403) {
      // Short cooldown on auth error so we immediately failover to the other provider
      this.cooldownUntil.set(k, now + 60_000);
    }
    this.emit();
  }

  resetCooldowns() {
    this.cooldownUntil.clear();
    this.deadModels.clear();
    this.lastError.clear();
    this.emit();
  }

  getRpmUsed(provider: ProviderId, modelId: string): number {
    const k = this.key(provider, modelId);
    const now = Date.now();
    return (this.minuteHits.get(k) ?? []).filter((t) => now - t < 60_000).length;
  }

  getRpdUsed(provider: ProviderId, modelId: string): number {
    const k = this.key(provider, modelId);
    const rec = this.dayHits.get(k);
    return rec && rec.day === this.todayKey() ? rec.count : 0;
  }

  private isModelAvailable(spec: ModelSpec): boolean {
    if (!this.providerConfigured[spec.provider]) return false;
    const k = this.key(spec.provider, spec.id);
    if (this.deadModels.has(k)) return false;
    const cd = this.cooldownUntil.get(k);
    if (cd && cd > Date.now()) return false;
    if (this.getRpmUsed(spec.provider, spec.id) >= spec.rpm) return false;
    if (this.getRpdUsed(spec.provider, spec.id) >= spec.rpd) return false;
    return true;
  }

  /**
   * Build ordered candidate list starting with preferred provider,
   * automatically failing over to the other provider if models are dead or on cooldown.
   */
  getCandidates(preferredProvider: ProviderId, role: ModelRole): ModelSpec[] {
    const other: ProviderId = preferredProvider === 'gemini' ? 'groq' : 'gemini';
    const primaryChain = MODEL_CHAINS[preferredProvider][role] ?? [];
    const secondaryChain = MODEL_CHAINS[other][role] ?? [];
    const combined = [...primaryChain, ...secondaryChain];

    const available = combined.filter((s) => this.isModelAvailable(s));
    if (available.length > 0) return available;

    // Last resort: return configured non-dead models even if on cooldown
    const fallback = combined.filter(
      (s) => this.providerConfigured[s.provider] && !this.deadModels.has(this.key(s.provider, s.id))
    );
    return fallback.length > 0 ? fallback : combined.filter((s) => this.providerConfigured[s.provider]);
  }

  getSnapshot(): ModelRuntimeStatus[] {
    const now = Date.now();
    return ALL_UNIQUE_MODELS.map((spec) => {
      const k = this.key(spec.provider, spec.id);
      const cd = this.cooldownUntil.get(k) ?? null;
      const activeCd = cd && cd > now ? cd : null;
      const discSet = this.discovered.get(spec.provider);
      const discoveredLive = discSet ? discSet.has(spec.id) : null;
      const rpmUsed = this.getRpmUsed(spec.provider, spec.id);
      const rpdUsed = this.getRpdUsed(spec.provider, spec.id);

      let state: ModelHealthState = 'ready';
      if (!this.providerConfigured[spec.provider]) state = 'unconfigured';
      else if (this.deadModels.has(k)) state = 'dead';
      else if (activeCd || rpmUsed >= spec.rpm || rpdUsed >= spec.rpd) state = 'cooldown';
      else if (!this.lastChecked.has(k)) state = 'unknown';

      return {
        spec,
        state,
        rpmUsed,
        rpdUsed,
        cooldownUntil: activeCd,
        lastHttpStatus: this.lastHttp.get(k) ?? null,
        lastError: this.lastError.get(k) ?? null,
        lastCheckedAt: this.lastChecked.get(k) ?? null,
        discoveredLive,
      };
    });
  }
}

export const rateLimiter = new ModelRateLimiter();
