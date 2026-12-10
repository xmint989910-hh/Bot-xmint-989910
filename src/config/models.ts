/**
 * Single authoritative model configuration for xmint-989910.
 * All Gemini and Groq model IDs live here as ordered fallback chains.
 * Verified on 2026-12-06 against official Gemini and Groq docs.
 */

export type ProviderId = 'gemini' | 'groq';
export type ModelRole = 'chat' | 'fast' | 'vision' | 'audio';

export interface ModelSpec {
  id: string;
  provider: ProviderId;
  role: ModelRole;
  rpm: number;
  rpd: number;
  notes: string;
  /** Gemini 4 models reject legacy sampling parameters (temperature, topP, topK). */
  omitLegacySampling?: boolean;
}

export interface VerifiedModelAuditRow {
  model: string;
  provider: ProviderId;
  originalRole: string;
  status: 'active' | 'deprecated' | 'shut down';
  replacement: string;
  sourceUrl: string;
  note: string;
}

export const MODEL_AUDIT_DATE = '2026-12-06';

export const VERIFIED_MODEL_AUDIT: VerifiedModelAuditRow[] = [
  {
    model: 'gemini-2.5-flash',
    provider: 'gemini',
    originalRole: 'Gemini primary',
    status: 'deprecated',
    replacement: 'gemini-4-hydrogen / gemini-3.5-flash-lite',
    sourceUrl: 'https://ai.google.dev/gemini-api/docs/deprecations',
    note: 'Dialihkan otomatis sejak 1 Des 2026; diganti dengan rantai model aktif.',
  },
  {
    model: 'gemini-3.5-flash',
    provider: 'gemini',
    originalRole: 'Gemini fallback 1',
    status: 'active',
    replacement: '—',
    sourceUrl: 'https://ai.google.dev/gemini-api/docs/models',
    note: 'Aktif sebagai cadangan stabil setelah gemini-4-hydrogen.',
  },
  {
    model: 'gemini-2.5-flash-lite',
    provider: 'gemini',
    originalRole: 'Gemini fallback 2',
    status: 'active',
    replacement: 'Opsional: gemini-3.1-flash-lite',
    sourceUrl: 'https://ai.google.dev/gemini-api/docs/deprecations',
    note: 'Tidak deprecated; tetap di ujung rantai fallback.',
  },
  {
    model: 'openai/gpt-oss-120b',
    provider: 'groq',
    originalRole: 'Groq chat primary',
    status: 'active',
    replacement: '—',
    sourceUrl: 'https://console.groq.com/docs/models',
    note: 'Model produksi aktif di Groq (konteks 131K).',
  },
  {
    model: 'openai/gpt-oss-20b',
    provider: 'groq',
    originalRole: 'Groq chat fallback',
    status: 'active',
    replacement: '—',
    sourceUrl: 'https://console.groq.com/docs/models',
    note: 'Model produksi ringan aktif untuk jalur cepat dan fallback.',
  },
  {
    model: 'whisper-large-v3-turbo',
    provider: 'groq',
    originalRole: 'Groq speech-to-text',
    status: 'active',
    replacement: 'Fallback: whisper-large-v3',
    sourceUrl: 'https://console.groq.com/docs/models',
    note: 'Aktif untuk transkripsi suara cepat di Groq; cadangan ke whisper-large-v3.',
  },
  {
    model: 'meta-llama/llama-4-scout-17b-16e-instruct',
    provider: 'groq',
    originalRole: 'Groq vision',
    status: 'shut down',
    replacement: 'meta-llama/llama-4-maverick-17b-128e-instruct',
    sourceUrl: 'https://console.groq.com/docs/deprecations',
    note: 'Dihentikan di tier gratis/developer pada 17 Jul 2026; visi utama memakai Gemini.',
  },
];

/**
 * Ordered fallback chains per provider and capability.
 * At runtime, discovered dead/404 models are skipped automatically.
 */
export const MODEL_CHAINS: Record<ProviderId, Record<ModelRole, ModelSpec[]>> = {
  gemini: {
    chat: [
      {
        id: 'gemini-4-hydrogen',
        provider: 'gemini',
        role: 'chat',
        rpm: 15,
        rpd: 1000,
        notes: 'Utama Gemini (stabil, mendukung Search grounding & multimodal).',
        omitLegacySampling: true,
      },
      {
        id: 'gemini-3.5-flash',
        provider: 'gemini',
        role: 'chat',
        rpm: 15,
        rpd: 1000,
        notes: 'Cadangan Gemini generasi 3.5.',
      },
      {
        id: 'gemini-3.1-flash-lite',
        provider: 'gemini',
        role: 'chat',
        rpm: 30,
        rpd: 1500,
        notes: 'Cadangan cepat & hemat kuota.',
      },
      {
        id: 'gemini-2.5-flash-lite',
        provider: 'gemini',
        role: 'chat',
        rpm: 30,
        rpd: 1500,
        notes: 'Cadangan akhir yang masih aktif.',
      },
    ],
    fast: [
      {
        id: 'gemini-3.1-flash-lite',
        provider: 'gemini',
        role: 'fast',
        rpm: 30,
        rpd: 1500,
        notes: 'Utama jalur cepat & klasifikasi ringan.',
      },
      {
        id: 'gemini-4-hydrogen',
        provider: 'gemini',
        role: 'fast',
        rpm: 15,
        rpd: 1000,
        notes: 'Cadangan jalur cepat.',
        omitLegacySampling: true,
      },
      {
        id: 'gemini-2.5-flash-lite',
        provider: 'gemini',
        role: 'fast',
        rpm: 30,
        rpd: 1500,
        notes: 'Cadangan akhir jalur cepat.',
      },
    ],
    vision: [
      {
        id: 'gemini-4-hydrogen',
        provider: 'gemini',
        role: 'vision',
        rpm: 15,
        rpd: 1000,
        notes: 'Utama visi, OCR, dan analisis gambar.',
        omitLegacySampling: true,
      },
      {
        id: 'gemini-3.5-flash',
        provider: 'gemini',
        role: 'vision',
        rpm: 15,
        rpd: 1000,
        notes: 'Cadangan visi Gemini.',
      },
      {
        id: 'gemini-2.5-flash-lite',
        provider: 'gemini',
        role: 'vision',
        rpm: 30,
        rpd: 1500,
        notes: 'Cadangan akhir visi Gemini.',
      },
    ],
    audio: [],
  },
  groq: {
    chat: [
      {
        id: 'openai/gpt-oss-120b',
        provider: 'groq',
        role: 'chat',
        rpm: 30,
        rpd: 1000,
        notes: 'Utama Groq untuk strategist & planner.',
      },
      {
        id: 'openai/gpt-oss-20b',
        provider: 'groq',
        role: 'chat',
        rpm: 30,
        rpd: 1000,
        notes: 'Cadangan ringan Groq.',
      },
    ],
    fast: [
      {
        id: 'openai/gpt-oss-20b',
        provider: 'groq',
        role: 'fast',
        rpm: 30,
        rpd: 1000,
        notes: 'Utama cepat Groq.',
      },
      {
        id: 'openai/gpt-oss-120b',
        provider: 'groq',
        role: 'fast',
        rpm: 30,
        rpd: 1000,
        notes: 'Cadangan cepat Groq.',
      },
    ],
    audio: [
      {
        id: 'whisper-large-v3-turbo',
        provider: 'groq',
        role: 'audio',
        rpm: 20,
        rpd: 2000,
        notes: 'Utama Speech-to-Text (Groq Whisper Turbo).',
      },
      {
        id: 'whisper-large-v3',
        provider: 'groq',
        role: 'audio',
        rpm: 20,
        rpd: 2000,
        notes: 'Cadangan Speech-to-Text akurasi tinggi.',
      },
    ],
    vision: [
      {
        id: 'meta-llama/llama-4-maverick-17b-128e-instruct',
        provider: 'groq',
        role: 'vision',
        rpm: 20,
        rpd: 1000,
        notes: 'Cadangan visi Groq (menggantikan llama-4-scout yang dihentikan Jul 2026).',
      },
    ],
  },
};

export const ALL_UNIQUE_MODELS: ModelSpec[] = (() => {
  const seen = new Set<string>();
  const list: ModelSpec[] = [];
  for (const provider of ['gemini', 'groq'] as ProviderId[]) {
    for (const role of ['chat', 'fast', 'vision', 'audio'] as ModelRole[]) {
      for (const spec of MODEL_CHAINS[provider][role]) {
        const key = `${provider}:${spec.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push(spec);
        }
      }
    }
  }
  return list;
})();

export const AGENT_ROSTER = [
  { id: 'analyst', label: 'Analis', provider: 'gemini' as ProviderId, focus: 'Dekomposisi masalah, logika, dan ketepatan fakta.' },
  { id: 'observer', label: 'Pengamat', provider: 'gemini' as ProviderId, focus: 'Konteks praktis, batasan lapangan, dan sudut pandang pengguna.' },
  { id: 'researcher', label: 'Peneliti', provider: 'gemini' as ProviderId, focus: 'Bukti, data langsung, referensi, dan ketidaktahuan yang jujur.' },
  { id: 'strategist', label: 'Ahli Strategi', provider: 'groq' as ProviderId, focus: 'Opsi jangka panjang, trade-off, dan risiko keputusan.' },
  { id: 'planner', label: 'Perencana', provider: 'groq' as ProviderId, focus: 'Langkah aksi konkret, urutan prioritas, dan mitigasi.' },
] as const;

export type AgentId = (typeof AGENT_ROSTER)[number]['id'];

export const CRITIC_ROSTER = [
  { id: 'falsificationist', label: 'Falsifikasionis', focus: 'Mencari contoh tandingan dan bukti yang membatalkan klaim.' },
  { id: 'assumption_checker', label: 'Pemeriksa Asumsi', focus: 'Mengungkap asumsi tersembunyi, bias, dan data yang kurang.' },
] as const;

export const HARD_LLM_CALL_BUDGET = 12;
export const MAX_ANSWER_CHARS = 3500;
export const UNVERIFIED_CONFIDENCE_CAP = 0.65;
export const SELF_ASSESS_THRESHOLD = 0.6;
export const MAX_REPUTATION_SHIFT = 0.3;
export const CALIBRATION_MIN_RATINGS = 20;
export const STORAGE_PREFIX = 'xmint-989910:';
export const IDB_NAME = 'xmint-989910-db';
