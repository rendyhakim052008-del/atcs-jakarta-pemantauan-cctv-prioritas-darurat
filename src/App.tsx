import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Ambulance,
  FileDown,
  Flame,
  RotateCcw,
  Siren,
  Wifi,
  WifiOff,
  AlertTriangle,
} from 'lucide-react';
import { HarapanIndahSim, type HarapanIndahSimHandle } from './components/HarapanIndahSim';
import { JakartaTrafficMap } from './components/JakartaTrafficMap';
import { DetectionLogPanel } from './components/DetectionLogPanel';
import { AIDetectPanel } from './components/AIDetectPanel';
import { IntersectionDirectory } from './components/IntersectionDirectory';
import { MunicipalCctvPanel } from './components/MunicipalCctvPanel';
import { VehicleEmergencyUnitPanel } from './components/VehicleEmergencyUnitPanel';
import { MUNICIPAL_CCTV_POINTS, type MunicipalCctvPoint } from './data/municipalCctv';
import {
  APPROACH_CORRIDORS,
  HARAPAN_INDAH_ID,
  JAKARTA_INTERSECTIONS,
  PLATE_POOL,
} from './data/jakartaIntersections';
import type {
  AIDetectionAnalysis,
  ApproachDirection,
  DetectionRecord,
  DishubEmergencyAlert,
  DishubEmergencyStatus,
  EmergencyVehicleType,
  SimulationSnapshot,
  TrafficIntersection,
} from './types';
import {
  formatTimeWIB,
  loadDetectionRecords,
  saveDetectionRecords,
} from './utils/storage';
import { exportBlueprintPdf } from './utils/exportBlueprintPdf';

const TOTAL_CAMERAS = JAKARTA_INTERSECTIONS.reduce((sum, pt) => sum + pt.cameras, 0);
const TL27_COORDS = JAKARTA_INTERSECTIONS.find((pt) => pt.id === HARAPAN_INDAH_ID)!;

interface EventLogEntry {
  time: string;
  message: string;
}

export default function App() {
  const simRef = useRef<HarapanIndahSimHandle | null>(null);

  const [selectedType, setSelectedType] = useState<EmergencyVehicleType>('Ambulans');
  const [selectedDir, setSelectedDir] = useState<ApproachDirection>(0);
  const [obuPlateNumber, setObuPlateNumber] = useState<string>(PLATE_POOL.Ambulans[0].plate);
  const [obuOriginUnit, setObuOriginUnit] = useState<string>(PLATE_POOL.Ambulans[0].origin);
  const [simulateMismatch, setSimulateMismatch] = useState<boolean>(false);
  const [triggerDistance, setTriggerDistance] = useState<number>(220);
  const [conn4G, setConn4G] = useState<boolean>(true);
  const [dishubAlerts, setDishubAlerts] = useState<DishubEmergencyAlert[]>([]);
  const [selectedIntersectionId, setSelectedIntersectionId] = useState<string>(HARAPAN_INDAH_ID);
  const [mapFocusPoint, setMapFocusPoint] = useState<{
    lat: number;
    lng: number;
    label: string;
    nonce: number;
    enableCctvLayer?: boolean;
  } | null>(null);
  const [capturedCctvFrame, setCapturedCctvFrame] = useState<{
    dataUrl: string;
    cameraLabel: string;
    nonce: number;
  } | null>(null);

  const [snapshot, setSnapshot] = useState<SimulationSnapshot>({
    mode: 'normal',
    modeLabel: 'Siklus normal',
    activeDirection: 0,
    lights: ['G', 'R', 'R'],
    queueCounts: [0, 0, 0],
    activeVehicles: [],
    conn4G: true,
    triggerDistance: 220,
    simTime: 0,
    cameraMode: 'free',
  });

  const [records, setRecords] = useState<DetectionRecord[]>(() => loadDetectionRecords());
  const [logs, setLogs] = useState<EventLogEntry[]>([
    {
      time: formatTimeWIB(new Date()),
      message: 'Sistem ATCS Jakarta siap · 30 simpang & 4 kamera TL-27 Harapan Indah terhubung',
    },
  ]);

  useEffect(() => {
    saveDetectionRecords(records);
  }, [records]);

  const appendLog = useCallback((message: string) => {
    const entry: EventLogEntry = {
      time: formatTimeWIB(new Date()),
      message,
    };
    setLogs((prev) => [entry, ...prev].slice(0, 6));
  }, []);

  const handleTelemetry = useCallback((next: SimulationSnapshot) => {
    setSnapshot(next);
    // Synchronize live GPS positions & flowchart stage transitions into Dishub alerts
    setDishubAlerts((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const updated = prev.map((alert) => {
        if (alert.status === 'selesai' || alert.status === 'gagal_koneksi') return alert;
        const v = next.activeVehicles.find(
          (item) => item.plateNumber === alert.claimedPlate && item.type === alert.vehicleType,
        );
        if (!v) {
          // Vehicle finished clearing corridor
          if (alert.distanceToTL27 < 120) {
            changed = true;
            return { ...alert, status: 'selesai' as const };
          }
          return alert;
        }
        const corridor = APPROACH_CORRIDORS[v.direction];
        const rawT = (v.sCoordinate - -210) / 200;
        const clampedT = Math.max(0, Math.min(1.28, rawT));
        const curLat = corridor.startLat + (TL27_COORDS.lat - corridor.startLat) * clampedT;
        const curLng = corridor.startLng + (TL27_COORDS.lng - corridor.startLng) * clampedT;

        let nextStatus: DishubEmergencyStatus = alert.status;
        if (
          alert.status !== 'terverifikasi_sah' &&
          alert.status !== 'anomali_plat'
        ) {
          if (v.distanceToStopLine < -25) {
            nextStatus = 'selesai';
          } else if (v.signalState === 'G' && v.distanceToStopLine <= next.triggerDistance) {
            nextStatus = 'lampu_hijau';
          } else if (v.distanceToStopLine <= next.triggerDistance) {
            nextStatus = 'sensor_aktif';
          } else {
            nextStatus = 'menunggu_radius';
          }
        } else if (v.distanceToStopLine < -80) {
          nextStatus = 'selesai';
        }

        if (
          nextStatus !== alert.status ||
          Math.abs(curLat - alert.currentLat) > 0.00001 ||
          Math.abs(curLng - alert.currentLng) > 0.00001 ||
          v.distanceToStopLine !== alert.distanceToTL27
        ) {
          changed = true;
          return {
            ...alert,
            currentLat: curLat,
            currentLng: curLng,
            distanceToTL27: v.distanceToStopLine,
            speedKmh: v.speedKmh,
            gpsAccuracyM: v.gpsAccuracyM,
            status: nextStatus,
          };
        }
        return alert;
      });
      return changed ? updated : prev;
    });
  }, []);

  const handleRecordCreated = useCallback((record: DetectionRecord) => {
    setRecords((prev) => [record, ...prev].slice(0, 50));
    // Update matching Dishub emergency alert with camera verification result
    if (record.claimedPlate && record.verificationStatus) {
      setDishubAlerts((prev) =>
        prev.map((alert) => {
          if (
            alert.claimedPlate === record.claimedPlate &&
            alert.status !== 'selesai' &&
            !alert.cameraPlate
          ) {
            return {
              ...alert,
              cameraPlate: record.plateNumber,
              cameraSnapshotUrl: record.imageDataUrl,
              verifiedAt: record.timeDisplay,
              status:
                record.verificationStatus === 'sah'
                  ? 'terverifikasi_sah'
                  : 'anomali_plat',
            };
          }
          return alert;
        }),
      );
    }
  }, []);

  const handleUpdateAnalysis = useCallback((id: string, analysis: AIDetectionAnalysis) => {
    setRecords((prev) =>
      prev.map((rec) => (rec.id === id ? { ...rec, aiAnalysis: analysis } : rec)),
    );
  }, []);

  const handleDispatch = () => {
    setSelectedIntersectionId(HARAPAN_INDAH_ID);
    const cleanedPlate = obuPlateNumber.trim().toUpperCase() || PLATE_POOL[selectedType][0].plate;
    const cleanedOrigin = obuOriginUnit.trim() || PLATE_POOL[selectedType][0].origin;
    const corridor = APPROACH_CORRIDORS[selectedDir];
    const nowDate = new Date();
    const res = simRef.current?.dispatchEmergency(selectedType, selectedDir, {
      plateNumber: cleanedPlate,
      originUnit: cleanedOrigin,
      simulateMismatch,
    });
    const finalPlate = res?.plateNumber ?? cleanedPlate;
    const finalOrigin = res?.originUnit ?? cleanedOrigin;

    const newAlert: DishubEmergencyAlert = {
      id: `SOS-${Date.now().toString(36).toUpperCase()}`,
      vehicleType: selectedType,
      claimedPlate: finalPlate,
      originUnit: finalOrigin,
      direction: selectedDir,
      directionLabel: corridor.label,
      roadName: corridor.roadName,
      originLat: corridor.startLat,
      originLng: corridor.startLng,
      currentLat: corridor.startLat,
      currentLng: corridor.startLng,
      distanceToTL27: 200,
      speedKmh: 0,
      gpsAccuracyM: 2.4,
      triggerRadiusM: triggerDistance,
      pressedAt: formatTimeWIB(nowDate),
      pressedAtIso: nowDate.toISOString(),
      status: conn4G ? 'menunggu_radius' : 'gagal_koneksi',
      simulateMismatch,
    };
    setDishubAlerts((prev) => [newAlert, ...prev].slice(0, 12));
    setMapFocusPoint({
      lat: corridor.startLat,
      lng: corridor.startLng,
      label: `SOS ${finalPlate}`,
      nonce: Date.now(),
    });
    const monitorEl = document.getElementById('pemantauan');
    monitorEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleFocusAlertOnMap = (alert: DishubEmergencyAlert) => {
    setSelectedIntersectionId(HARAPAN_INDAH_ID);
    setMapFocusPoint({
      lat: alert.currentLat,
      lng: alert.currentLng,
      label: `GPS ${alert.claimedPlate}`,
      nonce: Date.now(),
    });
    const mapEl = document.getElementById('peta-jakarta');
    mapEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleToggle4G = () => {
    const next = simRef.current?.toggleConn4G();
    if (typeof next === 'boolean') setConn4G(next);
  };

  const handleReset = () => {
    simRef.current?.resetSimulation();
  };

  const handleSelectIntersection = (pt: TrafficIntersection) => {
    setSelectedIntersectionId(pt.id);
    setMapFocusPoint({ lat: pt.lat, lng: pt.lng, label: pt.name, nonce: Date.now() });
    const mapEl = document.getElementById('peta-jakarta');
    mapEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleFocusMunicipalCctv = (pt: MunicipalCctvPoint) => {
    setMapFocusPoint({
      lat: pt.lat,
      lng: pt.lng,
      label: `${pt.id} ${pt.name}`,
      nonce: Date.now(),
      enableCctvLayer: true,
    });
    const mapEl = document.getElementById('peta-jakarta');
    mapEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleCaptureLiveCctvForAi = (dataUrl: string, cameraLabel: string) => {
    setCapturedCctvFrame({ dataUrl, cameraLabel, nonce: Date.now() });
    appendLog(`Frame CCTV ditangkap dari ${cameraLabel} · dikirim ke Analisis AI`);
    const aiEl = document.getElementById('deteksi-ai');
    aiEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleCaptureFromSim = () => {
    const res = simRef.current?.captureFrame();
    return {
      imageDataUrl: res?.imageDataUrl ?? '',
      cameraLabel: res?.cameraLabel ?? 'TL-27 CCTV Harapan Indah',
      speedKmh: res?.active?.speedKmh ?? 0,
    };
  };

  const primaryVehicle = snapshot.activeVehicles[0] ?? null;

  return (
    <div className="min-h-screen bg-[#0B111A] text-[#F1F5F9] flex flex-col">
      {/* Top Bar Contract: exactly 3 zones (wordmark — concise single-line nav — 1 primary action) */}
      <header className="sticky top-0 z-40 h-14 px-4 sm:px-6 flex items-center justify-between gap-8 border-b border-[#1E2B3D] bg-[#0B111A]/95">
        <a
          href="#pemantauan"
          className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          ATCS Jakarta
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
          <a
            href="#unit-darurat"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Tombol SOS
          </a>
          <a
            href="#pemantauan"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Pemantauan
          </a>
          <a
            href="#cctv-pemkot"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            CCTV Pemkot
          </a>
          <a
            href="#riwayat-plat"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Riwayat Plat
          </a>
          <a
            href="#deteksi-ai"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Deteksi AI
          </a>
          <a
            href="#direktori-simpang"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            30 Titik
          </a>
        </nav>

        <button
          type="button"
          onClick={handleDispatch}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Siren className="w-3.5 h-3.5" />
          Picu Kendaraan Darurat
        </button>
      </header>

      <main className="flex-1 w-full max-w-[1520px] mx-auto px-4 sm:px-6 py-4 space-y-4">
        {/* Live emergency alert bar (shown only while an emergency vehicle is active) */}
        {primaryVehicle && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-red-950/55 border border-red-500/45 text-xs">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span className="font-semibold text-red-200">
                Notifikasi Dishub: {primaryVehicle.type} Darurat
              </span>
              <span className="text-red-400/70">·</span>
              <span className="plate-badge font-bold text-amber-300">
                {primaryVehicle.plateNumber}
              </span>
              {dishubAlerts[0] && dishubAlerts[0].claimedPlate === primaryVehicle.plateNumber && (
                <>
                  <span className="text-red-400/70 hidden md:inline">·</span>
                  <span className="font-mono text-sky-300 hidden md:inline tabular-nums">
                    GPS {dishubAlerts[0].currentLat.toFixed(5)}, {dishubAlerts[0].currentLng.toFixed(5)}
                  </span>
                </>
              )}
              <span className="text-red-400/70 hidden sm:inline">·</span>
              <span className="text-red-100/90 truncate hidden sm:inline">
                {primaryVehicle.originUnit}
              </span>
            </div>

            <div className="flex items-center gap-4 font-mono tabular-nums text-red-100 shrink-0">
              <span>
                {primaryVehicle.distanceToStopLine >= 0
                  ? `${primaryVehicle.distanceToStopLine} m ke TL-27`
                  : `Lewat TL-27`}
              </span>
              <span>ETA {primaryVehicle.etaSeconds.toFixed(1)} dtk</span>
              <span>{primaryVehicle.speedKmh} km/jam</span>
            </div>
          </div>
        )}

        {/* Control Toolbar (unit selector, approach direction, trigger slider, 4G & reset) */}
        <section
          aria-label="Kontrol simulasi kendaraan darurat"
          className="bg-[#111A26] border border-[#1E2B3D] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-3"
        >
          <div className="flex flex-wrap items-center gap-3">
            {/* Segmented unit selector */}
            <div className="flex items-center gap-1 p-0.5 bg-[#0B111A] border border-[#26364D] rounded-lg">
              {(
                [
                  { type: 'Ambulans', icon: Ambulance },
                  { type: 'Damkar', icon: Flame },
                  { type: 'Polisi', icon: Siren },
                ] as const
              ).map(({ type, icon: Icon }) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => {
                    setSelectedType(type);
                    setObuPlateNumber(PLATE_POOL[type][0].plate);
                    setObuOriginUnit(PLATE_POOL[type][0].origin);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedType === type
                      ? 'bg-[#1E2B3D] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {type}
                </button>
              ))}
            </div>

            {/* Corridor direction selector */}
            <label className="flex items-center gap-2 text-xs text-slate-400 whitespace-nowrap">
              <span>Arah datang</span>
              <select
                value={selectedDir}
                onChange={(e) => setSelectedDir(Number(e.target.value) as ApproachDirection)}
                className="px-2.5 py-1.5 text-xs bg-[#0B111A] border border-[#26364D] rounded-md text-slate-100 focus:outline-none focus:border-sky-400 cursor-pointer"
              >
                {([0, 1, 2] as const).map((dir) => (
                  <option key={dir} value={dir}>
                    {APPROACH_CORRIDORS[dir].label} — {APPROACH_CORRIDORS[dir].roadName}
                  </option>
                ))}
              </select>
            </label>

            {/* Trigger distance range */}
            <label className="flex items-center gap-2 text-xs text-slate-400 whitespace-nowrap">
              <span>Jarak pemicu</span>
              <input
                type="range"
                min={50}
                max={300}
                value={triggerDistance}
                onChange={(e) => setTriggerDistance(Number(e.target.value))}
                className="w-24 accent-sky-400 cursor-pointer"
              />
              <span className="font-mono tabular-nums text-slate-200 w-11 text-right">
                {triggerDistance} m
              </span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggle4G}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                conn4G
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                  : 'bg-amber-500/10 border-amber-500/40 text-amber-300'
              }`}
            >
              {conn4G ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {conn4G ? '4G Aktif' : '4G Putus'}
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#162130] border border-[#26364D] text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>

            <button
              type="button"
              onClick={() => exportBlueprintPdf(records.length)}
              title="Unduh spesifikasi lengkap komponen ATCS dalam format PDF"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-sky-500/15 border border-sky-500/40 text-sky-300 hover:bg-sky-500/25 hover:text-sky-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              Unduh PDF
            </button>
          </div>
        </section>

        {/* Clean 4-column summary strip (single-elevation, subtle vertical dividers) */}
        <section className="grid grid-cols-2 lg:grid-cols-4 bg-[#111A26] border border-[#1E2B3D] rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-[#1E2B3D]">
          <div className="px-4 py-3">
            <div className="text-xs text-slate-400">Titik Lampu Terhubung</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-semibold text-white font-mono tabular-nums">
                {JAKARTA_INTERSECTIONS.length}
              </span>
              <span className="text-xs text-slate-400 tabular-nums">
                simpang · {TOTAL_CAMERAS + MUNICIPAL_CCTV_POINTS.length} kamera
              </span>
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-xs text-slate-400">Fase Lampu TL-27</div>
            <div className="mt-1 flex items-center gap-3 text-xs font-mono tabular-nums">
              {([0, 1, 2] as const).map((a) => {
                const c = snapshot.lights[a];
                const txt = c === 'G' ? 'HIJAU' : c === 'Y' ? 'KUNING' : 'MERAH';
                const cls =
                  c === 'G'
                    ? 'text-emerald-400'
                    : c === 'Y'
                      ? 'text-amber-400'
                      : 'text-red-400';
                return (
                  <span key={a} className="inline-flex items-center gap-1">
                    <span className="text-slate-500">{APPROACH_CORRIDORS[a].shortLabel.slice(0, 3)}</span>
                    <span className={`font-semibold ${cls}`}>{txt}</span>
                  </span>
                );
              })}
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-xs text-slate-400">Kendaraan Darurat Aktif</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-semibold text-white font-mono tabular-nums">
                {snapshot.activeVehicles.length}
              </span>
              <span className="text-xs text-slate-400 truncate">
                {primaryVehicle
                  ? `${primaryVehicle.type} ${primaryVehicle.plateNumber}`
                  : 'Tidak ada antrean darurat'}
              </span>
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-xs text-slate-400">Catatan Foto & Plat</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-semibold text-white font-mono tabular-nums">
                {records.length}
              </span>
              <span className="text-xs text-slate-400">tersimpan otomatis</span>
            </div>
          </div>
        </section>

        {/* In-Vehicle Emergency Button Simulator & Dishub Real-Time Notification Panel */}
        <VehicleEmergencyUnitPanel
          selectedType={selectedType}
          onSelectType={setSelectedType}
          selectedDir={selectedDir}
          onSelectDir={setSelectedDir}
          plateNumber={obuPlateNumber}
          onChangePlateNumber={setObuPlateNumber}
          originUnit={obuOriginUnit}
          onChangeOriginUnit={setObuOriginUnit}
          triggerDistance={triggerDistance}
          simulateMismatch={simulateMismatch}
          onToggleSimulateMismatch={setSimulateMismatch}
          conn4G={conn4G}
          onPressSos={handleDispatch}
          alerts={dishubAlerts}
          onFocusAlertOnMap={handleFocusAlertOnMap}
        />

        {/* Primary Split Viewport: 3D Pertigaan Harapan Indah (left) + OpenStreetMap 30 Points (right) */}
        <section
          id="pemantauan"
          className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch scroll-mt-16"
        >
          <div className="xl:col-span-7 flex flex-col">
            <HarapanIndahSim
              ref={simRef}
              triggerDistance={triggerDistance}
              onTelemetry={handleTelemetry}
              onVehicleDetected={handleRecordCreated}
              onLog={appendLog}
            />
          </div>

          <div id="peta-jakarta" className="xl:col-span-5 flex flex-col scroll-mt-16">
            <JakartaTrafficMap
              selectedIntersectionId={selectedIntersectionId}
              onSelectIntersection={handleSelectIntersection}
              activeVehicles={snapshot.activeVehicles}
              simLights={snapshot.lights}
              triggerDistance={triggerDistance}
              dishubAlerts={dishubAlerts}
              focusPoint={mapFocusPoint}
              heightClass="h-[460px] xl:h-full"
            />
          </div>
        </section>

        {/* Official Pemprov DKI Jakarta & Pemkot Bekasi CCTV Feeds (2x2 Live Camera Wall) */}
        <MunicipalCctvPanel
          onFocusOnMap={handleFocusMunicipalCctv}
          onCaptureForAi={handleCaptureLiveCctvForAi}
          onEmergencyDetected={handleRecordCreated}
          onLog={appendLog}
          simLights={snapshot.lights}
        />

        {/* Compact Real-time Event Log */}
        <section className="bg-[#111A26] border border-[#1E2B3D] rounded-xl px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#1E2B3D]">
            <h2 className="text-xs font-semibold text-slate-200">
              Log Peristiwa Prioritas Real-Time
            </h2>
            <span className="text-[11px] font-mono text-slate-500">
              TL-27 · Pertigaan Harapan Indah
            </span>
          </div>
          <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1 text-[11px] font-mono tabular-nums">
            {logs.map((entry, idx) => (
              <div
                key={`${entry.time}-${idx}`}
                className="flex items-center gap-2 text-slate-300 truncate"
              >
                <span className="text-slate-500 shrink-0">{entry.time}</span>
                <span className="truncate">{entry.message}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Full Emergency Vehicle Detection & License Plate Records */}
        <div id="riwayat-plat" className="scroll-mt-16">
          <DetectionLogPanel
            records={records}
            onClearAll={() => setRecords([])}
            onUpdateRecordAnalysis={handleUpdateAnalysis}
          />
        </div>

        {/* AI Vision Detection Panel (Upload Real CCTV Photo or Capture Live 3D Frame) */}
        <div id="deteksi-ai" className="scroll-mt-16">
          <AIDetectPanel
            onCaptureFromSim={handleCaptureFromSim}
            onRecordCreated={handleRecordCreated}
            externalFrame={capturedCctvFrame}
          />
        </div>

        {/* 30 Jakarta Intersections Coordinate Directory */}
        <div id="direktori-simpang" className="scroll-mt-16 pb-6">
          <IntersectionDirectory
            selectedId={selectedIntersectionId}
            onSelect={handleSelectIntersection}
          />
        </div>
      </main>
    </div>
  );
}
