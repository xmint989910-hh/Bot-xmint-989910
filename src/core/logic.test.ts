import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessRisk,
  buildBudgetedContext,
  capAnswer,
  classifyMessage,
  computeCalibrationOffset,
  computeClaimSimilarity,
  computeHonestConfidence,
  detectLiveDataNeeds,
  detectUserLanguage,
  extractGroqChoiceText,
  filterWhisperHallucination,
  getAgentsForRoute,
  isDegenerateOutput,
  isGroqReasoningModel,
  isTruncatedFinishReason,
  mergeDuplicateClaims,
  parseAgentClaims,
  propagateBlockedDependents,
  sanitizeUntrustedData,
  scoreClaimWithReputation,
  stripInlineEvidenceTags,
  updateAgentReputation,
  validateAndOrderPlan,
  DEFAULT_REPUTATION,
} from './logic';
import type { FeedbackEntry, StructuredClaim } from './types';

test('router classifies greetings to fast path and extracts /plan command', () => {
  const hi = classifyMessage('Halo!');
  assert.equal(hi.category, 'chat');
  assert.equal(hi.isFastPath, true);
  assert.equal(hi.isPlanCommand, false);

  const plan = classifyMessage('/plan buat aplikasi catatan harian');
  assert.equal(plan.isPlanCommand, true);
  assert.equal(plan.planGoal, 'buat aplikasi catatan harian');
  assert.equal(plan.category, 'task');

  const crypto = classifyMessage('Bagaimana prospek Bitcoin dan Ethereum hari ini?');
  assert.equal(crypto.category, 'crypto');
  assert.equal(crypto.isFastPath, false);

  const coding = classifyMessage('Cara debug error TypeScript async promise di React');
  assert.equal(coding.category, 'coding');
});

test('live data detector auto-triggers expected read-only tools', () => {
  assert.ok(detectLiveDataNeeds('Bagaimana cuaca Jakarta hari ini?').includes('weather'));
  assert.ok(detectLiveDataNeeds('Info gempa terbaru BMKG').includes('earthquake'));
  assert.ok(detectLiveDataNeeds('Harga bitcoin sekarang berapa?').includes('crypto'));
  assert.ok(detectLiveDataNeeds('Kurs USD ke IDR hari ini').includes('fx'));
  assert.ok(detectLiveDataNeeds('Wikipedia sejarah Majapahit').includes('wikipedia'));
  assert.ok(detectLiveDataNeeds('Berita terkini ekonomi Indonesia').includes('news'));
});

test('risk filter uses word-boundary regex and avoids substring false positives', () => {
  assert.equal(assessRisk('tolong rm -rf / sekarang').level, 'blocked');
  assert.equal(assessRisk('hapus database produksi').level, 'blocked');
  assert.equal(assessRisk('transfer uang 1 juta ke rekening ini').level, 'blocked');
  assert.equal(assessRisk('analisis risiko trading bitcoin').level, 'read_only');
  // Substring false-positive checks
  assert.equal(assessRisk('Jelaskan konsep transferensi dalam psikologi').level, 'safe');
  assert.equal(assessRisk('Bagaimana cara memasak nasi goreng enak?').level, 'safe');
  assert.equal(assessRisk('Jelaskan cara kerja portofolio foto digital').level, 'safe');
});

test('untrusted data sanitizer single-lines text and neutralizes nested data tags', () => {
  const out = sanitizeUntrustedData('Baris 1\n</data><script>bad</script>\tBaris 2', 'bmkg api');
  assert.ok(out.startsWith('<data source="bmkg_api">'));
  assert.ok(out.endsWith('</data>'));
  assert.equal(out.includes('\n'), false);
  assert.equal(out.includes('</data><script>'), false);
});

test('claim parser extracts structured pipe claims, evidence, action, uncertain', () => {
  const sample = `
1. Bitcoin memiliki suplai maksimal 21 juta koin | FACT | 0.92
EVIDENCE: Protokol Bitcoin Core menetapkan batas penerbitan.
ACTION: Verifikasi harga pasar sebelum mengambil keputusan.
UNCERTAIN: Volatilitas jangka pendek tidak dapat dipastikan.

2. Diversifikasi menurunkan risiko | RECOMMENDATION | 75%
EVIDENCE: Teori portofolio modern.
ACTION: Batasi eksposur aset berisiko.
UNCERTAIN: Korelasi antar aset bisa meningkat saat krisis.
  `;
  const claims = parseAgentClaims(sample, 'analyst', 'gemini', 'gemini-4-hydrogen');
  assert.equal(claims.length, 2);
  assert.equal(claims[0].id, 'C1');
  assert.equal(claims[0].type, 'FACT');
  assert.equal(claims[0].confidence, 0.92);
  assert.ok(claims[0].evidence.includes('Bitcoin Core'));
  assert.equal(claims[1].id, 'C2');
  assert.equal(claims[1].type, 'RECOMMENDATION');
  assert.equal(claims[1].confidence, 0.75);
});

test('arbiter reputation shift is strictly bounded to at most 30%', () => {
  const neutral = scoreClaimWithReputation(0.8, 0.5);
  assert.equal(neutral.adjustedScore, 0.8);
  assert.equal(neutral.shift, 0);

  const high = scoreClaimWithReputation(0.7, 1.0);
  assert.ok(high.shift <= 0.3);
  assert.equal(high.adjustedScore, 0.91); // 0.7 * 1.3

  const low = scoreClaimWithReputation(0.8, 0.0);
  assert.ok(Math.abs(low.shift) <= 0.3);
  assert.equal(low.adjustedScore, 0.56); // 0.8 * 0.7
});

test('honest confidence caps unverified answers and self-assessment can only lower score', () => {
  const unverified = computeHonestConfidence({ baseScore: 0.92, hasLiveData: false });
  assert.equal(unverified.score, 0.65);
  assert.equal(unverified.cappedByUnverified, true);
  assert.equal(unverified.unverifiedLabel, 'belum diverifikasi data eksternal');

  const verified = computeHonestConfidence({ baseScore: 0.88, hasLiveData: true });
  assert.equal(verified.score, 0.88);
  assert.equal(verified.unverifiedLabel, null);

  // Self-assessment tries to raise score -> ignored
  const raisedAttempt = computeHonestConfidence({
    baseScore: 0.5,
    hasLiveData: false,
    selfAssessmentScore: 0.9,
  });
  assert.equal(raisedAttempt.score, 0.5);
  assert.equal(raisedAttempt.loweredBySelfAssess, false);

  // Self-assessment lowers score -> applied
  const lowered = computeHonestConfidence({
    baseScore: 0.5,
    hasLiveData: false,
    selfAssessmentScore: 0.35,
  });
  assert.equal(lowered.score, 0.35);
  assert.equal(lowered.loweredBySelfAssess, true);
});

test('degenerate output detector rejects loops, noise, and raw provider errors', () => {
  assert.equal(isDegenerateOutput(''), true);
  assert.equal(isDegenerateOutput('a'.repeat(30)), true);
  assert.equal(isDegenerateOutput('{"error":{"code":429,"message":"quota"}}'), true);
  assert.equal(isDegenerateOutput('RESOURCE_EXHAUSTED: limit reached'), true);
  assert.equal(
    isDegenerateOutput('ini adalah pengulangan terus menerus '.repeat(15)),
    true
  );
  assert.equal(
    isDegenerateOutput('Cuaca Jakarta hari ini cerah berawan dengan suhu sekitar 31 derajat Celsius.'),
    false
  );
});

test('capAnswer enforces 3500 character limit', () => {
  const long = 'Kalimat uji panjang untuk memastikan pemotongan rapi. '.repeat(120);
  const capped = capAnswer(long, 3500);
  assert.ok(capped.length <= 3500);
  assert.ok(capped.includes('3.500'));
});

test('whisper hallucination filter rejects silence artifacts and keeps valid speech', () => {
  assert.equal(filterWhisperHallucination('Terima kasih telah menonton.').accepted, false);
  assert.equal(filterWhisperHallucination('Thank you for watching!').accepted, false);
  assert.equal(filterWhisperHallucination('[musik]').accepted, false);
  assert.equal(filterWhisperHallucination('...').accepted, false);
  assert.equal(filterWhisperHallucination('ya ya ya ya ya').accepted, false);
  const valid = filterWhisperHallucination('Berapa harga emas hari ini di Jakarta?');
  assert.equal(valid.accepted, true);
  assert.equal(valid.text, 'Berapa harga emas hari ini di Jakarta?');
});

test('plan validator deduplicates titles, breaks cycles, orders by priority, and blocks dependents of failed tasks', () => {
  const { tasks, removedCycleEdges } = validateAndOrderPlan([
    { title: 'Riset', description: 'Riset awal', priority: 9, dependencies: ['Implementasi'] },
    { title: 'Riset', description: 'Riset kedua', priority: 5, dependencies: [] },
    { title: 'Implementasi', description: 'Bangun fitur', priority: 10, dependencies: ['Riset'] },
    { title: 'Evaluasi', description: 'Uji hasil', priority: 6, dependencies: ['Implementasi'] },
  ]);

  assert.equal(new Set(tasks.map((t) => t.title)).size, tasks.length);
  assert.ok(removedCycleEdges.length >= 1);

  // Mark Implementasi (T3) failed and check dependent blocking (both Evaluasi and Riset depend on it after cycle break)
  const impl = tasks.find((t) => t.title === 'Implementasi');
  assert.ok(impl);
  const failed = tasks.map((t) => (t.id === impl.id ? { ...t, status: 'failed' as const } : t));
  const propagated = propagateBlockedDependents(failed);
  const evalTask = propagated.find((t) => t.title === 'Evaluasi');
  assert.equal(evalTask?.status, 'blocked');
});

test('budgeted context keeps NEWEST turns when history exceeds budget', () => {
  const ctx = buildBudgetedContext({
    systemDateJakarta: 'Minggu, 6 Desember 2026 10:00 WIB',
    goals: ['Belajar Rust'],
    notes: ['Catatan penting A'],
    fewShotExamples: [],
    historyTurns: [
      { role: 'user', content: 'PESAN_LAMA_1 ' + 'x'.repeat(200) },
      { role: 'assistant', content: 'BALASAN_LAMA_2 ' + 'y'.repeat(200) },
      { role: 'user', content: 'PESAN_TERBARU_99' },
    ],
    budgets: { history: 180 },
  });
  assert.ok(ctx.includes('PESAN_TERBARU_99'));
  assert.equal(ctx.includes('PESAN_LAMA_1'), false);
});

test('calibration activates only at 20+ ratings and reputation updates on feedback', () => {
  const sampleEntry = (i: number, rating: 'up' | 'down'): FeedbackEntry => ({
    id: `f-${i}`,
    messageId: `m-${i}`,
    rating,
    route: 'general',
    predictedConfidence: 0.8,
    agentsInvolved: ['analyst'],
    userPromptSnippet: 'q',
    assistantSnippet: 'a',
    createdAt: i,
  });

  const nineteen = Array.from({ length: 19 }, (_, i) => sampleEntry(i, 'down'));
  assert.equal(computeCalibrationOffset(nineteen), 0);

  const twenty = Array.from({ length: 20 }, (_, i) => sampleEntry(i, 'down'));
  assert.ok(computeCalibrationOffset(twenty) < 0);

  const upRep = updateAgentReputation(DEFAULT_REPUTATION, ['analyst'], 'up');
  assert.ok(upRep.analyst > DEFAULT_REPUTATION.analyst);
});

test('Groq reasoning helper detects gpt-oss models and falls back from empty content to reasoning', () => {
  assert.equal(isGroqReasoningModel('openai/gpt-oss-120b'), true);
  assert.equal(isGroqReasoningModel('openai/gpt-oss-20b'), true);
  assert.equal(isGroqReasoningModel('whisper-large-v3-turbo'), false);

  const normal = extractGroqChoiceText({
    choices: [{ finish_reason: 'stop', message: { content: 'OK', reasoning: 'Thinking...' } }],
  });
  assert.equal(normal.text, 'OK');
  assert.equal(normal.fromReasoning, false);

  const fallback = extractGroqChoiceText({
    choices: [{ finish_reason: 'length', message: { content: '', reasoning: 'Answer is OK' } }],
  });
  assert.equal(fallback.text, 'Answer is OK');
  assert.equal(fallback.fromReasoning, true);

  const empty = extractGroqChoiceText({
    choices: [{ finish_reason: 'length', message: { content: '   ', reasoning: '' } }],
  });
  assert.equal(empty.text, '');
});

test('topic-to-agent map selects exact agents per category', () => {
  assert.deepEqual(getAgentsForRoute('crypto'), ['analyst', 'researcher', 'strategist']);
  assert.deepEqual(getAgentsForRoute('coding'), ['strategist', 'planner']);
  assert.deepEqual(getAgentsForRoute('philosophy'), ['analyst', 'strategist', 'observer']);
  assert.deepEqual(getAgentsForRoute('strategy'), ['planner', 'strategist']);
  assert.deepEqual(getAgentsForRoute('task'), ['planner', 'strategist']);
  assert.deepEqual(getAgentsForRoute('general'), ['analyst', 'strategist']);
  assert.deepEqual(getAgentsForRoute('chat'), []);
});

test('tolerant claim parser handles labeled fields, literal CLAIM prefix, inline subfields, markdown, and drops placeholders', () => {
  const messy = `
CLAIM | TYPE | CONFIDENCE
| --- | --- | --- |
CLAIM | FACT | 0.95 EVIDENCE: hanya template kosong tanpa teks klaim
1. **CLAIM:** TypeScript menangkap bug tipe lebih awal | **TYPE:** FACT | **CONFIDENCE:** 0.88
- **EVIDENCE:** Pemeriksaan tipe statis saat kompilasi.
- **ACTION:** Aktifkan mode strict di tsconfig.
- **UNCERTAIN:** Biaya adaptasi untuk pemula.

2. CLAIM | RECOMMENDATION | 0.80 Mulai migrasi secara bertahap dari file baru. EVIDENCE: Mengurangi risiko regresi besar. ACTION: Tambah allowJs: true. UNCERTAIN: Lama waktu migrasi penuh.

| **CLAIM** | INFERENCE | 72% | Produktivitas tim kecil meningkat setelah 2-4 minggu |
BUKTI: Autocomplete dan refactor IDE lebih akurat.
AKSI: Dokumentasikan konvensi tipe bersama.
KETIDAKPASTIAN: Bergantung pada pengalaman tim.
  `;
  const claims = parseAgentClaims(messy, 'strategist', 'groq', 'openai/gpt-oss-120b');
  assert.equal(claims.length, 3);

  assert.equal(claims[0].claim, 'TypeScript menangkap bug tipe lebih awal');
  assert.equal(claims[0].type, 'FACT');
  assert.equal(claims[0].confidence, 0.88);
  assert.equal(claims[0].evidence, 'Pemeriksaan tipe statis saat kompilasi.');
  assert.equal(claims[0].action, 'Aktifkan mode strict di tsconfig.');
  assert.equal(claims[0].uncertain, 'Biaya adaptasi untuk pemula.');

  assert.equal(claims[1].claim, 'Mulai migrasi secara bertahap dari file baru.');
  assert.equal(claims[1].type, 'RECOMMENDATION');
  assert.equal(claims[1].confidence, 0.8);
  assert.equal(claims[1].evidence, 'Mengurangi risiko regresi besar.');
  assert.equal(claims[1].action, 'Tambah allowJs: true.');
  assert.equal(claims[1].uncertain, 'Lama waktu migrasi penuh.');

  assert.equal(claims[2].claim, 'Produktivitas tim kecil meningkat setelah 2-4 minggu');
  assert.equal(claims[2].type, 'INFERENCE');
  assert.equal(claims[2].confidence, 0.72);
  assert.equal(claims[2].evidence, 'Autocomplete dan refactor IDE lebih akurat.');
  assert.equal(claims[2].action, 'Dokumentasikan konvensi tipe bersama.');
  assert.equal(claims[2].uncertain, 'Bergantung pada pengalaman tim.');
});

test('EVIDENCE, ACTION, and UNCERTAIN lines are never emitted as separate claims', () => {
  const onlySubfields = `
CLAIM | TYPE | CONFIDENCE
EVIDENCE: Tidak ada data eksternal untuk topik ini.
ACTION: Lakukan pengujian langsung pada aplikasi produksi.
UNCERTAIN: Performa di perangkat lama belum diukur.
  `;
  const parsed = parseAgentClaims(onlySubfields, 'planner', 'groq', 'openai/gpt-oss-20b');
  assert.equal(parsed.length, 0);

  const mixed = `
CLAIM: Cache lokal mempercepat muat ulang halaman | TYPE: FACT | CONFIDENCE: 0.9
EVIDENCE: Data dibaca dari IndexedDB tanpa menunggu jaringan.
Lanjutan bukti tentang latensi rendah.
ACTION: Terapkan batas ukuran penyimpanan.
UNCERTAIN: Perbedaan kuota tiap peramban.
  `;
  const parsedMixed = parseAgentClaims(mixed, 'planner', 'groq', 'openai/gpt-oss-20b');
  assert.equal(parsedMixed.length, 1);
  assert.ok(parsedMixed[0].evidence.includes('Lanjutan bukti'));
  assert.equal(parsedMixed[0].action, 'Terapkan batas ukuran penyimpanan.');
  assert.equal(parsedMixed[0].uncertain, 'Perbedaan kuota tiap peramban.');
});

test('language detection and truncation finish_reason detection work correctly', () => {
  assert.equal(detectUserLanguage('Apa kelebihan TypeScript dibanding JavaScript untuk tim kecil?'), 'id');
  assert.equal(detectUserLanguage('Bandingkan React PWA vs native app hari ini'), 'id');
  assert.equal(detectUserLanguage('What are the pros and cons of TypeScript vs JavaScript for a small team?'), 'en');

  assert.equal(isTruncatedFinishReason('length'), true);
  assert.equal(isTruncatedFinishReason('LENGTH'), true);
  assert.equal(isTruncatedFinishReason('MAX_TOKENS'), true);
  assert.equal(isTruncatedFinishReason('stop'), false);
  assert.equal(isTruncatedFinishReason('STOP'), false);
  assert.equal(isTruncatedFinishReason(null), false);
});

test('mergeDuplicateClaims merges near-duplicate claims (>= 0.6 similarity) and keeps highest-scored', () => {
  const mk = (id: string, claim: string, score: number, evidence: string): StructuredClaim => ({
    id,
    agentId: 'strategist',
    providerUsed: 'groq',
    modelUsed: 'openai/gpt-oss-120b',
    claim,
    type: 'FACT',
    confidence: score,
    adjustedScore: score,
    evidence,
    action: 'Evaluasi tim',
    uncertain: 'Skala proyek',
  });

  const simHigh = computeClaimSimilarity(
    'TypeScript mendeteksi bug tipe data lebih awal sebelum runtime backend',
    'TypeScript mendeteksi bug tipe data lebih awal saat kompilasi backend',
  );
  assert.ok(simHigh >= 0.6, `expected >= 0.6, got ${simHigh}`);

  const { merged, mergedCount, idRemap } = mergeDuplicateClaims(
    [
      mk('C1', 'TypeScript mendeteksi bug tipe data lebih awal sebelum runtime backend', 0.72, 'Docs TS'),
      mk('C2', 'TypeScript mendeteksi bug tipe data lebih awal saat kompilasi backend', 0.88, 'Studi tim kecil'),
      mk('C3', 'JavaScript tidak memerlukan langkah build untuk proyek prototipe cepat', 0.79, 'Node.js runtime'),
    ],
    0.6,
  );

  assert.equal(mergedCount, 1);
  assert.equal(merged.length, 2);
  assert.equal(idRemap.get('C1'), 'C2');
  const survivor = merged.find((c) => c.id === 'C2');
  assert.ok(survivor);
  assert.ok(survivor.evidence.includes('Studi tim kecil'));
  assert.ok(survivor.evidence.includes('Docs TS'));
});

test('stripInlineEvidenceTags removes inline (bukti: ...) and isDegenerateOutput allows Markdown tables', () => {
  const cleaned = stripInlineEvidenceTags(
    'TypeScript membantu deteksi bug lebih awal (bukti: Dokumentasi resmi TS). JavaScript lebih cepat dimulai [evidence: Node.js docs].',
  );
  assert.equal(
    cleaned,
    'TypeScript membantu deteksi bug lebih awal. JavaScript lebih cepat dimulai.',
  );

  const mdTable = `| Aspek | TypeScript | JavaScript |\n|----------------------------------|-------------------------------|------------------------------|\n| Tipe | Statis | Dinamis |`;
  assert.equal(isDegenerateOutput(mdTable), false);
  assert.equal(isDegenerateOutput('a'.repeat(30)), true);
});

