import { useMemo, useState } from 'react';
import {
  Camera,
  Download,
  Loader2,
  ScanEye,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AIDetectionAnalysis, DetectionRecord, EmergencyVehicleType } from '../types';
import { exportRecordsToCsv } from '../utils/storage';

interface DetectionLogPanelProps {
  records: DetectionRecord[];
  onClearAll: () => void;
  onUpdateRecordAnalysis: (id: string, analysis: AIDetectionAnalysis) => void;
}

export function DetectionLogPanel({
  records,
  onClearAll,
  onUpdateRecordAnalysis,
}: DetectionLogPanelProps) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'Semua' | EmergencyVehicleType>('Semua');
  const [selectedRecord, setSelectedRecord] = useState<DetectionRecord | null>(null);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records.filter((r) => {
      if (typeFilter !== 'Semua' && r.vehicleType !== typeFilter) return false;
      if (!q) return true;
      return (
        r.plateNumber.toLowerCase().includes(q) ||
        r.originUnit.toLowerCase().includes(q) ||
        r.intersectionName.toLowerCase().includes(q) ||
        r.directionLabel.toLowerCase().includes(q)
      );
    });
  }, [records, query, typeFilter]);

  const runAiAnalysis = async (record: DetectionRecord) => {
    setAnalyzingId(record.id);
    setAnalysisError(null);
    try {
      const res = await fetch('/api/detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: record.imageDataUrl,
          mimeType: record.imageDataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
          cameraLabel: `${record.intersectionId} ${record.cameraLabel}`,
          contextHint: `Plat terdaftar simulasi: ${record.plateNumber}, Jenis: ${record.vehicleType}, Arah: ${record.directionLabel}.`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Gagal menjalankan analisis AI.');
      }
      onUpdateRecordAnalysis(record.id, data as AIDetectionAnalysis);
      setSelectedRecord((prev) =>
        prev && prev.id === record.id ? { ...prev, aiAnalysis: data as AIDetectionAnalysis } : prev,
      );
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Gagal menghubungi server AI.');
    } finally {
      setAnalyzingId(null);
    }
  };

  const activeModal = selectedRecord
    ? records.find((r) => r.id === selectedRecord.id) ?? selectedRecord
    : null;

  return (
    <section className="bg-[#111A26] border border-[#1E2B3D] rounded-xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#1E2B3D] bg-[#0E1621]">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-100">
            Catatan Kendaraan Darurat & Plat Nomor
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
            {records.length} rekaman tersimpan di peramban · Otomatis merekam foto, plat, dan asal unit
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari plat atau asal unit..."
              className="pl-8 pr-3 py-1.5 w-48 sm:w-56 text-xs bg-[#162130] border border-[#26364D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          <div className="flex items-center p-0.5 bg-[#162130] border border-[#26364D] rounded-md">
            {(['Semua', 'Ambulans', 'Damkar', 'Polisi'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setTypeFilter(tab)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  typeFilter === tab
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={records.length === 0}
            onClick={() => exportRecordsToCsv(records)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#162130] border border-[#26364D] text-slate-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Ekspor CSV
          </button>

          {records.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#162130] border border-[#26364D] text-slate-400 hover:text-red-300 hover:border-red-500/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Hapus semua catatan"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 px-6 text-center">
          <Camera className="w-8 h-8 text-slate-600 mb-3" />
          <p className="text-sm font-medium text-slate-300">
            {records.length === 0
              ? 'Belum ada kendaraan darurat yang tercatat'
              : 'Tidak ada rekaman yang cocok dengan filter'}
          </p>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            Tekan &ldquo;Picu Kendaraan Darurat&rdquo; di panel kontrol atau unggah gambar CCTV di tab
            Deteksi AI agar foto kendaraan, nomor plat, dan asal unit langsung tercatat otomatis.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1E2B3D] text-[11px] font-medium text-slate-400 bg-[#0E1621]/60">
                <th className="py-2.5 px-4">Snapshot</th>
                <th className="py-2.5 px-3">Waktu</th>
                <th className="py-2.5 px-3">Jenis & Plat Nomor</th>
                <th className="py-2.5 px-3">Asal Unit / Instansi</th>
                <th className="py-2.5 px-3">Lokasi & Arah</th>
                <th className="py-2.5 px-3 text-right">Kecepatan</th>
                <th className="py-2.5 px-3 text-right">Akurasi</th>
                <th className="py-2.5 px-4 text-right">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2B3D]/70 text-xs">
              {filtered.map((rec) => (
                <tr
                  key={rec.id}
                  className="hover:bg-[#162130]/70 transition-colors cursor-pointer"
                  onClick={() => setSelectedRecord(rec)}
                >
                  <td className="py-2 px-4">
                    <div className="w-24 h-14 rounded overflow-hidden bg-[#0B111A] border border-[#26364D] shrink-0">
                      <img
                        src={rec.imageDataUrl}
                        alt={`${rec.vehicleType} ${rec.plateNumber}`}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                    <div>{rec.timeDisplay}</div>
                    <div className="text-[11px] text-slate-500">{rec.source}</div>
                  </td>
                  <td className="py-2 px-3 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-semibold ${
                          rec.vehicleType === 'Damkar'
                            ? 'text-red-400'
                            : rec.vehicleType === 'Polisi'
                              ? 'text-sky-400'
                              : rec.vehicleType === 'Ambulans'
                                ? 'text-emerald-400'
                                : 'text-slate-300'
                        }`}
                      >
                        {rec.vehicleType}
                      </span>
                    </div>
                    <div className="plate-badge text-amber-300 font-semibold mt-0.5">
                      {rec.plateNumber}
                    </div>
                  </td>
                  <td className="py-2 px-3 text-slate-200 max-w-[240px]">
                    <div className="truncate font-medium">{rec.originUnit}</div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      {rec.signalAction}
                    </div>
                  </td>
                  <td className="py-2 px-3 text-slate-300 max-w-[210px]">
                    <div className="font-mono text-[11px] text-sky-400">{rec.intersectionId}</div>
                    <div className="truncate text-[11px] text-slate-400">{rec.directionLabel}</div>
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                    {rec.speedKmh > 0 ? `${rec.speedKmh} km/jam` : '—'}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-400 whitespace-nowrap">
                    {rec.confidence}%
                  </td>
                  <td
                    className="py-2 px-4 text-right whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      disabled={analyzingId === rec.id}
                      onClick={() => {
                        setSelectedRecord(rec);
                        void runAiAnalysis(rec);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-sky-500/15 border border-sky-400/50 text-sky-300 hover:bg-sky-500/25 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {analyzingId === rec.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ScanEye className="w-3.5 h-3.5" />
                      )}
                      {rec.aiAnalysis ? 'Detail AI' : 'Analisis AI'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Record Snapshot & AI Analysis Detail Modal */}
      {activeModal && (
        <div
          className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/75 p-4"
          onClick={() => {
            setSelectedRecord(null);
            setAnalysisError(null);
          }}
        >
          <div
            className="w-full max-w-2xl bg-[#111A26] border border-[#26364D] rounded-xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3 border-b border-[#1E2B3D] bg-[#0E1621]">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Detail Deteksi · {activeModal.plateNumber}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {activeModal.intersectionId} {activeModal.intersectionName} · {activeModal.timeDisplay} WIB
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedRecord(null);
                  setAnalysisError(null);
                }}
                className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-[#1E2B3D] cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
              <div className="rounded-lg overflow-hidden border border-[#26364D] bg-[#0B111A]">
                <img
                  src={activeModal.imageDataUrl}
                  alt={`${activeModal.vehicleType} ${activeModal.plateNumber}`}
                  className="w-full max-h-72 object-contain bg-black"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-b border-[#1E2B3D] pb-4">
                <div>
                  <div className="text-slate-400">Jenis Unit</div>
                  <div className="font-semibold text-slate-100 mt-0.5">{activeModal.vehicleType}</div>
                </div>
                <div>
                  <div className="text-slate-400">Plat Nomor</div>
                  <div className="plate-badge font-semibold text-amber-300 mt-0.5">
                    {activeModal.plateNumber}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Kecepatan</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-100 mt-0.5">
                    {activeModal.speedKmh > 0 ? `${activeModal.speedKmh} km/jam` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Akurasi</div>
                  <div className="font-mono tabular-nums font-semibold text-emerald-400 mt-0.5">
                    {activeModal.confidence}%
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-slate-400">Asal Instansi / Wilayah</div>
                  <div className="text-slate-100 font-medium mt-0.5">{activeModal.originUnit}</div>
                </div>
                <div>
                  <div className="text-slate-400">Arah & Kamera</div>
                  <div className="text-slate-100 mt-0.5">
                    {activeModal.directionLabel} · {activeModal.cameraLabel}
                  </div>
                </div>
              </div>

              {analysisError && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                  {analysisError}
                </div>
              )}

              {activeModal.aiAnalysis ? (
                <div className="p-4 rounded-lg bg-[#0E1621] border border-sky-500/30 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sky-300">Hasil Analisis AI Vision</span>
                    <span className="font-mono text-emerald-400 tabular-nums">
                      Keyakinan {activeModal.aiAnalysis.confidence}%
                    </span>
                  </div>
                  <p className="text-slate-200 leading-relaxed">
                    {activeModal.aiAnalysis.visualDescription}
                  </p>
                  <div className="pt-2 border-t border-[#1E2B3D] grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-300">
                    <div>
                      <span className="text-slate-500">Plat terbaca AI: </span>
                      <span className="font-mono font-semibold text-amber-300">
                        {activeModal.aiAnalysis.plateNumber}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Perkiraan instansi: </span>
                      <span>{activeModal.aiAnalysis.originUnit}</span>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-slate-500">Rekomendasi sinyal: </span>
                      <span className="text-emerald-300">
                        {activeModal.aiAnalysis.recommendedSignal}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={analyzingId === activeModal.id}
                  onClick={() => void runAiAnalysis(activeModal)}
                  className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 text-xs font-semibold rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {analyzingId === activeModal.id ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Menganalisis gambar CCTV dengan AI...
                    </>
                  ) : (
                    <>
                      <ScanEye className="w-4 h-4" />
                      Verifikasi Gambar & Plat dengan AI Vision
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
