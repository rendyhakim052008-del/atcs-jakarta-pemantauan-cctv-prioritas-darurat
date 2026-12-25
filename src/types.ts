export type EmergencyVehicleType = 'Ambulans' | 'Damkar' | 'Polisi';

export type ApproachDirection = 0 | 1 | 2; // 0: Jakarta (Barat), 1: Harapan Indah (Utara), 2: Bekasi (Timur)

export type SignalColor = 'R' | 'Y' | 'G';

export type PreemptionMode =
  | 'normal'
  | 'yellow'
  | 'clear'
  | 'hold'
  | 'swap'
  | 'release'
  | 'out';

export type CameraViewMode = 'free' | 'follow' | 'quad';

export type RegionJakarta =
  | 'Jakarta Pusat'
  | 'Jakarta Selatan'
  | 'Jakarta Timur'
  | 'Jakarta Barat'
  | 'Jakarta Utara'
  | 'Perbatasan Bekasi';

export interface TrafficIntersection {
  id: string; // e.g., 'TL-01' .. 'TL-30'
  name: string;
  road: string;
  region: RegionJakarta;
  lat: number;
  lng: number;
  cameras: number;
  phase: SignalColor;
  isSimulated?: boolean;
  note?: string;
}

export interface EmergencyUnitPreset {
  type: EmergencyVehicleType;
  plateNumber: string;
  originUnit: string;
  agencyCode: string;
  bodyColor: number;
  accentColor: number;
  length: number;
  maxSpeed: number; // m/s in sim
}

export interface ActiveEmergencyTelemetry {
  id: string;
  type: EmergencyVehicleType;
  plateNumber: string;
  originUnit: string;
  direction: ApproachDirection;
  directionLabel: string;
  roadName: string;
  speedKmh: number;
  distanceToStopLine: number; // >0 approaching, <0 passed
  etaSeconds: number;
  gpsAccuracyM: number;
  progress: number; // 0..1 from spawn to TL-27 stop line
  passed: boolean;
  approved: boolean;
  hasPreemption: boolean;
  signalState: SignalColor;
  sCoordinate: number;
}

export interface SimulationSnapshot {
  mode: PreemptionMode;
  modeLabel: string;
  activeDirection: number;
  lights: [SignalColor, SignalColor, SignalColor];
  queueCounts: [number, number, number];
  activeVehicles: ActiveEmergencyTelemetry[];
  conn4G: boolean;
  triggerDistance: number;
  simTime: number;
  cameraMode: CameraViewMode;
}

export interface AIDetectionAnalysis {
  detected: boolean;
  vehicleType: EmergencyVehicleType | 'Bukan Darurat';
  plateNumber: string;
  originUnit: string;
  confidence: number;
  visualDescription: string;
  directionHint: string;
  emergencyPriority: boolean;
  recommendedSignal: string;
  analyzedAt: string;
}

export interface DetectionRecord {
  id: string;
  timestamp: string; // ISO
  timeDisplay: string; // HH:MM:SS WIB
  intersectionId: string;
  intersectionName: string;
  cameraLabel: string;
  source: 'CCTV Simulasi 3D' | 'AI Gambar Unggahan';
  vehicleType: EmergencyVehicleType | 'Bukan Darurat';
  plateNumber: string;
  originUnit: string;
  directionLabel: string;
  speedKmh: number;
  confidence: number;
  gpsAccuracyM?: number;
  signalAction: string;
  imageDataUrl: string;
  notes?: string;
  aiAnalysis?: AIDetectionAnalysis;
  claimedPlate?: string;
  verificationStatus?: 'sah' | 'anomali';
}

export type DishubEmergencyStatus =
  | 'menunggu_radius'
  | 'sensor_aktif'
  | 'lampu_hijau'
  | 'terverifikasi_sah'
  | 'anomali_plat'
  | 'selesai'
  | 'gagal_koneksi';

export interface DishubEmergencyAlert {
  id: string;
  vehicleType: EmergencyVehicleType;
  claimedPlate: string;
  originUnit: string;
  direction: ApproachDirection;
  directionLabel: string;
  roadName: string;
  originLat: number;
  originLng: number;
  currentLat: number;
  currentLng: number;
  distanceToTL27: number;
  speedKmh: number;
  gpsAccuracyM: number;
  triggerRadiusM: number;
  pressedAt: string; // HH:MM:SS WIB
  pressedAtIso: string;
  status: DishubEmergencyStatus;
  simulateMismatch: boolean;
  cameraPlate?: string;
  cameraSnapshotUrl?: string;
  verifiedAt?: string;
}

export type DetectedVehicleLabel =
  | 'Mobil'
  | 'Motor'
  | 'Bus'
  | 'Truk'
  | 'Angkot'
  | 'Ambulans'
  | 'Damkar'
  | 'Polisi';

export interface DetectedVehicleBox {
  label: DetectedVehicleLabel;
  isEmergency: boolean;
  plateNumber: string;
  confidence: number;
  box2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0..1000
}

export interface VehicleFrameDetectionResult {
  vehicles: DetectedVehicleBox[];
  counts: {
    total: number;
    mobil: number;
    motor: number;
    bus: number;
    truk: number;
    darurat: number;
  };
  trafficDensity: 'Lancar' | 'Ramai' | 'Padat';
  summary: string;
  analyzedAt: string;
}
