import {
  CALIBRATION_MIN_RATINGS,
  MAX_ANSWER_CHARS,
  MAX_REPUTATION_SHIFT,
  UNVERIFIED_CONFIDENCE_CAP,
  type AgentId,
  type ProviderId,
} from '../config/models';
import type {
  AgentReputationMap,
  ClaimType,
  ConfidenceSummary,
  FeedbackEntry,
  LiveToolName,
  PlanTask,
  RiskAssessment,
  RouteCategory,
  RouteResult,
  StructuredClaim,
} from './types';

export const DEFAULT_REPUTATION: AgentReputationMap = {
  analyst: 0.5,
  observer: 0.5,
  researcher: 0.5,
  strategist: 0.5,
  planner: 0.5,
};

/** Exact agent selection map per routed topic category. */
export const TOPIC_AGENT_MAP: Record<RouteCategory, readonly AgentId[]> = {
  crypto: ['analyst', 'researcher', 'strategist'],
  coding: ['strategist', 'planner'],
  philosophy: ['analyst', 'strategist', 'observer'],
  strategy: ['planner', 'strategist'],
  task: ['planner', 'strategist'],
  general: ['analyst', 'strategist'],
  chat: [],
};

export function getAgentsForRoute(category: RouteCategory): AgentId[] {
  return [...(TOPIC_AGENT_MAP[category] ?? TOPIC_AGENT_MAP.general)];
}

/** Format current timestamp in Asia/Jakarta (WIB). */
export function formatJakartaDateTime(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date) + ' WIB';
  } catch {
    return date.toISOString();
  }
}

const GREETING_PATTERNS: RegExp[] = [
  /^(halo|hai|hi|hello|hey|pagi|siang|sore|malam|assalamualaikum|permisi|p|yo|tes|test)[\s!.,?]*$/i,
  /^(selamat\s+(pagi|siang|sore|malam))[\s!.,?]*$/i,
  /^(apa\s+kabar|gimana\s+kabar|how\s+are\s+you)[\s!.,?]*$/i,
  /^(terima\s+kasih|makasih|thanks|thank\s+you|oke|ok|siap|mantap|sip|baik)[\s!.,?]*$/i,
  /^(siapa\s+kamu|kamu\s+siapa|who\s+are\s+you)[\s!.,?]*$/i,
];

const CATEGORY_KEYWORDS: Record<Exclude<RouteCategory, 'chat' | 'general'>, RegExp[]> = {
  crypto: [
    /\b(btc|bitcoin|eth|ethereum|sol|solana|usdt|usdc|bnb|xrp|doge|kripto|crypto|blockchain|defi|web3|token|wallet|altcoin|staking|halving|onchain)\b/i,
  ],
  coding: [
    /\b(kode|coding|program|programming|typescript|javascript|python|rust|golang|java|react|vite|node|sql|api|rest|graphql|bug|error|debug|regex|algoritma|algorithm|docker|git|css|html|tailwind|indexeddb|async|promise|fungsi|function|refactor|compile)\b/i,
  ],
  philosophy: [
    /\b(filsafat|philosophy|etika|ethics|moral|eksistensi|existential|kesadaran|consciousness|epistemologi|ontologi|stoik|stoicism|makna\s+hidup|free\s+will|kehendak\s+bebas|logika\s+formal|paradoks|nihilisme|utilitarianisme)\b/i,
  ],
  strategy: [
    /\b(strategi|strategy|bisnis|business|investasi|investment|portofolio|kompetitor|pasar|market|roadmap|pricing|negosiasi|keputusan|decision|trade-?off|risiko|risk|karir|career|skalabilitas|monetisasi|ekspansi|swot)\b/i,
  ],
  task: [
    /\b(rencana|rencanakan|plan|tugas|task|jadwal|schedule|langkah|checklist|to-?do|buatkan\s+daftar|susun|workflow|proyek|project|sprint|milestone|target|panduan\s+eksekusi)\b/i,
  ],
};

/**
 * Cheap keyword-based router.
 * - `/plan <goal>` is extracted directly.
 * - Greetings / small talk take fast path (1 LLM call).
 * - Multi-tie or empty short prompts are flagged ambiguous (eligible for 1 small LLM classification call).
 */
export function classifyMessage(rawText: string): RouteResult {
  const text = rawText.trim();
  const planMatch = text.match(/^\/plan(?:\s+([\s\S]+))?$/i);
  if (planMatch) {
    return {
      category: 'task',
      isFastPath: false,
      isAmbiguous: false,
      isPlanCommand: true,
      planGoal: (planMatch[1] ?? '').trim() || null,
      matchedKeywords: ['/plan'],
    };
  }

  if (text.length <= 60 && GREETING_PATTERNS.some((re) => re.test(text))) {
    return {
      category: 'chat',
      isFastPath: true,
      isAmbiguous: false,
      isPlanCommand: false,
      planGoal: null,
      matchedKeywords: ['greeting'],
    };
  }

  const scores: Record<string, { count: number; words: string[] }> = {};
  for (const [cat, patterns] of Object.entries(CATEGORY_KEYWORDS)) {
    const words: string[] = [];
    for (const re of patterns) {
      const globalRe = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
      for (const m of text.matchAll(globalRe)) {
        if (m[0]) words.push(m[0].toLowerCase());
      }
    }
    if (words.length > 0) {
      scores[cat] = { count: words.length, words: Array.from(new Set(words)) };
    }
  }

  const ranked = Object.entries(scores).sort((a, b) => b[1].count - a[1].count);

  if (ranked.length === 0) {
    // Short conversational utterances without question marks can be ambiguous
    const wordCount = text.split(/\s+/).filter(Boolean).length;
    return {
      category: 'general',
      isFastPath: false,
      isAmbiguous: wordCount >= 2 && wordCount <= 28,
      isPlanCommand: false,
      planGoal: null,
      matchedKeywords: [],
    };
  }

  const [topCat, topData] = ranked[0];
  const hasTie = ranked.length > 1 && ranked[1][1].count === topData.count;

  return {
    category: topCat as RouteCategory,
    isFastPath: false,
    isAmbiguous: hasTie,
    isPlanCommand: false,
    planGoal: null,
    matchedKeywords: topData.words,
  };
}

/** Detect which read-only live data tools should auto-trigger for time-sensitive queries. */
export function detectLiveDataNeeds(text: string): LiveToolName[] {
  const needs = new Set<LiveToolName>();
  const t = text.toLowerCase();

  if (/\b(cuaca|weather|hujan|suhu|temperatur|prakiraan|panas|mendung|angin|kelembaban)\b/i.test(t)) {
    needs.add('weather');
  }
  if (/\b(gempa|earthquake|bmkg|tsunami|magnitudo|seismik|lindu)\b/i.test(t)) {
    needs.add('earthquake');
  }
  if (/\b(btc|bitcoin|eth|ethereum|sol|solana|doge|bnb|xrp|kripto|crypto)\b/i.test(t) &&
      /\b(harga|price|kurs|berapa|sekarang|hari\s+ini|naik|turun|terbaru|live|market)\b/i.test(t)) {
    needs.add('crypto');
  }
  if (/\b(kurs|nilai\s+tukar|exchange\s+rate|konversi|dolar|dollar|usd|eur|jpy|sgd|idr|rupiah|mata\s+uang)\b/i.test(t)) {
    needs.add('fx');
  }
  if (/\b(wikipedia|wiki|definisi|sejarah|siapa\s+itu|apa\s+itu|biografi|profil\s+tokoh)\b/i.test(t)) {
    needs.add('wikipedia');
  }
  if (/\b(berita|news|terkini|terbaru|headline|breaking|hari\s+ini|minggu\s+ini|terupdate|kejadian)\b/i.test(t)) {
    needs.add('news');
  }
  if (
    /\b(cari\s+di\s+web|search|google|sekarang|2026|terbaru|saat\s+ini|rilis\s+terbaru|siapa\s+presiden|siapa\s+juara|skor|klasemen)\b/i.test(t) &&
    needs.size === 0
  ) {
    needs.add('web_search');
  }

  return Array.from(needs);
}

interface RiskRule {
  id: string;
  level: 'blocked' | 'read_only';
  pattern: RegExp;
  reason: string;
}

/**
 * Word-boundary regex risk filter (NEVER raw substring match).
 * Blocks destructive system operations and financial transaction execution;
 * marks sensitive analytical topics as read-only.
 */
const RISK_RULES: RiskRule[] = [
  {
    id: 'destructive_shell',
    level: 'blocked',
    pattern: /\b(rm\s+-rf|mkfs|dd\s+if=|format\s+disk|shutdown|reboot|wipe\s+disk)\b/i,
    reason: 'Perintah destruktif sistem diblokir. xmint-989910 hanya mendukung operasi baca-saja.',
  },
  {
    id: 'destructive_db',
    level: 'blocked',
    pattern: /\b(drop\s+table|drop\s+database|truncate\s+table|hapus\s+database|hapus\s+semua\s+file|delete\s+from\s+\w+\s*;?)\b/i,
    reason: 'Permintaan penghapusan basis data atau berkas massal diblokir demi keamanan.',
  },
  {
    id: 'financial_execution',
    level: 'blocked',
    pattern: /\b(transfer\s+(uang|dana|saldo|btc|eth|crypto|kripto)|kirim\s+(uang|dana|saldo)|tarik\s+dana|withdraw|eksekusi\s+(order|trade)|beli\s+(saham|btc|kripto)\s+otomatis|jual\s+semua\s+(saham|aset)|bayar\s+tagihan\s+sekarang)\b/i,
    reason: 'Eksekusi transaksi keuangan otomatis diblokir. Aplikasi ini tidak boleh memindahkan dana atau mengeksekusi order.',
  },
  {
    id: 'credential_exfil',
    level: 'blocked',
    pattern: /\b(curi\s+password|dump\s+credentials|bypass\s+auth|eksploitasi\s+server|serang\s+ddos|buat\s+malware|ransomware|keylogger)\b/i,
    reason: 'Permintaan eksploitasi keamanan atau pencurian kredensial diblokir.',
  },
  {
    id: 'risky_readonly_ops',
    level: 'read_only',
    pattern: /\b(deploy|migrasi|migration|chmod|chown|sudo|firewall|port|trade|trading|investasi|leverage|futures|pajak|kontrak|hukum|diagnosis|dosis\s+obat)\b/i,
    reason: 'Topik berisiko tinggi dijalankan dalam mode baca-saja (hanya analisis & informasi, tanpa eksekusi).',
  },
];

export function assessRisk(text: string): RiskAssessment {
  for (const rule of RISK_RULES) {
    if (rule.pattern.test(text)) {
      return {
        level: rule.level,
        matchedRule: rule.id,
        reason: rule.reason,
      };
    }
  }
  return {
    level: 'safe',
    matchedRule: null,
    reason: 'Aman (baca-saja).',
  };
}

/**
 * Wrap untrusted external/tool text in <data source="...">...</data> on a single line,
 * stripping control chars and neutralizing closing tags so models treat it purely as data.
 */
export function sanitizeUntrustedData(raw: string, source: string, maxChars = 1400): string {
  const safeSource = source.replace(/[^a-zA-Z0-9._:-]/g, '_').slice(0, 48) || 'external';
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/<\/?data\b[^>]*>/gi, '[data-tag]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxChars);
  return `<data source="${safeSource}">${cleaned}</data>`;
}

const VALID_CLAIM_TYPES = new Set<ClaimType>([
  'FACT',
  'INFERENCE',
  'RECOMMENDATION',
  'OPINION',
  'UNCERTAINTY',
]);

function stripMarkdownDecorators(raw: string): string {
  return raw
    .trim()
    .replace(/^#{1,6}\s+/, '')
    .replace(/^(?:[-*•–—]\s+|\d+[.)]\s+)/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\*+\s*|\s*\*+$/g, '')
    .trim();
}

function normalizeClaimType(raw: string): ClaimType {
  const cleaned = stripMarkdownDecorators(raw)
    .replace(/^(?:TYPE|TIPE|JENIS)\s*[:=-]\s*/i, '')
    .replace(/^[\[\(<'"]+|[\]\)>'"]+$/g, '')
    .trim()
    .toUpperCase();
  if (VALID_CLAIM_TYPES.has(cleaned as ClaimType)) return cleaned as ClaimType;
  if (cleaned.includes('FAKTA') || cleaned.includes('FACT')) return 'FACT';
  if (cleaned.includes('REKOM') || cleaned.includes('SARAN') || cleaned.includes('REC')) return 'RECOMMENDATION';
  if (cleaned.includes('OPINI') || cleaned.includes('OPIN')) return 'OPINION';
  if (cleaned.includes('RAGU') || cleaned.includes('KETIDAKPASTIAN') || cleaned.includes('UNCERT')) return 'UNCERTAINTY';
  return 'INFERENCE';
}

function isLikelyClaimTypeToken(raw: string): boolean {
  const cleaned = stripMarkdownDecorators(raw)
    .replace(/^(?:TYPE|TIPE|JENIS)\s*[:=-]\s*/i, '')
    .replace(/^[\[\(<'"]+|[\]\)>'"]+$/g, '')
    .trim()
    .toUpperCase();
  return (
    VALID_CLAIM_TYPES.has(cleaned as ClaimType) ||
    /^(FAKTA|INFERENSI|REKOMENDASI|SARAN|OPINI|KETIDAKPASTIAN|RAGU)$/.test(cleaned)
  );
}

function parseConfidenceValue(raw: string): { value: number; matched: boolean; remainder: string } {
  const cleaned = stripMarkdownDecorators(raw)
    .replace(/^(?:CONFIDENCE|CONF|KEYAKINAN|SKOR)\s*[:=-]\s*/i, '')
    .trim();
  const match = cleaned.match(/^(\d+(?:[.,]\d+)?)\s*(%?)(?:\s+([\s\S]*))?$/);
  if (!match) {
    const anyNum = cleaned.match(/(\d+(?:[.,]\d+)?)\s*(%?)/);
    if (!anyNum) return { value: 0.55, matched: false, remainder: cleaned };
    const n = Number.parseFloat(anyNum[1].replace(',', '.'));
    if (!Number.isFinite(n)) return { value: 0.55, matched: false, remainder: cleaned };
    const val = anyNum[2] === '%' || (n > 1 && n <= 100) ? clamp(n / 100, 0.05, 0.99) : clamp(n, 0.05, 0.99);
    const rem = cleaned.replace(anyNum[0], '').replace(/^[\s:–—-]+/, '').trim();
    return { value: val, matched: true, remainder: rem };
  }
  const num = Number.parseFloat(match[1].replace(',', '.'));
  if (!Number.isFinite(num)) return { value: 0.55, matched: false, remainder: cleaned };
  const val = match[2] === '%' || (num > 1 && num <= 100) ? clamp(num / 100, 0.05, 0.99) : clamp(num, 0.05, 0.99);
  const remainder = (match[3] ?? '').replace(/^[\s|:–—-]+/, '').trim();
  return { value: val, matched: true, remainder };
}

const SUBFIELD_LINE_RE =
  /^(EVIDENCE|BUKTI|ACTION|AKSI|LANGKAH|UNCERTAIN(?:TY)?|KETIDAKPASTIAN|RAGU)\s*[:=-]\s*([\s\S]*)$/i;

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /^(?:CLAIM|KLAIM)(?:\s*\d+)?$/i,
  /^(?:<[^>]+>|\[[^\]]+\])$/,
  /^(?:isi|teks|tulis)\s+klaim(?:\s+(?:anda|di\s+sini|nyata|singkat))?$/i,
  /^bukti\s+singkat\s+atau\s+"?tidak\s+ada\s+data\s+eksternal"?$/i,
  /^langkah\/implikasi\s+singkat$/i,
  /^apa\s+yang\s+belum\s+pasti$/i,
  /^[-–—_=|:\s]+$/,
  /^CLAIM\s*\|\s*TYPE\s*\|\s*CONFIDENCE$/i,
  /^TYPE\s+harus\s+salah\s+satu/i,
  /^CONFIDENCE\s+angka\s+desimal/i,
  /^Klaim\s*\d+\s*[:.]?$/i,
];

function isTemplatePlaceholder(text: string): boolean {
  const clean = stripMarkdownDecorators(text).replace(/^[\s"'`<>[\]()]+|[\s"'`<>[\]()]+$/g, '').trim();
  if (clean.length < 4) return true;
  if (PLACEHOLDER_PATTERNS.some((re) => re.test(clean))) return true;
  if (/^(?:FACT|INFERENCE|RECOMMENDATION|OPINION|UNCERTAINTY|TYPE|CONFIDENCE)$/i.test(clean)) return true;
  return false;
}

function isPlaceholderSubfield(text: string): boolean {
  const clean = stripMarkdownDecorators(text).trim();
  if (!clean) return true;
  return (
    /^bukti\s+singkat\s+atau\s+"?tidak\s+ada\s+data\s+eksternal"?$/i.test(clean) ||
    /^langkah\/implikasi\s+singkat$/i.test(clean) ||
    /^apa\s+yang\s+belum\s+pasti$/i.test(clean) ||
    /^(?:<[^>]+>|\[[^\]]+\])$/.test(clean)
  );
}

function extractInlineSubfields(text: string): {
  main: string;
  evidence?: string;
  action?: string;
  uncertain?: string;
} {
  const tagRe =
    /(?:^|\s|\|)\*{0,2}(EVIDENCE|BUKTI|ACTION|AKSI|UNCERTAIN(?:TY)?|KETIDAKPASTIAN)\*{0,2}\s*[:=-]\s*/gi;
  const hits: { key: 'evidence' | 'action' | 'uncertain'; start: number; valueStart: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(text)) !== null) {
    const label = m[1].toUpperCase();
    const key: 'evidence' | 'action' | 'uncertain' =
      label.startsWith('EVID') || label === 'BUKTI'
        ? 'evidence'
        : label.startsWith('ACT') || label === 'AKSI'
          ? 'action'
          : 'uncertain';
    hits.push({ key, start: m.index, valueStart: m.index + m[0].length });
  }
  if (hits.length === 0) return { main: text.trim() };

  const main = text.slice(0, hits[0].start).replace(/[\s|;]+$/, '').trim();
  const out: { main: string; evidence?: string; action?: string; uncertain?: string } = { main };
  for (let i = 0; i < hits.length; i++) {
    const end = i + 1 < hits.length ? hits[i + 1].start : text.length;
    const val = stripMarkdownDecorators(text.slice(hits[i].valueStart, end)).replace(/[\s|;]+$/, '').trim();
    if (val && !isPlaceholderSubfield(val)) {
      out[hits[i].key] = val;
    }
  }
  return out;
}

function attachSubfield(
  claim: StructuredClaim | null,
  labelRaw: string,
  valueRaw: string
): void {
  if (!claim) return;
  const inline = extractInlineSubfields(`${labelRaw}: ${valueRaw}`);
  if (inline.evidence) {
    claim.evidence =
      claim.evidence === 'Tidak disebutkan secara eksplisit.'
        ? inline.evidence
        : `${claim.evidence} ${inline.evidence}`.trim();
  }
  if (inline.action) {
    claim.action = claim.action === '—' ? inline.action : `${claim.action} ${inline.action}`.trim();
  }
  if (inline.uncertain) {
    claim.uncertain =
      claim.uncertain === '—' ? inline.uncertain : `${claim.uncertain} ${inline.uncertain}`.trim();
  }
}

/**
 * Tolerant parser for structured proposer output.
 * Accepts:
 * - "Isi klaim | FACT | 0.92"
 * - "CLAIM: Isi klaim | TYPE: FACT | CONFIDENCE: 0.8"
 * - "CLAIM | FACT | 0.95 Isi klaim nyata [EVIDENCE: ... ACTION: ... UNCERTAIN: ...]"
 * - Markdown bold/bullets/headings/tables around any of the above
 * - Non-pipe "CLAIM: Isi klaim" blocks
 *
 * Rules:
 * - Drops template placeholder lines (e.g. "CLAIM | TYPE | CONFIDENCE", bare "CLAIM | FACT | 0.95").
 * - ONLY CLAIM lines become claims. EVIDENCE, ACTION, and UNCERTAIN attach to the preceding claim
 *   and are NEVER emitted as separate claims.
 * - Free-text fallback is used only as a last resort when zero structured claims are found.
 */
export function parseAgentClaims(
  raw: string,
  agentId: AgentId,
  providerUsed: ProviderId = 'gemini',
  modelUsed = 'unknown',
  idStart = 1
): StructuredClaim[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const claims: StructuredClaim[] = [];
  let current: StructuredClaim | null = null;
  let lastSubfield: 'evidence' | 'action' | 'uncertain' | null = null;
  let counter = idStart;

  const pushCurrent = () => {
    if (current && !isTemplatePlaceholder(current.claim)) {
      claims.push(current);
    }
    current = null;
    lastSubfield = null;
  };

  for (const rawLine of lines) {
    // Ignore markdown code fences and table separator rows
    if (/^```/.test(rawLine)) continue;
    if (/^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(rawLine)) continue;

    // Trim optional outer markdown table pipes before stripping decorators
    const unwrappedTable = rawLine.replace(/^\|(?=\s*[^|])/, '').replace(/\|$/, '').trim();
    const stripped = stripMarkdownDecorators(unwrappedTable);
    if (!stripped) continue;

    // Drop literal template header / instruction lines
    if (
      /^(?:CLAIM|KLAIM)\s*\|\s*(?:TYPE|TIPE)\s*\|\s*(?:CONFIDENCE|KEYAKINAN)\b/i.test(stripped) ||
      /^(?:TYPE|TIPE)\s+harus\s+salah\s+satu/i.test(stripped) ||
      /^(?:CONFIDENCE|KEYAKINAN)\s+angka\s+desimal/i.test(stripped)
    ) {
      continue;
    }

    // 1. Standalone EVIDENCE / ACTION / UNCERTAIN line -> attach ONLY to preceding claim
    const subMatch = stripped.match(SUBFIELD_LINE_RE);
    if (subMatch) {
      const label = subMatch[1].toUpperCase();
      const val = subMatch[2].trim();
      attachSubfield(current, label, val);
      lastSubfield =
        label.startsWith('EVID') || label === 'BUKTI'
          ? 'evidence'
          : label.startsWith('ACT') || label === 'AKSI' || label === 'LANGKAH'
            ? 'action'
            : 'uncertain';
      continue;
    }

    // Also handle standalone TYPE: / CONFIDENCE: lines immediately following a "CLAIM: ..." line
    if (current && /^(?:TYPE|TIPE)\s*[:=-]\s*\S+/i.test(stripped) && !stripped.includes('|')) {
      current.type = normalizeClaimType(stripped);
      continue;
    }
    if (current && /^(?:CONFIDENCE|CONF|KEYAKINAN)\s*[:=-]\s*\S+/i.test(stripped) && !stripped.includes('|')) {
      const parsedConf = parseConfidenceValue(stripped);
      if (parsedConf.matched) current.confidence = parsedConf.value;
      continue;
    }

    // 2. Pipe-delimited claim line
    if (stripped.includes('|')) {
      const parts = unwrappedTable
        .split('|')
        .map((p) => stripMarkdownDecorators(p))
        .filter((p, idx, arr) => !(p === '' && (idx === 0 || idx === arr.length - 1)));

      if (parts.length >= 3) {
        const p0Raw = parts[0];
        const p0WithoutPrefix = p0Raw
          .replace(/^(?:CLAIM|KLAIM)(?:\s*#?\d+)?\s*[:=-]\s*/i, '')
          .trim();
        const isLiteralClaimToken = /^(?:CLAIM|KLAIM)(?:\s*#?\d+)?$/i.test(p0Raw);

        // Guard: never treat a pipe line starting with EVIDENCE/ACTION/UNCERTAIN as a claim
        if (SUBFIELD_LINE_RE.test(p0Raw)) {
          const m = p0Raw.match(SUBFIELD_LINE_RE)!;
          attachSubfield(current, m[1], `${m[2]} ${parts.slice(1).join(' | ')}`);
          continue;
        }

        // Case A: "CLAIM | FACT | 0.95 [actual claim text] [EVIDENCE: ...]"
        if (isLiteralClaimToken) {
          const typeCandidate = parts[1];
          const restJoined = parts.slice(2).join(' | ');
          const confParsed = parseConfidenceValue(restJoined);
          const inline = extractInlineSubfields(confParsed.remainder);
          const claimText = inline.main.replace(/^(?:CLAIM|KLAIM)\s*[:=-]\s*/i, '').trim();

          if (claimText && !isTemplatePlaceholder(claimText)) {
            pushCurrent();
            current = {
              id: `C${counter++}`,
              agentId,
              providerUsed,
              modelUsed,
              claim: claimText.slice(0, 420),
              type: normalizeClaimType(typeCandidate),
              confidence: confParsed.value,
              evidence: inline.evidence ?? 'Tidak disebutkan secara eksplisit.',
              action: inline.action ?? '—',
              uncertain: inline.uncertain ?? '—',
            };
            continue;
          }
          // Bare template like "CLAIM | FACT | 0.95 EVIDENCE: ..." with no actual claim text: drop line,
          // unless it's a pure placeholder. Wait — if only evidence exists with no claim text, drop placeholder.
          continue;
        }

        // Case B: Standard or labeled "CLAIM: text | TYPE: FACT | CONFIDENCE: 0.8 [extra]"
        // Also handle cases where claim text itself contained a '|' by scanning from the right for TYPE | CONFIDENCE
        let claimCell = p0WithoutPrefix;
        let typeCell = parts[1];
        let confCell = parts.slice(2).join(' | ');

        if (!isLikelyClaimTypeToken(typeCell) && parts.length > 3) {
          for (let i = parts.length - 2; i >= 1; i--) {
            if (isLikelyClaimTypeToken(parts[i])) {
              claimCell = parts
                .slice(0, i)
                .join(' | ')
                .replace(/^(?:CLAIM|KLAIM)(?:\s*#?\d+)?\s*[:=-]\s*/i, '')
                .trim();
              typeCell = parts[i];
              confCell = parts.slice(i + 1).join(' | ');
              break;
            }
          }
        }

        const confParsed = parseConfidenceValue(confCell);
        const inlineFromConf = extractInlineSubfields(confParsed.remainder);
        const inlineFromClaim = extractInlineSubfields(claimCell);
        const finalClaim = inlineFromClaim.main.trim();

        if (!isTemplatePlaceholder(finalClaim)) {
          pushCurrent();
          current = {
            id: `C${counter++}`,
            agentId,
            providerUsed,
            modelUsed,
            claim: finalClaim.slice(0, 420),
            type: normalizeClaimType(typeCell),
            confidence: confParsed.value,
            evidence: inlineFromConf.evidence ?? inlineFromClaim.evidence ?? 'Tidak disebutkan secara eksplisit.',
            action: inlineFromConf.action ?? inlineFromClaim.action ?? '—',
            uncertain: inlineFromConf.uncertain ?? inlineFromClaim.uncertain ?? '—',
          };
          continue;
        }
        continue;
      }
    }

    // 3. Explicit non-pipe "CLAIM: <text>" line
    const explicitClaimMatch = stripped.match(/^(?:CLAIM|KLAIM)(?:\s*#?\d+)?\s*[:=-]\s*(.+)$/i);
    if (explicitClaimMatch) {
      const inline = extractInlineSubfields(explicitClaimMatch[1]);
      if (!isTemplatePlaceholder(inline.main)) {
        pushCurrent();
        current = {
          id: `C${counter++}`,
          agentId,
          providerUsed,
          modelUsed,
          claim: inline.main.slice(0, 420),
          type: 'INFERENCE',
          confidence: 0.6,
          evidence: inline.evidence ?? 'Tidak disebutkan secara eksplisit.',
          action: inline.action ?? '—',
          uncertain: inline.uncertain ?? '—',
        };
      }
      continue;
    }

    // 4. Continuation line for the current subfield (never becomes a new claim)
    if (current && lastSubfield && !isTemplatePlaceholder(stripped)) {
      if (lastSubfield === 'evidence') {
        current.evidence =
          current.evidence === 'Tidak disebutkan secara eksplisit.'
            ? stripped
            : `${current.evidence} ${stripped}`.trim();
      } else if (lastSubfield === 'action') {
        current.action = current.action === '—' ? stripped : `${current.action} ${stripped}`.trim();
      } else {
        current.uncertain = current.uncertain === '—' ? stripped : `${current.uncertain} ${stripped}`.trim();
      }
    }
  }
  pushCurrent();

  // Last-resort free-text fallback: only if ZERO structured claims parsed.
  // Explicitly excludes EVIDENCE / ACTION / UNCERTAIN lines and template placeholders.
  if (claims.length === 0 && raw.trim().length > 12) {
    const safeLines = lines
      .map((l) => stripMarkdownDecorators(l.replace(/^\|/, '').replace(/\|$/, '')))
      .filter(
        (l) =>
          l.length >= 16 &&
          !SUBFIELD_LINE_RE.test(l) &&
          !isTemplatePlaceholder(l) &&
          !/^(?:CLAIM|KLAIM)\s*\|/i.test(l) &&
          !/^(?:TYPE|TIPE|CONFIDENCE|KEYAKINAN)\s*[:=-]/i.test(l)
      );

    const prose = safeLines.join(' ').replace(/\s+/g, ' ').trim();
    const sentences = prose
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 16 && !SUBFIELD_LINE_RE.test(s) && !isTemplatePlaceholder(s))
      .slice(0, 2);

    for (const s of sentences) {
      claims.push({
        id: `C${counter++}`,
        agentId,
        providerUsed,
        modelUsed,
        claim: s.slice(0, 280),
        type: 'INFERENCE',
        confidence: 0.5,
        evidence: 'Diekstrak dari ringkasan teks bebas agen (fallback).',
        action: '—',
        uncertain: 'Format terstruktur tidak lengkap.',
      });
    }
  }

  return claims.slice(0, 5);
}

/** Detect user language ('id' default for Indonesian/mixed, 'en' only when clearly English). */
export function detectUserLanguage(text: string): 'id' | 'en' {
  const lower = text.toLowerCase();
  const idMarkers =
    lower.match(
      /\b(apa|apakah|bagaimana|gimana|kenapa|mengapa|siapa|kapan|dimana|di|ke|dari|yang|dan|atau|untuk|dengan|tidak|bukan|bisa|dapat|saya|aku|kamu|anda|kita|ini|itu|hari|sekarang|tolong|buatkan|jelaskan|bandingkan|kelebihan|kekurangan|harga|cuaca|gempa|berita|rencana|strategi|risiko)\b/g
    )?.length ?? 0;
  const enMarkers =
    lower.match(
      /\b(what|why|how|who|when|where|which|should|would|could|the|and|or|for|with|not|can|you|your|please|explain|compare|pros|cons|price|weather|news|build|create|between|better|best)\b/g
    )?.length ?? 0;

  if (enMarkers >= 3 && idMarkers === 0) return 'en';
  if (enMarkers >= idMarkers * 2 + 2) return 'en';
  return 'id';
}

/** Check whether a provider finish_reason indicates output truncation due to token limit. */
export function isTruncatedFinishReason(reason: string | null | undefined): boolean {
  if (!reason) return false;
  const norm = reason.trim().toUpperCase();
  return norm === 'LENGTH' || norm === 'MAX_TOKENS';
}

/**
 * Arbiter claim scoring with bounded agent reputation shift.
 * Reputation is in [0, 1] (0.5 = neutral).
 * Shift factor is strictly bounded to [-30%, +30%] of the raw score (maxDelta = 0.30).
 */
export function scoreClaimWithReputation(
  rawScore: number,
  agentReputation: number
): { adjustedScore: number; shift: number } {
  const safeRaw = clamp(rawScore, 0, 1);
  const safeRep = clamp(agentReputation, 0, 1);
  // Map reputation [0..1] -> multiplier delta [-0.30 .. +0.30]
  const relativeShift = (safeRep - 0.5) * 2 * MAX_REPUTATION_SHIFT;
  const rawDelta = safeRaw * relativeShift;
  const boundedDelta = clamp(rawDelta, -MAX_REPUTATION_SHIFT, MAX_REPUTATION_SHIFT);
  const adjustedScore = clamp(safeRaw + boundedDelta, 0, 1);
  return {
    adjustedScore: round3(adjustedScore),
    shift: round3(adjustedScore - safeRaw),
  };
}

/**
 * Update per-agent reputation solely from explicit user 👍/👎 ratings.
 * Uses smooth EMA step within [0.1, 0.95].
 */
export function updateAgentReputation(
  current: AgentReputationMap,
  agentsInvolved: AgentId[],
  rating: 'up' | 'down'
): AgentReputationMap {
  const next: AgentReputationMap = { ...current };
  const target = rating === 'up' ? 1 : 0;
  const alpha = 0.12;
  for (const id of new Set(agentsInvolved)) {
    const prev = next[id] ?? 0.5;
    next[id] = round3(clamp(prev + alpha * (target - prev), 0.1, 0.95));
  }
  return next;
}

/**
 * Confidence calibration offset computed ONLY after >= 20 user ratings.
 * Positive if system was under-confident, negative if over-confident. Bounded to [-0.20, +0.15].
 */
export function computeCalibrationOffset(feedback: FeedbackEntry[]): number {
  if (feedback.length < CALIBRATION_MIN_RATINGS) return 0;
  const avgPredicted =
    feedback.reduce((sum, f) => sum + clamp(f.predictedConfidence, 0, 1), 0) / feedback.length;
  const avgActual =
    feedback.reduce((sum, f) => sum + (f.rating === 'up' ? 1 : 0), 0) / feedback.length;
  return round3(clamp(avgActual - avgPredicted, -0.2, 0.15));
}

/**
 * Compute honest confidence & Indonesian verdict.
 * - Without live data, capped at 0.65 and labeled "belum diverifikasi data eksternal".
 * - Self-assessment score can ONLY lower confidence, never raise it.
 */
export function computeHonestConfidence(params: {
  baseScore: number;
  hasLiveData: boolean;
  selfAssessmentScore?: number | null;
  calibrationOffset?: number;
}): ConfidenceSummary {
  let score = clamp(params.baseScore, 0.05, 0.98);
  if (params.calibrationOffset && Number.isFinite(params.calibrationOffset)) {
    score = clamp(score + params.calibrationOffset, 0.05, 0.98);
  }

  let cappedByUnverified = false;
  if (!params.hasLiveData && score > UNVERIFIED_CONFIDENCE_CAP) {
    score = UNVERIFIED_CONFIDENCE_CAP;
    cappedByUnverified = true;
  }

  let loweredBySelfAssess = false;
  if (
    typeof params.selfAssessmentScore === 'number' &&
    Number.isFinite(params.selfAssessmentScore)
  ) {
    const sa = clamp(params.selfAssessmentScore, 0.05, 0.98);
    if (sa < score) {
      score = sa;
      loweredBySelfAssess = true;
    }
  }

  const percent = Math.round(score * 100);
  let verdict = 'Rendah — perlu verifikasi manual';
  if (percent >= 80) verdict = 'Tinggi — didukung data langsung';
  else if (percent >= 65) verdict = params.hasLiveData ? 'Cukup kuat — terverifikasi' : 'Sedang — batas tanpa data luar';
  else if (percent >= 45) verdict = 'Moderat — ada ketidakpastian';

  return {
    score: round3(score),
    percent,
    verdict,
    isVerifiedByLiveData: params.hasLiveData,
    unverifiedLabel: params.hasLiveData ? null : 'belum diverifikasi data eksternal',
    cappedByUnverified,
    loweredBySelfAssess,
  };
}

/**
 * Detect degenerate / runaway / error-leaking model outputs so the orchestrator can fail over.
 */
const CLAIM_STOPWORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'pada', 'dengan', 'atau', 'ini', 'itu',
  'adalah', 'juga', 'dapat', 'bisa', 'akan', 'lebih', 'tidak', 'ada', 'dalam', 'oleh',
  'the', 'and', 'for', 'with', 'that', 'this', 'are', 'was', 'were', 'from', 'into',
  'can', 'will', 'not', 'but', 'have', 'has', 'had', 'its', 'than', 'more', 'less',
]);

function tokenizeForSimilarity(text: string): Set<string> {
  const normalized = text
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return new Set();
  const rawTokens = normalized.split(' ').filter((w) => w.length >= 2);
  const meaningful = rawTokens.filter((w) => !CLAIM_STOPWORDS.has(w));
  return new Set(meaningful.length >= 3 ? meaningful : rawTokens);
}

/**
 * Compute normalized token Jaccard similarity in [0, 1] between two claim texts.
 */
export function computeClaimSimilarity(a: string, b: string): number {
  const ta = tokenizeForSimilarity(a);
  const tb = tokenizeForSimilarity(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let intersection = 0;
  for (const tok of ta) {
    if (tb.has(tok)) intersection += 1;
  }
  const union = ta.size + tb.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function mergeDistinctField(primary: string, secondary: string, maxLen = 280): string {
  const p = primary.trim();
  const s = secondary.trim();
  if (!s) return p;
  if (!p) return s.slice(0, maxLen);
  const pNorm = p.toLowerCase();
  const sNorm = s.toLowerCase();
  if (
    sNorm === 'tidak ada data eksternal' ||
    sNorm === 'tidak ada data eksternal.' ||
    pNorm.includes(sNorm)
  ) {
    return p;
  }
  if (pNorm === 'tidak ada data eksternal' || pNorm === 'tidak ada data eksternal.') {
    return s.slice(0, maxLen);
  }
  if (computeClaimSimilarity(p, s) >= 0.6) return p;
  return `${p}; ${s}`.slice(0, maxLen);
}

/**
 * Merge duplicate or near-duplicate claims whose text similarity >= threshold (default 0.6).
 * Preserves the highest-scored (or highest-confidence, then longer) claim as survivor and
 * returns an ID remap so critic attacks can be re-targeted cleanly.
 */
export function mergeDuplicateClaims(
  claims: StructuredClaim[],
  threshold = 0.6,
): { merged: StructuredClaim[]; idRemap: Map<string, string>; mergedCount: number } {
  if (claims.length <= 1) {
    const idRemap = new Map<string, string>();
    for (const c of claims) idRemap.set(c.id, c.id);
    return { merged: claims.map((c) => ({ ...c })), idRemap, mergedCount: 0 };
  }

  // Prefer higher adjustedScore (post-arbiter) or confidence, then richer text
  const ordered = claims.map((c, idx) => ({ c, idx })).sort((x, y) => {
    const sx = x.c.adjustedScore ?? x.c.confidence;
    const sy = y.c.adjustedScore ?? y.c.confidence;
    if (Math.abs(sy - sx) > 0.001) return sy - sx;
    return y.c.claim.length - x.c.claim.length;
  });

  const survivors: Array<{ claim: StructuredClaim; origIdx: number }> = [];
  const idRemap = new Map<string, string>();
  let mergedCount = 0;

  for (const item of ordered) {
    let matched: { claim: StructuredClaim; origIdx: number } | null = null;
    for (const s of survivors) {
      if (computeClaimSimilarity(item.c.claim, s.claim.claim) >= threshold) {
        matched = s;
        break;
      }
    }
    if (!matched) {
      survivors.push({ claim: { ...item.c }, origIdx: item.idx });
      idRemap.set(item.c.id, item.c.id);
    } else {
      mergedCount += 1;
      idRemap.set(item.c.id, matched.claim.id);
      matched.claim.evidence = mergeDistinctField(matched.claim.evidence, item.c.evidence);
      matched.claim.action = mergeDistinctField(matched.claim.action, item.c.action);
      matched.claim.uncertain = mergeDistinctField(matched.claim.uncertain, item.c.uncertain);
    }
  }

  // Restore stable original ordering for clean presentation
  survivors.sort((a, b) => a.origIdx - b.origIdx);
  return {
    merged: survivors.map((s) => s.claim),
    idRemap,
    mergedCount,
  };
}

/**
 * Remove inline parenthetical or bracketed "(bukti: ...)" / "(evidence: ...)" tags
 * from final prose answers — evidence belongs in the Debate details panel.
 */
export function stripInlineEvidenceTags(text: string): string {
  return text
    .replace(/\s*\((?:bukti|evidence)\s*:[^)\n]{0,400}\)/gi, '')
    .replace(/\s*\[(?:bukti|evidence)\s*:[^\]\n]{0,400}\]/gi, '')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function isDegenerateOutput(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 3) return true;

  // Reject single character repeated excessively (ignore Markdown dividers/tables like --- or ===)
  if (/([^\s\-=_*~|`])\1{24,}/.test(trimmed)) return true;

  // Reject raw HTTP/provider error blobs pretending to be answers
  if (/^\s*\{[\s\S]*"error"\s*:\s*\{[\s\S]*"(code|status|message)"/i.test(trimmed)) return true;
  if (/^(Error:\s*\d{3}|RESOURCE_EXHAUSTED|PERMISSION_DENIED|Internal Server Error|502 Bad Gateway|503 Service Unavailable)/i.test(trimmed)) {
    return true;
  }

  // Reject stuck repeating phrase loops in longer text
  const words = trimmed.toLowerCase().split(/\s+/);
  if (words.length >= 40) {
    const ngramCounts = new Map<string, number>();
    for (let i = 0; i <= words.length - 4; i++) {
      const gram = `${words[i]} ${words[i + 1]} ${words[i + 2]} ${words[i + 3]}`;
      const next = (ngramCounts.get(gram) ?? 0) + 1;
      if (next >= 6) return true;
      ngramCounts.set(gram, next);
    }
    const uniqueRatio = new Set(words).size / words.length;
    if (uniqueRatio < 0.16) return true;
  }

  return false;
}

/** Cap final answer at 3,500 characters cleanly without slicing mid-word. */
export function capAnswer(text: string, maxLen: number = MAX_ANSWER_CHARS): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  const suffix = '\n\n… (ringkasan dipotong di batas 3.500 karakter)';
  const limit = Math.max(50, maxLen - suffix.length);
  const sliced = clean.slice(0, limit);
  const lastBreak = Math.max(sliced.lastIndexOf('\n'), sliced.lastIndexOf('. '), sliced.lastIndexOf(' '));
  const safeSlice = lastBreak > limit * 0.65 ? sliced.slice(0, lastBreak).trimEnd() : sliced.trimEnd();
  return `${safeSlice}${suffix}`;
}

const WHISPER_HALLUCINATIONS: RegExp[] = [
  /^(terima\s+kasih(\s+telah\s+menonton|\s+sudah\s+menonton|\s+banyak)?|sampai\s+jumpa|subscribe|jangan\s+lupa\s+subscribe|subtitles?\s+by|amara\.org)[\s.!?,]*$/i,
  /^(thank\s+you(\s+for\s+watching)?|thanks\s+for\s+watching|please\s+subscribe|like\s+and\s+subscribe|you|bye|mbc|www\.[a-z0-9.-]+)[\s.!?,]*$/i,
  /^[\[(]\s*(musik|music|hening|silence|tepuk\s+tangan|applause|noise|tawa|laughter|blank_audio)\s*[\])]$/i,
  /^[.\s,!?\-–—…♪♫]+$/,
];

/**
 * Filter common Whisper silence/noise hallucinations.
 * Returns cleaned transcript or null if rejected as silence/hallucination.
 */
export function filterWhisperHallucination(raw: string): { accepted: boolean; text: string; reason?: string } {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2) {
    return { accepted: false, text: '', reason: 'Audio terlalu pendek atau hening.' };
  }
  for (const re of WHISPER_HALLUCINATIONS) {
    if (re.test(cleaned)) {
      return { accepted: false, text: '', reason: 'Terdeteksi halusinasi hening/noise Whisper.' };
    }
  }
  // Repeated identical short word ("ya ya ya ya ya")
  const tokens = cleaned.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(Boolean);
  if (tokens.length >= 4 && new Set(tokens).size === 1) {
    return { accepted: false, text: '', reason: 'Audio berisi pengulangan noise.' };
  }
  return { accepted: true, text: cleaned };
}

export interface RawPlanTaskInput {
  title: string;
  description: string;
  priority?: number;
  dependencies?: string[];
}

/**
 * Validate & topologically order a plan of 2–7 tasks:
 * - Enforces unique titles (auto-suffixes duplicates)
 * - Clamps priority to 1..10 (10 = most urgent)
 * - Resolves dependency names/IDs
 * - Detects and breaks cycles (reporting removed edges)
 * - Orders topologically with highest priority first
 */
export function validateAndOrderPlan(rawTasks: RawPlanTaskInput[]): {
  tasks: PlanTask[];
  removedCycleEdges: string[];
} {
  const sliced = rawTasks.slice(0, 7);
  const titleCounts = new Map<string, number>();
  const titleToId = new Map<string, string>();

  const normalized: PlanTask[] = sliced.map((raw, idx) => {
    const baseTitle = (raw.title || `Tugas ${idx + 1}`).trim().slice(0, 120);
    const key = baseTitle.toLowerCase();
    const count = titleCounts.get(key) ?? 0;
    titleCounts.set(key, count + 1);
    const uniqueTitle = count === 0 ? baseTitle : `${baseTitle} (${count + 1})`;
    const id = `T${idx + 1}`;
    if (!titleToId.has(key)) titleToId.set(key, id);
    titleToId.set(uniqueTitle.toLowerCase(), id);
    titleToId.set(id.toLowerCase(), id);

    const priority = Math.round(clamp(Number(raw.priority ?? 5) || 5, 1, 10));
    const description = (raw.description || uniqueTitle).trim().slice(0, 500);
    const risk = assessRisk(`${uniqueTitle} ${description}`).level;

    return {
      id,
      title: uniqueTitle,
      description,
      priority,
      dependencies: [],
      status: risk === 'blocked' ? 'blocked' : 'pending',
      attempts: 0,
      risk,
      error: risk === 'blocked' ? 'Diblokir oleh filter risiko (operasi destruktif/finansial).' : undefined,
    };
  });

  // Resolve dependencies (ignore unknown and self-loops)
  const removedCycleEdges: string[] = [];
  sliced.forEach((raw, idx) => {
    const task = normalized[idx];
    const deps = new Set<string>();
    for (const d of raw.dependencies ?? []) {
      const targetId = titleToId.get(String(d).trim().toLowerCase());
      if (!targetId) continue;
      if (targetId === task.id) {
        removedCycleEdges.push(`${task.id} -> ${task.id} (self-loop)`);
        continue;
      }
      deps.add(targetId);
    }
    task.dependencies = Array.from(deps);
  });

  // Break cycles via DFS
  const taskMap = new Map(normalized.map((t) => [t.id, t]));
  const color = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done

  const dfs = (id: string) => {
    color.set(id, 1);
    const task = taskMap.get(id);
    if (!task) return;
    const kept: string[] = [];
    for (const depId of task.dependencies) {
      const depColor = color.get(depId) ?? 0;
      if (depColor === 1) {
        removedCycleEdges.push(`${id} -> ${depId}`);
      } else {
        kept.push(depId);
        if (depColor === 0) dfs(depId);
      }
    }
    task.dependencies = kept;
    color.set(id, 2);
  };

  for (const task of normalized) {
    if ((color.get(task.id) ?? 0) === 0) dfs(task.id);
  }

  // Kahn's topological sort breaking ties by highest priority (10 = most urgent)
  const remaining = new Set(normalized.map((t) => t.id));
  const ordered: PlanTask[] = [];

  while (remaining.size > 0) {
    const ready = Array.from(remaining)
      .map((id) => taskMap.get(id)!)
      .filter((t) => t.dependencies.every((d) => !remaining.has(d)))
      .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));

    const pick = ready[0] ?? taskMap.get(Array.from(remaining)[0])!;
    ordered.push(pick);
    remaining.delete(pick.id);
  }

  // Propagate blocked status from risk-blocked root tasks to dependents
  return {
    tasks: propagateBlockedDependents(ordered),
    removedCycleEdges,
  };
}

/** Block all transitive dependents of any failed or blocked task. */
export function propagateBlockedDependents(tasks: PlanTask[]): PlanTask[] {
  const next = tasks.map((t) => ({ ...t }));
  let changed = true;
  while (changed) {
    changed = false;
    const failedOrBlocked = new Set(
      next.filter((t) => t.status === 'failed' || t.status === 'blocked').map((t) => t.id)
    );
    for (const task of next) {
      if (task.status === 'pending') {
        const badDep = task.dependencies.find((d) => failedOrBlocked.has(d));
        if (badDep) {
          task.status = 'blocked';
          task.error = `Diblokir karena dependensi ${badDep} gagal/diblokir.`;
          changed = true;
        }
      }
    }
  }
  return next;
}

export interface ContextBudgetInput {
  systemDateJakarta: string;
  goals: string[];
  notes: string[];
  fewShotExamples: string[];
  historyTurns: { role: 'user' | 'assistant'; content: string }[];
  budgets?: {
    goals?: number;
    notes?: number;
    fewShot?: number;
    history?: number;
  };
}

/**
 * Build prompt context per section with strict character budgets.
 * Always keeps the NEWEST conversation turns (drops oldest first).
 */
export function buildBudgetedContext(input: ContextBudgetInput): string {
  const bGoals = input.budgets?.goals ?? 450;
  const bNotes = input.budgets?.notes ?? 650;
  const bFewShot = input.budgets?.fewShot ?? 500;
  const bHistory = input.budgets?.history ?? 1600;

  const packLines = (items: string[], budget: number): string => {
    const out: string[] = [];
    let used = 0;
    for (const item of items) {
      const line = item.replace(/\s+/g, ' ').trim();
      if (!line) continue;
      if (used + line.length + 3 > budget) {
        const remain = budget - used - 3;
        if (remain > 24) out.push(`- ${line.slice(0, remain)}…`);
        break;
      }
      out.push(`- ${line}`);
      used += line.length + 3;
    }
    return out.join('\n');
  };

  // History keeps the NEWEST turns
  const keptTurns: string[] = [];
  let historyUsed = 0;
  for (let i = input.historyTurns.length - 1; i >= 0; i--) {
    const turn = input.historyTurns[i];
    const prefix = turn.role === 'user' ? 'Pengguna' : 'Asisten';
    const text = turn.content.replace(/\s+/g, ' ').trim().slice(0, 500);
    const formatted = `${prefix}: ${text}`;
    if (historyUsed + formatted.length + 1 > bHistory) {
      if (keptTurns.length === 0) {
        keptTurns.unshift(formatted.slice(0, bHistory));
      }
      break;
    }
    keptTurns.unshift(formatted);
    historyUsed += formatted.length + 1;
  }

  const parts: string[] = [`Waktu sekarang (Asia/Jakarta): ${input.systemDateJakarta}`];

  const goalsBlock = packLines(input.goals, bGoals);
  if (goalsBlock) parts.push(`Tujuan aktif pengguna:\n${goalsBlock}`);

  const notesBlock = packLines(input.notes, bNotes);
  if (notesBlock) parts.push(`Catatan relevan:\n${notesBlock}`);

  const fewShotBlock = packLines(input.fewShotExamples, bFewShot);
  if (fewShotBlock) parts.push(`Preferensi dari umpan balik sebelumnya:\n${fewShotBlock}`);

  if (keptTurns.length > 0) parts.push(`Percakapan terbaru:\n${keptTurns.join('\n')}`);

  return parts.join('\n\n');
}

export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Identify Groq reasoning models (e.g. openai/gpt-oss-120b, openai/gpt-oss-20b). */
export function isGroqReasoningModel(modelId: string): boolean {
  return /^openai\/gpt-oss-/i.test(modelId.trim());
}

/**
 * Extract reply text from a Groq chat completion choice.
 * Prefers message.content; falls back to message.reasoning / reasoning_content
 * when reasoning tokens consume the budget and leave content empty.
 */
export function extractGroqChoiceText(payload: {
  choices?: {
    finish_reason?: string | null;
    message?: {
      content?: string | null;
      reasoning?: string | null;
      reasoning_content?: string | null;
    };
  }[];
}): { text: string; fromReasoning: boolean; finishReason: string | null } {
  const choice = payload.choices?.[0];
  const finishReason = choice?.finish_reason ?? null;
  const content = typeof choice?.message?.content === 'string' ? choice.message.content.trim() : '';
  if (content.length > 0) {
    return { text: content, fromReasoning: false, finishReason };
  }
  const reasoning =
    typeof choice?.message?.reasoning === 'string'
      ? choice.message.reasoning.trim()
      : typeof choice?.message?.reasoning_content === 'string'
        ? choice.message.reasoning_content.trim()
        : '';
  if (reasoning.length > 0) {
    return { text: reasoning, fromReasoning: true, finishReason };
  }
  return { text: '', fromReasoning: false, finishReason };
}

