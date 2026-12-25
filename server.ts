import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '15mb' }));

// Shared Gemini client using server-side environment variable
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi pada server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

interface DetectionResult {
  detected: boolean;
  vehicleType: 'Ambulans' | 'Damkar' | 'Polisi' | 'Bukan Darurat';
  plateNumber: string;
  originUnit: string;
  confidence: number;
  visualDescription: string;
  directionHint: string;
  emergencyPriority: boolean;
  recommendedSignal: string;
}

app.post('/api/detect', async (req: Request, res: Response) => {
  try {
    const { imageBase64, mimeType, cameraLabel, contextHint } = req.body ?? {};

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      res.status(400).json({ error: 'Data gambar (imageBase64) wajib dikirim.' });
      return;
    }

    const cleanedBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    const safeMime =
      typeof mimeType === 'string' && /^image\/(jpeg|jpg|png|webp)$/i.test(mimeType)
        ? mimeType === 'image/jpg'
          ? 'image/jpeg'
          : mimeType
        : 'image/jpeg';

    const ai = getGeminiClient();

    const promptText = [
      'Anda adalah sistem AI pengenalan kendaraan darurat & ANPR (plat nomor) untuk ATCS Dinas Perhubungan DKI Jakarta.',
      `Sumber kamera: ${typeof cameraLabel === 'string' ? cameraLabel : 'CCTV Lalu Lintas Jakarta'}.`,
      typeof contextHint === 'string' && contextHint.trim()
        ? `Konteks tambahan: ${contextHint.trim()}`
        : '',
      'Analisis gambar ini dengan teliti:',
      '1. Tentukan apakah terlihat kendaraan darurat (Ambulans, Mobil Pemadam Kebakaran/Damkar, atau Patroli Polisi). Gambar bisa berupa foto CCTV nyata maupun tangkapan kamera simulasi 3D.',
      '2. Baca plat nomor Indonesia jika terlihat jelas (jika tidak terbaca, tulis "Tidak terbaca").',
      '3. Identifikasi perkiraan asal unit/instansi berdasarkan warna, logo, tulisan bodi, atau kode wilayah plat (misalnya: B = DKI Jakarta/Bekasi, AG/D/L dsb, atau "Dinkes DKI Jakarta", "Sudin Gulkarmat Jakarta Timur", "Polda Metro Jaya").',
      '4. Berikan estimasi tingkat keyakinan (0-100) dan deskripsi visual singkat dalam bahasa Indonesia.',
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: 'image',
          mime_type: safeMime,
          data: cleanedBase64,
        },
        {
          type: 'text',
          text: promptText,
        },
      ],
      system_instruction:
        'Jawab hanya dalam format JSON sesuai skema. Gunakan Bahasa Indonesia yang ringkas, objektif, dan teknis seperti laporan ATCS lalu lintas. Jangan mengarang plat nomor jika benar-benar tidak terbaca.',
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            detected: {
              type: 'boolean',
              description: 'True jika ditemukan kendaraan darurat (ambulans, damkar, atau polisi).',
            },
            vehicleType: {
              type: 'string',
              enum: ['Ambulans', 'Damkar', 'Polisi', 'Bukan Darurat'],
              description: 'Kategori kendaraan yang terdeteksi.',
            },
            plateNumber: {
              type: 'string',
              description: 'Nomor plat kendaraan yang terbaca, atau "Tidak terbaca".',
            },
            originUnit: {
              type: 'string',
              description: 'Perkiraan instansi atau asal daerah unit kendaraan.',
            },
            confidence: {
              type: 'integer',
              description: 'Tingkat keyakinan deteksi dalam persen (0 sampai 100).',
            },
            visualDescription: {
              type: 'string',
              description: 'Ringkasan visual kendaraan, lampu sirene, warna, dan posisi di jalan.',
            },
            directionHint: {
              type: 'string',
              description: 'Perkiraan arah atau lajur kendaraan di kamera.',
            },
            emergencyPriority: {
              type: 'boolean',
              description: 'True jika lampu lalu lintas sebaiknya diberi prioritas hijau.',
            },
            recommendedSignal: {
              type: 'string',
              description: 'Rekomendasi singkat tindakan lampu lalu lintas.',
            },
          },
          required: [
            'detected',
            'vehicleType',
            'plateNumber',
            'originUnit',
            'confidence',
            'visualDescription',
            'directionHint',
            'emergencyPriority',
            'recommendedSignal',
          ],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'Respons kosong dari layanan AI deteksi.' });
      return;
    }

    const parsed = JSON.parse(raw) as DetectionResult;
    res.json({
      ...parsed,
      confidence: Math.max(0, Math.min(100, Math.round(Number(parsed.confidence) || 0))),
      analyzedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan pada server AI deteksi.';
    console.error('[/api/detect] Error:', message);
    const status = message.includes('GEMINI_API_KEY') ? 500 : 502;
    res.status(status).json({ error: message });
  }
});

// Multi-vehicle bounding-box detection & readable plate extraction for live CCTV frames
app.post('/api/detect-vehicles', async (req: Request, res: Response) => {
  try {
    const { imageBase64, mimeType, cameraLabel } = req.body ?? {};
    if (!imageBase64 || typeof imageBase64 !== 'string') {
      res.status(400).json({ error: 'Data gambar (imageBase64) wajib dikirim.' });
      return;
    }

    const cleanedBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    const safeMime =
      typeof mimeType === 'string' && /^image\/(jpeg|jpg|png|webp)$/i.test(mimeType)
        ? mimeType === 'image/jpg'
          ? 'image/jpeg'
          : mimeType
        : 'image/jpeg';

    const ai = getGeminiClient();

    const promptText = [
      'Deteksi SEMUA kendaraan yang terlihat jelas pada frame CCTV lalu lintas ini (maksimal 20 kendaraan paling jelas).',
      `Kamera: ${typeof cameraLabel === 'string' ? cameraLabel : 'CCTV Lalu Lintas'}.`,
      'Untuk setiap kendaraan, berikan:',
      '- label: salah satu dari "Mobil", "Motor", "Bus", "Truk", "Angkot", "Ambulans", "Damkar", atau "Polisi".',
      '- isEmergency: true hanya jika kendaraan darurat (Ambulans, Damkar, atau Polisi).',
      '- plateNumber: baca plat nomor Indonesia jika benar-benar terbaca jelas, jika buram/kecil/tidak terlihat tulis "Tidak terbaca". Jangan mengarang plat.',
      '- confidence: keyakinan deteksi 0 sampai 100.',
      '- box2d: kotak pembatas [ymin, xmin, ymax, xmax] dalam skala integer 0 sampai 1000 relatif terhadap tinggi dan lebar gambar penuh.',
      'Hitung juga jumlah kendaraan dan kepadatan lalu lintas (Lancar / Ramai / Padat).',
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        { type: 'image', mime_type: safeMime, data: cleanedBase64 },
        { type: 'text', text: promptText },
      ],
      system_instruction:
        'Anda adalah sistem deteksi objek kendaraan CCTV lalu lintas ATCS. Kembalikan hanya JSON valid sesuai skema. Pastikan koordinat box2d [ymin, xmin, ymax, xmax] akurat membungkus masing-masing kendaraan dalam rentang 0..1000.',
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            vehicles: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: {
                    type: 'string',
                    enum: ['Mobil', 'Motor', 'Bus', 'Truk', 'Angkot', 'Ambulans', 'Damkar', 'Polisi'],
                  },
                  isEmergency: { type: 'boolean' },
                  plateNumber: { type: 'string' },
                  confidence: { type: 'integer' },
                  box2d: {
                    type: 'array',
                    items: { type: 'integer' },
                    description: '[ymin, xmin, ymax, xmax] normalized 0..1000',
                  },
                },
                required: ['label', 'isEmergency', 'plateNumber', 'confidence', 'box2d'],
              },
            },
            trafficDensity: {
              type: 'string',
              enum: ['Lancar', 'Ramai', 'Padat'],
            },
            summary: { type: 'string' },
          },
          required: ['vehicles', 'trafficDensity', 'summary'],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'Respons kosong dari AI deteksi kendaraan.' });
      return;
    }

    const parsed = JSON.parse(raw) as {
      vehicles?: Array<{
        label?: string;
        isEmergency?: boolean;
        plateNumber?: string;
        confidence?: number;
        box2d?: number[];
      }>;
      trafficDensity?: 'Lancar' | 'Ramai' | 'Padat';
      summary?: string;
    };

    const allowedLabels = new Set([
      'Mobil',
      'Motor',
      'Bus',
      'Truk',
      'Angkot',
      'Ambulans',
      'Damkar',
      'Polisi',
    ]);

    const vehicles = (Array.isArray(parsed.vehicles) ? parsed.vehicles : [])
      .map((v) => {
        const box = Array.isArray(v.box2d) && v.box2d.length === 4 ? v.box2d : null;
        if (!box) return null;
        const ymin = Math.max(0, Math.min(1000, Math.round(Number(box[0]) || 0)));
        const xmin = Math.max(0, Math.min(1000, Math.round(Number(box[1]) || 0)));
        const ymax = Math.max(0, Math.min(1000, Math.round(Number(box[2]) || 0)));
        const xmax = Math.max(0, Math.min(1000, Math.round(Number(box[3]) || 0)));
        if (ymax <= ymin + 8 || xmax <= xmin + 8) return null;
        const label = allowedLabels.has(String(v.label)) ? String(v.label) : 'Mobil';
        const isEmergency =
          Boolean(v.isEmergency) || label === 'Ambulans' || label === 'Damkar' || label === 'Polisi';
        return {
          label,
          isEmergency,
          plateNumber: String(v.plateNumber || 'Tidak terbaca').trim() || 'Tidak terbaca',
          confidence: Math.max(0, Math.min(100, Math.round(Number(v.confidence) || 75))),
          box2d: [ymin, xmin, ymax, xmax] as [number, number, number, number],
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .slice(0, 24);

    const counts = {
      total: vehicles.length,
      mobil: vehicles.filter((v) => v.label === 'Mobil' || v.label === 'Angkot').length,
      motor: vehicles.filter((v) => v.label === 'Motor').length,
      bus: vehicles.filter((v) => v.label === 'Bus').length,
      truk: vehicles.filter((v) => v.label === 'Truk').length,
      darurat: vehicles.filter((v) => v.isEmergency).length,
    };

    res.json({
      vehicles,
      counts,
      trafficDensity: parsed.trafficDensity || (counts.total >= 10 ? 'Padat' : counts.total >= 5 ? 'Ramai' : 'Lancar'),
      summary: typeof parsed.summary === 'string' ? parsed.summary : `${counts.total} kendaraan terdeteksi pada frame CCTV.`,
      analyzedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Gagal menjalankan deteksi kendaraan AI.';
    console.error('[/api/detect-vehicles] Error:', message);
    const status = message.includes('GEMINI_API_KEY') ? 500 : 502;
    res.status(status).json({ error: message });
  }
});

// Real Pemkot Bekasi CCTV API & HLS Stream Proxy (strict allowlist — no SSRF)
const BEKASI_ORIGIN = 'https://bekasikota.go.id';
const SAFE_M3U8_RE = /^[A-Za-z0-9_.-]+\.m3u8$/;
const SAFE_TS_RE = /^[A-Za-z0-9_.-]+\.ts$/;

interface BekasiUpstreamItem {
  name?: string;
  title?: string;
  stream?: string;
  pic?: string;
  status?: string;
}

let bekasiCache: { at: number; data: unknown[] } | null = null;

app.get('/api/cctv/bekasi/list', async (_req: Request, res: Response) => {
  try {
    if (bekasiCache && Date.now() - bekasiCache.at < 30_000) {
      res.json({ status: 'success', source: 'bekasikota.go.id/cctv', data: bekasiCache.data });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const upstream = await fetch(`${BEKASI_ORIGIN}/api/cctv`, {
      headers: { Accept: 'application/json', 'User-Agent': 'ATCS-Dashboard/1.0' },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!upstream.ok) {
      res.status(502).json({ error: `Server Pemkot Bekasi menjawab HTTP ${upstream.status}` });
      return;
    }

    const json = (await upstream.json()) as { data?: BekasiUpstreamItem[] };
    const list = Array.isArray(json.data) ? json.data : [];

    const normalized = list
      .map((item) => {
        const name = String(item.name ?? '').trim();
        const title = String(item.title ?? '').trim() || name.replace(/_/g, ' ');
        const fileName = `${name}.m3u8`;
        if (!name || !SAFE_M3U8_RE.test(fileName)) return null;
        return {
          name,
          title,
          streamUrl: `/api/cctv/bekasi/stream/${encodeURIComponent(fileName)}`,
          pic: typeof item.pic === 'string' && /^https:\/\//i.test(item.pic) ? item.pic : '',
          status: item.status === 'offline' ? 'offline' : 'online',
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    bekasiCache = { at: Date.now(), data: normalized };
    res.json({ status: 'success', source: 'bekasikota.go.id/cctv', data: normalized });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal menghubungi server CCTV Pemkot Bekasi.';
    console.error('[/api/cctv/bekasi/list] Error:', message);
    res.status(502).json({ error: message });
  }
});

app.get('/api/cctv/bekasi/stream/:name', async (req: Request, res: Response) => {
  const name = String(req.params.name ?? '');
  if (!SAFE_M3U8_RE.test(name)) {
    res.status(400).send('Nama stream tidak valid.');
    return;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const upstream = await fetch(`${BEKASI_ORIGIN}/api/cctv/stream/${encodeURIComponent(name)}`, {
      headers: { Accept: 'application/vnd.apple.mpegurl, text/plain, */*', 'User-Agent': 'ATCS-Dashboard/1.0' },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!upstream.ok) {
      res.status(upstream.status === 404 ? 404 : 502).send('Stream tidak tersedia.');
      return;
    }

    const rawText = await upstream.text();
    // Rewrite segment URLs so hls.js fetches them through our same-origin proxy
    const rewritten = rawText.replace(/\/api\/cctv\/seg\/([A-Za-z0-9_.-]+\.ts)/g, '/api/cctv/bekasi/seg/$1');

    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(rewritten);
  } catch {
    res.status(502).send('Gagal mengambil playlist HLS Pemkot Bekasi.');
  }
});

app.get('/api/cctv/bekasi/seg/:file', async (req: Request, res: Response) => {
  const file = String(req.params.file ?? '');
  if (!SAFE_TS_RE.test(file)) {
    res.status(400).send('Segmen tidak valid.');
    return;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const upstream = await fetch(`${BEKASI_ORIGIN}/api/cctv/seg/${encodeURIComponent(file)}`, {
      headers: { 'User-Agent': 'ATCS-Dashboard/1.0' },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!upstream.ok) {
      res.status(upstream.status === 404 ? 404 : 502).end();
      return;
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', 'video/MP2T');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buf);
  } catch {
    res.status(502).end();
  }
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, aiConfigured: Boolean(process.env.GEMINI_API_KEY) });
});

async function startServer() {
  const distPath = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.K_SERVICE);

  if (!isProd) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch {
      if (fs.existsSync(distPath)) {
        app.use(express.static(distPath));
        app.get('*', (_req: Request, res: Response) => {
          res.sendFile(path.join(distPath, 'index.html'));
        });
      }
    }
  } else {
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    } else {
      app.get('/', (_req: Request, res: Response) => {
        res.status(200).send('ATCS Jakarta server berjalan.');
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server ATCS Jakarta berjalan di http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal memulai server:', err);
  process.exit(1);
});
