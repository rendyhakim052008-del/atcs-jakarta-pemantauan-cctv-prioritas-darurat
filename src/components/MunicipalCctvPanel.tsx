import { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Grid2x2,
  MapPin,
  Maximize2,
  RefreshCw,
  ScanLine,
  Search,
} from 'lucide-react';
import type { DetectionRecord, SignalColor } from '../types';
import { MUNICIPAL_CCTV_POINTS, type MunicipalCctvPoint } from '../data/municipalCctv';
import { HlsCameraTile, type WallCameraItem } from './HlsCameraTile';

interface BekasiApiCamera {
  name: string;
  title: string;
  streamUrl: string;
  pic: string;
  status: 'online' | 'offline';
}

interface MunicipalCctvPanelProps {
  onFocusOnMap: (point: MunicipalCctvPoint) => void;
  onCaptureForAi?: (dataUrl: string, cameraLabel: string) => void;
  onEmergencyDetected?: (record: DetectionRecord) => void;
  onLog?: (msg: string) => void;
  simLights?: [SignalColor, SignalColor, SignalColor];
}

// Default 4 slots mirror the user's exact reference screenshot:
// CAM 1: Jl Cut Mutia Terminal Kota Bekasi (LIVE HLS)
// CAM 2: Jl. MH Thamrin (Sarinah) · Kamera 1 (PEMPROV DKI, linked TL-02)
// CAM 3: Jl Ir H Juanda Stasiun Kota Bekasi (LIVE HLS)
// CAM 4: Jl Rawa Tembaga Simpang Telkom (LIVE HLS)
const DEFAULT_BEKASI_SLOTS = [
  'Jl_Cut_Mutia_Terminal_Kota_Bekasi',
  'Jl_Ir_H_Juanda_Stasiun_Kota_Bekasi',
  'Jl_Rawa_Tembaga_Simpang_Telkom',
];

function formatClockDots(d: Date): string {
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  const s = String(d.getSeconds()).padStart(2, '0');
  return `${h}.${m}.${s}`;
}

export function MunicipalCctvPanel({
  onFocusOnMap,
  onCaptureForAi,
  onEmergencyDetected,
  onLog,
}: MunicipalCctvPanelProps) {
  const [bekasiList, setBekasiList] = useState<BekasiApiCamera[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [clockText, setClockText] = useState(() => formatClockDots(new Date()));
  const [tlTick, setTlTick] = useState(49);
  const [focusSlot, setFocusSlot] = useState<number | null>(null);
  const [scanAllNonce, setScanAllNonce] = useState(0);
  const [showDirectory, setShowDirectory] = useState(false);
  const [agencyFilter, setAgencyFilter] = useState<'Semua' | 'Pemkot Bekasi' | 'Pemprov DKI Jakarta'>('Semua');
  const [query, setQuery] = useState('');
  const [customSlots, setCustomSlots] = useState<Array<{ type: 'bekasi' | 'dki'; key: string }>>([
    { type: 'bekasi', key: DEFAULT_BEKASI_SLOTS[0] },
    { type: 'dki', key: 'DKI-02' },
    { type: 'bekasi', key: DEFAULT_BEKASI_SLOTS[1] },
    { type: 'bekasi', key: DEFAULT_BEKASI_SLOTS[2] },
  ]);

  // Live clock + TL-02 countdown tick
  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(formatClockDots(new Date()));
      setTlTick((prev) => (prev <= 1 ? 60 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const fetchBekasiCameras = async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const res = await fetch('/api/cctv/bekasi/list');
      const json = (await res.json()) as { data?: BekasiApiCamera[]; error?: string };
      if (!res.ok) throw new Error(json.error || 'Gagal memuat daftar CCTV Pemkot Bekasi.');
      setBekasiList(Array.isArray(json.data) ? json.data : []);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Gagal menghubungi server CCTV.');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    void fetchBekasiCameras();
  }, []);

  const onlineBekasiCount = bekasiList.filter((c) => c.status === 'online').length;
  const totalOnlineLabel = loadingList
    ? 'Memuat kamera...'
    : `${onlineBekasiCount + 4} kamera terdaftar (${onlineBekasiCount} Bekasi live)`;

  // Resolve the 4 wall camera slots
  const wallCameras: WallCameraItem[] = useMemo(() => {
    const dkiFallback = MUNICIPAL_CCTV_POINTS.find((p) => p.id === 'DKI-02')!;

    return customSlots.map((slot, idx): WallCameraItem => {
      const slotIndex = idx + 1;
      if (slot.type === 'bekasi') {
        const found = bekasiList.find((c) => c.name === slot.key);
        const fallbackTitle = slot.key.replace(/_/g, ' ');
        return {
          id: slot.key,
          slotIndex,
          title: found?.title ?? fallbackTitle,
          agency: 'Pemkot Bekasi',
          agencyFooter: 'Pemerintah Kota Bekasi',
          streamUrl: found?.streamUrl ?? `/api/cctv/bekasi/stream/${slot.key}.m3u8`,
          posterUrl: found?.pic,
          portalUrl: 'https://bekasikota.go.id/cctv',
          status: found ? found.status : 'online',
        };
      }

      const dki = MUNICIPAL_CCTV_POINTS.find((p) => p.id === slot.key) ?? dkiFallback;
      const isSarinah = dki.id === 'DKI-02';
      return {
        id: dki.id,
        slotIndex,
        title: isSarinah ? 'Jl. MH Thamrin (Sarinah) · Kamera 1' : `${dki.name} · ${dki.road}`,
        agency: 'Pemprov DKI Jakarta',
        agencyFooter: 'Dinas Perhubungan DKI Jakarta',
        embedUrl: dki.embedUrl,
        portalUrl: 'https://jakcctv.jakarta.go.id/publik',
        status: 'offline',
        lat: dki.lat,
        lng: dki.lng,
        linkedTl: {
          id: dki.linkedIntersectionId ?? 'TL-02',
          phase: tlTick > 25 ? 'R' : tlTick > 20 ? 'Y' : 'G',
          countdownSec: tlTick > 25 ? tlTick - 25 : tlTick > 20 ? tlTick - 20 : tlTick,
        },
      };
    });
  }, [customSlots, bekasiList, tlTick]);

  // Combined searchable directory for swapping cameras into the 2x2 wall
  const directoryItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const bekasiEntries = bekasiList.map((b) => ({
      id: b.name,
      title: b.title,
      agency: 'Pemkot Bekasi' as const,
      status: b.status,
      type: 'bekasi' as const,
      portalUrl: 'https://bekasikota.go.id/cctv',
      lat: -6.2415,
      lng: 106.9935,
    }));
    const dkiEntries = MUNICIPAL_CCTV_POINTS.filter((p) => p.agency === 'Pemprov DKI Jakarta').map(
      (p) => ({
        id: p.id,
        title: `${p.name} (${p.road})`,
        agency: 'Pemprov DKI Jakarta' as const,
        status: 'offline' as const,
        type: 'dki' as const,
        portalUrl: 'https://jakcctv.jakarta.go.id/publik',
        lat: p.lat,
        lng: p.lng,
      }),
    );

    return [...bekasiEntries, ...dkiEntries].filter((item) => {
      if (agencyFilter !== 'Semua' && item.agency !== agencyFilter) return false;
      if (!q) return true;
      return item.title.toLowerCase().includes(q) || item.id.toLowerCase().includes(q);
    });
  }, [bekasiList, agencyFilter, query]);

  const assignToSlot = (entry: { type: 'bekasi' | 'dki'; id: string }, slotIdx: number) => {
    setCustomSlots((prev) => prev.map((s, i) => (i === slotIdx ? { type: entry.type, key: entry.id } : s)));
  };

  const visibleCameras =
    focusSlot !== null ? wallCameras.filter((c) => c.slotIndex === focusSlot) : wallCameras;

  return (
    <section
      id="cctv-pemkot"
      className="bg-[#0B111A] border border-[#1E2B3D] rounded-xl overflow-hidden scroll-mt-16"
    >
      {/* Header matching the user's exact reference layout */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#1E2B3D] bg-[#0D1520]">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <Camera className="w-4 h-4 text-sky-400 shrink-0" />
          <h2 className="text-sm font-bold tracking-wide text-slate-100 uppercase">
            CCTV Langsung · Kamera Pemerintah
          </h2>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            {totalOnlineLabel}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setScanAllNonce((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-sky-400/60 bg-sky-500/20 text-sky-200 hover:bg-sky-500/30 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            title="Jalankan deteksi frame semua kendaraan pada kamera yang aktif"
          >
            <ScanLine className="w-3.5 h-3.5" />
            Deteksi Semua
          </button>

          <button
            type="button"
            onClick={() => void fetchBekasiCameras()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#26364D] bg-[#111A26] text-slate-300 hover:text-white hover:border-slate-500 transition-colors whitespace-nowrap cursor-pointer"
            title="Muat ulang daftar kamera"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            Segarkan
          </button>

          <button
            type="button"
            onClick={() => setFocusSlot((prev) => (prev === null ? 1 : null))}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              focusSlot !== null
                ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                : 'bg-[#111A26] border-[#26364D] text-slate-200 hover:text-white hover:border-slate-400'
            }`}
          >
            {focusSlot !== null ? (
              <>
                <Grid2x2 className="w-3.5 h-3.5" />
                Tampilan 2×2
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                Fokus Kamera
              </>
            )}
          </button>
        </div>
      </div>

      {listError && (
        <div className="px-4 py-2 bg-amber-950/40 border-b border-amber-500/30 text-xs text-amber-200 flex items-center justify-between gap-2">
          <span>Catatan koneksi daftar Bekasi: {listError}</span>
          <a
            href="https://bekasikota.go.id/cctv"
            target="_blank"
            rel="noopener noreferrer"
            className="underline text-amber-100 whitespace-nowrap"
          >
            Buka bekasikota.go.id/cctv
          </a>
        </div>
      )}

      {/* 2x2 Camera Wall Grid (or 1 focused camera) */}
      <div className="p-3 bg-[#090E16]">
        <div
          className={`grid gap-3 ${
            focusSlot !== null ? 'grid-cols-1 max-w-5xl mx-auto' : 'grid-cols-1 md:grid-cols-2'
          }`}
        >
          {visibleCameras.map((cam) => (
            <HlsCameraTile
              key={`${cam.slotIndex}-${cam.id}`}
              camera={cam}
              clockText={clockText}
              isFocused={focusSlot === cam.slotIndex}
              scanAllNonce={scanAllNonce}
              onSelectFocus={() =>
                setFocusSlot((prev) => (prev === cam.slotIndex ? null : cam.slotIndex))
              }
              onCaptureForAi={onCaptureForAi}
              onEmergencyDetected={onEmergencyDetected}
              onLog={onLog}
            />
          ))}
        </div>

        {/* Bounding box legend bar */}
        <div className="mt-2.5 px-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 border-2 border-sky-400 inline-block rounded-[2px]" />
              Mobil / Angkot
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 border-2 border-emerald-400 inline-block rounded-[2px]" />
              Motor
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 border-2 border-amber-400 inline-block rounded-[2px]" />
              Bus / Truk
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 border-2 border-red-500 inline-block rounded-[2px]" />
              Kendaraan Darurat
            </span>
          </div>
          <span className="text-[10px] font-mono text-slate-500">
            Klik &ldquo;Deteksi&rdquo; atau &ldquo;AUTO&rdquo; di pojok kanan bawah kamera
          </span>
        </div>

        {/* Focused slot quick switcher */}
        {focusSlot !== null && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            {wallCameras.map((cam) => (
              <button
                key={cam.slotIndex}
                type="button"
                onClick={() => setFocusSlot(cam.slotIndex)}
                className={`px-3 py-1 text-xs font-mono rounded-md border transition-colors cursor-pointer ${
                  focusSlot === cam.slotIndex
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-[#111A26] border-[#26364D] text-slate-400 hover:text-white'
                }`}
              >
                CAM {cam.slotIndex}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Collapsible Full Directory to swap any of the 24+ Bekasi / DKI cameras into slots 1–4 */}
      <div className="border-t border-[#1E2B3D] bg-[#0D1520]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <button
            type="button"
            onClick={() => setShowDirectory((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            {showDirectory ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            Pilih &amp; Ganti Kamera ({bekasiList.length} Bekasi + 6 DKI Jakarta)
          </button>

          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            <a
              href="https://jakcctv.jakarta.go.id/publik"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
            >
              jakcctv.jakarta.go.id/publik
              <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="https://bekasikota.go.id/cctv"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
            >
              bekasikota.go.id/cctv
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {showDirectory && (
          <div className="border-t border-[#1E2B3D] p-3 space-y-3 bg-[#0B111A]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari nama jalan atau simpang..."
                  className="pl-8 pr-3 py-1.5 w-60 text-xs bg-[#111A26] border border-[#26364D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>

              <div className="flex items-center p-0.5 bg-[#111A26] border border-[#26364D] rounded-md">
                {(['Semua', 'Pemkot Bekasi', 'Pemprov DKI Jakarta'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setAgencyFilter(tab)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      agencyFilter === tab
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab === 'Pemprov DKI Jakarta' ? 'DKI Jakarta' : tab}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto divide-y divide-[#1E2B3D]/60 border border-[#1E2B3D] rounded-lg">
              {directoryItems.map((item) => (
                <div
                  key={`${item.type}-${item.id}`}
                  className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 hover:bg-[#111A26] transition-colors text-xs"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span
                      className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border shrink-0 ${
                        item.agency === 'Pemkot Bekasi'
                          ? 'border-emerald-500/40 text-emerald-300 bg-emerald-950/50'
                          : 'border-sky-500/40 text-sky-300 bg-sky-950/50'
                      }`}
                    >
                      {item.agency === 'Pemkot Bekasi' ? 'BKS' : 'DKI'}
                    </span>
                    <span className="text-slate-200 truncate">{item.title}</span>
                    <span
                      className={`text-[10px] font-mono shrink-0 ${
                        item.status === 'online' ? 'text-emerald-400' : 'text-slate-500'
                      }`}
                    >
                      {item.status === 'online' ? 'online' : 'offline'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {[0, 1, 2, 3].map((slotIdx) => (
                      <button
                        key={slotIdx}
                        type="button"
                        onClick={() => assignToSlot(item, slotIdx)}
                        className={`px-2 py-0.5 text-[10px] font-mono rounded border transition-colors cursor-pointer ${
                          customSlots[slotIdx].key === item.id
                            ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                            : 'bg-[#111A26] border-[#26364D] text-slate-400 hover:text-white'
                        }`}
                      >
                        CAM {slotIdx + 1}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        onFocusOnMap({
                          id: item.id,
                          name: item.title,
                          road: item.title,
                          district: item.agency === 'Pemkot Bekasi' ? 'Kota Bekasi' : 'DKI Jakarta',
                          agency: item.agency,
                          sourceLabel: item.agency,
                          lat: item.lat,
                          lng: item.lng,
                          portalUrl: item.portalUrl,
                        })
                      }
                      className="p-1 rounded border border-[#26364D] bg-[#111A26] text-slate-400 hover:text-sky-300 cursor-pointer"
                      title="Tampilkan di peta"
                    >
                      <MapPin className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
