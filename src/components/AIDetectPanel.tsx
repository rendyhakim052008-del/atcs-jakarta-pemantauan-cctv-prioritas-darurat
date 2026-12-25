import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Loader2, ScanEye } from 'lucide-react';
import type { AIDetectionAnalysis, DetectionRecord } from '../types';
import { HARAPAN_INDAH_ID } from '../data/jakartaIntersections';
import { formatTimeWIB } from '../utils/storage';

interface AIDetectPanelProps {
  onCaptureFromSim: () => { imageDataUrl: string; cameraLabel: string; speedKmh?: number };
  onRecordCreated: (record: DetectionRecord) => void;
  externalFrame?: { dataUrl: string; cameraLabel: string; nonce: number } | null;
}

export function AIDetectPanel({
  onCaptureFromSim,
  onRecordCreated,
  externalFrame,
}: AIDetectPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [cameraLabel, setCameraLabel] = useState<string>('Unggahan CCTV Lalu Lintas');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AIDetectionAnalysis | null>(null);

  const analyzeImage = async (dataUrl: string, label: string, speedKmh = 0) => {
    setLoading(true);
    setError(null);
    setResult(null);
    setPreviewUrl(dataUrl);
    setCameraLabel(label);

    try {
      const mimeType = dataUrl.startsWith('data:image/png')
        ? 'image/png'
        : dataUrl.startsWith('data:image/webp')
          ? 'image/webp'
          : 'image/jpeg';

      const res = await fetch('/api/detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType,
          cameraLabel: label,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Gagal menganalisis gambar CCTV.');
      }

      const analysis = data as AIDetectionAnalysis;
      setResult(analysis);

      // Save detection record directly into the full log
      const now = new Date();
      const record: DetectionRecord = {
        id: `AI-${Date.now().toString(36).toUpperCase()}`,
        timestamp: now.toISOString(),
        timeDisplay: formatTimeWIB(now),
        intersectionId: HARAPAN_INDAH_ID,
        intersectionName: 'Pertigaan Harapan Indah',
        cameraLabel: label,
        source: 'AI Gambar Unggahan',
        vehicleType: analysis.vehicleType,
        plateNumber: analysis.plateNumber,
        originUnit: analysis.originUnit,
        directionLabel: analysis.directionHint || 'Tidak ditentukan',
        speedKmh,
        confidence: analysis.confidence,
        signalAction: analysis.recommendedSignal,
        imageDataUrl: dataUrl,
        notes: analysis.visualDescription,
        aiAnalysis: analysis,
      };
      onRecordCreated(record);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghubungi layanan AI deteksi.');
    } finally {
      setLoading(false);
    }
  };

  const lastNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!externalFrame || !externalFrame.dataUrl || externalFrame.nonce === lastNonceRef.current) {
      return;
    }
    lastNonceRef.current = externalFrame.nonce;
    void analyzeImage(externalFrame.dataUrl, externalFrame.cameraLabel, 0);
  }, [externalFrame]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setError('Ukuran gambar maksimal 6 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void analyzeImage(reader.result, `Unggahan File: ${file.name}`);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCaptureSim = () => {
    const snap = onCaptureFromSim();
    if (!snap.imageDataUrl) {
      setError('Tidak dapat mengambil tangkapan dari kanvas 3D saat ini.');
      return;
    }
    void analyzeImage(snap.imageDataUrl, snap.cameraLabel, snap.speedKmh ?? 0);
  };

  return (
    <section className="bg-[#111A26] border border-[#1E2B3D] rounded-xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#1E2B3D] bg-[#0E1621]">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Deteksi AI Gambar CCTV & Pembacaan Plat
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Unggah foto CCTV jalan raya atau tangkap langsung dari simulasi 3D untuk dikenali AI
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            Unggah Gambar CCTV
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={handleCaptureSim}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#162130] border border-[#26364D] text-slate-200 hover:text-white hover:border-slate-500 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            Tangkap Frame 3D
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 p-4">
        <div className="flex flex-col justify-center items-center min-h-[200px] rounded-lg border border-dashed border-[#26364D] bg-[#0B111A] overflow-hidden relative">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Pratinjau CCTV untuk deteksi AI"
              className="w-full max-h-[260px] object-contain"
            />
          ) : (
            <div className="p-6 text-center">
              <ScanEye className="w-8 h-8 text-slate-600 mx-auto mb-2" />
              <p className="text-xs text-slate-300 font-medium">
                Belum ada gambar CCTV yang dianalisis
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Pilih foto lalu lintas (JPG/PNG/WebP) atau tangkap frame simulasi 3D aktif
              </p>
            </div>
          )}

          {loading && (
            <div className="absolute inset-0 bg-[#0B111A]/85 flex flex-col items-center justify-center gap-2 text-xs text-sky-300">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span>AI sedang memeriksa kendaraan darurat & nomor plat...</span>
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between gap-3">
          {error && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300">
              {error}
            </div>
          )}

          {result ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-[#1E2B3D]">
                <span className="font-semibold text-slate-100">
                  {result.detected ? 'Kendaraan Darurat Terdeteksi' : 'Tidak Terdeteksi Kendaraan Darurat'}
                </span>
                <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                  {result.confidence}% yakin
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-slate-500">Jenis Kendaraan</div>
                  <div className="text-slate-100 font-semibold mt-0.5">{result.vehicleType}</div>
                </div>
                <div>
                  <div className="text-slate-500">Plat Nomor</div>
                  <div className="plate-badge text-amber-300 font-semibold mt-0.5">
                    {result.plateNumber}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-slate-500">Perkiraan Asal Unit / Instansi</div>
                  <div className="text-slate-100 font-medium mt-0.5">{result.originUnit}</div>
                </div>
                <div className="col-span-2">
                  <div className="text-slate-500">Ringkasan Visual</div>
                  <div className="text-slate-300 mt-0.5 leading-relaxed">
                    {result.visualDescription}
                  </div>
                </div>
                <div className="col-span-2 pt-2 border-t border-[#1E2B3D]">
                  <div className="text-slate-500">Rekomendasi Lampu Lalu Lintas</div>
                  <div
                    className={`font-medium mt-0.5 ${
                      result.emergencyPriority ? 'text-emerald-400' : 'text-slate-300'
                    }`}
                  >
                    {result.recommendedSignal}
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Sumber: {cameraLabel} · Hasil otomatis ditambahkan ke tabel catatan di bawah.
              </p>
            </div>
          ) : (
            <div className="flex flex-col justify-center h-full text-xs text-slate-400 space-y-2 py-2">
              <p className="text-slate-300 font-medium">Cara kerja analisis AI:</p>
              <p>
                1. Sistem membaca foto kamera CCTV untuk mengenali ambulans, pemadam kebakaran, atau
                patroli polisi.
              </p>
              <p>
                2. Plat nomor kendaraan dan perkiraan asal instansi/wilayah diekstrak bila terlihat
                di gambar.
              </p>
              <p>
                3. Hasil deteksi beserta gambar langsung tersimpan pada riwayat catatan dashboard.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
