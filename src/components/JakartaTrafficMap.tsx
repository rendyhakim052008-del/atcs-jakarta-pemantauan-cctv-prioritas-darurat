import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Camera, Crosshair, Maximize2 } from 'lucide-react';
import type {
  ActiveEmergencyTelemetry,
  DishubEmergencyAlert,
  SignalColor,
  TrafficIntersection,
} from '../types';
import { APPROACH_CORRIDORS, HARAPAN_INDAH_ID, JAKARTA_INTERSECTIONS } from '../data/jakartaIntersections';
import { MUNICIPAL_CCTV_POINTS, type MunicipalCctvPoint } from '../data/municipalCctv';

interface JakartaTrafficMapProps {
  selectedIntersectionId: string;
  onSelectIntersection: (intersection: TrafficIntersection) => void;
  activeVehicles: ActiveEmergencyTelemetry[];
  simLights: [SignalColor, SignalColor, SignalColor];
  triggerDistance?: number;
  dishubAlerts?: DishubEmergencyAlert[];
  focusPoint?: { lat: number; lng: number; label: string; nonce: number; enableCctvLayer?: boolean } | null;
  heightClass?: string;
}

const TL27 = JAKARTA_INTERSECTIONS.find((i) => i.id === HARAPAN_INDAH_ID)!;

function signalColorHex(phase: SignalColor): string {
  if (phase === 'G') return '#22c55e';
  if (phase === 'Y') return '#f59e0b';
  return '#ef4444';
}

export function JakartaTrafficMap({
  selectedIntersectionId,
  onSelectIntersection,
  activeVehicles,
  simLights,
  triggerDistance = 220,
  dishubAlerts = [],
  focusPoint,
  heightClass = 'h-[410px]',
}: JakartaTrafficMapProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, L.CircleMarker>>(new Map());
  const cctvLayerRef = useRef<L.LayerGroup | null>(null);
  const radiusCircleRef = useRef<L.Circle | null>(null);
  const gpsTrailLayerRef = useRef<L.LayerGroup | null>(null);
  const emergencyMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const onSelectRef = useRef(onSelectIntersection);
  onSelectRef.current = onSelectIntersection;
  const [showMunicipalCctv, setShowMunicipalCctv] = useState(true);

  // Initialize Leaflet map once
  useEffect(() => {
    const el = mapElRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [TL27.lat, TL27.lng - 0.035],
      zoom: 12,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    // Draw straight corridor approach lines into TL-27 matching user requirement:
    // Jl. Raya Bekasi (Barat), Jl. Harapan Indah Raya (Utara), Jl. Sultan Agung (Timur)
    ([0, 1, 2] as const).forEach((dir) => {
      const corridor = APPROACH_CORRIDORS[dir];
      const lineColor = dir === 0 ? '#38bdf8' : dir === 1 ? '#f59e0b' : '#a78bfa';
      L.polyline(
        [
          [corridor.startLat, corridor.startLng],
          [TL27.lat, TL27.lng],
        ],
        {
          color: lineColor,
          weight: 3.5,
          opacity: 0.78,
          dashArray: '8 6',
        },
      )
        .bindTooltip(`${corridor.roadName} (${corridor.shortLabel})`, {
          sticky: true,
        })
        .addTo(map);
    });

    // Render all 30 Jakarta traffic light markers at exact WGS84 coordinates
    JAKARTA_INTERSECTIONS.forEach((pt) => {
      const isSim = Boolean(pt.isSimulated);
      const color = signalColorHex(pt.phase);
      const marker = L.circleMarker([pt.lat, pt.lng], {
        radius: isSim ? 10 : 6.5,
        color: isSim ? '#38bdf8' : '#0f172a',
        weight: isSim ? 3 : 1.5,
        fillColor: color,
        fillOpacity: isSim ? 1 : 0.9,
      }).addTo(map);

      marker.bindTooltip(
        `<div style="font-family: 'Plus Jakarta Sans', sans-serif; font-size: 11px; line-height: 1.35;">
          <strong>${pt.id} · ${pt.name}</strong><br/>
          <span style="color:#94a3b8">${pt.road}</span>
        </div>`,
        { direction: 'top', offset: [0, -6] },
      );

      marker.bindPopup(
        `<div style="min-width:210px; font-family:'Plus Jakarta Sans', sans-serif; font-size:12px; line-height:1.45;">
          <div style="font-weight:700; color:#f8fafc; margin-bottom:2px;">${pt.id} — ${pt.name}</div>
          <div style="color:#94a3b8; font-size:11px; margin-bottom:6px;">${pt.road}</div>
          <div style="font-family:'JetBrains Mono', monospace; font-size:11px; color:#38bdf8;">
            ${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)}
          </div>
          <div style="margin-top:6px; font-size:11px; color:#cbd5e1;">
            Wilayah: ${pt.region}<br/>
            Kamera terpasang: ${pt.cameras} unit CCTV
          </div>
          ${pt.note ? `<div style="margin-top:6px; font-size:11px; color:#34d399;">${pt.note}</div>` : ''}
        </div>`,
      );

      marker.on('click', () => {
        onSelectRef.current(pt);
      });

      markersRef.current.set(pt.id, marker);
    });

    // Subtle permanent label badge for TL-27 Harapan Indah
    L.marker([TL27.lat + 0.00075, TL27.lng], {
      interactive: false,
      icon: L.divIcon({
        className: 'tl27-map-label',
        html: `<div style="
          white-space: nowrap;
          background: rgba(11,17,26,0.92);
          border: 1px solid #38bdf8;
          color: #e0f2fe;
          font-family: 'JetBrains Mono', monospace;
          font-size: 10px;
          font-weight: 700;
          padding: 2px 6px;
          border-radius: 4px;
          transform: translate(-50%, -100%);
        ">TL-27 · Pertigaan Harapan Indah</div>`,
        iconSize: [0, 0],
      }),
    }).addTo(map);

    // Municipal CCTV markers layer (Pemprov DKI Jakarta & Pemkot Bekasi)
    const cctvGroup = L.layerGroup().addTo(map);
    MUNICIPAL_CCTV_POINTS.forEach((pt: MunicipalCctvPoint) => {
      const isBekasi = pt.agency === 'Pemkot Bekasi';
      const badgeBg = isBekasi ? '#a855f7' : '#0ea5e9';
      const marker = L.marker([pt.lat, pt.lng], {
        icon: L.divIcon({
          className: 'municipal-cctv-pin',
          html: `<div style="
            width:18px;height:18px;
            border-radius:4px;
            background:${badgeBg};
            border:1.5px solid #f8fafc;
            display:flex;align-items:center;justify-content:center;
            font-size:10px;
            color:#ffffff;
            font-family:'JetBrains Mono',monospace;
            font-weight:700;
            box-shadow:0 2px 6px rgba(0,0,0,0.55);
          ">C</div>`,
          iconSize: [18, 18],
          iconAnchor: [9, 9],
        }),
      });
      marker.bindTooltip(
        `<div style="font-family:'Plus Jakarta Sans',sans-serif;font-size:11px;line-height:1.35;">
          <strong>${pt.id} · ${pt.name}</strong><br/>
          <span style="color:#94a3b8">${pt.agency} · ${pt.road}</span>
        </div>`,
        { direction: 'top', offset: [0, -8] },
      );
      marker.bindPopup(
        `<div style="min-width:210px;font-family:'Plus Jakarta Sans',sans-serif;font-size:12px;line-height:1.45;">
          <div style="font-weight:700;color:#f8fafc;">${pt.id} — ${pt.name}</div>
          <div style="color:#94a3b8;font-size:11px;margin:2px 0 6px;">${pt.road} · ${pt.district}</div>
          <div style="font-size:11px;color:${isBekasi ? '#d8b4fe' : '#7dd3fc'};margin-bottom:4px;">${pt.agency} (${pt.sourceLabel})</div>
          <div style="font-family:'JetBrains Mono',monospace;font-size:10px;color:#94a3b8;margin-bottom:6px;">
            ${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)}
          </div>
          <a href="${pt.portalUrl}" target="_blank" rel="noopener noreferrer" style="color:#38bdf8;font-size:11px;font-weight:600;text-decoration:underline;">
            Buka Portal Resmi CCTV
          </a>
        </div>`,
      );
      cctvGroup.addLayer(marker);
    });
    cctvLayerRef.current = cctvGroup;

    // TL-27 Sensor trigger radius circle (updated dynamically with triggerDistance)
    const radiusCircle = L.circle([TL27.lat, TL27.lng], {
      radius: triggerDistance,
      color: '#38bdf8',
      weight: 1.5,
      dashArray: '6 5',
      fillColor: '#38bdf8',
      fillOpacity: 0.08,
    })
      .bindTooltip(`Radius sensor lampu lalu lintas TL-27 (${triggerDistance} m)`, { sticky: true })
      .addTo(map);
    radiusCircleRef.current = radiusCircle;

    // Layer for SOS origin pins & live GPS trails
    const gpsGroup = L.layerGroup().addTo(map);
    gpsTrailLayerRef.current = gpsGroup;

    mapRef.current = map;

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      cctvLayerRef.current = null;
      radiusCircleRef.current = null;
      gpsTrailLayerRef.current = null;
      markersRef.current.clear();
      emergencyMarkersRef.current.clear();
    };
  }, []);

  // Toggle municipal CCTV layer visibility
  useEffect(() => {
    const map = mapRef.current;
    const layer = cctvLayerRef.current;
    if (!map || !layer) return;
    if (showMunicipalCctv) {
      if (!map.hasLayer(layer)) layer.addTo(map);
    } else if (map.hasLayer(layer)) {
      map.removeLayer(layer);
    }
  }, [showMunicipalCctv]);

  // Smoothly fly to focused CCTV camera when triggered from panel
  useEffect(() => {
    if (!focusPoint || !mapRef.current) return;
    if (focusPoint.enableCctvLayer) setShowMunicipalCctv(true);
    mapRef.current.flyTo([focusPoint.lat, focusPoint.lng], 15, { duration: 0.85 });
  }, [focusPoint]);

  // Keep TL-27 sensor trigger radius ring synchronized with slider
  useEffect(() => {
    const c = radiusCircleRef.current;
    if (!c) return;
    c.setRadius(triggerDistance);
    c.setTooltipContent(`Radius sensor lampu lalu lintas TL-27 (${triggerDistance} m)`);
  }, [triggerDistance]);

  // Update TL-27 marker color from live simulation phase
  useEffect(() => {
    const m = markersRef.current.get(HARAPAN_INDAH_ID);
    if (!m) return;
    const dominant: SignalColor = simLights.includes('G')
      ? 'G'
      : simLights.includes('Y')
        ? 'Y'
        : 'R';
    m.setStyle({
      fillColor: signalColorHex(dominant),
    });
  }, [simLights]);

  // Highlight selected intersection & pan gently if changed
  useEffect(() => {
    markersRef.current.forEach((marker, id) => {
      const isSelected = id === selectedIntersectionId;
      const isSim = id === HARAPAN_INDAH_ID;
      marker.setStyle({
        radius: isSelected ? 11 : isSim ? 10 : 6.5,
        color: isSelected ? '#facc15' : isSim ? '#38bdf8' : '#0f172a',
        weight: isSelected ? 3 : isSim ? 2.5 : 1.5,
      });
    });
  }, [selectedIntersectionId]);

  // Update moving emergency vehicle markers, SOS origin pins, and live GPS trails
  useEffect(() => {
    const map = mapRef.current;
    const trailLayer = gpsTrailLayerRef.current;
    if (!map) return;

    const seen = new Set<string>();
    trailLayer?.clearLayers();

    // Draw SOS origin pins for latest alerts (up to 4 most recent)
    if (trailLayer) {
      dishubAlerts.slice(0, 4).forEach((alert, idx) => {
        const isLatest = idx === 0;
        const originColor =
          alert.status === 'anomali_plat'
            ? '#ef4444'
            : alert.status === 'terverifikasi_sah'
              ? '#10b981'
              : '#f59e0b';
        const originMarker = L.marker([alert.originLat, alert.originLng], {
          icon: L.divIcon({
            className: 'sos-origin-marker',
            html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
              <div style="
                white-space:nowrap;
                background:rgba(11,17,26,0.92);
                border:1px solid ${originColor};
                color:#f8fafc;
                font-family:'JetBrains Mono',monospace;
                font-size:9px;
                font-weight:700;
                padding:1px 5px;
                border-radius:3px;
                margin-bottom:2px;
              ">SOS ${isLatest ? alert.claimedPlate : ''}</div>
              <div style="width:12px;height:12px;border-radius:9999px;background:${originColor};border:2px solid #fff;box-shadow:0 0 0 3px rgba(245,158,11,0.32);"></div>
            </div>`,
            iconSize: [0, 0],
          }),
          zIndexOffset: 900,
        });
        originMarker.bindPopup(
          `<div style="min-width:210px;font-family:'Plus Jakarta Sans',sans-serif;font-size:12px;line-height:1.45;">
            <div style="font-weight:700;color:#fbbf24;">Titik Tekan Tombol SOS</div>
            <div style="color:#f8fafc;font-weight:600;margin-top:2px;">${alert.vehicleType} · ${alert.claimedPlate}</div>
            <div style="color:#94a3b8;font-size:11px;">${alert.originUnit}</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:10px;color:#38bdf8;margin-top:5px;">
              ${alert.originLat.toFixed(5)}, ${alert.originLng.toFixed(5)}
            </div>
            <div style="font-size:11px;color:#cbd5e1;margin-top:4px;">
              Waktu tekan: ${alert.pressedAt}<br/>
              Ruas: ${alert.roadName}
            </div>
          </div>`,
        );
        trailLayer.addLayer(originMarker);
      });
    }

    activeVehicles.forEach((v) => {
      seen.add(v.id);
      const corridor = APPROACH_CORRIDORS[v.direction];
      // Straight interpolation from corridor start to TL-27 based on progress (0..1)
      // When vehicle passes TL-27 (sCoordinate > -10), keep extending straight slightly along exit heading
      const rawT = (v.sCoordinate - -210) / 200; // 0 at spawn, 1 at stop line
      const clampedT = Math.max(0, Math.min(1.28, rawT));
      const lat = corridor.startLat + (TL27.lat - corridor.startLat) * clampedT;
      const lng = corridor.startLng + (TL27.lng - corridor.startLng) * clampedT;

      const matchingAlert = dishubAlerts.find(
        (a) => a.claimedPlate === v.plateNumber && a.status !== 'selesai',
      );
      const verifyTag =
        matchingAlert?.status === 'anomali_plat'
          ? ' · ANOMALI'
          : matchingAlert?.status === 'terverifikasi_sah'
            ? ' · SAH'
            : '';

      const badgeColor =
        matchingAlert?.status === 'anomali_plat'
          ? '#ef4444'
          : v.type === 'Damkar'
            ? '#dc2626'
            : v.type === 'Polisi'
              ? '#2563eb'
              : '#10b981';

      // Draw live solid GPS trail from origin point to current vehicle GPS position
      if (trailLayer) {
        L.polyline(
          [
            [corridor.startLat, corridor.startLng],
            [lat, lng],
          ],
          {
            color: badgeColor,
            weight: 4.5,
            opacity: 0.9,
          },
        ).addTo(trailLayer);
      }

      const distLabel =
        v.distanceToStopLine >= 0
          ? `${v.distanceToStopLine} m`
          : `Lewat ${Math.abs(v.distanceToStopLine)} m`;

      const html = `
        <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-85%);pointer-events:none;">
          <div style="
            white-space:nowrap;
            background:#0B111A;
            border:1.5px solid ${badgeColor};
            color:#F8FAFC;
            font-family:'JetBrains Mono',monospace;
            font-size:10px;
            font-weight:700;
            padding:2px 6px;
            border-radius:4px;
            box-shadow:0 4px 12px rgba(0,0,0,0.65);
            margin-bottom:3px;
          ">${v.plateNumber} · ${distLabel}${verifyTag}</div>
          <div style="
            width:26px;height:26px;
            border-radius:9999px;
            background:${badgeColor};
            border:2px solid #ffffff;
            display:flex;align-items:center;justify-content:center;
            font-size:13px;
            box-shadow:0 0 0 4px rgba(239,68,68,0.28), 0 4px 10px rgba(0,0,0,0.55);
          ">🚨</div>
        </div>
      `;

      const icon = L.divIcon({
        className: 'emergency-moving-marker',
        html,
        iconSize: [0, 0],
      });

      const existing = emergencyMarkersRef.current.get(v.id);
      if (existing) {
        existing.setLatLng([lat, lng]);
        existing.setIcon(icon);
      } else {
        const m = L.marker([lat, lng], { icon, zIndexOffset: 1000 }).addTo(map);
        emergencyMarkersRef.current.set(v.id, m);
      }
    });

    // Remove finished emergency markers
    emergencyMarkersRef.current.forEach((marker, id) => {
      if (!seen.has(id)) {
        map.removeLayer(marker);
        emergencyMarkersRef.current.delete(id);
      }
    });
  }, [activeVehicles, dishubAlerts]);

  const focusTL27 = () => {
    mapRef.current?.flyTo([TL27.lat, TL27.lng], 16, { duration: 0.9 });
  };

  const focusAllJakarta = () => {
    const bounds = L.latLngBounds(JAKARTA_INTERSECTIONS.map((p) => [p.lat, p.lng]));
    mapRef.current?.flyToBounds(bounds.pad(0.12), { duration: 0.9 });
  };

  // Expose auto-zoom toward TL-27 when a new emergency vehicle is dispatched
  const prevCountRef = useRef(0);
  useEffect(() => {
    if (activeVehicles.length > prevCountRef.current && mapRef.current) {
      mapRef.current.flyTo([TL27.lat, TL27.lng], 15, { duration: 0.8 });
    }
    prevCountRef.current = activeVehicles.length;
  }, [activeVehicles.length]);

  return (
    <div className="flex flex-col h-full bg-[#111A26] border border-[#1E2B3D] rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[#1E2B3D] bg-[#0E1621]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              Peta 30 Titik Lampu Lalu Lintas Jakarta
            </h2>
            <span className="text-xs font-mono text-slate-400 shrink-0 tabular-nums">
              OpenStreetMap
            </span>
          </div>
          <p className="text-xs text-slate-400 truncate mt-0.5">
            Jalur lurus masuk TL-27: Jl. Raya Bekasi · Jl. Harapan Indah Raya · Jl. Sultan Agung
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowMunicipalCctv((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showMunicipalCctv
                ? 'bg-purple-500/15 border-purple-400/50 text-purple-200'
                : 'bg-[#162130] border-[#26364D] text-slate-400 hover:text-white'
            }`}
            title="Tampilkan atau sembunyikan titik CCTV Pemprov DKI & Pemkot Bekasi"
          >
            <Camera className="w-3.5 h-3.5" />
            CCTV Pemkot
          </button>
          <button
            type="button"
            onClick={focusTL27}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-sky-500/15 border border-sky-400/50 text-sky-300 hover:bg-sky-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5" />
            TL-27
          </button>
          <button
            type="button"
            onClick={focusAllJakarta}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#162130] border border-[#26364D] text-slate-300 hover:text-white hover:border-slate-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Semua
          </button>
        </div>
      </div>

      <div ref={mapElRef} className={`relative w-full flex-1 min-h-[340px] ${heightClass} z-0`} />

      {/* Quiet map legend bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-t border-[#1E2B3D] bg-[#0E1621] text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
            Hijau
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
            Kuning
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" />
            Merah
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-400 ring-1 ring-white inline-block" />
            TL-27 Simulasi
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-sky-500 border border-white inline-block" />
            CCTV DKI
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-purple-500 border border-white inline-block" />
            CCTV Bekasi
          </span>
        </div>
        <span className="font-mono tabular-nums text-slate-400">
          {activeVehicles.length > 0
            ? `${activeVehicles.length} unit darurat bergerak`
            : `${JAKARTA_INTERSECTIONS.length} simpang terpantau`}
        </span>
      </div>
    </div>
  );
}
