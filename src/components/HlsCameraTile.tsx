import { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Camera,
  ExternalLink,
  Loader2,
  RotateCcw,
  ScanLine,
  VideoOff,
  X,
} from 'lucide-react';
import type {
  DetectedVehicleBox,
  DetectionRecord,
  EmergencyVehicleType,
  SignalColor,
  VehicleFrameDetectionResult,
} from '../types';
import { formatTimeWIB } from '../utils/storage';

export interface WallCameraItem {
  id: string;
  slotIndex: number; // 1..4
  title: string;
  agency: 'Pemkot Bekasi' | 'Pemprov DKI Jakarta';
  agencyFooter: string;
  streamUrl?: string; // HLS proxy URL (/api/cctv/bekasi/stream/...)
  embedUrl?: string; // Optional official iframe embed (DKI Bali Tower)
  posterUrl?: string; // Snapshot preview image
  portalUrl: string;
  status: 'online' | 'offline';
  linkedTl?: {
    id: string;
    phase: SignalColor;
    countdownSec: number;
  };
  lat?: number;
  lng?: number;
}

interface HlsCameraTileProps {
  camera: WallCameraItem;
  clockText: string; // e.g. "19.04.02"
  isFocused?: boolean;
  scanAllNonce?: number;
  onSelectFocus?: () => void;
  onCaptureForAi?: (dataUrl: string, cameraLabel: string) => void;
  onEmergencyDetected?: (record: DetectionRecord) => void;
  onLog?: (msg: string) => void;
}

interface BoxStyle {
  border: string;
  bg: string;
  hex: string;
}

function getBoxStyle(v: DetectedVehicleBox): BoxStyle {
  if (v.isEmergency) {
    return {
      border: 'border-red-500',
      bg: 'bg-red-600 text-white',
      hex: '#ef4444',
    };
  }
  if (v.label === 'Bus' || v.label === 'Truk') {
    return {
      border: 'border-amber-400',
      bg: 'bg-amber-500 text-slate-950',
      hex: '#f59e0b',
    };
  }
  if (v.label === 'Motor') {
    return {
      border: 'border-emerald-400',
      bg: 'bg-emerald-500 text-slate-950',
      hex: '#22c55e',
    };
  }
  return {
    border: 'border-sky-400',
    bg: 'bg-sky-500 text-slate-950',
    hex: '#38bdf8',
  };
}

// Compute pixel-accurate object-cover crop mapping from normalized 0..1000 box coordinates to container %
function mapBoxToCoverPercent(
  box2d: [number, number, number, number],
  videoW: number,
  videoH: number,
  containerW: number,
  containerH: number,
): { top: string; left: string; width: string; height: string } | null {
  if (videoW <= 0 || videoH <= 0 || containerW <= 0 || containerH <= 0) return null;
  const videoAspect = videoW / videoH;
  const contAspect = containerW / containerH;

  let renderW = containerW;
  let renderH = containerH;
  let offsetX = 0;
  let offsetY = 0;

  if (videoAspect > contAspect) {
    // Video wider than container -> cropped left & right
    renderW = containerH * videoAspect;
    offsetX = (containerW - renderW) / 2;
  } else {
    // Video taller than container -> cropped top & bottom
    renderH = containerW / videoAspect;
    offsetY = (containerH - renderH) / 2;
  }

  const [ymin, xmin, ymax, xmax] = box2d;
  const x1 = offsetX + (xmin / 1000) * renderW;
  const y1 = offsetY + (ymin / 1000) * renderH;
  const x2 = offsetX + (xmax / 1000) * renderW;
  const y2 = offsetY + (ymax / 1000) * renderH;

  const cx1 = Math.max(0, Math.min(containerW, x1));
  const cy1 = Math.max(0, Math.min(containerH, y1));
  const cx2 = Math.max(0, Math.min(containerW, x2));
  const cy2 = Math.max(0, Math.min(containerH, y2));

  if (cx2 - cx1 < 4 || cy2 - cy1 < 4) return null;

  return {
    left: `${((cx1 / containerW) * 100).toFixed(2)}%`,
    top: `${((cy1 / containerH) * 100).toFixed(2)}%`,
    width: `${(((cx2 - cx1) / containerW) * 100).toFixed(2)}%`,
    height: `${(((cy2 - cy1) / containerH) * 100).toFixed(2)}%`,
  };
}

export function HlsCameraTile({
  camera,
  clockText,
  isFocused = false,
  scanAllNonce = 0,
  onSelectFocus,
  onCaptureForAi,
  onEmergencyDetected,
  onLog,
}: HlsCameraTileProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [state, setState] = useState<'loading' | 'playing' | 'error'>(
    camera.streamUrl && camera.status === 'online' ? 'loading' : 'error',
  );
  const [retryKey, setRetryKey] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [autoScan, setAutoScan] = useState(false);
  const [detection, setDetection] = useState<VehicleFrameDetectionResult | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [videoDims, setVideoDims] = useState<{ vw: number; vh: number; cw: number; ch: number }>({
    vw: 16,
    vh: 9,
    cw: 16,
    ch: 9,
  });

  const isBekasi = camera.agency === 'Pemkot Bekasi';
  const showEmbed = !camera.streamUrl && Boolean(camera.embedUrl) && retryKey > 0;
  const scanningRef = useRef(false);
  const lastScanAllRef = useRef(0);

  useEffect(() => {
    const video = videoRef.current;
    if (!camera.streamUrl || camera.status !== 'online' || !video) {
      setState('error');
      return;
    }

    let hls: Hls | null = null;
    let cancelled = false;
    setState('loading');
    setDetection(null);
    setScanError(null);

    const failTimer = window.setTimeout(() => {
      if (!cancelled && video.readyState < 2) {
        setState('error');
      }
    }, 12_000);

    const handlePlaying = () => {
      if (!cancelled) {
        window.clearTimeout(failTimer);
        setState('playing');
      }
    };
    video.addEventListener('playing', handlePlaying);
    video.addEventListener('canplay', handlePlaying);

    if (Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 10,
        maxBufferLength: 12,
        manifestLoadingMaxRetry: 2,
        levelLoadingMaxRetry: 2,
      });

      hls.loadSource(camera.streamUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;
        video.play().catch(() => {
          // Autoplay might wait until muted/ready
        });
      });

      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (data.fatal && !cancelled) {
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls?.startLoad();
            window.setTimeout(() => {
              if (!cancelled && video.readyState < 2) setState('error');
            }, 3500);
          } else {
            setState('error');
          }
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = camera.streamUrl;
      video.play().catch(() => setState('error'));
    } else {
      setState('error');
    }

    return () => {
      cancelled = true;
      window.clearTimeout(failTimer);
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('canplay', handlePlaying);
      if (hls) hls.destroy();
    };
  }, [camera.streamUrl, camera.status, retryKey]);

  // Run multi-vehicle bounding box detection on current live video frame
  const runVehicleDetection = useCallback(async () => {
    const video = videoRef.current;
    const boxEl = containerRef.current;
    if (!video || !boxEl || state !== 'playing' || video.videoWidth <= 0 || scanningRef.current) {
      return;
    }

    scanningRef.current = true;
    setScanning(true);
    setScanError(null);

    try {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const targetW = Math.min(960, vw);
      const targetH = Math.round((targetW / vw) * vh);

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(video, 0, 0, targetW, targetH);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);

      const label = `CAM ${camera.slotIndex} · ${camera.title} (${camera.agency})`;
      const res = await fetch('/api/detect-vehicles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: 'image/jpeg',
          cameraLabel: label,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Deteksi kendaraan gagal.');

      const result = json as VehicleFrameDetectionResult;
      setVideoDims({
        vw,
        vh,
        cw: boxEl.clientWidth || 640,
        ch: boxEl.clientHeight || 360,
      });
      setDetection(result);

      onLog?.(
        `CAM ${camera.slotIndex} (${camera.title}): ${result.counts.total} kendaraan (${result.counts.mobil} mobil, ${result.counts.motor} motor${result.counts.darurat > 0 ? `, ${result.counts.darurat} DARURAT` : ''}) · ${result.trafficDensity}`,
      );

      // If any emergency vehicle is detected in the real CCTV frame, archive an annotated snapshot!
      const emergencyBoxes = result.vehicles.filter((v) => v.isEmergency);
      if (emergencyBoxes.length > 0 && onEmergencyDetected) {
        // Draw bounding boxes onto the snapshot image for the record
        result.vehicles.forEach((v) => {
          const [ymin, xmin, ymax, xmax] = v.box2d;
          const x = (xmin / 1000) * targetW;
          const y = (ymin / 1000) * targetH;
          const w = ((xmax - xmin) / 1000) * targetW;
          const h = ((ymax - ymin) / 1000) * targetH;
          const st = getBoxStyle(v);
          ctx.strokeStyle = st.hex;
          ctx.lineWidth = v.isEmergency ? 3 : 2;
          ctx.strokeRect(x, y, w, h);
          const tag = `${v.label}${v.plateNumber && v.plateNumber !== 'Tidak terbaca' ? ` · ${v.plateNumber}` : ''}`;
          ctx.font = 'bold 12px monospace';
          const tw = ctx.measureText(tag).width + 8;
          ctx.fillStyle = st.hex;
          ctx.fillRect(x, Math.max(0, y - 18), tw, 18);
          ctx.fillStyle = v.isEmergency ? '#ffffff' : '#0f172a';
          ctx.fillText(tag, x + 4, Math.max(13, y - 5));
        });

        const annotatedUrl = canvas.toDataURL('image/jpeg', 0.84);
        const primary = emergencyBoxes[0];
        const now = new Date();
        const typeVal: EmergencyVehicleType =
          primary.label === 'Damkar'
            ? 'Damkar'
            : primary.label === 'Polisi'
              ? 'Polisi'
              : 'Ambulans';

        onEmergencyDetected({
          id: `CCTV-${Date.now().toString(36).toUpperCase()}-${camera.slotIndex}`,
          timestamp: now.toISOString(),
          timeDisplay: formatTimeWIB(now),
          intersectionId: camera.linkedTl?.id ?? `CAM-${camera.slotIndex}`,
          intersectionName: camera.title,
          cameraLabel: label,
          source: 'AI Gambar Unggahan',
          vehicleType: typeVal,
          plateNumber: primary.plateNumber,
          originUnit: camera.agencyFooter,
          directionLabel: camera.title,
          speedKmh: 0,
          confidence: primary.confidence,
          signalAction: 'Terdeteksi pada CCTV publik langsung',
          imageDataUrl: annotatedUrl,
          notes: result.summary,
        });
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Gagal mendeteksi kendaraan.');
    } finally {
      scanningRef.current = false;
      setScanning(false);
    }
  }, [camera, state, onEmergencyDetected, onLog]);

  // Trigger from global "Deteksi Semua" header button
  useEffect(() => {
    if (scanAllNonce > 0 && scanAllNonce !== lastScanAllRef.current && state === 'playing') {
      lastScanAllRef.current = scanAllNonce;
      void runVehicleDetection();
    }
  }, [scanAllNonce, state, runVehicleDetection]);

  // Periodic auto-scan loop when enabled on this tile
  useEffect(() => {
    if (!autoScan || state !== 'playing') return;
    void runVehicleDetection();
    const id = window.setInterval(() => {
      void runVehicleDetection();
    }, 8000);
    return () => window.clearInterval(id);
  }, [autoScan, state, runVehicleDetection]);

  const handleCaptureClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onCaptureForAi) return;
    const video = videoRef.current;
    if (video && state === 'playing' && video.videoWidth > 0) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 360;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        onCaptureForAi(dataUrl, `CAM ${camera.slotIndex} · ${camera.title} (${camera.agency})`);
      } catch {
        // Ignore tainted canvas
      }
    }
  };

  const phaseText =
    camera.linkedTl?.phase === 'G'
      ? 'HIJAU'
      : camera.linkedTl?.phase === 'Y'
        ? 'KUNING'
        : 'MERAH';

  const phaseBadgeClass =
    camera.linkedTl?.phase === 'G'
      ? 'bg-emerald-950/90 border-emerald-500/70 text-emerald-300'
      : camera.linkedTl?.phase === 'Y'
        ? 'bg-amber-950/90 border-amber-500/70 text-amber-300'
        : 'bg-red-950/90 border-red-500/70 text-red-300';

  return (
    <div
      ref={containerRef}
      onClick={onSelectFocus}
      className={`group relative overflow-hidden rounded-xl border bg-[#060B11] transition-colors cursor-pointer ${
        isFocused ? 'aspect-video border-sky-400/70' : 'aspect-video border-[#1E2B3D] hover:border-sky-400/50'
      }`}
    >
      {/* Live HLS Video Layer */}
      {camera.streamUrl && camera.status === 'online' && (
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          poster={camera.posterUrl}
          className={`h-full w-full object-cover transition-opacity duration-300 ${
            state === 'playing' ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Optional official embed iframe for DKI Jakarta when user retries */}
      {showEmbed && camera.embedUrl && (
        <iframe
          src={camera.embedUrl}
          title={camera.title}
          className="h-full w-full border-0 bg-black"
          allow="autoplay; fullscreen"
          referrerPolicy="no-referrer"
        />
      )}

      {/* Live Vehicle Bounding Box Overlay Layer */}
      {state === 'playing' && detection && detection.vehicles.length > 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          {detection.vehicles.map((v, idx) => {
            const rect = mapBoxToCoverPercent(
              v.box2d,
              videoDims.vw,
              videoDims.vh,
              videoDims.cw,
              videoDims.ch,
            );
            if (!rect) return null;
            const st = getBoxStyle(v);
            const hasPlate = v.plateNumber && v.plateNumber !== 'Tidak terbaca';
            return (
              <div
                key={`${idx}-${v.label}-${v.box2d[0]}-${v.box2d[1]}`}
                style={rect}
                className={`absolute border-2 ${st.border} rounded-[2px] shadow-[0_0_0_1px_rgba(0,0,0,0.45)]`}
              >
                <span
                  className={`absolute -top-4 left-0 whitespace-nowrap px-1 py-[1px] text-[9px] font-mono font-bold leading-none rounded-[2px] ${st.bg}`}
                >
                  {v.label}
                  {hasPlate ? ` · ${v.plateNumber}` : ` ${v.confidence}%`}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Loading State */}
      {state === 'loading' && camera.streamUrl && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#060B11]/90 text-xs text-slate-300 z-20">
          <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
          <span>Menghubungkan siaran langsung...</span>
        </div>
      )}

      {/* Offline / Unavailable State matching reference screenshot */}
      {state === 'error' && !showEmbed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#060B11] px-4 text-center z-20">
          <VideoOff className="w-7 h-7 text-slate-500" strokeWidth={1.6} />
          <p className="text-xs sm:text-sm text-slate-400">
            Siaran kamera sedang tidak tersedia
          </p>
          <div className="flex items-center gap-2 mt-0.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setRetryKey((k) => k + 1);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md border border-[#33465E] bg-[#0F1724] text-slate-200 hover:bg-[#192538] hover:border-slate-400 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Coba lagi
            </button>
            <a
              href={camera.portalUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-sky-400 hover:text-sky-300 transition-colors"
              title="Buka di portal resmi"
            >
              Portal
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      )}

      {/* Subtle dark vignette scrims so text overlays stay razor-sharp */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/70 via-black/25 to-transparent z-10" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 via-black/35 to-transparent z-10" />

      {/* Top-Left Agency & Camera Title Stack */}
      <div className="pointer-events-none absolute top-2.5 left-2.5 right-32 flex flex-col items-start gap-1.5 z-20">
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold tracking-wider border ${
              isBekasi
                ? 'bg-emerald-950/85 border-emerald-400/70 text-emerald-300'
                : 'bg-sky-950/85 border-sky-400/70 text-sky-300'
            }`}
          >
            {isBekasi ? 'PEMKOT BEKASI' : 'PEMPROV DKI'}
          </span>

          {detection && (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-black/80 border border-sky-400/50 text-[10px] font-mono text-sky-200 tabular-nums">
              {detection.counts.total} kend · {detection.trafficDensity}
            </span>
          )}
        </div>
        <span className="max-w-full truncate px-2 py-0.5 rounded bg-black/75 text-[11px] font-mono font-medium text-slate-100">
          CAM {camera.slotIndex} · {camera.title}
        </span>
      </div>

      {/* Top-Right LIVE Clock Badge */}
      <div className="pointer-events-none absolute top-2.5 right-2.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-black/80 border border-white/10 font-mono text-[11px] font-semibold text-slate-100 tabular-nums z-20">
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            state === 'playing' || showEmbed ? 'bg-red-500' : 'bg-slate-500'
          }`}
        />
        <span>LIVE {clockText}</span>
      </div>

      {/* Inline scan error banner if any */}
      {scanError && (
        <div className="absolute top-16 right-2.5 z-30 max-w-[65%] px-2 py-1 rounded bg-red-950/90 border border-red-500/60 text-[10px] text-red-200">
          {scanError}
        </div>
      )}

      {/* Bottom-Left Traffic Light Status + Agency Name / Count Summary */}
      <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-48 flex flex-wrap items-center gap-1.5 z-20">
        {camera.linkedTl && (
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded border font-mono text-[10px] font-bold tabular-nums ${phaseBadgeClass}`}
          >
            {camera.linkedTl.id} {phaseText} {camera.linkedTl.countdownSec}s
          </span>
        )}
        <span className="px-2 py-0.5 rounded bg-black/75 text-[11px] font-medium text-slate-200 truncate">
          {detection
            ? `${detection.counts.mobil} mobil · ${detection.counts.motor} motor · ${detection.counts.bus + detection.counts.truk} bus/truk${detection.counts.darurat > 0 ? ` · ${detection.counts.darurat} darurat` : ''}`
            : camera.agencyFooter}
        </span>
      </div>

      {/* Bottom-Right Vehicle Detection & AI Snapshot Controls */}
      <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1 z-30">
        {detection && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDetection(null);
              setAutoScan(false);
            }}
            title="Hapus frame deteksi"
            className="p-1.5 rounded bg-black/80 border border-white/15 text-slate-300 hover:text-white hover:border-slate-400 transition-colors cursor-pointer"
            aria-label="Hapus frame deteksi"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          disabled={state !== 'playing'}
          onClick={(e) => {
            e.stopPropagation();
            setAutoScan((v) => !v);
          }}
          title="Pindai otomatis setiap 8 detik"
          className={`px-2 py-1 rounded border font-mono text-[10px] font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
            autoScan
              ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
              : 'bg-black/75 border-white/15 text-slate-300 hover:text-white hover:border-slate-400'
          }`}
        >
          AUTO
        </button>

        <button
          type="button"
          disabled={state !== 'playing' || scanning}
          onClick={(e) => {
            e.stopPropagation();
            void runVehicleDetection();
          }}
          title="Deteksi semua kendaraan & gambar frame pembatas"
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/20 border border-sky-400/60 text-sky-200 hover:bg-sky-500/35 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors font-mono text-[10px] font-semibold cursor-pointer"
        >
          {scanning ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ScanLine className="w-3.5 h-3.5" />
          )}
          <span>Deteksi</span>
        </button>

        <button
          type="button"
          disabled={state !== 'playing'}
          onClick={handleCaptureClick}
          title={
            state === 'playing'
              ? 'Tangkap frame & kirim ke Analisis AI Plat Nomor'
              : 'Tunggu siaran aktif untuk menangkap frame AI'
          }
          className="p-1.5 rounded bg-black/75 border border-white/15 text-slate-200 hover:bg-sky-500/30 hover:border-sky-400 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          aria-label="Tangkap frame CCTV untuk analisis AI"
        >
          <Camera className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
