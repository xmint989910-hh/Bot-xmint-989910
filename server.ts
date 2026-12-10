import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { MODEL_CHAINS } from './src/config/models.ts';
import {
  extractGroqChoiceText,
  isGroqReasoningModel,
  isTruncatedFinishReason,
} from './src/core/logic.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const GROQ_BASE = 'https://api.groq.com/openai/v1';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/m4a',
  'audio/x-m4a',
]);

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getGroqKey(): string | null {
  const key = process.env.GROQ_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

function formatJakartaNow(): string {
  try {
    return (
      new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date()) + ' WIB'
    );
  } catch {
    return new Date().toISOString();
  }
}

function isValidModelId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9._:/-]{2,100}$/.test(id);
}

function extractHttpStatus(err: unknown): number {
  if (err && typeof err === 'object') {
    const e = err as { status?: number; statusCode?: number; code?: number; message?: string };
    if (typeof e.status === 'number' && e.status >= 100 && e.status < 600) return e.status;
    if (typeof e.statusCode === 'number' && e.statusCode >= 100 && e.statusCode < 600) return e.statusCode;
    if (typeof e.code === 'number' && e.code >= 100 && e.code < 600) return e.code;
    const msg = String(e.message ?? '');
    if (/404|NOT_FOUND/i.test(msg)) return 404;
    if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) return 429;
    if (/403|PERMISSION_DENIED/i.test(msg)) return 403;
    if (/401|UNAUTHENTICATED|API_KEY_INVALID/i.test(msg)) return 401;
    if (/400|INVALID_ARGUMENT/i.test(msg)) return 400;
  }
  return 500;
}

function safeErrorSummary(status: number, provider: string): string {
  if (status === 401 || status === 403) {
    return `Autentikasi ${provider} ditolak (HTTP ${status}). Periksa kunci di Settings > Secrets.`;
  }
  if (status === 404) return `Model ${provider} tidak ditemukan (HTTP 404).`;
  if (status === 429) return `Batas kuota ${provider} tercapai (HTTP 429).`;
  if (status === 503) return `Layanan ${provider} sedang sibuk/tidak tersedia (HTTP 503).`;
  return `Permintaan ke ${provider} gagal (HTTP ${status}).`;
}

const HARD_LLM_TIMEOUT_MS = 60_000;

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 10000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function withHardTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => {
          const err = new Error('LLM request timed out');
          (err as { status?: number }).status = 504;
          reject(err);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

let cachedGroqModels: { ids: Set<string>; fetchedAt: number } | null = null;

async function getLiveGroqModelSet(groqKey: string): Promise<Set<string> | null> {
  if (cachedGroqModels && Date.now() - cachedGroqModels.fetchedAt < 5 * 60_000) {
    return cachedGroqModels.ids;
  }
  try {
    const r = await fetchWithTimeout(`${GROQ_BASE}/models`, {
      headers: { Authorization: `Bearer ${groqKey}` },
    }, 8000);
    if (!r.ok) return null;
    const data = (await r.json()) as { data?: { id?: string }[] };
    const ids = new Set((data.data ?? []).map((x) => x.id).filter((x): x is string => Boolean(x)));
    if (ids.size > 0) {
      cachedGroqModels = { ids, fetchedAt: Date.now() };
      return ids;
    }
  } catch {
    // ignore cache fetch failure
  }
  return null;
}

function preview80(text: string): string {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > 80 ? `${single.slice(0, 80)}…` : single;
}

async function callGroqChatWithRetry(params: {
  groqKey: string;
  model: string;
  messages: { role: string; content: string }[];
  initialMaxTokens: number;
  retryMaxTokens: number;
  reasoningEffort?: 'low' | 'medium' | 'high';
  timeoutMs?: number;
}): Promise<{
  ok: boolean;
  httpStatus: number;
  text: string;
  fromReasoning: boolean;
  finishReason: string | null;
  retried: boolean;
  retryAfter: string | null;
  error?: string;
}> {
  const isReasoning = isGroqReasoningModel(params.model);
  const attempts = [params.initialMaxTokens, params.retryMaxTokens];
  const totalDeadline = Date.now() + (params.timeoutMs ?? HARD_LLM_TIMEOUT_MS);
  let bestTruncatedText = '';
  let bestReasoningFallback = '';
  let lastFinishReason: string | null = null;
  let lastStatus = 500;
  let lastRetryAfter: string | null = null;

  for (let i = 0; i < attempts.length; i++) {
    const remainingMs = totalDeadline - Date.now();
    if (remainingMs <= 1500) {
      if (bestTruncatedText) {
        return {
          ok: true,
          httpStatus: lastStatus,
          text: bestTruncatedText,
          fromReasoning: false,
          finishReason: lastFinishReason,
          retried: i > 0,
          retryAfter: lastRetryAfter,
        };
      }
      return {
        ok: false,
        httpStatus: 504,
        text: '',
        fromReasoning: false,
        finishReason: lastFinishReason,
        retried: i > 0,
        retryAfter: lastRetryAfter,
        error: 'Timeout menghubungi Groq (batas 60 detik).',
      };
    }

    const maxTokens = attempts[i];
    const body: Record<string, unknown> = {
      model: params.model,
      messages: params.messages,
      max_completion_tokens: maxTokens,
    };
    if (isReasoning) {
      body.reasoning_effort = params.reasoningEffort ?? 'low';
    }

    const r = await fetchWithTimeout(
      `${GROQ_BASE}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.groqKey}`,
        },
        body: JSON.stringify(body),
      },
      remainingMs
    );

    lastStatus = r.status;
    lastRetryAfter = r.headers.get('retry-after');

    if (!r.ok) {
      if (bestTruncatedText) {
        return {
          ok: true,
          httpStatus: 200,
          text: bestTruncatedText,
          fromReasoning: false,
          finishReason: lastFinishReason,
          retried: i > 0,
          retryAfter: lastRetryAfter,
        };
      }
      return {
        ok: false,
        httpStatus: r.status,
        text: '',
        fromReasoning: false,
        finishReason: null,
        retried: i > 0,
        retryAfter: lastRetryAfter,
        error: safeErrorSummary(r.status, 'Groq'),
      };
    }

    const data = (await r.json()) as {
      choices?: {
        finish_reason?: string | null;
        message?: {
          content?: string | null;
          reasoning?: string | null;
          reasoning_content?: string | null;
        };
      }[];
    };

    const extracted = extractGroqChoiceText(data);
    lastFinishReason = extracted.finishReason;

    if (extracted.text && !extracted.fromReasoning) {
      // If truncated by token limit on the first attempt, retry once with a larger limit
      if (isTruncatedFinishReason(extracted.finishReason) && i === 0 && attempts[1] > maxTokens) {
        bestTruncatedText = extracted.text;
        continue;
      }
      const chosen =
        bestTruncatedText && extracted.text.length < bestTruncatedText.length && isTruncatedFinishReason(extracted.finishReason)
          ? bestTruncatedText
          : extracted.text;
      return {
        ok: true,
        httpStatus: r.status,
        text: chosen,
        fromReasoning: false,
        finishReason: extracted.finishReason,
        retried: i > 0,
        retryAfter: lastRetryAfter,
      };
    }

    if (extracted.text && extracted.fromReasoning) {
      if (extracted.text.length > bestReasoningFallback.length) {
        bestReasoningFallback = extracted.text;
      }
    }
    // Empty message.content (e.g. reasoning consumed token budget) -> retry once with bigger limit
  }

  if (bestTruncatedText) {
    return {
      ok: true,
      httpStatus: lastStatus,
      text: bestTruncatedText,
      fromReasoning: false,
      finishReason: lastFinishReason,
      retried: true,
      retryAfter: lastRetryAfter,
    };
  }

  if (bestReasoningFallback) {
    return {
      ok: true,
      httpStatus: lastStatus,
      text: bestReasoningFallback,
      fromReasoning: true,
      finishReason: lastFinishReason,
      retried: true,
      retryAfter: lastRetryAfter,
    };
  }

  return {
    ok: false,
    httpStatus: lastStatus,
    text: '',
    fromReasoning: false,
    finishReason: lastFinishReason,
    retried: true,
    retryAfter: lastRetryAfter,
    error: `Respons kosong dari model Groq (HTTP ${lastStatus} tanpa teks setelah 2 percobaan).`,
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '14mb' }));

  // 1. Server secret availability (booleans only — NEVER return keys)
  app.get('/api/config/status', (_req, res) => {
    res.json({
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      groqConfigured: Boolean(getGroqKey()),
      serverTimeJakarta: formatJakartaNow(),
    });
  });

  // 2. Live provider model list discovery
  app.get('/api/models/:provider', async (req, res) => {
    const provider = req.params.provider;
    if (provider !== 'gemini' && provider !== 'groq') {
      res.status(400).json({ ok: false, httpStatus: 400, error: 'Penyedia tidak dikenal.' });
      return;
    }

    if (provider === 'gemini') {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          ok: false,
          httpStatus: 503,
          models: [],
          error: 'GEMINI_API_KEY belum disetel di Settings > Secrets.',
        });
        return;
      }
      try {
        const ids: string[] = [];
        const pager = await ai.models.list();
        for await (const m of pager) {
          if (m.name) ids.push(m.name.replace(/^models\//, ''));
          if (ids.length >= 120) break;
        }
        res.json({ ok: true, httpStatus: 200, models: ids });
      } catch (err) {
        const status = extractHttpStatus(err);
        res.status(200).json({
          ok: false,
          httpStatus: status,
          models: [],
          error: safeErrorSummary(status, 'Gemini'),
        });
      }
      return;
    }

    // Groq model list
    const groqKey = getGroqKey();
    if (!groqKey) {
      res.status(200).json({
        ok: false,
        httpStatus: 503,
        models: [],
        error: 'GROQ_API_KEY belum disetel di Settings > Secrets.',
      });
      return;
    }

    try {
      const r = await fetchWithTimeout(`${GROQ_BASE}/models`, {
        headers: { Authorization: `Bearer ${groqKey}` },
      });
      if (!r.ok) {
        res.status(200).json({
          ok: false,
          httpStatus: r.status,
          models: [],
          error: safeErrorSummary(r.status, 'Groq'),
        });
        return;
      }
      const data = (await r.json()) as { data?: { id?: string }[] };
      const ids = (data.data ?? []).map((x) => x.id).filter((x): x is string => Boolean(x));
      res.json({ ok: true, httpStatus: r.status, models: ids });
    } catch {
      res.status(200).json({
        ok: false,
        httpStatus: 504,
        models: [],
        error: 'Timeout menghubungi daftar model Groq.',
      });
    }
  });

  // 3. Unified text generation proxy (60s hard timeout + retry once on length truncation)
  app.post('/api/llm/generate', async (req, res) => {
    const {
      provider,
      model,
      systemInstruction,
      prompt,
      useSearchGrounding,
      maxTokens,
      reasoningEffort,
    } = req.body ?? {};
    if (provider !== 'gemini' && provider !== 'groq') {
      res.status(400).json({ ok: false, httpStatus: 400, error: 'Penyedia tidak valid.' });
      return;
    }
    if (!isValidModelId(model)) {
      res.status(400).json({ ok: false, httpStatus: 400, error: 'ID model tidak valid.' });
      return;
    }
    if (typeof prompt !== 'string' || prompt.trim().length === 0 || prompt.length > 24000) {
      res.status(400).json({ ok: false, httpStatus: 400, error: 'Prompt tidak valid atau terlalu panjang.' });
      return;
    }
    const sys = typeof systemInstruction === 'string' ? systemInstruction.slice(0, 6000) : undefined;
    const requestedMaxTokens =
      typeof maxTokens === 'number' && Number.isFinite(maxTokens)
        ? Math.max(256, Math.min(8192, Math.round(maxTokens)))
        : 2048;
    const retryMaxTokens = Math.min(8192, Math.max(requestedMaxTokens * 2, 2400));
    const safeEffort: 'low' | 'medium' | 'high' =
      reasoningEffort === 'medium' || reasoningEffort === 'high' ? reasoningEffort : 'low';
    const started = Date.now();
    const deadline = started + HARD_LLM_TIMEOUT_MS;

    if (provider === 'gemini') {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(200).json({
          ok: false,
          httpStatus: 503,
          error: 'GEMINI_API_KEY belum disetel di Settings > Secrets.',
        });
        return;
      }
      try {
        const tokenAttempts = [requestedMaxTokens, retryMaxTokens];
        let bestText = '';
        let bestSources: { title: string; uri: string }[] = [];
        let lastFinishReason: string | null = null;
        let retried = false;

        for (let i = 0; i < tokenAttempts.length; i++) {
          const remainingMs = deadline - Date.now();
          if (remainingMs <= 1500) {
            if (bestText) break;
            res.status(200).json({
              ok: false,
              httpStatus: 504,
              error: 'Timeout menghubungi Gemini (batas 60 detik).',
              latencyMs: Date.now() - started,
              provider,
              model,
            });
            return;
          }

          const config: Record<string, unknown> = {
            maxOutputTokens: tokenAttempts[i],
          };
          if (sys) config.systemInstruction = sys;
          if (useSearchGrounding) config.tools = [{ googleSearch: {} }];

          const response = await withHardTimeout(
            ai.models.generateContent({
              model,
              contents: prompt,
              config,
            }),
            remainingMs
          );

          const candidate = response.candidates?.[0];
          const finishReason = candidate?.finishReason ? String(candidate.finishReason) : null;
          lastFinishReason = finishReason;
          const chunks = candidate?.groundingMetadata?.groundingChunks ?? [];
          const groundingSources = chunks
            .map((c: { web?: { title?: string; uri?: string } }) => c.web)
            .filter((w): w is { title: string; uri: string } => Boolean(w?.uri && /^https?:\/\//i.test(w.uri)))
            .slice(0, 6)
            .map((w) => ({ title: w.title || w.uri, uri: w.uri }));

          const geminiText = (response.text ?? '').trim();
          if (geminiText.length >= bestText.length) {
            bestText = geminiText;
            bestSources = groundingSources;
          }
          retried = i > 0;

          if (geminiText && !isTruncatedFinishReason(finishReason)) {
            break;
          }
          if (i === 0 && tokenAttempts[1] <= tokenAttempts[0]) {
            break;
          }
        }

        if (!bestText) {
          res.status(200).json({
            ok: false,
            httpStatus: 200,
            finishReason: lastFinishReason,
            retried,
            error: 'Respons kosong dari model Gemini (HTTP 200 tanpa teks).',
            latencyMs: Date.now() - started,
            provider,
            model,
          });
          return;
        }

        res.json({
          ok: true,
          httpStatus: 200,
          text: bestText,
          finishReason: lastFinishReason,
          retried,
          groundingSources: bestSources,
          latencyMs: Date.now() - started,
          provider,
          model,
        });
      } catch (err) {
        const status = extractHttpStatus(err);
        res.status(200).json({
          ok: false,
          httpStatus: status,
          retryAfter: status === 429 ? 35 : null,
          error: status === 504 ? 'Timeout menghubungi Gemini (batas 60 detik).' : safeErrorSummary(status, 'Gemini'),
          latencyMs: Date.now() - started,
          provider,
          model,
        });
      }
      return;
    }

    // Groq chat completions proxy
    const groqKey = getGroqKey();
    if (!groqKey) {
      res.status(200).json({
        ok: false,
        httpStatus: 503,
        error: 'GROQ_API_KEY belum disetel di Settings > Secrets.',
      });
      return;
    }

    try {
      const messages: { role: string; content: string }[] = [];
      if (sys) messages.push({ role: 'system', content: sys });
      messages.push({ role: 'user', content: prompt });

      const result = await callGroqChatWithRetry({
        groqKey,
        model,
        messages,
        initialMaxTokens: requestedMaxTokens,
        retryMaxTokens,
        reasoningEffort: safeEffort,
        timeoutMs: HARD_LLM_TIMEOUT_MS,
      });

      if (!result.ok || !result.text) {
        res.status(200).json({
          ok: false,
          httpStatus: result.httpStatus,
          retryAfter: result.retryAfter,
          finishReason: result.finishReason,
          retried: result.retried,
          error: result.error || safeErrorSummary(result.httpStatus, 'Groq'),
          latencyMs: Date.now() - started,
          provider,
          model,
        });
        return;
      }

      res.json({
        ok: true,
        httpStatus: result.httpStatus,
        text: result.text,
        fromReasoning: result.fromReasoning,
        finishReason: result.finishReason,
        retried: result.retried,
        latencyMs: Date.now() - started,
        provider,
        model,
      });
    } catch {
      res.status(200).json({
        ok: false,
        httpStatus: 504,
        error: 'Timeout menghubungi Groq (batas 60 detik).',
        latencyMs: Date.now() - started,
        provider,
        model,
      });
    }
  });

  // 4. Real provider test call returning actual HTTP status
  app.post('/api/llm/test', async (req, res) => {
    const { provider, model } = req.body ?? {};
    if (provider !== 'gemini' && provider !== 'groq') {
      res.status(400).json({ ok: false, httpStatus: 400, message: 'Penyedia tidak valid.' });
      return;
    }
    const started = Date.now();
    const testedAt = new Date().toISOString();

    if (provider === 'gemini') {
      const ai = getGeminiClient();
      const targetModel = isValidModelId(model) ? model : MODEL_CHAINS.gemini.fast[0].id;
      if (!ai) {
        res.json({
          provider,
          ok: false,
          httpStatus: 503,
          modelTested: targetModel,
          latencyMs: 0,
          message: 'GEMINI_API_KEY belum disetel di Settings > Secrets.',
          testedAt,
        });
        return;
      }
      try {
        const r = await ai.models.generateContent({
          model: targetModel,
          contents: 'Balas tepat satu kata: OK',
        });
        const reply = (r.text ?? '').trim();
        if (!reply) {
          res.json({
            provider,
            ok: false,
            httpStatus: 200,
            modelTested: targetModel,
            latencyMs: Date.now() - started,
            message: 'Respons kosong dari model Gemini (HTTP 200 tanpa teks).',
            testedAt,
          });
          return;
        }
        res.json({
          provider,
          ok: true,
          httpStatus: 200,
          modelTested: targetModel,
          latencyMs: Date.now() - started,
          message: `Respons diterima: "${preview80(reply)}"`,
          testedAt,
        });
      } catch (err) {
        const status = extractHttpStatus(err);
        res.json({
          provider,
          ok: false,
          httpStatus: status,
          modelTested: targetModel,
          latencyMs: Date.now() - started,
          message: safeErrorSummary(status, 'Gemini'),
          testedAt,
        });
      }
      return;
    }

    // Groq test (larger max_completion_tokens + reasoning_effort low for gpt-oss-* + retry on empty)
    const groqKey = getGroqKey();
    const targetModel = isValidModelId(model) ? model : MODEL_CHAINS.groq.fast[0].id;
    if (!groqKey) {
      res.json({
        provider,
        ok: false,
        httpStatus: 503,
        modelTested: targetModel,
        latencyMs: 0,
        message: 'GROQ_API_KEY belum disetel di Settings > Secrets.',
        testedAt,
      });
      return;
    }
    try {
      const result = await callGroqChatWithRetry({
        groqKey,
        model: targetModel,
        messages: [{ role: 'user', content: 'Reply with one word: OK' }],
        initialMaxTokens: 512,
        retryMaxTokens: 1536,
        timeoutMs: 15000,
      });

      if (!result.ok || !result.text) {
        res.json({
          provider,
          ok: false,
          httpStatus: result.httpStatus,
          modelTested: targetModel,
          latencyMs: Date.now() - started,
          message: result.error || `Respons kosong dari model Groq (HTTP ${result.httpStatus} tanpa teks).`,
          testedAt,
        });
        return;
      }

      const tag = result.fromReasoning ? ' [dari reasoning]' : '';
      res.json({
        provider,
        ok: true,
        httpStatus: result.httpStatus,
        modelTested: targetModel,
        latencyMs: Date.now() - started,
        message: `Respons diterima${tag}: "${preview80(result.text)}"`,
        testedAt,
      });
    } catch {
      res.json({
        provider,
        ok: false,
        httpStatus: 504,
        modelTested: targetModel,
        latencyMs: Date.now() - started,
        message: 'Timeout menghubungi endpoint Groq.',
        testedAt,
      });
    }
  });

  // 5. Vision proxy (Gemini vision primary -> verified Groq vision fallback)
  app.post('/api/llm/vision', async (req, res) => {
    const { imageBase64, mimeType, prompt } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || imageBase64.length < 32 || imageBase64.length > 12_000_000) {
      res.status(400).json({ ok: false, httpStatus: 400, error: 'Data gambar tidak valid atau melebihi batas.' });
      return;
    }
    if (typeof mimeType !== 'string' || !ALLOWED_IMAGE_MIMES.has(mimeType)) {
      res.status(400).json({ ok: false, httpStatus: 400, error: 'Format gambar harus JPEG, PNG, WEBP, atau GIF.' });
      return;
    }
    const textPrompt = typeof prompt === 'string' && prompt.trim() ? prompt.slice(0, 2000) : 'Deskripsikan gambar ini dan baca teks di dalamnya.';

    const ai = getGeminiClient();
    if (ai) {
      for (const spec of MODEL_CHAINS.gemini.vision) {
        try {
          const r = await ai.models.generateContent({
            model: spec.id,
            contents: {
              parts: [
                { inlineData: { mimeType, data: imageBase64 } },
                { text: textPrompt },
              ],
            },
          });
          if (r.text?.trim()) {
            res.json({ ok: true, httpStatus: 200, provider: 'gemini', model: spec.id, text: r.text.trim() });
            return;
          }
        } catch {
          // Try next fallback model
        }
      }
    }

    const groqKey = getGroqKey();
    if (groqKey) {
      for (const spec of MODEL_CHAINS.groq.vision) {
        try {
          const r = await fetchWithTimeout(
            `${GROQ_BASE}/chat/completions`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${groqKey}`,
              },
              body: JSON.stringify({
                model: spec.id,
                messages: [
                  {
                    role: 'user',
                    content: [
                      { type: 'text', text: textPrompt },
                      { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
                    ],
                  },
                ],
                max_completion_tokens: 1200,
              }),
            },
            25000
          );
          if (r.ok) {
            const data = (await r.json()) as { choices?: { message?: { content?: string } }[] };
            const text = data.choices?.[0]?.message?.content?.trim();
            if (text) {
              res.json({ ok: true, httpStatus: r.status, provider: 'groq', model: spec.id, text });
              return;
            }
          }
        } catch {
          // Try next
        }
      }
    }

    res.status(200).json({
      ok: false,
      httpStatus: 503,
      error: 'Tidak ada model visi yang berhasil merespons.',
    });
  });

  // 6. Voice transcription proxy (Groq Whisper verified against live /models list)
  app.post('/api/llm/transcribe', async (req, res) => {
    const { audioBase64, mimeType } = req.body ?? {};
    if (typeof audioBase64 !== 'string' || audioBase64.length < 32 || audioBase64.length > 12_000_000) {
      res.status(400).json({ ok: false, httpStatus: 400, error: 'Audio tidak valid atau melebihi batas.' });
      return;
    }
    const baseMime = typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : 'audio/webm';
    if (!ALLOWED_AUDIO_MIMES.has(baseMime)) {
      res.status(400).json({ ok: false, httpStatus: 400, error: 'Format audio tidak didukung.' });
      return;
    }

    const groqKey = getGroqKey();
    if (!groqKey) {
      res.status(200).json({
        ok: false,
        httpStatus: 503,
        error: 'Transkripsi suara membutuhkan GROQ_API_KEY (model whisper-large-v3-turbo). Tambahkan GROQ_API_KEY di Settings > Secrets.',
      });
      return;
    }

    const buf = Buffer.from(audioBase64, 'base64');
    const ext = baseMime.includes('wav')
      ? 'wav'
      : baseMime.includes('mpeg')
        ? 'mp3'
        : baseMime.includes('ogg')
          ? 'ogg'
          : baseMime.includes('mp4') || baseMime.includes('m4a')
            ? 'm4a'
            : 'webm';

    const liveModels = await getLiveGroqModelSet(groqKey);
    const candidates = MODEL_CHAINS.groq.audio.filter(
      (spec) => !liveModels || liveModels.has(spec.id)
    );

    if (candidates.length === 0) {
      res.status(200).json({
        ok: false,
        httpStatus: 404,
        error: 'Model audio Groq (whisper-large-v3-turbo / whisper-large-v3) tidak ditemukan di daftar /models aktif Groq.',
      });
      return;
    }

    let lastStatus = 503;
    for (const spec of candidates) {
      try {
        const form = new FormData();
        form.append('file', new Blob([buf], { type: baseMime }), `audio.${ext}`);
        form.append('model', spec.id);
        form.append('response_format', 'json');
        const r = await fetchWithTimeout(
          `${GROQ_BASE}/audio/transcriptions`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${groqKey}` },
            body: form,
          },
          25000
        );
        lastStatus = r.status;
        if (r.ok) {
          const data = (await r.json()) as { text?: string };
          const text = (data.text ?? '').trim();
          if (!text) {
            res.json({
              ok: false,
              httpStatus: r.status,
              provider: 'groq',
              model: spec.id,
              error: 'Transkripsi Groq mengembalikan teks kosong (audio mungkin hening).',
            });
            return;
          }
          res.json({
            ok: true,
            httpStatus: r.status,
            provider: 'groq',
            model: spec.id,
            text,
          });
          return;
        }
      } catch {
        lastStatus = 504;
      }
    }

    res.status(200).json({
      ok: false,
      httpStatus: lastStatus,
      error: `Layanan transkripsi suara Groq sedang tidak tersedia (HTTP ${lastStatus}). Coba lagi nanti atau ketik pesan secara manual.`,
    });
  });

  // 7. Read-only live data tools proxy (strict hardcoded endpoint allowlist — zero SSRF)
  app.post('/api/tools/fetch', async (req, res) => {
    const { tool, query, lat, lon } = req.body ?? {};
    const q = typeof query === 'string' ? query.slice(0, 300) : '';

    try {
      if (tool === 'weather') {
        let targetLat = typeof lat === 'number' && Number.isFinite(lat) ? lat : -6.2088;
        let targetLon = typeof lon === 'number' && Number.isFinite(lon) ? lon : 106.8456;
        let placeLabel = typeof lat === 'number' ? 'Lokasi Anda' : 'Jakarta';

        // Try extracting Indonesian/global city name from query if coords not forced
        const cityMatch = q.match(/(?:cuaca|weather|suhu|hujan|prakiraan)\s+(?:di|in|at|kota)?\s*([A-Za-zÀ-ÿ\s]{2,28})/i);
        const cityCandidate = cityMatch?.[1]
          ?.replace(/\b(hari ini|sekarang|besok|saat ini|bagaimana|gimana|berapa)\b/gi, '')
          .trim();

        if (cityCandidate && cityCandidate.length >= 2) {
          const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityCandidate)}&count=1&language=id&format=json`;
          const gr = await fetchWithTimeout(geoUrl, {}, 6000);
          if (gr.ok) {
            const gd = (await gr.json()) as { results?: { latitude: number; longitude: number; name: string; country?: string }[] };
            const hit = gd.results?.[0];
            if (hit) {
              targetLat = hit.latitude;
              targetLon = hit.longitude;
              placeLabel = hit.country ? `${hit.name}, ${hit.country}` : hit.name;
            }
          }
        }

        const wUrl = `https://api.open-meteo.com/v1/forecast?latitude=${targetLat.toFixed(4)}&longitude=${targetLon.toFixed(4)}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FJakarta&forecast_days=2`;
        const wr = await fetchWithTimeout(wUrl, {}, 8000);
        if (!wr.ok) throw new Error('Open-Meteo unavailable');
        const wd = (await wr.json()) as {
          current?: {
            temperature_2m?: number;
            apparent_temperature?: number;
            relative_humidity_2m?: number;
            precipitation?: number;
            wind_speed_10m?: number;
            weather_code?: number;
          };
          daily?: {
            temperature_2m_max?: number[];
            temperature_2m_min?: number[];
            precipitation_probability_max?: number[];
          };
        };
        const cur = wd.current;
        const summary = `Cuaca ${placeLabel} (${targetLat.toFixed(2)}, ${targetLon.toFixed(2)}): suhu ${cur?.temperature_2m ?? '?'}°C (terasa ${cur?.apparent_temperature ?? '?'}°C), kelembaban ${cur?.relative_humidity_2m ?? '?'}%, angin ${cur?.wind_speed_10m ?? '?'} km/j, curah hujan ${cur?.precipitation ?? 0} mm. Hari ini min ${wd.daily?.temperature_2m_min?.[0] ?? '?'}°C / maks ${wd.daily?.temperature_2m_max?.[0] ?? '?'}°C, peluang hujan ${wd.daily?.precipitation_probability_max?.[0] ?? '?'}%.`;
        res.json({ ok: true, source: 'Open-Meteo', summary });
        return;
      }

      if (tool === 'crypto') {
        const coinMap: Record<string, string> = {
          btc: 'bitcoin',
          bitcoin: 'bitcoin',
          eth: 'ethereum',
          ethereum: 'ethereum',
          sol: 'solana',
          solana: 'solana',
          bnb: 'binancecoin',
          xrp: 'ripple',
          doge: 'dogecoin',
          ada: 'cardano',
          ton: 'the-open-network',
        };
        const found = new Set<string>();
        const lower = q.toLowerCase();
        for (const [kw, id] of Object.entries(coinMap)) {
          if (new RegExp(`\\b${kw}\\b`, 'i').test(lower)) found.add(id);
        }
        if (found.size === 0) {
          found.add('bitcoin');
          found.add('ethereum');
          found.add('solana');
        }
        const ids = Array.from(found).slice(0, 5).join(',');
        const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=usd,idr&include_24hr_change=true`;
        const r = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 8000);
        if (!r.ok) throw new Error('CoinGecko unavailable');
        const data = (await r.json()) as Record<string, { usd?: number; idr?: number; usd_24h_change?: number }>;
        const parts = Object.entries(data).map(([id, v]) => {
          const chg = typeof v.usd_24h_change === 'number' ? `${v.usd_24h_change >= 0 ? '+' : ''}${v.usd_24h_change.toFixed(2)}%` : 'n/a';
          const idrStr = typeof v.idr === 'number' ? `Rp${Math.round(v.idr).toLocaleString('id-ID')}` : 'n/a';
          return `${id.toUpperCase()}: $${v.usd?.toLocaleString('en-US') ?? 'n/a'} (${idrStr}, 24j ${chg})`;
        });
        res.json({ ok: true, source: 'CoinGecko', summary: parts.join(' | ') });
        return;
      }

      if (tool === 'fx') {
        const baseMatch = q.toUpperCase().match(/\b(USD|EUR|SGD|JPY|GBP|AUD|MYR|CNY|IDR)\b/);
        const base = baseMatch?.[1] ?? 'USD';
        const url = `https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`;
        const r = await fetchWithTimeout(url, {}, 8000);
        if (!r.ok) throw new Error('FX unavailable');
        const d = (await r.json()) as { time_last_update_utc?: string; rates?: Record<string, number> };
        const rates = d.rates ?? {};
        const targets = ['IDR', 'USD', 'EUR', 'SGD', 'JPY', 'GBP'].filter((c) => c !== base && rates[c]);
        const summary = `Kurs ${base} (update ${d.time_last_update_utc ?? 'terkini'}): ` +
          targets.map((c) => `1 ${base} = ${rates[c] >= 100 ? Math.round(rates[c]).toLocaleString('id-ID') : rates[c].toFixed(4)} ${c}`).join(' | ');
        res.json({ ok: true, source: 'Open Exchange Rates', summary });
        return;
      }

      if (tool === 'earthquake') {
        // Primary: BMKG Indonesia
        try {
          const br = await fetchWithTimeout('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json', {
            headers: { 'User-Agent': 'xmint-989910/1.0' },
          }, 6500);
          if (br.ok) {
            const bd = (await br.json()) as {
              Infogempa?: {
                gempa?: {
                  Tanggal?: string;
                  Jam?: string;
                  Magnitude?: string;
                  Kedalaman?: string;
                  Wilayah?: string;
                  Potensi?: string;
                  Dirasakan?: string;
                };
              };
            };
            const g = bd.Infogempa?.gempa;
            if (g) {
              const summary = `Gempa terbaru BMKG: M${g.Magnitude} pada ${g.Tanggal} ${g.Jam}, kedalaman ${g.Kedalaman}, lokasi ${g.Wilayah}. Potensi: ${g.Potensi}. Dirasakan: ${g.Dirasakan || '-'}.`;
              res.json({ ok: true, source: 'BMKG', summary });
              return;
            }
          }
        } catch {
          // Fallback to USGS below
        }

        const ur = await fetchWithTimeout(
          'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&limit=3&minmagnitude=4.5&orderby=time',
          {},
          7000
        );
        if (!ur.ok) throw new Error('USGS unavailable');
        const ud = (await ur.json()) as {
          features?: { properties?: { mag?: number; place?: string; time?: number } }[];
        };
        const items = (ud.features ?? []).map((f) => {
          const p = f.properties;
          const when = p?.time ? new Date(p.time).toISOString() : '';
          return `M${p?.mag ?? '?'} — ${p?.place ?? 'unknown'} (${when})`;
        });
        res.json({ ok: true, source: 'USGS (fallback BMKG)', summary: items.join(' | ') });
        return;
      }

      if (tool === 'wikipedia') {
        const cleaned = q
          .replace(/\b(wikipedia|wiki|definisi|sejarah|siapa itu|apa itu|jelaskan|tentang|biografi|profil tokoh)\b/gi, '')
          .trim() || q;
        const searchUrl = `https://id.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(cleaned)}&limit=1&namespace=0&format=json`;
        const sr = await fetchWithTimeout(searchUrl, { headers: { 'User-Agent': 'xmint-989910/1.0' } }, 7000);
        if (!sr.ok) throw new Error('Wikipedia search failed');
        const sd = (await sr.json()) as [string, string[], string[], string[]];
        const title = sd[1]?.[0];
        if (!title) {
          res.json({ ok: false, source: 'Wikipedia ID', summary: 'Artikel tidak ditemukan.' });
          return;
        }
        const sumUrl = `https://id.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
        const sumRes = await fetchWithTimeout(sumUrl, { headers: { 'User-Agent': 'xmint-989910/1.0' } }, 7000);
        if (!sumRes.ok) throw new Error('Wikipedia summary failed');
        const sumData = (await sumRes.json()) as {
          title?: string;
          extract?: string;
          content_urls?: { desktop?: { page?: string } };
        };
        const pageUrl = sumData.content_urls?.desktop?.page;
        res.json({
          ok: true,
          source: 'Wikipedia ID',
          summary: `${sumData.title}: ${(sumData.extract ?? '').slice(0, 900)}`,
          urls: pageUrl ? [{ title: `Wikipedia: ${sumData.title}`, uri: pageUrl }] : [],
        });
        return;
      }

      if (tool === 'news' || tool === 'web_search') {
        const ai = getGeminiClient();
        if (!ai) {
          res.json({ ok: false, source: 'Google Search Grounding', summary: 'GEMINI_API_KEY belum disetel.' });
          return;
        }
        const model = MODEL_CHAINS.gemini.chat[0].id;
        const r = await ai.models.generateContent({
          model,
          contents: `Waktu sekarang (Asia/Jakarta): ${formatJakartaNow()}. Ringkas secara faktual (maks 4 poin singkat, tanpa opini) informasi terkini untuk: ${q}`,
          config: { tools: [{ googleSearch: {} }] },
        });
        const chunks = r.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        const urls = chunks
          .map((c: { web?: { title?: string; uri?: string } }) => c.web)
          .filter((w): w is { title: string; uri: string } => Boolean(w?.uri && /^https?:\/\//i.test(w.uri)))
          .slice(0, 5)
          .map((w) => ({ title: w.title || w.uri, uri: w.uri }));
        res.json({
          ok: Boolean(r.text?.trim()),
          source: tool === 'news' ? 'Berita (Google Search Grounding)' : 'Google Search Grounding',
          summary: (r.text ?? '').trim().slice(0, 1100),
          urls,
        });
        return;
      }

      res.status(400).json({ ok: false, source: 'unknown', summary: 'Alat tidak dikenali.' });
    } catch {
      res.status(200).json({ ok: false, source: String(tool || 'tool'), summary: 'Gagal mengambil data langsung.' });
    }
  });

  // Frontend serving (Vite dev middleware vs production dist/)
  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`xmint-989910 server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start xmint-989910 server:', err);
  process.exit(1);
});
