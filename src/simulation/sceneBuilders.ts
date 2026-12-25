import * as THREE from 'three';
import type { EmergencyVehicleType } from '../types';

export interface VehicleRig {
  group: THREE.Group;
  sirenRed?: THREE.Mesh;
  sirenBlue?: THREE.Mesh;
  sirenLight?: THREE.PointLight;
  headlightLeft?: THREE.Mesh;
  headlightRight?: THREE.Mesh;
  plateSprite?: THREE.Sprite;
  trailMeshes?: THREE.Mesh[];
  trailHistory?: Array<{ x: number; z: number; t: number }>;
  bodyHeight: number;
  length: number;
}

export function createAsphaltTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2d333b';
  ctx.fillRect(0, 0, size, size);

  // Subtle asphalt aggregate speckles
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 34 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Slight tire wear bands
  ctx.fillStyle = 'rgba(18, 22, 27, 0.24)';
  ctx.fillRect(0, size * 0.22, size, size * 0.14);
  ctx.fillRect(0, size * 0.64, size, size * 0.14);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 1);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createBuildingFacadeTexture(
  baseHex: string,
  accentHex: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  // Horizontal slab bands
  ctx.fillStyle = accentHex;
  for (let y = 0; y < h; y += 32) {
    ctx.fillRect(0, y, w, 4);
  }

  // Windows grid
  for (let y = 10; y < h - 10; y += 32) {
    for (let x = 10; x < w - 10; x += 28) {
      const lit = Math.random() > 0.62;
      ctx.fillStyle = lit ? '#fde68a' : '#1e293b';
      ctx.fillRect(x, y, 18, 16);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x, y, 18, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createSignTexture(
  title: string,
  subtitle: string,
  bgColor = '#0b6b45',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 40px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(title, 256, subtitle ? 50 : 66);

  if (subtitle) {
    ctx.fillStyle = '#d1fae5';
    ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(subtitle, 256, 92);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#2d3c2d';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 2000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const g = 52 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgb(${g - 10}, ${g + 6}, ${g - 12})`;
    ctx.fillRect(x, y, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(30, 30);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  color: number,
  x: number,
  y: number,
  z: number,
  opts?: {
    roughness?: number;
    metalness?: number;
    emissive?: number;
    emissiveIntensity?: number;
    castShadow?: boolean;
    receiveShadow?: boolean;
  },
): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: opts?.roughness ?? 0.65,
    metalness: opts?.metalness ?? 0.1,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = opts?.castShadow ?? false;
  mesh.receiveShadow = opts?.receiveShadow ?? true;
  parent.add(mesh);
  return mesh;
}

function addWheel(parent: THREE.Object3D, x: number, z: number, radius = 0.56): void {
  const tireGeo = new THREE.CylinderGeometry(radius, radius, 0.36, 12);
  tireGeo.rotateX(Math.PI / 2);
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x15181c,
    roughness: 0.9,
    metalness: 0.05,
  });
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.position.set(x, radius, z);
  parent.add(tire);

  const rimGeo = new THREE.CylinderGeometry(radius * 0.55, radius * 0.55, 0.4, 8);
  rimGeo.rotateX(Math.PI / 2);
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.3,
    metalness: 0.85,
  });
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.position.set(x, radius, z);
  parent.add(rim);
}

function addHeadlightBeams(group: THREE.Group, frontX: number): { left: THREE.Mesh; right: THREE.Mesh } {
  const coneGeo = new THREE.ConeGeometry(2.6, 18, 12, 1, true);
  coneGeo.rotateZ(-Math.PI / 2);
  coneGeo.translate(9, 0, 0);

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfff3c4,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const left = new THREE.Mesh(coneGeo, beamMat);
  left.position.set(frontX, 0.9, -0.82);
  group.add(left);

  const right = new THREE.Mesh(coneGeo, beamMat);
  right.position.set(frontX, 0.9, 0.82);
  group.add(right);

  return { left, right };
}

export function createVehicleRig(
  type: 'car' | EmergencyVehicleType,
  bodyColor: number,
  scene: THREE.Scene,
  includeShadows: boolean,
): VehicleRig {
  const group = new THREE.Group();
  const isFire = type === 'Damkar';
  const isAmb = type === 'Ambulans';
  const isPolice = type === 'Polisi';
  const isEmergency = isFire || isAmb || isPolice;
  const length = isFire ? 9.0 : isAmb ? 6.2 : isPolice ? 5.0 : 4.4;

  // Ground contact shadow plane
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(length * 1.15, 3.4),
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    }),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.14;
  group.add(shadowPlane);

  if (isFire) {
    // Primary chassis
    addBox(group, 8.8, 1.4, 2.65, 0xb91c1c, 0, 1.25, 0, {
      roughness: 0.32,
      metalness: 0.25,
      castShadow: includeShadows,
    });
    // High-vis yellow stripe
    addBox(group, 8.88, 0.28, 2.7, 0xfacc15, 0, 1.05, 0, { roughness: 0.45 });
    // Rear equipment box
    addBox(group, 5.4, 1.65, 2.6, 0xdc2626, -1.6, 2.55, 0, {
      roughness: 0.35,
      metalness: 0.2,
      castShadow: includeShadows,
    });
    // Aluminum roller shutters
    addBox(group, 1.4, 1.1, 2.64, 0x94a3b8, -3.1, 2.35, 0, { roughness: 0.35, metalness: 0.78 });
    addBox(group, 1.4, 1.1, 2.64, 0x94a3b8, -0.3, 2.35, 0, { roughness: 0.35, metalness: 0.78 });
    // Crew cab
    addBox(group, 2.6, 1.75, 2.6, 0xb91c1c, 3.0, 2.6, 0, {
      roughness: 0.28,
      metalness: 0.28,
      castShadow: includeShadows,
    });
    // Windshield
    addBox(group, 0.14, 0.85, 2.32, 0xbae6fd, 4.3, 2.85, 0, {
      roughness: 0.08,
      metalness: 0.85,
    });
    // Side windows
    addBox(group, 1.9, 0.75, 2.66, 0x1e293b, 3.05, 2.85, 0, { roughness: 0.12, metalness: 0.75 });
    // Chrome roof ladder
    for (const z of [-0.65, 0.65]) {
      addBox(group, 5.8, 0.16, 0.16, 0xe2e8f0, -1.2, 3.55, z, { roughness: 0.25, metalness: 0.9 });
    }
    for (let x = -3.8; x <= 1.3; x += 0.65) {
      addBox(group, 0.1, 0.1, 1.32, 0xe2e8f0, x, 3.55, 0, { roughness: 0.25, metalness: 0.9 });
    }
    // Wheels (3 axles)
    addWheel(group, 2.85, -1.32);
    addWheel(group, 2.85, 1.32);
    addWheel(group, -1.35, -1.32);
    addWheel(group, -1.35, 1.32);
    addWheel(group, -3.05, -1.32);
    addWheel(group, -3.05, 1.32);
  } else if (isAmb) {
    // Ambulance van body
    addBox(group, 6.1, 1.35, 2.55, 0xf8fafc, 0, 1.25, 0, {
      roughness: 0.28,
      metalness: 0.15,
      castShadow: includeShadows,
    });
    // Upper cabin box
    addBox(group, 4.3, 1.35, 2.45, 0xf8fafc, -0.82, 2.48, 0, {
      roughness: 0.25,
      metalness: 0.12,
      castShadow: includeShadows,
    });
    // Red emergency stripe
    addBox(group, 6.16, 0.34, 2.6, 0xdc2626, 0, 1.35, 0, { roughness: 0.38 });
    // Red cross accents on sides
    addBox(group, 0.9, 0.24, 2.52, 0xdc2626, -1.1, 2.52, 0, { roughness: 0.35 });
    addBox(group, 0.24, 0.9, 2.52, 0xdc2626, -1.1, 2.52, 0, { roughness: 0.35 });
    // Front hood + windshield
    addBox(group, 1.45, 1.05, 2.38, 0xe2e8f0, 2.0, 2.25, 0, { roughness: 0.2, metalness: 0.3 });
    addBox(group, 0.15, 0.85, 2.22, 0x7dd3fc, 2.7, 2.28, 0, { roughness: 0.08, metalness: 0.85 });
    // Roof AC unit
    addBox(group, 1.1, 0.32, 1.3, 0xcbd5e1, -1.4, 3.28, 0, { roughness: 0.5, metalness: 0.3 });
    // Wheels
    addWheel(group, 2.0, -1.28);
    addWheel(group, 2.0, 1.28);
    addWheel(group, -1.95, -1.28);
    addWheel(group, -1.95, 1.28);
  } else if (isPolice) {
    // Sleek Patwal Sedan
    addBox(group, 4.95, 0.95, 2.35, 0x0f172a, 0, 1.02, 0, {
      roughness: 0.22,
      metalness: 0.6,
      castShadow: includeShadows,
    });
    // White patrol doors
    addBox(group, 2.15, 0.88, 2.4, 0xf1f5f9, -0.05, 1.04, 0, { roughness: 0.25, metalness: 0.35 });
    // Blue stripe
    addBox(group, 5.0, 0.18, 2.42, 0x2563eb, 0, 1.0, 0, { roughness: 0.32 });
    // Cabin greenhouse
    addBox(group, 2.5, 0.78, 2.08, 0x0f172a, -0.22, 1.82, 0, {
      roughness: 0.15,
      metalness: 0.7,
      castShadow: includeShadows,
    });
    // Tinted glass
    addBox(group, 2.56, 0.56, 2.12, 0x38bdf8, -0.22, 1.82, 0, { roughness: 0.08, metalness: 0.85 });
    // Rear spoiler
    addBox(group, 0.32, 0.14, 2.1, 0x1e293b, -2.28, 1.62, 0, { roughness: 0.3, metalness: 0.6 });
    addWheel(group, 1.55, -1.18, 0.5);
    addWheel(group, 1.55, 1.18, 0.5);
    addWheel(group, -1.55, -1.18, 0.5);
    addWheel(group, -1.55, 1.18, 0.5);
  } else {
    // Civilian traffic vehicle
    addBox(group, 4.35, 0.96, 2.25, bodyColor, 0, 1.02, 0, {
      roughness: 0.36,
      metalness: 0.35,
      castShadow: includeShadows,
    });
    addBox(group, 2.25, 0.78, 1.98, 0x1e293b, -0.25, 1.8, 0, {
      roughness: 0.14,
      metalness: 0.78,
      castShadow: includeShadows,
    });
    // Subtle roof matching body color
    addBox(group, 2.1, 0.16, 1.94, bodyColor, -0.25, 2.2, 0, { roughness: 0.35, metalness: 0.35 });
    // Headlights & taillights
    for (const z of [-0.75, 0.75]) {
      addBox(group, 0.12, 0.22, 0.42, 0xfef08a, 2.18, 1.05, z, {
        emissive: 0xfde047,
        emissiveIntensity: 0.9,
      });
      addBox(group, 0.12, 0.2, 0.44, 0xef4444, -2.18, 1.05, z, {
        emissive: 0xef4444,
        emissiveIntensity: 0.7,
      });
    }
    addWheel(group, 1.4, -1.12, 0.48);
    addWheel(group, 1.4, 1.12, 0.48);
    addWheel(group, -1.4, -1.12, 0.48);
    addWheel(group, -1.4, 1.12, 0.48);
  }

  let rig: VehicleRig = {
    group,
    bodyHeight: isFire ? 4.0 : isAmb ? 3.55 : isPolice ? 2.55 : 2.35,
    length,
  };

  if (isEmergency) {
    const frontX = length / 2;
    // Bright headlights + volumetric beams
    for (const z of [-0.82, 0.82]) {
      addBox(group, 0.14, 0.28, 0.48, 0xffffff, frontX, 1.05, z, {
        emissive: 0xfff8dc,
        emissiveIntensity: 2.0,
      });
      addBox(group, 0.14, 0.24, 0.48, 0xef4444, -frontX, 1.05, z, {
        emissive: 0xff2222,
        emissiveIntensity: 1.4,
      });
    }
    const beams = addHeadlightBeams(group, frontX);
    rig.headlightLeft = beams.left;
    rig.headlightRight = beams.right;

    // Dual red & blue flashing siren lightbar
    const barY = isFire ? 3.7 : isAmb ? 3.35 : 2.42;
    const barX = isFire ? 3.1 : isAmb ? 0.55 : -0.1;
    // Dark mounting base
    addBox(group, 0.45, 0.14, 1.9, 0x0f172a, barX, barY - 0.14, 0, { roughness: 0.4, metalness: 0.8 });

    const sirenRed = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.34, 0.84),
      new THREE.MeshBasicMaterial({ color: 0xff2a2a }),
    );
    sirenRed.position.set(barX, barY + 0.08, -0.45);
    group.add(sirenRed);

    const sirenBlue = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.34, 0.84),
      new THREE.MeshBasicMaterial({ color: 0x1d4ed8 }),
    );
    sirenBlue.position.set(barX, barY + 0.08, 0.45);
    group.add(sirenBlue);

    const sirenLight = new THREE.PointLight(0xff2222, 6, 32, 1.4);
    sirenLight.position.set(barX, barY + 1.2, 0);
    group.add(sirenLight);

    // Glowing red/blue siren trail segments in world space
    const trailMeshes: THREE.Mesh[] = [];
    const trailCount = 14;
    for (let i = 0; i < trailCount; i++) {
      const isRed = i % 2 === 0;
      const mat = new THREE.MeshBasicMaterial({
        color: isRed ? 0xff2a3c : 0x2563eb,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const seg = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.3, 1.05), mat);
      seg.visible = false;
      scene.add(seg);
      trailMeshes.push(seg);
    }

    rig.sirenRed = sirenRed;
    rig.sirenBlue = sirenBlue;
    rig.sirenLight = sirenLight;
    rig.trailMeshes = trailMeshes;
    rig.trailHistory = [];
  }

  scene.add(group);
  return rig;
}

export function createTree(x: number, z: number, scale: number, parent: THREE.Object3D): void {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(scale);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.42, 3.2, 7),
    new THREE.MeshStandardMaterial({ color: 0x4e3629, roughness: 0.92 }),
  );
  trunk.position.y = 1.6;
  g.add(trunk);

  const foliageColors = [0x2f5e36, 0x3b7341, 0x284e2e];
  const crownCoords: Array<[number, number, number, number]> = [
    [0, 4.3, 0, 1.9],
    [-1.0, 3.7, 0.6, 1.35],
    [1.1, 3.8, -0.5, 1.4],
  ];
  crownCoords.forEach(([cx, cy, cz, r], i) => {
    const crown = new THREE.Mesh(
      new THREE.IcosahedronGeometry(r, 1),
      new THREE.MeshStandardMaterial({ color: foliageColors[i % foliageColors.length], roughness: 0.85 }),
    );
    crown.position.set(cx, cy, cz);
    g.add(crown);
  });

  parent.add(g);
}

export function createBusShelter(x: number, z: number, parent: THREE.Object3D): void {
  // Halte Harapan Indah landmark next to the intersection
  const g = new THREE.Group();
  g.position.set(x, 0, z);

  // Raised platform
  addBox(g, 18, 0.7, 3.4, 0x94a3b8, 0, 0.35, 0, { roughness: 0.75 });
  // Support pillars
  for (const px of [-7.5, -2.5, 2.5, 7.5]) {
    addBox(g, 0.28, 3.6, 0.28, 0x0f172a, px, 2.1, -1.2, { metalness: 0.7, roughness: 0.3 });
    addBox(g, 0.28, 3.6, 0.28, 0x0f172a, px, 2.1, 1.2, { metalness: 0.7, roughness: 0.3 });
  }
  // Curved-feel modern blue-teal roof canopy (Transjakarta / BisKita style)
  addBox(g, 19.2, 0.32, 4.2, 0x0284c7, 0, 4.0, 0, { roughness: 0.3, metalness: 0.4 });
  addBox(g, 18.8, 0.16, 0.2, 0xf8fafc, 0, 4.18, 2.0, { emissive: 0x38bdf8, emissiveIntensity: 0.45 });
  // Back glass panel
  addBox(g, 16.5, 2.2, 0.12, 0x7dd3fc, 0, 1.9, -1.35, { roughness: 0.12, metalness: 0.6 });

  const signTex = createSignTexture('HALTE HARAPAN INDAH', 'Koridor Bekasi – Jakarta', '#0369a1');
  const signSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTex }));
  signSprite.scale.set(11, 2.75, 1);
  signSprite.position.set(0, 6.2, 0);
  g.add(signSprite);

  parent.add(g);
}
