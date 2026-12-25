import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Camera,
  Eye,
  Grid2x2,
  Navigation,
  Radio,
  ShieldAlert,
  Ambulance,
  Flame,
  Siren,
  MapPin,
} from 'lucide-react';
import type {
  ActiveEmergencyTelemetry,
  ApproachDirection,
  CameraViewMode,
  DetectionRecord,
  EmergencyVehicleType,
  PreemptionMode,
  SignalColor,
  SimulationSnapshot,
} from '../types';
import { APPROACH_CORRIDORS, EMERGENCY_PRESETS, HARAPAN_INDAH_ID, PLATE_POOL } from '../data/jakartaIntersections';
import {
  addBox,
  createAsphaltTexture,
  createBuildingFacadeTexture,
  createBusShelter,
  createGroundTexture,
  createSignTexture,
  createTree,
  createVehicleRig,
  type VehicleRig,
} from '../simulation/sceneBuilders';
import { formatTimeWIB } from '../utils/storage';

export interface HarapanIndahSimHandle {
  dispatchEmergency: (
    type: EmergencyVehicleType,
    direction: ApproachDirection,
    options?: {
      plateNumber?: string;
      originUnit?: string;
      simulateMismatch?: boolean;
    },
  ) => {
    plateNumber: string;
    originUnit: string;
  } | null;
  setCameraMode: (mode: CameraViewMode) => void;
  toggleConn4G: () => boolean;
  approveAllUnits: () => void;
  resetSimulation: () => void;
  captureFrame: () => { imageDataUrl: string; cameraLabel: string; active?: ActiveEmergencyTelemetry };
}

interface HarapanIndahSimProps {
  triggerDistance: number;
  onTelemetry: (snapshot: SimulationSnapshot) => void;
  onVehicleDetected: (record: DetectionRecord) => void;
  onLog: (msg: string) => void;
  onCameraModeChange?: (mode: CameraViewMode) => void;
}

interface CarEntity {
  a: ApproachDirection;
  belok: number | null;
  s: number;
  v: number;
  sp: number;
  off: number;
  len: number;
  rx: number;
  rig: VehicleRig;
}

interface EmergencyEntity {
  id: string;
  type: EmergencyVehicleType;
  plateNumber: string;
  originUnit: string;
  priorityOrder: number; // lower = higher priority
  rig: VehicleRig;
  a: ApproachDirection;
  belok: number | null;
  s: number;
  v: number;
  max: number;
  off: number;
  len: number;
  on: boolean;
  approved: boolean;
  detectedLogged: boolean;
  spawnS: number;
  claimedPlate: string;
  simulateMismatch: boolean;
}

const DIR: Array<[number, number]> = [
  [1, 0], // 0: from Jakarta (West -> East)
  [0, 1], // 1: from Harapan Indah (North -> South)
  [-1, 0], // 2: from Bekasi (East -> West)
  [0, -1], // 3: turn South -> North
];

function lanePos(a: number, s: number, off: number): [number, number] {
  const [dx, dz] = DIR[a];
  return [dx * s + dz * off, dz * s - dx * off];
}

const MODE_LABELS: Record<PreemptionMode, string> = {
  normal: 'Siklus normal',
  yellow: 'Kendaraan darurat terdeteksi: lampu kuning',
  clear: 'Merah semua untuk mengosongkan simpang',
  hold: 'Hijau prioritas arah ',
  swap: 'Beralih ke kendaraan darurat berikutnya',
  release: 'Prioritas selesai: transisi kuning',
  out: 'Merah semua sebelum siklus normal',
};

const LIGHT_HEX: Record<SignalColor, number> = {
  R: 0xff3b30,
  Y: 0xfbbf24,
  G: 0x22c55e,
};

const _projVec = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _camGoal = new THREE.Vector3();
const _camCurrent = new THREE.Vector3();
const _lookCurrent = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const HarapanIndahSim = forwardRef<HarapanIndahSimHandle, HarapanIndahSimProps>(
  function HarapanIndahSim(
    { triggerDistance, onTelemetry, onVehicleDetected, onLog, onCameraModeChange },
    ref,
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const bboxRefs = useRef<Array<HTMLDivElement | null>>([null, null, null]);
    const pipLabelRefs = useRef<Array<HTMLDivElement | null>>([null, null]);
    const quadLabelRefs = useRef<Array<HTMLDivElement | null>>([null, null, null, null]);

    const triggerRef = useRef(triggerDistance);
    const onTelemetryRef = useRef(onTelemetry);
    const onDetectedRef = useRef(onVehicleDetected);
    const onLogRef = useRef(onLog);
    const onCameraModeChangeRef = useRef(onCameraModeChange);

    triggerRef.current = triggerDistance;
    onTelemetryRef.current = onTelemetry;
    onDetectedRef.current = onVehicleDetected;
    onLogRef.current = onLog;
    onCameraModeChangeRef.current = onCameraModeChange;

    const [cameraMode, setCameraModeState] = useState<CameraViewMode>('free');
    const [journey, setJourney] = useState<ActiveEmergencyTelemetry | null>(null);
    const [signalBanner, setSignalBanner] = useState<{ label: string; mode: PreemptionMode }>({
      label: 'Siklus normal',
      mode: 'normal',
    });
    const [webglError, setWebglError] = useState<string | null>(null);

    const apiRef = useRef<HarapanIndahSimHandle | null>(null);

    useImperativeHandle(ref, () => ({
      dispatchEmergency: (type, direction, options) =>
        apiRef.current?.dispatchEmergency(type, direction, options) ?? null,
      setCameraMode: (mode) => apiRef.current?.setCameraMode(mode),
      toggleConn4G: () => apiRef.current?.toggleConn4G() ?? true,
      approveAllUnits: () => apiRef.current?.approveAllUnits(),
      resetSimulation: () => apiRef.current?.resetSimulation(),
      captureFrame: () =>
        apiRef.current?.captureFrame() ?? { imageDataUrl: '', cameraLabel: 'CCTV Harapan Indah' },
    }));

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      let disposed = false;
      const isSoftwareGl = detectSoftwareGl();

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
        });
      } catch {
        setWebglError('WebGL tidak tersedia di peramban ini.');
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      container.appendChild(renderer.domElement);

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        setWebglError('Konteks 3D terputus. Memulihkan tampilan...');
      };
      const handleContextRestored = () => setWebglError(null);
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x162436); // Crisp twilight dusk sky so headlights & sirens pop
      scene.fog = new THREE.Fog(0x162436, 175, 520);

      // Procedural studio environment for crisp PBR reflections on vehicles & metal poles
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      pmrem.dispose();

      // Lighting: warm directional key + cool dusk hemisphere + rim light
      const hemi = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.95);
      scene.add(hemi);

      const sun = new THREE.DirectionalLight(0xfff1db, 1.35);
      sun.position.set(60, 110, 45);
      if (!isSoftwareGl) {
        sun.castShadow = true;
        sun.shadow.mapSize.set(1024, 1024);
        const d = 140;
        sun.shadow.camera.left = -d;
        sun.shadow.camera.right = d;
        sun.shadow.camera.top = d;
        sun.shadow.camera.bottom = -d;
        sun.shadow.camera.near = 10;
        sun.shadow.camera.far = 320;
        sun.shadow.bias = -0.0005;
        sun.shadow.normalBias = 0.03;
      }
      scene.add(sun);

      const rim = new THREE.DirectionalLight(0x38bdf8, 0.45);
      rim.position.set(-70, 50, -80);
      scene.add(rim);

      const maxAniso = renderer.capabilities.getMaxAnisotropy();

      // Ground
      const groundTex = createGroundTexture(maxAniso);
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(820, 820),
        new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95, metalness: 0.0 }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.08;
      ground.receiveShadow = true;
      scene.add(ground);

      // Asphalt Roads (Jl. Raya Bekasi / Jl. Sultan Agung + Jl. Harapan Indah Raya)
      const asphaltEW = createAsphaltTexture(maxAniso);
      asphaltEW.repeat.set(18, 1);
      const roadEW = new THREE.Mesh(
        new THREE.BoxGeometry(760, 0.16, 18.5),
        new THREE.MeshStandardMaterial({ map: asphaltEW, roughness: 0.88, metalness: 0.05 }),
      );
      roadEW.position.set(0, 0, 0);
      roadEW.receiveShadow = true;
      scene.add(roadEW);

      const asphaltNS = createAsphaltTexture(maxAniso);
      asphaltNS.repeat.set(10, 1);
      asphaltNS.rotation = Math.PI / 2;
      const roadNS = new THREE.Mesh(
        new THREE.BoxGeometry(18.5, 0.18, 390),
        new THREE.MeshStandardMaterial({ map: asphaltNS, roughness: 0.88, metalness: 0.05 }),
      );
      roadNS.position.set(0, 0.01, -195);
      roadNS.receiveShadow = true;
      scene.add(roadNS);

      // Sidewalks & curb rims
      addBox(scene, 760, 0.32, 3.2, 0x475569, 0, 0.08, 10.8, { roughness: 0.85 });
      addBox(scene, 370, 0.32, 3.2, 0x475569, -195, 0.08, -10.8, { roughness: 0.85 });
      addBox(scene, 370, 0.32, 3.2, 0x475569, 195, 0.08, -10.8, { roughness: 0.85 });
      addBox(scene, 3.2, 0.32, 380, 0x475569, -10.8, 0.08, -200, { roughness: 0.85 });
      addBox(scene, 3.2, 0.32, 380, 0x475569, 10.8, 0.08, -200, { roughness: 0.85 });

      // Lane center markings & zebra crossings
      const markMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
      const dashGeoEW = new THREE.BoxGeometry(4.2, 0.05, 0.28);
      const dashGeoNS = new THREE.BoxGeometry(0.28, 0.05, 4.2);
      for (let s = 18; s < 350; s += 11) {
        for (const k of [-1, 1]) {
          const m = new THREE.Mesh(dashGeoEW, markMat);
          m.position.set(k * s, 0.12, 0);
          scene.add(m);
          if (k < 0) {
            const mn = new THREE.Mesh(dashGeoNS, markMat);
            mn.position.set(0, 0.13, k * s);
            scene.add(mn);
          }
        }
      }
      // Subtle intersection yellow box junction
      const junctionBox = new THREE.Mesh(
        new THREE.PlaneGeometry(16, 16),
        new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          wireframe: true,
          transparent: true,
          opacity: 0.32,
        }),
      );
      junctionBox.rotation.x = -Math.PI / 2;
      junctionBox.position.set(0, 0.13, 0);
      scene.add(junctionBox);

      // Street lamp poles along corridors
      for (let s = 36; s <= 260; s += 48) {
        for (const side of [-12, 12]) {
          addBox(scene, 0.26, 8.5, 0.26, 0x334155, s, 4.25, side, { metalness: 0.7, roughness: 0.35 });
          addBox(scene, 0.26, 8.5, 0.26, 0x334155, -s, 4.25, side, { metalness: 0.7, roughness: 0.35 });
          const bulb1 = addBox(scene, 0.9, 0.22, 0.5, 0xfef3c7, s, 8.6, side * 0.85, {
            emissive: 0xfde68a,
            emissiveIntensity: 1.5,
          });
          const bulb2 = addBox(scene, 0.9, 0.22, 0.5, 0xfef3c7, -s, 8.6, side * 0.85, {
            emissive: 0xfde68a,
            emissiveIntensity: 1.5,
          });
          bulb1.castShadow = false;
          bulb2.castShadow = false;
        }
      }

      // Halte Harapan Indah landmark (South-West edge near the intersection)
      createBusShelter(-32, 14.5, scene);

      // Terracotta Gapura Harapan Indah archway spanning Jl. Harapan Indah Raya
      for (const gx of [-11.5, 11.5]) {
        addBox(scene, 2.2, 11.5, 2.2, 0xb45309, gx, 5.75, -34, { roughness: 0.7, metalness: 0.1 });
        addBox(scene, 2.6, 0.8, 2.6, 0x78350f, gx, 11.6, -34, { roughness: 0.6 });
      }
      addBox(scene, 25.5, 1.8, 2.2, 0xc2410c, 0, 12.1, -34, { roughness: 0.6 });
      addBox(scene, 26.2, 0.4, 2.6, 0xfbbf24, 0, 13.1, -34, { roughness: 0.4, metalness: 0.5 });

      // Directional Signboards
      const signCoords: Array<{ title: string; sub: string; x: number; y: number; z: number; bg?: string }> = [
        { title: 'Kota Harapan Indah', sub: 'Jl. Harapan Indah Raya', x: 0, y: 16.2, z: -38 },
        { title: 'Arah Jakarta', sub: 'Jl. Raya Bekasi (Barat)', x: -58, y: 13.5, z: 12 },
        { title: 'Arah Bekasi', sub: 'Jl. Sultan Agung (Timur)', x: 58, y: 13.5, z: 12 },
      ];
      signCoords.forEach(({ title, sub, x, y, z }) => {
        const spr = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: createSignTexture(title, sub) }),
        );
        spr.scale.set(22, 5.5, 1);
        spr.position.set(x, y, z);
        scene.add(spr);
      });

      // Surrounding buildings with procedural window facades
      const facadeTextures = [
        createBuildingFacadeTexture('#334155', '#475569', maxAniso),
        createBuildingFacadeTexture('#3f3f46', '#52525b', maxAniso),
        createBuildingFacadeTexture('#374151', '#4b5563', maxAniso),
        createBuildingFacadeTexture('#44403c', '#57534e', maxAniso),
      ];
      for (let i = 0; i < 42; i++) {
        const angle = (i / 42) * Math.PI * 2;
        const dist = 34 + (i % 5) * 20;
        const bx = Math.cos(angle) * dist * 1.15;
        const bz = Math.sin(angle) * dist;
        // Keep roads clear
        if (Math.abs(bz) < 22 || (bz < 10 && Math.abs(bx) < 22)) continue;
        // Keep Halte Harapan Indah area clear
        if (bx < -16 && bx > -50 && bz > 4 && bz < 26) continue;
        const h = 9 + ((i * 7) % 24);
        const w = 10 + ((i * 3) % 8);
        const d = 10 + ((i * 5) % 8);
        const mat = new THREE.MeshStandardMaterial({
          map: facadeTextures[i % facadeTextures.length],
          roughness: 0.75,
          metalness: 0.15,
        });
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        b.position.set(bx, h / 2, bz);
        scene.add(b);
      }

      // Trees along the perimeters
      for (let i = 0; i < 28; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        const pos = 22 + i * 9;
        if (pos < 280) {
          createTree(pos, side * 16.5, 0.85 + (i % 3) * 0.15, scene);
          createTree(-pos, 16.5 * -1, 0.85 + ((i + 1) % 3) * 0.15, scene);
        }
      }

      // Traffic lights (TL-27) with CCTV cameras & GPS receiver antennas
      const lamps: Array<[THREE.Mesh, THREE.Mesh, THREE.Mesh]> = DIR.slice(0, 3).map((d, a) => {
        const [x, z] = lanePos(a, -10, 10.5);
        addBox(scene, 0.45, 11.4, 0.45, 0x1e293b, x, 5.7, z, { metalness: 0.8, roughness: 0.3 });
        addBox(scene, 1.6, 4.3, 1.6, 0x0f172a, x, 7.6, z, { metalness: 0.6, roughness: 0.4 });

        // Stop line
        addBox(
          scene,
          d[0] ? 0.65 : 6.0,
          0.07,
          d[0] ? 6.0 : 0.65,
          0xf8fafc,
          lanePos(a, -9.0, 3.2)[0],
          0.13,
          lanePos(a, -9.0, 3.2)[1],
          { roughness: 0.7 },
        );

        // CCTV housing
        const camBody = addBox(scene, 1.9, 0.8, 0.85, 0xe2e8f0, x, 11.6, z, { metalness: 0.4, roughness: 0.35 });
        camBody.rotation.y = (-a * Math.PI) / 2;
        addBox(camBody, 0.32, 0.48, 0.52, 0x0f172a, -1.0, 0, 0);

        // Cyan GPS / V2I preemption receiver mounted on TL-27 pole
        addBox(scene, 0.95, 0.6, 0.95, 0x06b6d4, x, 10.15, z, {
          emissive: 0x0891b2,
          emissiveIntensity: 0.9,
          metalness: 0.5,
          roughness: 0.25,
        });
        addBox(scene, 0.14, 1.75, 0.14, 0x22d3ee, x, 12.75, z, {
          emissive: 0x06b6d4,
          emissiveIntensity: 1.0,
        });

        const makeBulb = (i: number) => {
          const bulb = new THREE.Mesh(
            new THREE.SphereGeometry(0.85, 12, 10),
            new THREE.MeshBasicMaterial({ color: 0x22272e }),
          );
          bulb.position.set(x, 8.95 - i * 1.35, z);
          bulb.scale.set(1.12, 0.82, 1.12);
          scene.add(bulb);
          return bulb;
        };
        const tuple: [THREE.Mesh, THREE.Mesh, THREE.Mesh] = [makeBulb(0), makeBulb(1), makeBulb(2)];
        return tuple;
      });

      // Civilian vehicles
      const carPalette = [0x3b82f6, 0xeab308, 0x64748b, 0x94a3b8, 0x10b981, 0x8b5cf6];
      const cars: CarEntity[] = [];
      for (let a = 0; a < 3; a++) {
        for (let i = 0; i < 6; i++) {
          const rig = createVehicleRig('car', carPalette[(a * 3 + i) % carPalette.length], scene, !isSoftwareGl);
          cars.push({
            a: a as ApproachDirection,
            belok: a === 1 ? (i % 2 ? 0 : 2) : i % 3 === 0 ? 3 : null,
            s: -26 - i * 24 - Math.random() * 8,
            v: 8,
            sp: 8.5 + Math.random() * 2.8,
            off: 3.1,
            len: 4.4,
            rx: 0,
            rig,
          });
        }
      }

      // Emergency units pool (Priority order: Damkar -> Polisi -> Ambulans)
      const emsOrder: EmergencyVehicleType[] = ['Damkar', 'Polisi', 'Ambulans'];
      const ems: EmergencyEntity[] = emsOrder.map((type, idx) => {
        const preset = EMERGENCY_PRESETS[type];
        const rig = createVehicleRig(type, preset.bodyColor, scene, !isSoftwareGl);
        rig.group.visible = false;
        return {
          id: `${preset.agencyCode}`,
          type,
          plateNumber: preset.plateNumber,
          originUnit: preset.originUnit,
          priorityOrder: idx,
          rig,
          a: 0,
          belok: null,
          s: -300,
          v: 0,
          max: preset.maxSpeed,
          off: 2.0,
          len: preset.length,
          on: false,
          approved: true, // Ready to dispatch out-of-the-box for seamless UX
          detectedLogged: false,
          spawnS: -260,
          claimedPlate: preset.plateNumber,
          simulateMismatch: false,
        };
      });

      // Cyan GPS preemption line linking active emergency vehicle to TL-27 receiver
      const linkLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
        new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.95 }),
      );
      linkLine.frustumCulled = false;
      linkLine.visible = false;
      scene.add(linkLine);

      // Pulsing ring marker around TL-27 receiver when preempted
      const rxRing = new THREE.Mesh(
        new THREE.RingGeometry(1.4, 2.1, 24),
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      rxRing.rotation.x = -Math.PI / 2;
      rxRing.position.set(0, 0.25, 0);
      rxRing.visible = false;
      scene.add(rxRing);

      // Cameras
      const mainCam = new THREE.PerspectiveCamera(48, 1.6, 1, 1200);
      const cctvCam = new THREE.PerspectiveCamera(42, 1.6, 1, 600);

      // State
      let mode: PreemptionMode = 'normal';
      let modeT = 0;
      let ph = 0;
      let hA = 0;
      let L: [SignalColor, SignalColor, SignalColor] = ['G', 'R', 'R'];
      let conn4G = true;
      let camMode: CameraViewMode = 'free';
      let plateCursor = 0;

      // Orbit coordinates
      let yaw = 0.72;
      let pitch = 0.68;
      let rad = 115;
      let targetYaw = yaw;
      let targetPitch = pitch;
      let targetRad = rad;
      _camCurrent.set(78, 72, 78);
      _lookCurrent.set(0, 0, 0);

      const CYCLE: Array<[number, string]> = [0, 1, 2].flatMap((a) =>
        [
          [9, 'G'],
          [3, 'Y'],
          [1, 'R'],
        ].map(([d, c]) => [d as number, [0, 1, 2].map((i) => (i === a ? c : 'R')).join('')]),
      );

      const only = (a: number, c: SignalColor): [SignalColor, SignalColor, SignalColor] => [
        a === 0 ? c : 'R',
        a === 1 ? c : 'R',
        a === 2 ? c : 'R',
      ];

      function goMode(m: PreemptionMode) {
        mode = m;
        modeT = 0;
        const label = MODE_LABELS[m] + (m === 'hold' ? APPROACH_CORRIDORS[hA as ApproachDirection].shortLabel : '');
        setSignalBanner({ label, mode: m });
        if (m === 'hold') {
          onLogRef.current(`TL-27 · Prioritas HIJAU dibuka untuk arah ${APPROACH_CORRIDORS[hA as ApproachDirection].shortLabel}`);
        } else if (m === 'clear') {
          onLogRef.current('TL-27 · Semua lampu merah untuk pengosongan simpang');
        } else if (m === 'normal') {
          onLogRef.current('TL-27 · Kembali ke siklus normal');
        }
      }

      function isActive(e: EmergencyEntity): boolean {
        return e.on && e.s < (ems.some((o) => o !== e && o.on && o.a !== e.a && o.s < 14) ? 14 : 95);
      }

      function getPreemptionTarget(r: number): EmergencyEntity | undefined {
        const amb = ems[2];
        if (!ems.some((e) => isActive(e) && e.s > -r)) return undefined;
        if (mode === 'hold' && isActive(amb) && amb.a === hA && amb.s > -70) return amb;
        return ems.find(isActive);
      }

      function updateControl(dt: number) {
        modeT += dt;
        if (!conn4G && mode !== 'normal' && mode !== 'out' && mode !== 'clear') goMode('out');
        const trig = Math.max(150, triggerRef.current);
        const q = conn4G ? getPreemptionTarget(trig) : undefined;

        if (mode === 'normal') {
          if (modeT > CYCLE[ph][0]) {
            ph = (ph + 1) % CYCLE.length;
            modeT = 0;
          }
          const s = CYCLE[ph][1];
          L = [s[0] as SignalColor, s[1] as SignalColor, s[2] as SignalColor];
          if (q) {
            hA = q.a;
            if (L.every((c, i) => (i === hA ? c === 'G' : c === 'R'))) goMode('hold');
            else goMode(L.some((c) => c !== 'R') ? 'yellow' : 'clear');
          }
        } else if (mode === 'yellow') {
          L = L.map((c) => (c === 'R' ? 'R' : 'Y')) as [SignalColor, SignalColor, SignalColor];
          if (modeT > 2.4) goMode('clear');
        } else if (mode === 'clear') {
          L = ['R', 'R', 'R'];
          if (modeT > 1.6) {
            if (q) {
              hA = q.a;
              goMode('hold');
            } else goMode('out');
          }
        } else if (mode === 'hold') {
          L = only(hA, 'G');
          if (!q) goMode('release');
          else if (q.a !== hA) goMode('swap');
        } else if (mode === 'swap') {
          L = only(hA, 'Y');
          if (modeT > 1.5) {
            if (q) {
              hA = q.a;
              goMode('hold');
            } else goMode('out');
          }
        } else if (mode === 'release') {
          L = only(hA, 'Y');
          if (modeT > 2.2) goMode('out');
        } else {
          L = ['R', 'R', 'R'];
          if (modeT > 1.6) {
            goMode('normal');
            ph = 0;
          }
        }
      }

      function placeVehicle(rig: VehicleRig, a: number, belok: number | null, s: number, off: number) {
        let x: number;
        let z: number;
        let [dx, dz] = DIR[a];
        if (belok === null || s <= -9) {
          [x, z] = lanePos(a, s, off);
        } else if (s < 9) {
          const P = lanePos(a, -9, off);
          const Q = lanePos(belok, 9, off);
          const k = (Q[0] - P[0]) * dx + (Q[1] - P[1]) * dz;
          const M: [number, number] = [P[0] + dx * k, P[1] + dz * k];
          const u = (s + 9) / 18;
          const w = 1 - u;
          x = w * w * P[0] + 2 * w * u * M[0] + u * u * Q[0];
          z = w * w * P[1] + 2 * w * u * M[1] + u * u * Q[1];
          dx = w * (M[0] - P[0]) + u * (Q[0] - M[0]);
          dz = w * (M[1] - P[1]) + u * (Q[1] - M[1]);
        } else {
          [x, z] = lanePos(belok, s, off);
          [dx, dz] = DIR[belok];
        }
        rig.group.position.set(x, 0, z);
        rig.group.rotation.y = Math.atan2(-dz, dx);
      }

      function allActiveVehicles() {
        return [...cars, ...ems.filter((e) => e.on)];
      }

      function moveEntity(
        v: { a: ApproachDirection; belok: number | null; s: number; v: number; off: number; len: number; rig: VehicleRig },
        dt: number,
        max: number,
        acc: number,
      ) {
        let lim = 1e9;
        if (v.s <= -9.5 - v.len / 2) {
          const c = L[v.a];
          const line = -9.5 - v.len / 2;
          if (c === 'R' || (c === 'Y' && line - v.s > 6)) lim = line;
        }
        const everyone = allActiveVehicles();
        for (const o of everyone) {
          if (o === v) continue;
          if (o.a === v.a && o.s > v.s && Math.abs(o.off - v.off) < 2.65) {
            lim = Math.min(lim, o.s - (o.len + v.len) / 2 - 2.2);
          }
        }
        const gap = Math.max(0, lim - v.s);
        v.v = v.v > max ? Math.max(max, v.v - 6 * dt) : Math.min(max, v.v + acc * dt);
        v.v = Math.min(v.v, Math.sqrt(12 * gap));
        v.s += Math.min(v.v * dt, gap);
        placeVehicle(v.rig, v.a, v.belok, v.s, v.off);
      }

      function pullOverCivilian(c: CarEntity, dt: number): boolean {
        const shouldPull =
          ems.some((e) => e.on && e.a === c.a && e.s > -185 && e.s < 85 && e.s < c.s + 25) &&
          (c.s < -10 || c.s > 16);
        c.rx = shouldPull ? Math.min(0.65, c.rx + dt) : 0;
        const activePull = c.rx >= 0.45;
        const everyone = allActiveVehicles();
        const clear = !everyone.some(
          (o) => o !== c && o.a === c.a && Math.abs(o.off - 3.1) < 2.6 && Math.abs(o.s - c.s) < (o.len + c.len) / 2 + 2.2,
        );
        const targetOff = activePull ? 7.4 : clear ? 3.1 : c.off;
        c.off += Math.max(-4.0 * dt, Math.min(4.0 * dt, targetOff - c.off));
        return activePull;
      }

      function captureVehiclePhoto(entity?: EmergencyEntity): {
        imageDataUrl: string;
        cameraLabel: string;
      } {
        const target = entity ?? ems.find((e) => e.on);
        const prevScissor = renderer.getScissorTest();
        const prevW = container!.clientWidth || 640;
        const prevH = container!.clientHeight || 360;

        const outCanvas = document.createElement('canvas');
        outCanvas.width = 480;
        outCanvas.height = 270;
        const ctx = outCanvas.getContext('2d')!;

        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, prevW, prevH);

        let cameraLabel = 'CAM-04 Ikhtisar Pertigaan Harapan Indah';
        if (target && target.on) {
          const [cx, cz] = lanePos(target.a, Math.max(-18, target.s + 20), 8.2);
          cctvCam.fov = 40;
          cctvCam.aspect = 16 / 9;
          cctvCam.updateProjectionMatrix();
          cctvCam.position.set(cx, 7.5, cz);
          cctvCam.lookAt(target.rig.group.position.x, 1.8, target.rig.group.position.z);
          renderer.render(scene, cctvCam);
          cameraLabel = APPROACH_CORRIDORS[target.a].camName;
        } else {
          renderer.render(scene, mainCam);
        }

        ctx.drawImage(renderer.domElement, 0, 0, 480, 270);

        // Stamp crisp ANPR CCTV metadata onto archived snapshot
        ctx.fillStyle = 'rgba(11, 17, 26, 0.78)';
        ctx.fillRect(0, 0, 480, 28);
        ctx.fillRect(0, 232, 480, 38);

        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(`TL-27 ${cameraLabel}`, 10, 18);
        const ts = formatTimeWIB(new Date());
        ctx.textAlign = 'right';
        ctx.fillText(`${ts} WIB`, 470, 18);
        ctx.textAlign = 'left';

        if (target) {
          ctx.fillStyle = '#22c55e';
          ctx.font = 'bold 13px monospace';
          ctx.fillText(`ANPR: ${target.plateNumber}  ·  ${target.type.toUpperCase()}`, 10, 250);
          ctx.fillStyle = '#cbd5e1';
          ctx.font = '11px monospace';
          ctx.fillText(
            `${(target.v * 3.6).toFixed(0)} km/jam  ·  ${target.originUnit.slice(0, 38)}`,
            10,
            264,
          );
          // Subtle green detection crosshair box
          ctx.strokeStyle = '#22c55e';
          ctx.lineWidth = 2;
          ctx.strokeRect(140, 68, 200, 130);
        } else {
          ctx.fillStyle = '#94a3b8';
          ctx.font = '12px monospace';
          ctx.fillText('Tangkapan manual kamera lalu lintas TL-27 Harapan Indah', 10, 255);
        }

        // Restore main view immediately
        renderer.setScissorTest(prevScissor);
        renderer.render(scene, mainCam);

        return { imageDataUrl: outCanvas.toDataURL('image/jpeg', 0.84), cameraLabel };
      }

      function buildTelemetry(e: EmergencyEntity): ActiveEmergencyTelemetry {
        const dist = -10 - e.s;
        const speedKmh = Math.max(0, e.v * 3.6);
        const eta = dist > 0 ? dist / Math.max(e.v, 6) : 0;
        const progress = THREE.MathUtils.clamp((e.s - e.spawnS) / (-10 - e.spawnS), 0, 1);
        return {
          id: e.id,
          type: e.type,
          plateNumber: e.plateNumber,
          originUnit: e.originUnit,
          direction: e.a,
          directionLabel: APPROACH_CORRIDORS[e.a].shortLabel,
          roadName: APPROACH_CORRIDORS[e.a].roadName,
          speedKmh: Math.round(speedKmh),
          distanceToStopLine: Math.round(dist),
          etaSeconds: Number(eta.toFixed(1)),
          gpsAccuracyM: Number((2.4 + Math.sin(T * 0.9 + e.a) * 0.9).toFixed(1)),
          progress,
          passed: dist < 0,
          approved: e.approved,
          hasPreemption: conn4G && isActive(e) && e.s > -Math.max(150, triggerRef.current),
          signalState: L[e.a],
          sCoordinate: e.s,
        };
      }

      // Pointer Orbit & Zoom controls
      const pointers = new Map<number, PointerEvent>();
      let pinchDist = 0;

      const onPointerDown = (e: PointerEvent) => {
        pointers.set(e.pointerId, e);
        container.setPointerCapture(e.pointerId);
        pinchDist = 0;
      };
      const onPointerUp = (e: PointerEvent) => {
        pointers.delete(e.pointerId);
        pinchDist = 0;
      };
      const onPointerMove = (e: PointerEvent) => {
        const prev = pointers.get(e.pointerId);
        if (!prev) return;
        pointers.set(e.pointerId, e);
        if (pointers.size === 1) {
          targetYaw -= (e.clientX - prev.clientX) * 0.008;
          targetPitch = THREE.MathUtils.clamp(targetPitch + (e.clientY - prev.clientY) * 0.006, 0.22, 1.45);
        } else if (pointers.size >= 2) {
          const vals = Array.from(pointers.values());
          const d = Math.hypot(vals[0].clientX - vals[1].clientX, vals[0].clientY - vals[1].clientY);
          if (pinchDist > 0) targetRad = THREE.MathUtils.clamp(targetRad * (pinchDist / d), 28, 320);
          pinchDist = d;
        }
      };
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        targetRad = THREE.MathUtils.clamp(targetRad * (e.deltaY > 0 ? 1.09 : 0.91), 28, 320);
      };

      container.addEventListener('pointerdown', onPointerDown);
      container.addEventListener('pointerup', onPointerUp);
      container.addEventListener('pointercancel', onPointerUp);
      container.addEventListener('pointermove', onPointerMove);
      container.addEventListener('wheel', onWheel, { passive: false });

      const resize = () => {
        const w = Math.max(100, container.clientWidth);
        const h = Math.max(100, container.clientHeight);
        renderer.setSize(w, h);
        mainCam.aspect = w / h;
        mainCam.updateProjectionMatrix();
      };
      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(container);
      resize();

      // Expose imperative methods
      apiRef.current = {
        dispatchEmergency: (type, direction, options) => {
          const e = ems.find((item) => item.type === type);
          if (!e) return null;
          if (!conn4G) {
            onLogRef.current(`Gagal memicu ${type}: koneksi 4G terputus`);
          }
          const pool = PLATE_POOL[type];
          const chosen = pool[plateCursor % pool.length];
          plateCursor++;

          const claimedPlate = options?.plateNumber?.trim().toUpperCase() || chosen.plate;
          const claimedOrigin = options?.originUnit?.trim() || chosen.origin;

          e.claimedPlate = claimedPlate;
          e.simulateMismatch = Boolean(options?.simulateMismatch);
          e.plateNumber = claimedPlate;
          e.originUnit = claimedOrigin;
          e.a = direction;
          e.belok = direction === 1 ? 0 : null;
          e.spawnS = -210;
          e.s = -210;
          e.v = e.max * 0.85;
          e.on = true;
          e.detectedLogged = false;
          e.rig.group.visible = true;
          e.rig.trailHistory = [];
          e.rig.trailMeshes?.forEach((m) => (m.visible = false));

          // Move obstructing cars slightly forward so the corridor feels dynamic
          cars
            .filter((c) => c.a === direction && c.s < -140)
            .forEach((c, idx) => {
              c.s = -125 + idx * 14;
              c.off = 3.1;
            });

          placeVehicle(e.rig, e.a, e.belok, e.s, e.off);

          // Automatically switch to follow camera on dispatch (as explicitly requested!)
          camMode = 'follow';
          setCameraModeState('follow');
          onCameraModeChangeRef.current?.('follow');
          targetRad = 52;
          targetPitch = 0.48;
          // Angle slightly behind the approaching corridor
          targetYaw = direction === 0 ? -Math.PI * 0.35 : direction === 1 ? Math.PI * 0.12 : Math.PI * 0.35;

          onLogRef.current(
            `[SOS] ${type} ${e.plateNumber} (${claimedOrigin}) menekan tombol kedaruratan di ${APPROACH_CORRIDORS[direction].roadName}`,
          );

          return { plateNumber: e.plateNumber, originUnit: e.originUnit };
        },
        setCameraMode: (m) => {
          camMode = m;
          setCameraModeState(m);
          onCameraModeChangeRef.current?.(m);
          if (m === 'free') {
            targetRad = 115;
            targetPitch = 0.68;
          }
        },
        toggleConn4G: () => {
          conn4G = !conn4G;
          onLogRef.current(
            conn4G ? 'Koneksi 4G pulih · sinkronisasi TL-27 aktif' : 'Koneksi 4G putus · lampu beralih ke siklus lokal',
          );
          return conn4G;
        },
        approveAllUnits: () => {
          ems.forEach((e) => (e.approved = true));
          onLogRef.current('Semua sertifikat unit darurat terverifikasi & disetujui');
        },
        resetSimulation: () => {
          ems.forEach((e) => {
            e.on = false;
            e.rig.group.visible = false;
            e.rig.trailMeshes?.forEach((m) => (m.visible = false));
            e.rig.trailHistory = [];
          });
          goMode('normal');
          camMode = 'free';
          setCameraModeState('free');
          onCameraModeChangeRef.current?.('free');
          targetYaw = 0.72;
          targetPitch = 0.68;
          targetRad = 115;
          setJourney(null);
          onLogRef.current('Simulasi TL-27 direset ke kondisi normal');
        },
        captureFrame: () => {
          const active = ems.find((e) => e.on);
          const { imageDataUrl, cameraLabel } = captureVehiclePhoto(active);
          return {
            imageDataUrl,
            cameraLabel,
            active: active ? buildTelemetry(active) : undefined,
          };
        },
      };

      // Animation loop (with software WebGL pacing)
      let frameId = 0;
      let lastNow = performance.now();
      let T = 0;
      let lastTelemetryAt = 0;
      let trailTick = 0;

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl.fenceSync) {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 6);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 6);
      }

      const tick = () => {
        if (disposed) return;
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.004, (now - lastNow) / 1000));
        lastNow = now;
        T += dt;
        trailTick += dt;

        updateControl(dt);

        // Update civilian traffic
        for (const c of cars) {
          const pulled = pullOverCivilian(c, dt);
          moveEntity(c, dt, pulled ? (c.off < 7.1 ? 2.4 : 0.3) : c.sp, 4.2);
          if (c.s > 220) {
            const minS = Math.min(
              -150,
              ...cars.filter((o) => o.a === c.a && o !== c).map((o) => o.s - 24),
            );
            c.s = minS;
            c.off = 3.1;
          }
        }

        // Update emergency vehicles & siren trails
        for (const e of ems) {
          if (!e.on) {
            e.rig.trailMeshes?.forEach((m) => (m.visible = false));
            continue;
          }

          let maxV = e.max;
          const fire = ems[0];
          if (
            e !== fire &&
            fire.on &&
            fire.s < 14 &&
            e.a !== fire.a &&
            e.s < -10 &&
            getPreemptionTarget(Math.max(150, triggerRef.current)) === fire
          ) {
            const w = (14 - fire.s) / Math.max(fire.v, 8) + 2.2;
            maxV = Math.max(Math.min(e.max, Math.max(4, (-14 - e.s) / w)), e.v - 10 * dt);
          }

          moveEntity(e, dt, maxV, 7.5);

          // Flash red/blue siren bar + dynamic point light
          const flash = (T * 6.5) % 2 < 1;
          if (e.rig.sirenRed) {
            (e.rig.sirenRed.material as THREE.MeshBasicMaterial).color.setHex(flash ? 0xff1e2d : 0x551118);
          }
          if (e.rig.sirenBlue) {
            (e.rig.sirenBlue.material as THREE.MeshBasicMaterial).color.setHex(flash ? 0x102854 : 0x3b82f6);
          }
          if (e.rig.sirenLight) {
            e.rig.sirenLight.color.setHex(flash ? 0xff2233 : 0x2563eb);
            e.rig.sirenLight.intensity = 7.5;
          }

          // Update siren light trail segments
          if (e.rig.trailHistory && e.rig.trailMeshes) {
            if (trailTick >= 0.06) {
              e.rig.trailHistory.unshift({
                x: e.rig.group.position.x,
                z: e.rig.group.position.z,
                t: T,
              });
              if (e.rig.trailHistory.length > e.rig.trailMeshes.length) {
                e.rig.trailHistory.pop();
              }
            }
            const rotY = e.rig.group.rotation.y;
            e.rig.trailMeshes.forEach((seg, idx) => {
              const pt = e.rig.trailHistory![idx];
              if (!pt || idx === 0) {
                seg.visible = false;
                return;
              }
              seg.visible = true;
              const ageRatio = 1 - idx / e.rig.trailMeshes!.length;
              seg.position.set(pt.x, 1.85 + ageRatio * 0.4, pt.z);
              seg.rotation.y = rotY;
              const mat = seg.material as THREE.MeshBasicMaterial;
              mat.opacity = ageRatio * 0.52;
              seg.scale.set(1, 0.8 + ageRatio * 0.4, 0.85 + (1 - ageRatio) * 1.1);
            });
          }

          // Auto-record CCTV snapshot when vehicle enters camera detection zone
          if (!e.detectedLogged && e.s > -165 && e.s < 20) {
            e.detectedLogged = true;
            // If testing mismatch anomaly, alter the camera-read plate cleanly
            const originalPlate = e.plateNumber;
            const cameraReadPlate = e.simulateMismatch
              ? `${originalPlate.replace(/[A-Z0-9]$/, '')}${originalPlate.endsWith('Z') ? 'X' : 'Z'}`
              : originalPlate;
            const isVerifiedMatch = cameraReadPlate === e.claimedPlate;
            if (e.simulateMismatch) {
              e.plateNumber = cameraReadPlate;
            }
            const { imageDataUrl, cameraLabel } = captureVehiclePhoto(e);
            if (e.simulateMismatch) {
              e.plateNumber = originalPlate;
            }
            const nowDate = new Date();
            const record: DetectionRecord = {
              id: `DET-${Date.now().toString(36).toUpperCase()}`,
              timestamp: nowDate.toISOString(),
              timeDisplay: formatTimeWIB(nowDate),
              intersectionId: HARAPAN_INDAH_ID,
              intersectionName: 'Pertigaan Harapan Indah',
              cameraLabel,
              source: 'CCTV Simulasi 3D',
              vehicleType: e.type,
              plateNumber: cameraReadPlate,
              claimedPlate: e.claimedPlate,
              verificationStatus: isVerifiedMatch ? 'sah' : 'anomali',
              originUnit: e.originUnit,
              directionLabel: `${APPROACH_CORRIDORS[e.a].shortLabel} (${APPROACH_CORRIDORS[e.a].roadName})`,
              speedKmh: Math.round(e.v * 3.6),
              confidence: Math.min(99, Math.round(94 + Math.sin(T + e.a) * 3.5)),
              gpsAccuracyM: Number((2.2 + Math.abs(Math.sin(T * 0.8))).toFixed(1)),
              signalAction: conn4G
                ? `Hijau prioritas arah ${APPROACH_CORRIDORS[e.a].shortLabel}`
                : 'Mode lokal (4G putus)',
              imageDataUrl,
              notes: isVerifiedMatch
                ? `Verifikasi SAH: plat kamera (${cameraReadPlate}) cocok dengan sinyal alat kendaraan (${e.claimedPlate}).`
                : `ANOMALI: plat kamera (${cameraReadPlate}) TIDAK cocok dengan sinyal alat (${e.claimedPlate})!`,
            };
            onDetectedRef.current(record);
            onLogRef.current(
              isVerifiedMatch
                ? `[SAH] Verifikasi kamera cocok: ${cameraReadPlate} (${e.type}) oleh ${cameraLabel}`
                : `[ANOMALI] Plat kamera ${cameraReadPlate} tidak cocok dengan sinyal ${e.claimedPlate}!`,
            );
          }

          if (e.s > 210) {
            e.on = false;
            e.rig.group.visible = false;
            e.rig.trailMeshes?.forEach((m) => (m.visible = false));
            e.rig.trailHistory = [];
            onLogRef.current(`${e.type} ${e.plateNumber} telah melewati koridor TL-27`);
          }
        }
        if (trailTick >= 0.06) trailTick = 0;

        // Traffic lights color update
        lamps.forEach((group, a) => {
          group.forEach((bulb, idx) => {
            const code = 'RYG'[idx] as SignalColor;
            (bulb.material as THREE.MeshBasicMaterial).color.setHex(
              code === L[a] ? LIGHT_HEX[code] : 0x262c35,
            );
          });
        });

        // GPS link line to TL-27 receiver
        const activeTarget = conn4G ? getPreemptionTarget(Math.max(150, triggerRef.current)) : undefined;
        linkLine.visible = Boolean(activeTarget);
        rxRing.visible = Boolean(activeTarget);
        if (activeTarget) {
          const posAttr = linkLine.geometry.attributes.position as THREE.BufferAttribute;
          posAttr.setXYZ(0, activeTarget.rig.group.position.x, 3.8, activeTarget.rig.group.position.z);
          const [lx, lz] = lanePos(activeTarget.a, -10, 10.5);
          posAttr.setXYZ(1, lx, 10.4, lz);
          posAttr.needsUpdate = true;
          rxRing.position.set(lx, 0.28, lz);
          const pulse = 1 + 0.35 * Math.sin(T * 5);
          rxRing.scale.set(pulse, pulse, 1);
        }

        // Smooth damped camera tracking (follow active vehicle or free orbit)
        const followEntity = camMode === 'follow' ? ems.find((e) => e.on) : undefined;
        yaw = THREE.MathUtils.damp(yaw, targetYaw, 6, dt);
        pitch = THREE.MathUtils.damp(pitch, targetPitch, 6, dt);
        rad = THREE.MathUtils.damp(rad, targetRad, 5, dt);

        if (followEntity) {
          _targetPos.set(
            followEntity.rig.group.position.x,
            1.6,
            followEntity.rig.group.position.z,
          );
          const followR = Math.min(rad, 58);
          _camGoal.set(
            _targetPos.x + followR * Math.cos(pitch) * Math.sin(yaw),
            Math.max(6, followR * Math.sin(pitch)),
            _targetPos.z + followR * Math.cos(pitch) * Math.cos(yaw),
          );
        } else {
          _targetPos.set(0, 0.5, -2);
          _camGoal.set(
            rad * Math.cos(pitch) * Math.sin(yaw),
            Math.max(8, rad * Math.sin(pitch)),
            rad * Math.cos(pitch) * Math.cos(yaw),
          );
        }
        _camCurrent.lerp(_camGoal, 1 - Math.exp(-5.5 * dt));
        _lookCurrent.lerp(_targetPos, 1 - Math.exp(-6.5 * dt));
        mainCam.position.copy(_camCurrent);
        mainCam.lookAt(_lookCurrent);

        const W = Math.max(100, container.clientWidth);
        const H = Math.max(100, container.clientHeight);

        // Render main viewport or 4-quad CCTV grid
        if (camMode === 'quad') {
          pipLabelRefs.current.forEach((el) => {
            if (el) el.style.display = 'none';
          });
          bboxRefs.current.forEach((el) => {
            if (el) el.style.display = 'none';
          });
          const qw = Math.floor(W / 2);
          const qh = Math.floor(H / 2);
          const clockStr = formatTimeWIB(new Date());
          renderer.setScissorTest(true);
          cctvCam.fov = 52;
          cctvCam.aspect = qw / qh;
          cctvCam.updateProjectionMatrix();

          for (let i = 0; i < 4; i++) {
            if (i < 3) {
              const [cx, cz] = lanePos(i, -8, 11.2);
              const [tx, tz] = lanePos(i, -48, 0);
              cctvCam.position.set(cx, 12.5, cz);
              cctvCam.lookAt(tx, 1, tz);
            } else {
              cctvCam.position.set(0, 115, 28);
              cctvCam.lookAt(0, 0, -8);
            }
            const vx = (i % 2) * qw;
            const vy = i > 1 ? 0 : qh;
            renderer.setViewport(vx, vy, qw, qh);
            renderer.setScissor(vx, vy, qw, qh);
            renderer.render(scene, cctvCam);

            const lbl = quadLabelRefs.current[i];
            if (lbl) {
              const matches = ems.filter(
                (e) => e.on && e.s > -170 && e.s < 85 && (i === 3 || e.a === i),
              );
              const qCount = i < 3 ? cars.filter((c) => c.a === i && c.s > -110 && c.s < -9).length : 0;
              lbl.style.display = 'flex';
              lbl.style.borderColor = matches.length > 0 ? '#22c55e' : 'rgba(148,163,184,0.3)';
              const lightText = i < 3 ? ({ R: 'MERAH', Y: 'KUNING', G: 'HIJAU' }[L[i]]) : '';
              lbl.textContent =
                (i < 3
                  ? `CAM-0${i + 1} ${APPROACH_CORRIDORS[i as ApproachDirection].shortLabel}`
                  : 'CAM-04 Ikhtisar Atas') +
                ` · ${clockStr}` +
                (i < 3 ? ` · Antre ${qCount} · ${lightText}` : '') +
                (matches.length > 0
                  ? `  |  DARURAT: ${matches.map((m) => `${m.type} ${m.plateNumber} ${(m.v * 3.6).toFixed(0)} km/jam`).join(', ')}`
                  : '');
            }
          }
        } else {
          quadLabelRefs.current.forEach((el) => {
            if (el) el.style.display = 'none';
          });
          renderer.setScissorTest(false);
          renderer.setViewport(0, 0, W, H);
          renderer.render(scene, mainCam);

          // Update projected 2D ANPR detection bounding box over active emergency vehicles
          let boxIdx = 0;
          for (const e of ems) {
            const boxEl = bboxRefs.current[boxIdx];
            if (!boxEl) continue;
            if (!e.on) {
              boxEl.style.display = 'none';
              boxIdx++;
              continue;
            }
            _projVec.set(
              e.rig.group.position.x,
              e.rig.bodyHeight * 0.65,
              e.rig.group.position.z,
            );
            _projVec.project(mainCam);
            if (_projVec.z >= -1 && _projVec.z <= 1) {
              const sx = (_projVec.x * 0.5 + 0.5) * W;
              const sy = (-_projVec.y * 0.5 + 0.5) * H;
              if (sx > -40 && sx < W + 40 && sy > -40 && sy < H + 40) {
                boxEl.style.display = 'block';
                boxEl.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -62%)`;
                const dist = -10 - e.s;
                const distTxt = dist >= 0 ? `${Math.round(dist)} m` : `Lewat ${Math.abs(Math.round(dist))} m`;
                const tag = boxEl.firstElementChild as HTMLElement | null;
                if (tag) {
                  tag.textContent = `${e.type.toUpperCase()} · ${e.plateNumber} · ${(e.v * 3.6).toFixed(0)} km/jam · ${distTxt}`;
                }
              } else {
                boxEl.style.display = 'none';
              }
            } else {
              boxEl.style.display = 'none';
            }
            boxIdx++;
          }

          // Render crisp PiP CCTV corner feed for approaching emergency vehicles
          const pipW = Math.round(Math.min(220, W * 0.34));
          const pipH = Math.round(pipW / 1.6);
          let pipCount = 0;
          pipLabelRefs.current.forEach((el) => {
            if (el) el.style.display = 'none';
          });
          cctvCam.fov = 34;
          cctvCam.aspect = 1.6;
          cctvCam.updateProjectionMatrix();

          for (const e of ems) {
            if (!e.on || e.s < -180 || e.s > 85 || pipCount >= 2) continue;
            const topPx = 54 + pipCount * (pipH + 10);
            const labelEl = pipLabelRefs.current[pipCount];
            if (labelEl) {
              labelEl.style.display = 'flex';
              labelEl.style.top = `${topPx}px`;
              labelEl.style.width = `${pipW}px`;
              labelEl.style.height = `${pipH}px`;
              const caption = labelEl.firstElementChild as HTMLElement | null;
              if (caption) {
                caption.textContent = `CCTV ${APPROACH_CORRIDORS[e.a].shortLabel}: ${e.plateNumber} · ${(e.v * 3.6).toFixed(0)} km/jam`;
              }
            }
            const [cx, cz] = lanePos(e.a, -6, 9.5);
            cctvCam.position.set(cx, 12.5, cz);
            cctvCam.lookAt(e.rig.group.position.x, 1.8, e.rig.group.position.z);
            renderer.setScissorTest(true);
            renderer.setScissor(W - pipW - 12, H - topPx - pipH, pipW, pipH);
            renderer.setViewport(W - pipW - 12, H - topPx - pipH, pipW, pipH);
            renderer.render(scene, cctvCam);
            pipCount++;
          }
          renderer.setScissorTest(false);
        }

        // Throttled telemetry broadcast to React UI & Leaflet map (~10 Hz)
        if (now - lastTelemetryAt >= 100) {
          lastTelemetryAt = now;
          const activeList = ems.filter((e) => e.on).map(buildTelemetry);
          const qCounts: [number, number, number] = [
            cars.filter((c) => c.a === 0 && c.s > -110 && c.s < -9).length,
            cars.filter((c) => c.a === 1 && c.s > -110 && c.s < -9).length,
            cars.filter((c) => c.a === 2 && c.s > -110 && c.s < -9).length,
          ];
          setJourney(activeList[0] ?? null);
          onTelemetryRef.current({
            mode,
            modeLabel: MODE_LABELS[mode] + (mode === 'hold' ? APPROACH_CORRIDORS[hA as ApproachDirection].shortLabel : ''),
            activeDirection: hA,
            lights: [...L] as [SignalColor, SignalColor, SignalColor],
            queueCounts: qCounts,
            activeVehicles: activeList,
            conn4G,
            triggerDistance: triggerRef.current,
            simTime: T,
            cameraMode: camMode,
          });
        }

        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = requestAnimationFrame(tick);
        }
      };

      frameId = requestAnimationFrame(tick);

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        resizeObserver.disconnect();
        container.removeEventListener('pointerdown', onPointerDown);
        container.removeEventListener('pointerup', onPointerUp);
        container.removeEventListener('pointercancel', onPointerUp);
        container.removeEventListener('pointermove', onPointerMove);
        container.removeEventListener('wheel', onWheel);
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
        envTex.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    }, []);

    const JourneyIcon =
      journey?.type === 'Damkar'
        ? Flame
        : journey?.type === 'Polisi'
          ? Siren
          : Ambulance;

    return (
      <div className="flex flex-col h-full bg-[#111A26] border border-[#1E2B3D] rounded-xl overflow-hidden">
        {/* Compact simulation viewport header */}
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[#1E2B3D] bg-[#0E1621]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-100 truncate">
                Simulasi 3D Pertigaan Harapan Indah
              </h2>
              <span className="text-xs font-mono text-sky-400 tabular-nums shrink-0">
                TL-27
              </span>
            </div>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              {signalBanner.label} · Dekat Halte Harapan Indah
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                apiRef.current?.setCameraMode(cameraMode === 'follow' ? 'free' : 'follow')
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                cameraMode === 'follow'
                  ? 'bg-sky-500/15 border-sky-400/60 text-sky-300'
                  : 'bg-[#162130] border-[#26364D] text-slate-300 hover:text-white hover:border-slate-500'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              {cameraMode === 'follow' ? 'Kamera: Bebas' : 'Kamera: Ikuti'}
            </button>

            <button
              type="button"
              onClick={() =>
                apiRef.current?.setCameraMode(cameraMode === 'quad' ? 'free' : 'quad')
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                cameraMode === 'quad'
                  ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300'
                  : 'bg-[#162130] border-[#26364D] text-slate-300 hover:text-white hover:border-slate-500'
              }`}
            >
              {cameraMode === 'quad' ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <Grid2x2 className="w-3.5 h-3.5" />
              )}
              {cameraMode === 'quad' ? 'Tutup 4 CCTV' : 'Layar 4 CCTV'}
            </button>
          </div>
        </div>

        {/* Dedicated 3D WebGL mount container */}
        <div
          ref={mountRef}
          className="relative flex-1 min-h-[340px] lg:min-h-[410px] w-full bg-[#0D1520] cursor-grab active:cursor-grabbing select-none overflow-hidden touch-none"
        >
          {webglError && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0B111A] p-6 text-center">
              <div className="max-w-sm">
                <ShieldAlert className="w-8 h-8 text-amber-400 mx-auto mb-2" />
                <p className="text-sm text-slate-200">{webglError}</p>
              </div>
            </div>
          )}

          {/* Subtle top-left camera hint */}
          <div className="pointer-events-none absolute top-3 left-3 z-10 px-2.5 py-1 rounded bg-[#0B111A]/85 border border-[#26364D] text-[11px] text-slate-300 font-mono">
            {cameraMode === 'quad'
              ? 'Tampilan 4 Kanal CCTV TL-27'
              : cameraMode === 'follow'
                ? 'Mengikuti Kendaraan Darurat · Geser untuk putar'
                : 'Tampilan Bebas · Geser putar, gulir zoom'}
          </div>

          {/* Floating camera mode reset pill button inside canvas corner when following */}
          {cameraMode === 'follow' && (
            <button
              type="button"
              onClick={() => apiRef.current?.setCameraMode('free')}
              className="absolute bottom-3 right-3 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#0B111A]/90 border border-sky-400/50 text-sky-200 hover:bg-[#162130] transition-colors cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              Kembali ke Tampilan Bebas
            </button>
          )}

          {/* Projected 2D ANPR Detection Boxes (direct DOM updates, zero React re-renders) */}
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              ref={(el) => {
                bboxRefs.current[idx] = el;
              }}
              style={{ display: 'none', left: 0, top: 0 }}
              className="pointer-events-none absolute z-10 w-24 h-16 border-2 border-emerald-400 rounded-[2px] shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
            >
              <span className="absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap px-1.5 py-0.5 bg-[#0B111A]/95 border border-emerald-400/80 text-emerald-300 font-mono text-[10px] font-semibold tracking-tight tabular-nums rounded-[2px]">
                DARURAT
              </span>
            </div>
          ))}

          {/* PiP CCTV Corner Frame Overlays */}
          {[0, 1].map((idx) => (
            <div
              key={idx}
              ref={(el) => {
                pipLabelRefs.current[idx] = el;
              }}
              style={{ display: 'none', right: '12px' }}
              className="pointer-events-none absolute z-10 border-2 border-emerald-400 items-end justify-start overflow-hidden rounded-[2px]"
            >
              <span className="w-full bg-[#0B111A]/85 px-1.5 py-0.5 text-[10px] font-mono text-emerald-300 truncate tabular-nums">
                CCTV
              </span>
            </div>
          ))}

          {/* Quad CCTV Overlay Frames */}
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              ref={(el) => {
                quadLabelRefs.current[idx] = el;
              }}
              style={{
                display: 'none',
                left: `${(idx % 2) * 50}%`,
                top: `${idx > 1 ? 50 : 0}%`,
                width: '50%',
                height: '50%',
              }}
              className="pointer-events-none absolute z-10 border border-slate-400/30 items-start justify-start p-2 text-[11px] font-mono text-slate-100 bg-transparent [text-shadow:0_1px_3px_#000]"
            />
          ))}
        </div>

        {/* Bilah Perjalanan (Journey Progress Scanner Bar) right below the simulation */}
        <div className="px-4 py-3 border-t border-[#1E2B3D] bg-[#0E1621]">
          {journey ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <JourneyIcon
                    className={`w-4 h-4 shrink-0 ${
                      journey.type === 'Damkar'
                        ? 'text-red-400'
                        : journey.type === 'Polisi'
                          ? 'text-sky-400'
                          : 'text-emerald-400'
                    }`}
                  />
                  <span className="font-semibold text-slate-100">{journey.type}</span>
                  <span className="text-slate-500">·</span>
                  <span className="font-mono font-semibold text-amber-300 tracking-wide">
                    {journey.plateNumber}
                  </span>
                  <span className="text-slate-500 hidden sm:inline">·</span>
                  <span className="text-slate-400 truncate hidden sm:inline">
                    {journey.directionLabel} ({journey.roadName})
                  </span>
                </div>

                <div className="flex items-center gap-4 font-mono tabular-nums text-xs">
                  <span className="text-slate-300">
                    Sisa{' '}
                    <strong className="text-white font-semibold">
                      {journey.distanceToStopLine >= 0
                        ? `${journey.distanceToStopLine} m`
                        : `Lewat ${Math.abs(journey.distanceToStopLine)} m`}
                    </strong>
                  </span>
                  <span className="text-slate-300">
                    ETA{' '}
                    <strong className="text-sky-300 font-semibold">
                      {journey.distanceToStopLine >= 0 ? `${journey.etaSeconds.toFixed(1)} dtk` : 'Tiba'}
                    </strong>
                  </span>
                  <span className="text-slate-300">
                    <strong className="text-emerald-300 font-semibold">
                      {journey.speedKmh}
                    </strong>{' '}
                    km/jam
                  </span>
                </div>
              </div>

              {/* Progress scanner track */}
              <div className="relative h-6 flex items-center">
                <div className="w-full h-1.5 bg-[#1B2738] rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-100 ${
                      journey.type === 'Damkar'
                        ? 'bg-red-500'
                        : journey.type === 'Polisi'
                          ? 'bg-sky-500'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.round(journey.progress * 100)}%` }}
                  />
                </div>

                {/* Moving vehicle indicator */}
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-[#0B111A] border-2 border-white flex items-center justify-center shadow"
                  style={{ left: `${Math.min(97, Math.max(3, journey.progress * 100))}%` }}
                >
                  <JourneyIcon className="w-3.5 h-3.5 text-white" />
                </div>

                {/* TL-27 Destination Marker */}
                <div className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center gap-1 pl-2 bg-[#0E1621]">
                  <MapPin className="w-3.5 h-3.5 text-sky-400" />
                  <span className="text-[11px] font-mono font-semibold text-sky-300">
                    TL-27
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                <span className="inline-flex items-center gap-1">
                  <Radio className="w-3 h-3 text-cyan-400" />
                  GPS ±{journey.gpsAccuracyM} m · {journey.hasPreemption ? 'Sinyal Prioritas Aktif' : 'Menunggu Jangkauan'}
                </span>
                <span>
                  Lampu TL-27:{' '}
                  <strong
                    className={
                      journey.signalState === 'G'
                        ? 'text-emerald-400'
                        : journey.signalState === 'Y'
                          ? 'text-amber-400'
                          : 'text-red-400'
                    }
                  >
                    {journey.signalState === 'G'
                      ? 'HIJAU'
                      : journey.signalState === 'Y'
                        ? 'KUNING'
                        : 'MERAH'}
                  </strong>
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between text-xs text-slate-400 py-1">
              <span>
                Bilah perjalanan siaga. Tekan <strong className="text-slate-200">Picu Kendaraan Darurat</strong> untuk melacak pergerakan menuju TL-27.
              </span>
              <span className="font-mono text-[11px] text-slate-500 hidden sm:inline tabular-nums">
                TL-27 · -6.19125, 106.97180
              </span>
            </div>
          )}
        </div>
      </div>
    );
  },
);
