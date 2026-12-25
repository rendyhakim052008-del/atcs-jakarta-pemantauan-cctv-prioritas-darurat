import {
  AlertTriangle,
  Ambulance,
  BellRing,
  Camera,
  CheckCircle2,
  Crosshair,
  Flame,
  MapPin,
  Radio,
  ShieldAlert,
  Siren,
  TrafficCone,
} from 'lucide-react';
import type {
  ApproachDirection,
  DishubEmergencyAlert,
  DishubEmergencyStatus,
  EmergencyVehicleType,
} from '../types';
import { APPROACH_CORRIDORS, PLATE_POOL } from '../data/jakartaIntersections';

interface VehicleEmergencyUnitPanelProps {
  selectedType: EmergencyVehicleType;
  onSelectType: (type: EmergencyVehicleType) => void;
  selectedDir: ApproachDirection;
  onSelectDir: (dir: ApproachDirection) => void;
  plateNumber: string;
  onChangePlateNumber: (plate: string) => void;
  originUnit: string;
  onChangeOriginUnit: (origin: string) => void;
  triggerDistance: number;
  simulateMismatch: boolean;
  onToggleSimulateMismatch: (val: boolean) => void;
  conn4G: boolean;
  onPressSos: () => void;
  alerts: DishubEmergencyAlert[];
  onFocusAlertOnMap: (alert: DishubEmergencyAlert) => void;
}

const FLOW_STEPS: Array<{
  key: string;
  label: string;
  sub: string;
  icon: typeof Siren;
}> = [
  { key: 'sos', label: 'Tombol SOS', sub: 'Alat kendaraan', icon: Siren },
  { key: 'dishub', label: 'Notif Dishub', sub: 'Server pusat', icon: BellRing },
  { key: 'gps', label: 'Pantau GPS', sub: 'OpenStreetMap', icon: MapPin },
  { key: 'sensor', label: 'Sensor Radius', sub: 'Terima sinyal', icon: Radio },
  { key: 'green', label: 'Lampu Hijau', sub: 'Prioritas TL-27', icon: TrafficCone },
  { key: 'verify', label: 'Verifikasi', sub: 'Foto & plat', icon: Camera },
];

function getStepProgress(status: DishubEmergencyStatus | null): number {
  switch (status) {
    case 'menunggu_radius':
      return 3; // Steps 1, 2, 3 done/active
    case 'sensor_aktif':
      return 4;
    case 'lampu_hijau':
      return 5;
    case 'terverifikasi_sah':
    case 'anomali_plat':
    case 'selesai':
      return 6;
    case 'gagal_koneksi':
      return 2;
    default:
      return 0;
  }
}

function getStatusBadge(status: DishubEmergencyStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'menunggu_radius':
      return {
        label: 'Menuju Radius Sensor',
        className: 'bg-amber-500/15 border-amber-400/40 text-amber-300',
      };
    case 'sensor_aktif':
      return {
        label: 'Sinyal Diterima Sensor',
        className: 'bg-sky-500/15 border-sky-400/40 text-sky-300',
      };
    case 'lampu_hijau':
      return {
        label: 'Lampu HIJAU Prioritas',
        className: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300',
      };
    case 'terverifikasi_sah':
      return {
        label: 'Terverifikasi SAH',
        className: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200',
      };
    case 'anomali_plat':
      return {
        label: 'ANOMALI Plat',
        className: 'bg-red-500/20 border-red-400/50 text-red-200',
      };
    case 'selesai':
      return {
        label: 'Selesai Lewat',
        className: 'bg-slate-700/40 border-slate-600 text-slate-300',
      };
    case 'gagal_koneksi':
      return {
        label: '4G Putus (Fail-Safe)',
        className: 'bg-red-500/15 border-red-500/40 text-red-300',
      };
  }
}

export function VehicleEmergencyUnitPanel({
  selectedType,
  onSelectType,
  selectedDir,
  onSelectDir,
  plateNumber,
  onChangePlateNumber,
  originUnit,
  onChangeOriginUnit,
  triggerDistance,
  simulateMismatch,
  onToggleSimulateMismatch,
  conn4G,
  onPressSos,
  alerts,
  onFocusAlertOnMap,
}: VehicleEmergencyUnitPanelProps) {
  const corridor = APPROACH_CORRIDORS[selectedDir];
  const latestAlert = alerts[0] ?? null;
  const activeStep = getStepProgress(latestAlert?.status ?? null);

  const handleSelectType = (type: EmergencyVehicleType) => {
    onSelectType(type);
    const preset = PLATE_POOL[type][0];
    onChangePlateNumber(preset.plate);
    onChangeOriginUnit(preset.origin);
  };

  return (
    <section
      id="unit-darurat"
      aria-label="Alat kedaruratan di kendaraan dan notifikasi server Dishub"
      className="grid grid-cols-1 xl:grid-cols-12 gap-4 scroll-mt-16"
    >
      {/* Left: In-Vehicle OBU Emergency Button Simulator */}
      <div className="xl:col-span-5 bg-[#111A26] border border-[#1E2B3D] rounded-xl p-4 flex flex-col justify-between gap-3">
        <div>
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#1E2B3D]">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">
                Alat Kedaruratan di Kendaraan (OBU)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Simulasi tombol fisik darurat yang mengirim plat & titik GPS ke server Dishub
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
              Radius {triggerDistance} m
            </span>
          </div>

          <div className="mt-3 space-y-2.5">
            {/* Vehicle type selector */}
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#0B111A] border border-[#26364D] rounded-lg">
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
                  onClick={() => handleSelectType(type)}
                  className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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

            {/* Plate & Origin Unit */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block">
                <span className="text-[11px] text-slate-400">Plat Nomor Kendaraan</span>
                <input
                  type="text"
                  value={plateNumber}
                  onChange={(e) => onChangePlateNumber(e.target.value.toUpperCase())}
                  placeholder="B 1824 KXA"
                  className="mt-1 w-full px-2.5 py-1.5 text-xs font-mono font-semibold bg-[#0B111A] border border-[#26364D] rounded-md text-amber-300 focus:outline-none focus:border-sky-400"
                />
              </label>

              <label className="block">
                <span className="text-[11px] text-slate-400">Instansi / Asal RS</span>
                <input
                  type="text"
                  value={originUnit}
                  onChange={(e) => onChangeOriginUnit(e.target.value)}
                  placeholder="RSUD / AGD Dinkes"
                  className="mt-1 w-full px-2.5 py-1.5 text-xs bg-[#0B111A] border border-[#26364D] rounded-md text-slate-100 focus:outline-none focus:border-sky-400"
                />
              </label>
            </div>

            {/* Location where emergency button is pressed */}
            <label className="block">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Titik Lokasi Tombol Ditekan</span>
                <span className="font-mono text-sky-400 tabular-nums">
                  {corridor.startLat.toFixed(5)}, {corridor.startLng.toFixed(5)}
                </span>
              </div>
              <select
                value={selectedDir}
                onChange={(e) => onSelectDir(Number(e.target.value) as ApproachDirection)}
                className="mt-1 w-full px-2.5 py-1.5 text-xs bg-[#0B111A] border border-[#26364D] rounded-md text-slate-100 focus:outline-none focus:border-sky-400 cursor-pointer"
              >
                {([0, 1, 2] as const).map((dir) => (
                  <option key={dir} value={dir}>
                    {APPROACH_CORRIDORS[dir].label} — {APPROACH_CORRIDORS[dir].roadName}
                  </option>
                ))}
              </select>
            </label>

            {/* Optional anomaly test toggle */}
            <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer select-none pt-0.5">
              <input
                type="checkbox"
                checked={simulateMismatch}
                onChange={(e) => onToggleSimulateMismatch(e.target.checked)}
                className="accent-red-500 rounded cursor-pointer"
              />
              <span>Uji verifikasi anomali (simulasikan plat kamera berbeda dengan sinyal alat)</span>
            </label>
          </div>
        </div>

        {/* Tactile Emergency SOS Button inside the vehicle */}
        <button
          type="button"
          onClick={onPressSos}
          className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-red-600 hover:bg-red-500 active:bg-red-700 text-white text-sm font-semibold transition-colors cursor-pointer border border-red-400/40"
        >
          <Siren className="w-4 h-4 shrink-0" />
          <span className="truncate">
            Tekan Tombol Kedaruratan — Kirim Sinyal ({plateNumber || 'UNIT'})
          </span>
        </button>

        {!conn4G && (
          <p className="text-[11px] text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Jaringan 4G sedang putus — simpang TL-27 berjalan dalam mode Fail-Safe lokal.
          </p>
        )}
      </div>

      {/* Right: Dishub Server Notifications & Live Flowchart Step Tracker */}
      <div className="xl:col-span-7 bg-[#111A26] border border-[#1E2B3D] rounded-xl p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#1E2B3D]">
          <div className="flex items-center gap-2 min-w-0">
            <BellRing className="w-4 h-4 text-sky-400 shrink-0" />
            <h2 className="text-sm font-semibold text-white truncate">
              Notifikasi Server Dishub & Verifikasi Real-Time
            </h2>
          </div>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
            {alerts.length} laporan masuk
          </span>
        </div>

        {/* 6-step Flowchart Tracker */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
          {FLOW_STEPS.map((step, idx) => {
            const stepNum = idx + 1;
            const Icon = step.icon;
            const isAnomaly =
              stepNum === 6 && latestAlert?.status === 'anomali_plat';
            const isDone = activeStep >= stepNum;
            const isCurrent = activeStep === stepNum;
            const boxClass = isAnomaly
              ? 'bg-red-950/60 border-red-500/60 text-red-200'
              : isDone
                ? isCurrent
                  ? 'bg-sky-500/20 border-sky-400/70 text-sky-100'
                  : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                : 'bg-[#0B111A] border-[#1E2B3D] text-slate-500';
            return (
              <div
                key={step.key}
                className={`px-2 py-2 rounded-lg border flex flex-col items-center text-center transition-colors ${boxClass}`}
              >
                <Icon className="w-3.5 h-3.5 mb-1" />
                <div className="text-[10px] font-semibold leading-tight">
                  {stepNum}. {step.label}
                </div>
                <div className="text-[9px] opacity-75 leading-tight mt-0.5 hidden sm:block">
                  {step.sub}
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Camera Verification Comparison Card (shown once latest alert is captured or active) */}
        {latestAlert && (latestAlert.cameraPlate || latestAlert.status === 'anomali_plat' || latestAlert.status === 'terverifikasi_sah') && (
          <div
            className={`flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 rounded-lg border ${
              latestAlert.status === 'anomali_plat'
                ? 'bg-red-950/45 border-red-500/50'
                : 'bg-emerald-950/35 border-emerald-500/40'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              {latestAlert.cameraSnapshotUrl && (
                <img
                  src={latestAlert.cameraSnapshotUrl}
                  alt={`Verifikasi ${latestAlert.cameraPlate ?? latestAlert.claimedPlate}`}
                  className="w-16 h-11 object-cover rounded border border-slate-700 shrink-0"
                />
              )}
              <div className="min-w-0 text-xs">
                <div className="flex items-center gap-1.5 font-semibold">
                  {latestAlert.status === 'anomali_plat' ? (
                    <>
                      <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
                      <span className="text-red-200">ANOMALI — Plat Tidak Cocok</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span className="text-emerald-200">VERIFIKASI SAH — Sinyal & Kamera Sesuai</span>
                    </>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-300">
                  <span>
                    Sinyal Alat: <strong className="text-amber-300">{latestAlert.claimedPlate}</strong>
                  </span>
                  <span>→</span>
                  <span>
                    Kamera ANPR:{' '}
                    <strong
                      className={
                        latestAlert.status === 'anomali_plat' ? 'text-red-300' : 'text-emerald-300'
                      }
                    >
                      {latestAlert.cameraPlate}
                    </strong>
                  </span>
                </div>
              </div>
            </div>
            <span className="text-[10px] font-mono text-slate-400 tabular-nums shrink-0">
              {latestAlert.verifiedAt}
            </span>
          </div>
        )}

        {/* Incoming Dishub Alerts List */}
        {alerts.length === 0 ? (
          <div className="flex-1 min-h-[108px] flex flex-col items-center justify-center rounded-lg border border-dashed border-[#26364D] bg-[#0B111A]/60 text-center px-4 py-5">
            <Radio className="w-5 h-5 text-slate-500 mb-1.5" />
            <p className="text-xs text-slate-300 font-medium">
              Belum ada notifikasi darurat masuk ke server Dishub
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Tekan tombol kedaruratan di panel kiri untuk mengirim sinyal, melacak GPS di peta, dan memverifikasi plat via kamera.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5 max-h-[156px] overflow-y-auto pr-1">
            {alerts.map((alert) => {
              const badge = getStatusBadge(alert.status);
              return (
                <div
                  key={alert.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0B111A] border border-[#1E2B3D] text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white">{alert.vehicleType}</span>
                      <span className="plate-badge font-bold text-amber-300">
                        {alert.claimedPlate}
                      </span>
                      <span className={`px-2 py-0.5 text-[10px] font-medium rounded border ${badge.className}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono tabular-nums flex flex-wrap items-center gap-x-2">
                      <span>{alert.pressedAt}</span>
                      <span>·</span>
                      <span className="text-slate-300">{alert.roadName}</span>
                      <span>·</span>
                      <span>
                        Asal {alert.originLat.toFixed(4)}, {alert.originLng.toFixed(4)}
                      </span>
                      {alert.distanceToTL27 >= 0 && alert.status !== 'selesai' && (
                        <>
                          <span>·</span>
                          <span className="text-sky-300">Sisa {alert.distanceToTL27} m</span>
                        </>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onFocusAlertOnMap(alert)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-sky-500/15 border border-sky-400/40 text-sky-300 hover:bg-sky-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Crosshair className="w-3 h-3" />
                    Fokus GPS
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
