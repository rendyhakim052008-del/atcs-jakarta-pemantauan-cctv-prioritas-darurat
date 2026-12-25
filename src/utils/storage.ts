import type { DetectionRecord } from '../types';

const STORAGE_KEY = 'atcs_jakarta_detection_records_v1';
const MAX_RECORDS = 50;

export function loadDetectionRecords(): DetectionRecord[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DetectionRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveDetectionRecords(records: DetectionRecord[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records.slice(0, MAX_RECORDS)));
  } catch {
    // If quota exceeded due to large base64 thumbnails, drop oldest images first
    try {
      const trimmed = records.slice(0, 20);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota errors silently
    }
  }
}

export function formatTimeWIB(date: Date): string {
  return date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function exportRecordsToCsv(records: DetectionRecord[]): void {
  const headers = [
    'ID',
    'Waktu',
    'Kode Simpang',
    'Nama Simpang',
    'Kamera',
    'Sumber',
    'Jenis Kendaraan',
    'Plat Nomor',
    'Asal Unit / Instansi',
    'Arah Datang',
    'Kecepatan (km/jam)',
    'Akurasi (%)',
    'Aksi Lampu',
  ];

  const escape = (val: string | number | undefined) => {
    const str = String(val ?? '');
    return `"${str.replace(/"/g, '""')}"`;
  };

  const rows = records.map((r) =>
    [
      r.id,
      r.timestamp,
      r.intersectionId,
      r.intersectionName,
      r.cameraLabel,
      r.source,
      r.vehicleType,
      r.plateNumber,
      r.originUnit,
      r.directionLabel,
      r.speedKmh,
      r.confidence,
      r.signalAction,
    ]
      .map(escape)
      .join(','),
  );

  const csv = [headers.map(escape).join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `riwayat-darurat-atcs-jakarta-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
