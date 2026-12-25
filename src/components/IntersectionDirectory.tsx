import { useMemo, useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import type { RegionJakarta, TrafficIntersection } from '../types';
import { JAKARTA_INTERSECTIONS } from '../data/jakartaIntersections';

interface IntersectionDirectoryProps {
  selectedId: string;
  onSelect: (intersection: TrafficIntersection) => void;
}

const REGIONS: Array<'Semua' | RegionJakarta> = [
  'Semua',
  'Jakarta Pusat',
  'Jakarta Selatan',
  'Jakarta Timur',
  'Jakarta Barat',
  'Jakarta Utara',
  'Perbatasan Bekasi',
];

export function IntersectionDirectory({ selectedId, onSelect }: IntersectionDirectoryProps) {
  const [region, setRegion] = useState<'Semua' | RegionJakarta>('Semua');
  const [query, setQuery] = useState('');

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return JAKARTA_INTERSECTIONS.filter((pt) => {
      if (region !== 'Semua' && pt.region !== region) return false;
      if (!q) return true;
      return (
        pt.id.toLowerCase().includes(q) ||
        pt.name.toLowerCase().includes(q) ||
        pt.road.toLowerCase().includes(q)
      );
    });
  }, [region, query]);

  return (
    <section className="bg-[#111A26] border border-[#1E2B3D] rounded-xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#1E2B3D] bg-[#0E1621]">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Direktori 30 Titik Lampu Lalu Lintas Jakarta
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
            Klik baris mana pun untuk menyorot koordinat simpang pada peta OpenStreetMap
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari kode TL atau nama simpang..."
              className="pl-8 pr-3 py-1.5 w-52 text-xs bg-[#162130] border border-[#26364D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          <select
            value={region}
            onChange={(e) => setRegion(e.target.value as 'Semua' | RegionJakarta)}
            className="px-2.5 py-1.5 text-xs bg-[#162130] border border-[#26364D] rounded-md text-slate-200 focus:outline-none focus:border-sky-400 cursor-pointer"
            aria-label="Filter wilayah Jakarta"
          >
            {REGIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="max-h-[320px] overflow-y-auto overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 bg-[#0E1621] z-10 border-b border-[#1E2B3D]">
            <tr className="text-[11px] font-medium text-slate-400">
              <th className="py-2 px-4">Kode</th>
              <th className="py-2 px-3">Nama Persimpangan</th>
              <th className="py-2 px-3">Ruas Jalan</th>
              <th className="py-2 px-3">Wilayah</th>
              <th className="py-2 px-3 font-mono text-right">Koordinat (Lat, Lng)</th>
              <th className="py-2 px-3 text-right">CCTV</th>
              <th className="py-2 px-4 text-right">Lampu</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1E2B3D]/60 text-xs">
            {items.map((pt) => {
              const isSelected = pt.id === selectedId;
              const phaseLabel = pt.phase === 'G' ? 'Hijau' : pt.phase === 'Y' ? 'Kuning' : 'Merah';
              const phaseClass =
                pt.phase === 'G'
                  ? 'text-emerald-400'
                  : pt.phase === 'Y'
                    ? 'text-amber-400'
                    : 'text-red-400';

              return (
                <tr
                  key={pt.id}
                  onClick={() => onSelect(pt)}
                  className={`transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-sky-500/10'
                      : pt.isSimulated
                        ? 'bg-sky-500/5 hover:bg-sky-500/10'
                        : 'hover:bg-[#162130]/70'
                  }`}
                >
                  <td className="py-2 px-4 font-mono font-semibold text-sky-400 whitespace-nowrap">
                    {pt.id}
                  </td>
                  <td className="py-2 px-3 text-slate-100 font-medium whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5">
                      {pt.isSimulated && <MapPin className="w-3.5 h-3.5 text-sky-400" />}
                      {pt.name}
                    </span>
                  </td>
                  <td className="py-2 px-3 text-slate-400 max-w-[240px] truncate">{pt.road}</td>
                  <td className="py-2 px-3 text-slate-300 whitespace-nowrap">{pt.region}</td>
                  <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-300 whitespace-nowrap">
                    {pt.lat.toFixed(5)}, {pt.lng.toFixed(5)}
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-300 whitespace-nowrap">
                    {pt.cameras} unit
                  </td>
                  <td className={`py-2 px-4 text-right font-medium whitespace-nowrap ${phaseClass}`}>
                    {phaseLabel}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
