# xmint-989910

**xmint-989910** adalah aplikasi web *mobile-first* berbahasa Indonesia yang berfungsi sebagai **orkestrator LLM multi-agen** (Gemini & Groq). Aplikasi ini **bukan AGI** — melainkan jalur koordinasi deterministik + beberapa panggilan model bahasa dengan debat terstruktur, penilaian klaim, alat data langsung baca-saja, dan memori lokal per perangkat.

## Fitur Utama

1. **Router Pesan**: Klasifikasi berbasis kata kunci (`crypto`, `coding`, `philosophy`, `strategy`, `task`, `general`, `chat`). Sapaan menggunakan jalur cepat (1 panggilan LLM); pesan ambigu mendapat 1 panggilan klasifikasi ringan.
2. **Debat Multi-Agen (Batas Keras 12 Panggilan LLM)**: Agen (`analyst`, `observer`, `researcher` pada Gemini; `strategist`, `planner` pada Groq dengan *failover* otomatis ke Gemini) berjalan paralel menghasilkan klaim terstruktur (`CLAIM | TYPE | CONFIDENCE`, `EVIDENCE`, `ACTION`, `UNCERTAIN`). Dua kritikus (`falsificationist`, `assumption_checker`) menguji klaim berdasarkan ID, lalu arbiter memberi skor `0–1` (reputasi agen menggeser skor maksimal ±30%). Jika debat lemah, dijalankan 1 ronde sanggahan sebelum sintesis jawaban akhir.
3. **Keyakinan Jujur (*Honest Confidence*)**: Menampilkan persentase keyakinan dan putusan. Tanpa data langsung, keyakinan dibatasi maksimal 65% dengan label `"belum diverifikasi data eksternal"`. Jika keyakinan `< 60%`, penilaian mandiri hanya boleh menurunkan skor.
4. **Umpan Balik (👍/👎)**: Satu-satunya sinyal pembelajaran (contoh *few-shot*, reputasi per agen, dan kalibrasi keyakinan setelah 20+ penilaian).
5. **Perencana Tugas (`/plan <tujuan>`)**: Memecah tujuan menjadi 2–7 tugas (prioritas 1–10, 10 = paling mendesak), memvalidasi graf dependensi (judul unik, memutus siklus, memblokir tugas turunan dari tugas yang gagal), dan menjalankan secara berurutan dengan *retry*.
6. **Memori Lokal (IndexedDB `xmint-989910-db`)**: Riwayat percakapan, catatan pengetahuan dengan pencarian teks penuh, tujuan, saran perbaikan *prompt* (hanya diterapkan setelah tombol **Setujui** diklik), ekspor JSON, dan **Lupakan semua**.
7. **Alat Data Langsung (Baca-Saja via Proxy Server)**: Waktu `Asia/Jakarta` di setiap prompt, cuaca (Open-Meteo), harga kripto (CoinGecko), kurs valuta asing, Wikipedia Indonesia, gempa (BMKG lalu fallback USGS), serta berita & pencarian web (Google Search grounding Gemini).
8. **Suara & Visi**: Rekam/unggah audio (Groq `whisper-large-v3-turbo` dengan verifikasi daftar `/models` aktif + filter halusinasi hening; menampilkan pesan jelas jika Groq tidak tersedia) dan unggah foto (deskripsi, OCR, tanya-jawab via Gemini vision atau Groq vision aktif).
9. **Keamanan & Keandalan**:
   - Semua data eksternal dibungkus satu baris dalam `<data source="...">...</data>` dan tidak pernah diikuti sebagai instruksi.
   - Tidak ada eksekusi kode atau penulisan berkas oleh agen.
   - Filter risiko berbasis regex batas kata (`\b...\b`), bukan pencocokan substring.
   - Penolakan keluaran degeneratif/berulang, batas jawaban 3.500 karakter, tanpa membocorkan error mentah penyedia.
   - Kunci API (`GEMINI_API_KEY`, `GROQ_API_KEY`) disimpan **hanya di server** melalui panel **Settings > Secrets** (tidak ada input kunci di browser karena risiko paparan dan pembatasan CORS Groq).

## Verifikasi Model (6 Desember 2026)

| Model Asli | Status | Pengganti | Sumber |
| :--- | :--- | :--- | :--- |
| `gemini-2.5-flash` | Deprecated (reroute otomatis sejak 1 Des 2026) | `gemini-4-hydrogen` / `gemini-3.5-flash-lite` | `https://ai.google.dev/gemini-api/docs/deprecations` |
| `gemini-3.5-flash` | Active | — | `https://ai.google.dev/gemini-api/docs/models` |
| `gemini-2.5-flash-lite` | Active (tidak deprecated) | Opsional: `gemini-3.1-flash-lite` | `https://ai.google.dev/gemini-api/docs/deprecations` |
| `openai/gpt-oss-120b` | Active | — | `https://console.groq.com/docs/models` |
| `openai/gpt-oss-20b` | Active | — | `https://console.groq.com/docs/models` |
| `whisper-large-v3-turbo` | Active | Fallback: `whisper-large-v3` | `https://console.groq.com/docs/models` |
| `meta-llama/llama-4-scout-17b-16e-instruct` | Shut down (free/dev tier, 17 Jul 2026) | `meta-llama/llama-4-maverick-17b-128e-instruct` (visi) / `openai/gpt-oss-120b` (teks) | `https://console.groq.com/docs/deprecations` |

## Catatan CORS & Kunci API Groq

Groq API (`https://api.groq.com/openai/v1`) **tidak mengizinkan permintaan CORS langsung dari browser**. Selain itu, menyimpan kunci API di browser (`localStorage`) berisiko terpapar. Oleh karena itu, `xmint-989910` menjalankan semua permintaan Gemini dan Groq melalui server proxy Express (`/api/*`) dengan kunci disetel di **Settings > Secrets** (`GEMINI_API_KEY` dan `GROQ_API_KEY`).

## Menjalankan Lokal & Pengujian

```bash
npm install
npx --yes tsx --test src/core/logic.test.ts
npm run dev
```
