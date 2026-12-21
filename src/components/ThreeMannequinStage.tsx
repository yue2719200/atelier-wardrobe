import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import * as THREE from 'three';
import {
  Camera,
  Check,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Layers,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  User,
} from 'lucide-react';
import type { BodyShapeKey, GarmentItem, OutfitSlots, StorageMode, WeatherInfo } from '../types';
import { resolveImageUrl } from '../lib/storage';
import { getUpperLayers } from '../lib/layering';
import { exportLookbookPoster } from '../lib/posterExport';
import { SPRING_SNAPPY } from './MotionPrimitives';

interface ThreeMannequinStageProps {
  mode: StorageMode;
  theme: 'light' | 'dark';
  bodyShape: BodyShapeKey;
  slots: OutfitSlots;
  itemsById: Map<string, GarmentItem>;
  weather: WeatherInfo | null;
  onChangeBodyShape: (shape: BodyShapeKey) => void;
  onEditItemBack?: (item: GarmentItem) => void;
  onSaveFitAdjust?: (itemId: string, fitAdjust: { yOffset: number; scale: number }) => Promise<void>;
}

interface SlotLayoutConfig {
  y: number;
  x: number;
  zFront: number;
  zBack: number;
  maxWidth: number;
  maxHeight: number;
  curveArc: number;
  renderOrder: number;
}

interface AnimatedGarmentEntry {
  itemId: string;
  slot: string;
  layerIndex?: number;
  layerTotal?: number;
  holder: THREE.Group;
  frontMat: THREE.MeshBasicMaterial;
  baseX: number;
  baseY: number;
  baseScale: number;
  startTime: number;
}

type RenderSlotKey = Exclude<keyof OutfitSlots, 'upperLayers'>;

const BASE_SLOT_LAYOUTS: Record<RenderSlotKey, SlotLayoutConfig> = {
  outerwear: {
    y: 0.34,
    x: 0,
    zFront: 0.275,
    zBack: -0.275,
    maxWidth: 0.96,
    maxHeight: 0.92,
    curveArc: 0.34,
    renderOrder: 6,
  },
  midlayer: {
    y: 0.36,
    x: 0,
    zFront: 0.23,
    zBack: -0.23,
    maxWidth: 0.88,
    maxHeight: 0.83,
    curveArc: 0.33,
    renderOrder: 5,
  },
  top: {
    y: 0.37,
    x: 0,
    zFront: 0.185,
    zBack: -0.185,
    maxWidth: 0.82,
    maxHeight: 0.76,
    curveArc: 0.31,
    renderOrder: 4,
  },
  bottom: {
    y: -0.37,
    x: 0,
    zFront: 0.175,
    zBack: -0.175,
    maxWidth: 0.64,
    maxHeight: 0.96,
    curveArc: 0.22,
    renderOrder: 3,
  },
  socks: {
    y: -0.89,
    x: 0,
    zFront: 0.165,
    zBack: -0.165,
    maxWidth: 0.36,
    maxHeight: 0.3,
    curveArc: 0.14,
    renderOrder: 2,
  },
  shoes: {
    y: -1.11,
    x: 0,
    zFront: 0.195,
    zBack: -0.195,
    maxWidth: 0.44,
    maxHeight: 0.28,
    curveArc: 0.1,
    renderOrder: 4,
  },
  scarf_hat: {
    y: 0.64,
    x: 0,
    zFront: 0.315,
    zBack: -0.305,
    maxWidth: 0.48,
    maxHeight: 0.56,
    curveArc: 0.32,
    renderOrder: 8,
  },
  bag_acc: {
    y: 0.04,
    x: 0.62,
    zFront: 0.12,
    zBack: -0.12,
    maxWidth: 0.42,
    maxHeight: 0.48,
    curveArc: 0.06,
    renderOrder: 7,
  },
  innerwear: {
    y: 0.36,
    x: 0,
    zFront: 0.165,
    zBack: -0.165,
    maxWidth: 0.72,
    maxHeight: 0.64,
    curveArc: 0.28,
    renderOrder: 2,
  },
};

function resolveSlotLayout(
  slot: string,
  item: GarmentItem,
  layerIndex?: number,
  layerTotal?: number
): SlotLayoutConfig {
  if (slot === 'upper_layer') {
    const idx = layerIndex ?? 0;
    const tot = Math.max(1, layerTotal ?? 1);
    const ratio = tot === 1 ? (item.category === 'outerwear' ? 1 : 0.35) : idx / (tot - 1);
    const z = 0.18 + idx * 0.046;
    return {
      y: 0.37 - ratio * 0.03,
      x: 0,
      zFront: z,
      zBack: -z,
      maxWidth: 0.8 + ratio * 0.17,
      maxHeight: 0.74 + ratio * 0.18,
      curveArc: 0.31 + ratio * 0.04,
      renderOrder: 4 + idx,
    };
  }
  const base = BASE_SLOT_LAYOUTS[slot as RenderSlotKey] || BASE_SLOT_LAYOUTS.top;
  const label = `${item.subCategory} ${item.name}`;

  if (slot === 'scarf_hat') {
    if (/帽|发带|头巾|耳罩/.test(label)) {
      return {
        y: 1.15,
        x: 0,
        zFront: 0.18,
        zBack: -0.18,
        maxWidth: 0.38,
        maxHeight: 0.28,
        curveArc: 0.28,
        renderOrder: 8,
      };
    }
    if (/手套/.test(label)) {
      return {
        y: -0.02,
        x: -0.5,
        zFront: 0.14,
        zBack: -0.14,
        maxWidth: 0.34,
        maxHeight: 0.3,
        curveArc: 0.08,
        renderOrder: 7,
      };
    }
    return base;
  }

  if (slot === 'bag_acc') {
    if (/墨镜|眼镜/.test(label)) {
      return {
        y: 1.05,
        x: 0,
        zFront: 0.175,
        zBack: -0.175,
        maxWidth: 0.28,
        maxHeight: 0.14,
        curveArc: 0.16,
        renderOrder: 8,
      };
    }
    if (/腰带|皮带/.test(label)) {
      return {
        y: 0.08,
        x: 0,
        zFront: 0.22,
        zBack: -0.22,
        maxWidth: 0.46,
        maxHeight: 0.14,
        curveArc: 0.26,
        renderOrder: 6,
      };
    }
  }

  return base;
}

/** 弹性缓动函数（轻回弹上身感） */
function easeOutBack(t: number): number {
  const c1 = 1.45;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function createRadialGlowTexture(colorInner: string, colorOuter: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 126);
  g.addColorStop(0, colorInner);
  g.addColorStop(1, colorOuter);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCurvedArcGeometry(
  width: number,
  height: number,
  arcAngle: number,
  segments = 18
): THREE.BufferGeometry {
  if (arcAngle <= 0.01) {
    return new THREE.PlaneGeometry(width, height, 1, 1);
  }
  const radius = width / arcAngle;
  const geo = new THREE.PlaneGeometry(width, height, segments, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const theta = x / radius;
    const nx = Math.sin(theta) * radius;
    const nz = (Math.cos(theta) - 1) * radius;
    pos.setX(i, nx);
    pos.setZ(i, nz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function buildSculptedMannequin(bodyShape: BodyShapeKey, isDark: boolean): THREE.Group {
  const group = new THREE.Group();
  const widthScale = bodyShape === 'slim' ? 0.88 : bodyShape === 'athletic' ? 1.12 : 1.0;

  const mat = new THREE.MeshStandardMaterial({
    color: isDark ? 0x353540 : 0xeae5dc,
    roughness: 0.56,
    metalness: 0.1,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xc8a97e,
    roughness: 0.28,
    metalness: 0.72,
  });

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 28, 22), mat);
  head.scale.set(0.92, 1.12, 0.98);
  head.position.set(0, 1.04, 0);
  head.renderOrder = 1;
  group.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.062, 0.14, 20), mat);
  neck.position.set(0, 0.86, 0);
  neck.renderOrder = 1;
  group.add(neck);

  const collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.008, 12, 32), accentMat);
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.set(0, 0.79, 0);
  group.add(collarRing);

  const chest = new THREE.Mesh(
    new THREE.CylinderGeometry(0.215 * widthScale, 0.165 * widthScale, 0.44, 28),
    mat
  );
  chest.scale.set(1, 1, 0.62);
  chest.position.set(0, 0.55, 0);
  chest.renderOrder = 1;
  group.add(chest);

  const shoulderGeo = new THREE.SphereGeometry(0.085 * widthScale, 18, 16);
  const leftShoulder = new THREE.Mesh(shoulderGeo, mat);
  leftShoulder.position.set(-0.22 * widthScale, 0.71, 0);
  const rightShoulder = new THREE.Mesh(shoulderGeo, mat);
  rightShoulder.position.set(0.22 * widthScale, 0.71, 0);
  group.add(leftShoulder, rightShoulder);

  const armGeo = new THREE.CapsuleGeometry(0.044 * widthScale, 0.56, 8, 16);
  const leftArm = new THREE.Mesh(armGeo, mat);
  leftArm.position.set(-0.275 * widthScale, 0.36, 0);
  leftArm.rotation.z = -0.09;
  const rightArm = new THREE.Mesh(armGeo, mat);
  rightArm.position.set(0.275 * widthScale, 0.36, 0);
  rightArm.rotation.z = 0.09;
  group.add(leftArm, rightArm);

  const waist = new THREE.Mesh(
    new THREE.CylinderGeometry(0.162 * widthScale, 0.188 * widthScale, 0.28, 28),
    mat
  );
  waist.scale.set(1, 1, 0.64);
  waist.position.set(0, 0.2, 0);
  waist.renderOrder = 1;
  group.add(waist);

  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.185 * widthScale, 24, 18), mat);
  pelvis.scale.set(1.02, 0.68, 0.66);
  pelvis.position.set(0, 0.02, 0);
  group.add(pelvis);

  const legGeo = new THREE.CapsuleGeometry(0.068 * widthScale, 0.92, 10, 20);
  const leftLeg = new THREE.Mesh(legGeo, mat);
  leftLeg.position.set(-0.105 * widthScale, -0.56, 0);
  const rightLeg = new THREE.Mesh(legGeo, mat);
  rightLeg.position.set(0.105 * widthScale, -0.56, 0);
  group.add(leftLeg, rightLeg);

  const footGeo = new THREE.CapsuleGeometry(0.045, 0.12, 8, 14);
  const leftFoot = new THREE.Mesh(footGeo, mat);
  leftFoot.rotation.x = Math.PI / 2;
  leftFoot.position.set(-0.105 * widthScale, -1.12, 0.04);
  const rightFoot = new THREE.Mesh(footGeo, mat);
  rightFoot.rotation.x = Math.PI / 2;
  rightFoot.position.set(0.105 * widthScale, -1.12, 0.04);
  group.add(leftFoot, rightFoot);

  return group;
}

export const ThreeMannequinStage: React.FC<ThreeMannequinStageProps> = ({
  mode,
  theme,
  bodyShape,
  slots,
  itemsById,
  weather,
  onChangeBodyShape,
  onEditItemBack,
  onSaveFitAdjust,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasDomRef = useRef<HTMLCanvasElement | null>(null);
  const [autoSpin, setAutoSpin] = useState(false);
  const [showMannequin, setShowMannequin] = useState(true);
  const [layeredSpread, setLayeredSpread] = useState(false);
  const [angleDeg, setAngleDeg] = useState(0);

  // 实时版型微调抽屉状态
  const [fitPanelOpen, setFitPanelOpen] = useState(false);
  const [fitItemId, setFitItemId] = useState<string>('');
  const [fitY, setFitY] = useState(0);
  const [fitScale, setFitScale] = useState(1);
  const [savingFit, setSavingFit] = useState(false);

  const rotYRef = useRef(0);
  const targetRotYRef = useRef(0);
  const rotXRef = useRef(0.04);
  const targetRotXRef = useRef(0.04);
  const camDistRef = useRef(3.98);
  const autoSpinRef = useRef(autoSpin);
  autoSpinRef.current = autoSpin;
  const layeredSpreadRef = useRef(layeredSpread);
  layeredSpreadRef.current = layeredSpread;

  const mannequinGroupRef = useRef<THREE.Group | null>(null);
  const garmentsGroupRef = useRef<THREE.Group | null>(null);
  const rootTurnGroupRef = useRef<THREE.Group | null>(null);
  const animatedEntriesRef = useRef<AnimatedGarmentEntry[]>([]);
  const liveFitOverrideRef = useRef<Map<string, { yOffset: number; scale: number }>>(new Map());

  const activeItems = useMemo(() => {
    const list: {
      slot: string;
      item: GarmentItem;
      layerIndex?: number;
      layerTotal?: number;
    }[] = [];

    const lowerFirst: RenderSlotKey[] = ['socks', 'shoes', 'bottom'];
    for (const k of lowerFirst) {
      const id = slots[k];
      const item = typeof id === 'string' ? itemsById.get(id) : undefined;
      if (item) list.push({ slot: k, item });
    }

    const upperIds = getUpperLayers(slots);
    const validUpper = upperIds
      .map((id) => itemsById.get(id))
      .filter((x): x is GarmentItem => Boolean(x));
    validUpper.forEach((item, idx) => {
      list.push({
        slot: 'upper_layer',
        item,
        layerIndex: idx,
        layerTotal: validUpper.length,
      });
    });

    const accAfter: RenderSlotKey[] = ['scarf_hat', 'bag_acc'];
    for (const k of accAfter) {
      const id = slots[k];
      const item = typeof id === 'string' ? itemsById.get(id) : undefined;
      if (item) list.push({ slot: k, item });
    }
    return list;
  }, [slots, itemsById]);

  const upperLayerCount = useMemo(
    () => activeItems.filter((x) => x.slot === 'upper_layer').length,
    [activeItems]
  );

  const missingBackItems = useMemo(
    () => activeItems.filter((x) => !x.item.backImageId).map((x) => x.item),
    [activeItems]
  );

  // 同步当前选中微调项
  useEffect(() => {
    if (activeItems.length === 0) {
      setFitItemId('');
      return;
    }
    const stillActive = activeItems.find((a) => a.item.id === fitItemId);
    const chosen = stillActive ? stillActive.item : activeItems[activeItems.length - 1].item;
    setFitItemId(chosen.id);
    const ov = liveFitOverrideRef.current.get(chosen.id);
    setFitY(ov?.yOffset ?? chosen.fitAdjust?.yOffset ?? 0);
    setFitScale(ov?.scale ?? chosen.fitAdjust?.scale ?? 1);
  }, [activeItems, fitItemId]);

  // 实时把微调滑块应用到 3D 网格（零重渲染延迟）
  const applyLiveFit = (itemId: string, yOffset: number, scale: number) => {
    liveFitOverrideRef.current.set(itemId, { yOffset, scale });
    const entry = animatedEntriesRef.current.find((e) => e.itemId === itemId);
    if (entry) {
      entry.holder.position.y = entry.baseY + yOffset;
      entry.holder.scale.setScalar(scale);
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const width = container.clientWidth || 360;
    const height = container.clientHeight || 460;

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 30);
    camera.position.set(0, 0.08, camDistRef.current);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    canvasDomRef.current = renderer.domElement;

    // 棚拍三点柔和布光 + 背后极光氛围背光
    const hemi = new THREE.HemisphereLight(0xfffdf8, 0xc9c2b8, 1.2);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.94);
    keyLight.position.set(2.4, 4.4, 3.6);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xe5cfa8, 0.62);
    rimLight.position.set(-3.0, 2.4, -3.2);
    scene.add(rimLight);

    // 柔和棚拍聚光光晕背景片
    const haloTex = createRadialGlowTexture(
      theme === 'dark' ? 'rgba(209,176,134,0.16)' : 'rgba(200,169,126,0.22)',
      'rgba(200,169,126,0)'
    );
    const haloSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: haloTex, transparent: true, depthWrite: false })
    );
    haloSprite.scale.set(3.2, 3.6, 1);
    haloSprite.position.set(0, 0.15, -1.2);
    scene.add(haloSprite);

    // 缓慢漂浮的棚拍微光粒子（极度克制的高定质感）
    const particleCount = 42;
    const pPositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.85 + Math.random() * 1.15;
      pPositions[i * 3] = Math.cos(ang) * rad;
      pPositions[i * 3 + 1] = -1.0 + Math.random() * 2.4;
      pPositions[i * 3 + 2] = Math.sin(ang) * rad;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const pMat = new THREE.PointsMaterial({
      color: theme === 'dark' ? 0xd8b88a : 0xb8936a,
      size: 0.022,
      transparent: true,
      opacity: theme === 'dark' ? 0.42 : 0.32,
      depthWrite: false,
    });
    const dustPoints = new THREE.Points(pGeo, pMat);
    scene.add(dustPoints);

    // 旋转主容器
    const rootTurn = new THREE.Group();
    rootTurnGroupRef.current = rootTurn;
    scene.add(rootTurn);

    // 时装秀台转盘底座 + 12 方位细刻度 + 地面接触阴影
    const pedestalGroup = new THREE.Group();
    const discGeo = new THREE.CylinderGeometry(0.92, 1.0, 0.075, 64);
    const discMat = new THREE.MeshStandardMaterial({
      color: theme === 'dark' ? 0x1d1d23 : 0xf0ece4,
      roughness: 0.68,
      metalness: 0.1,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.y = -1.255;
    pedestalGroup.add(disc);

    const ringGeo = new THREE.TorusGeometry(0.935, 0.012, 14, 72);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xc8a97e,
      roughness: 0.25,
      metalness: 0.8,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -1.216;
    pedestalGroup.add(ring);

    const innerRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.004, 10, 64),
      new THREE.MeshStandardMaterial({
        color: 0xc8a97e,
        transparent: true,
        opacity: 0.4,
      })
    );
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.y = -1.214;
    pedestalGroup.add(innerRing);

    // 12 方位秀台刻度
    const tickMat = new THREE.MeshStandardMaterial({ color: 0xc8a97e, roughness: 0.35 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const isCardinal = i % 3 === 0;
      const tick = new THREE.Mesh(
        new THREE.BoxGeometry(isCardinal ? 0.022 : 0.01, 0.006, isCardinal ? 0.12 : 0.06),
        tickMat
      );
      const r = isCardinal ? 0.83 : 0.86;
      tick.position.set(Math.sin(a) * r, -1.213, Math.cos(a) * r);
      tick.rotation.y = a;
      pedestalGroup.add(tick);
    }

    // 柔和脚底接触阴影贴图
    const shadowTex = createRadialGlowTexture(
      theme === 'dark' ? 'rgba(0,0,0,0.65)' : 'rgba(24,23,21,0.22)',
      'rgba(0,0,0,0)'
    );
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.9),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -1.212;
    pedestalGroup.add(shadowPlane);

    rootTurn.add(pedestalGroup);

    const garmentsGroup = new THREE.Group();
    garmentsGroupRef.current = garmentsGroup;
    rootTurn.add(garmentsGroup);

    // 多指触摸（单指 360° 拖拽 + 双指捏合缩放）与鼠标交互
    const activePointers = new Map<number, { x: number; y: number }>();
    let lastPinchDist: number | null = null;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const getPinchDist = () => {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) return null;
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    };

    const onPointerDown = (e: PointerEvent) => {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      renderer.domElement.setPointerCapture(e.pointerId);
      setAutoSpin(false);
      if (activePointers.size === 1) {
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
        lastPinchDist = null;
      } else if (activePointers.size === 2) {
        dragging = false;
        lastPinchDist = getPinchDist();
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size === 2) {
        const d = getPinchDist();
        if (d && lastPinchDist) {
          const delta = lastPinchDist - d;
          camDistRef.current = Math.max(2.3, Math.min(5.2, camDistRef.current + delta * 0.008));
        }
        lastPinchDist = d;
        return;
      }
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      targetRotYRef.current += dx * 0.0118;
      targetRotXRef.current = Math.max(-0.24, Math.min(0.32, targetRotXRef.current + dy * 0.005));
    };
    const onPointerUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) lastPinchDist = null;
      if (activePointers.size === 0) dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camDistRef.current = Math.max(2.3, Math.min(5.2, camDistRef.current + e.deltaY * 0.002));
    };

    const dom = renderer.domElement;
    dom.style.cursor = 'grab';
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointercancel', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 360;
      const h = container.clientHeight || 460;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let lastHudUpdate = 0;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      if (autoSpinRef.current && !dragging) {
        targetRotYRef.current += 0.0085;
      }
      rotYRef.current += (targetRotYRef.current - rotYRef.current) * 0.14;
      rotXRef.current += (targetRotXRef.current - rotXRef.current) * 0.14;
      rootTurn.rotation.y = rotYRef.current;
      rootTurn.rotation.x = rotXRef.current;

      // 呼吸光尘与柔和悬浮
      if (!reduceMotion) {
        dustPoints.rotation.y = now * 0.00009;
        dustPoints.position.y = Math.sin(now * 0.0008) * 0.04;
      }

      // 逐层弹簧上身动画 + 叠穿展开平滑错位插值
      const spreadOn = layeredSpreadRef.current;
      for (const entry of animatedEntriesRef.current) {
        const elapsed = now - entry.startTime;
        if (elapsed < 0) {
          entry.holder.scale.setScalar(0.001);
          continue;
        }
        const dur = reduceMotion ? 1 : 460;
        const ov = liveFitOverrideRef.current.get(entry.itemId);
        const targetScale = ov?.scale ?? entry.baseScale;
        const isUpper = entry.slot === 'upper_layer';
        const lIdx = entry.layerIndex ?? 0;
        const lTot = Math.max(1, entry.layerTotal ?? 1);
        const normPos = lTot > 1 ? lIdx / (lTot - 1) - 0.5 : 0; // -0.5(最里) ~ +0.5(最外)
        const spreadX = spreadOn && isUpper && lTot > 1 ? normPos * Math.min(0.76, 0.28 * lTot) : 0;
        const spreadY = spreadOn && isUpper && lTot > 1 ? -Math.abs(normPos) * 0.03 : 0;
        const targetX = entry.baseX + spreadX;
        const targetY = entry.baseY + (ov?.yOffset ?? 0) + spreadY;

        if (elapsed < dur) {
          const p = Math.min(1, elapsed / dur);
          const eased = easeOutBack(p);
          entry.holder.scale.setScalar(targetScale * (0.72 + 0.28 * eased));
          entry.holder.position.y = targetY + (1 - Math.min(1, p * 1.15)) * 0.12;
          entry.holder.position.x += (targetX - entry.holder.position.x) * 0.16;
        } else {
          entry.holder.position.x += (targetX - entry.holder.position.x) * 0.14;
          entry.holder.position.y += (targetY - entry.holder.position.y) * 0.14;
        }

        const targetOpacity =
          spreadOn && isUpper && lTot > 1 && lIdx > 0
            ? Math.max(0.84, 0.96 - lIdx * 0.04)
            : 1;
        if (Math.abs(entry.frontMat.opacity - targetOpacity) > 0.005) {
          entry.frontMat.opacity += (targetOpacity - entry.frontMat.opacity) * 0.16;
        }
      }

      camera.position.z += (camDistRef.current - camera.position.z) * 0.12;
      camera.lookAt(0, -0.08, 0);
      renderer.render(scene, camera);

      if (now - lastHudUpdate > 90) {
        lastHudUpdate = now;
        const normalized = ((Math.round((rotYRef.current * 180) / Math.PI) % 360) + 360) % 360;
        setAngleDeg(normalized);
      }
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointercancel', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      haloTex.dispose();
      shadowTex.dispose();
      pGeo.dispose();
      pMat.dispose();
      renderer.dispose();
    };
  }, [theme]);

  useEffect(() => {
    const root = rootTurnGroupRef.current;
    if (!root) return;
    if (mannequinGroupRef.current) {
      root.remove(mannequinGroupRef.current);
      mannequinGroupRef.current.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
          const m = (obj as THREE.Mesh).material;
          if (Array.isArray(m)) m.forEach((x) => x.dispose());
          else m.dispose();
        }
      });
    }
    const nextMannequin = buildSculptedMannequin(bodyShape, theme === 'dark');
    nextMannequin.visible = showMannequin;
    mannequinGroupRef.current = nextMannequin;
    root.add(nextMannequin);
  }, [bodyShape, showMannequin, theme]);

  useEffect(() => {
    const group = garmentsGroupRef.current;
    if (!group) return;
    let cancelled = false;
    const loadedTextures: THREE.Texture[] = [];

    const clearGroup = () => {
      animatedEntriesRef.current = [];
      while (group.children.length > 0) {
        const child = group.children[0];
        group.remove(child);
        child.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            (obj as THREE.Mesh).geometry.dispose();
            const m = (obj as THREE.Mesh).material;
            if (Array.isArray(m)) m.forEach((x) => x.dispose());
            else m.dispose();
          }
        });
      }
    };

    const loadTex = (url: string): Promise<THREE.Texture> =>
      new Promise((resolve, reject) => {
        const loader = new THREE.TextureLoader();
        loader.setCrossOrigin('anonymous');
        loader.load(
          url,
          (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = 4;
            loadedTextures.push(tex);
            resolve(tex);
          },
          undefined,
          reject
        );
      });

    (async () => {
      clearGroup();
      const bodyWidthFactor = bodyShape === 'slim' ? 0.94 : bodyShape === 'athletic' ? 1.08 : 1.0;
      const baseStart = performance.now();

      for (let idx = 0; idx < activeItems.length; idx++) {
        const { slot, item, layerIndex, layerTotal } = activeItems[idx];
        if (cancelled) break;
        const cfg = resolveSlotLayout(slot, item, layerIndex, layerTotal);
        const frontUrl = await resolveImageUrl(mode, item.frontImageId);
        if (!frontUrl || cancelled) continue;

        try {
          const frontTex = await loadTex(frontUrl);
          if (cancelled) break;

          const imgW = frontTex.image?.width || 600;
          const imgH = frontTex.image?.height || 750;
          const aspect = imgW / imgH;

          let planeW = cfg.maxWidth * bodyWidthFactor;
          let planeH = planeW / aspect;
          if (planeH > cfg.maxHeight) {
            planeH = cfg.maxHeight;
            planeW = planeH * aspect;
          }

          const holder = new THREE.Group();
          const savedScale = liveFitOverrideRef.current.get(item.id)?.scale ?? item.fitAdjust?.scale ?? 1;
          const savedY = liveFitOverrideRef.current.get(item.id)?.yOffset ?? item.fitAdjust?.yOffset ?? 0;
          holder.position.set(cfg.x, cfg.y + savedY, 0);
          holder.scale.setScalar(savedScale);

          const frontGeo = createCurvedArcGeometry(planeW, planeH, cfg.curveArc);
          const frontMat = new THREE.MeshBasicMaterial({
            map: frontTex,
            transparent: true,
            alphaTest: 0.04,
            side: THREE.FrontSide,
            depthWrite: false,
          });
          const frontMesh = new THREE.Mesh(frontGeo, frontMat);
          frontMesh.position.set(0, 0, cfg.zFront);
          frontMesh.renderOrder = cfg.renderOrder;
          holder.add(frontMesh);

          let backTex: THREE.Texture | null = null;
          let hasRealBack = false;
          if (item.backImageId) {
            const backUrl = await resolveImageUrl(mode, item.backImageId);
            if (backUrl && !cancelled) {
              backTex = await loadTex(backUrl).catch(() => null);
              hasRealBack = Boolean(backTex);
            }
          }

          if (cancelled) break;

          const backGeo = createCurvedArcGeometry(planeW, planeH, cfg.curveArc);
          let backMat: THREE.MeshBasicMaterial;
          if (hasRealBack && backTex) {
            backMat = new THREE.MeshBasicMaterial({
              map: backTex,
              transparent: true,
              alphaTest: 0.04,
              side: THREE.FrontSide,
              depthWrite: false,
            });
          } else {
            const mirrorTex = frontTex.clone();
            mirrorTex.needsUpdate = true;
            mirrorTex.wrapS = THREE.RepeatWrapping;
            mirrorTex.repeat.x = -1;
            mirrorTex.offset.x = 1;
            loadedTextures.push(mirrorTex);
            backMat = new THREE.MeshBasicMaterial({
              map: mirrorTex,
              color: theme === 'dark' ? 0x8b8680 : 0xb5afa5,
              transparent: true,
              opacity: 0.42,
              alphaTest: 0.04,
              side: THREE.FrontSide,
              depthWrite: false,
            });
          }

          const backMesh = new THREE.Mesh(backGeo, backMat);
          backMesh.position.set(0, 0, cfg.zBack);
          backMesh.rotation.y = Math.PI;
          backMesh.renderOrder = cfg.renderOrder;
          holder.add(backMesh);

          group.add(holder);
          animatedEntriesRef.current.push({
            itemId: item.id,
            slot,
            layerIndex,
            layerTotal,
            holder,
            frontMat,
            baseX: cfg.x,
            baseY: cfg.y,
            baseScale: savedScale,
            startTime: baseStart + idx * 55,
          });
        } catch {
          // ignore
        }
      }
    })();

    return () => {
      cancelled = true;
      loadedTextures.forEach((t) => t.dispose());
    };
  }, [activeItems, bodyShape, mode, theme]);

  const jumpToAngle = (deg: number) => {
    setAutoSpin(false);
    targetRotYRef.current = (deg * Math.PI) / 180;
    targetRotXRef.current = 0.04;
  };

  const isBackView = angleDeg > 105 && angleDeg < 255;
  const viewLabel =
    angleDeg <= 35 || angleDeg >= 325
      ? '正面视图'
      : isBackView
        ? '背面视图'
        : '侧面立体视图';

  const handleExportPoster = () => {
    if (!canvasDomRef.current) return;
    exportLookbookPoster({
      sourceCanvas: canvasDomRef.current,
      items: activeItems.map((x) => x.item),
      theme,
      weather,
      angleLabel: `${viewLabel} ${angleDeg}°`,
    });
  };

  const handleCommitFit = async () => {
    if (!fitItemId || !onSaveFitAdjust) return;
    setSavingFit(true);
    try {
      await onSaveFitAdjust(fitItemId, {
        yOffset: Number(fitY.toFixed(3)),
        scale: Number(fitScale.toFixed(2)),
      });
    } finally {
      setSavingFit(false);
    }
  };

  return (
    <div className="stage-3d-shell">
      <div className="stage-hud-top">
        <span className="hud-pill">
          <RotateCw size={12} /> <span className="hide-xs">{viewLabel} · </span>
          <span className="tabular-num">{angleDeg}°</span>
        </span>
        <div className="hud-btn-group hud-scroll-group">
          <button
            type="button"
            className={`hud-btn ${!isBackView && (angleDeg < 30 || angleDeg > 330) ? 'active' : ''}`}
            onClick={() => jumpToAngle(0)}
          >
            正面
          </button>
          <button type="button" className="hud-btn" onClick={() => jumpToAngle(38)}>
            45°
          </button>
          <button
            type="button"
            className={`hud-btn ${isBackView ? 'active' : ''}`}
            onClick={() => jumpToAngle(180)}
          >
            <FlipHorizontal2 size={12} /> 背面
          </button>
          {upperLayerCount >= 2 && (
            <button
              type="button"
              className={`hud-btn ${layeredSpread ? 'active' : ''}`}
              onClick={() => setLayeredSpread((v) => !v)}
              title="将内搭、中层与外套轻微错位展开，一眼看清叠穿配色与层次比例"
            >
              <Layers size={12} /> 叠穿展开
            </button>
          )}
          <button
            type="button"
            className={`hud-btn ${autoSpin ? 'active' : ''}`}
            onClick={() => setAutoSpin((s) => !s)}
            title="自动缓慢旋转"
          >
            {autoSpin ? <Pause size={12} /> : <Play size={12} />}
          </button>
          {activeItems.length > 0 && (
            <button
              type="button"
              className="hud-btn"
              onClick={handleExportPoster}
              title="导出杂志风高清穿搭海报 PNG"
            >
              <Camera size={12} /> 海报
            </button>
          )}
        </div>
      </div>

      <div ref={containerRef} className="stage-3d-canvas" />

      {activeItems.length === 0 && (
        <div className="stage-empty-overlay">
          <p>点击下方 7 大部位衣橱单品，或点「随意穿搭」立即上身预览</p>
          <span>支持单指 360° 拖动旋转 · 双指捏合缩放 · 正反双面高清联动</span>
        </div>
      )}

      {/* 悬浮 3D 版型微调抽屉 */}
      <AnimatePresence>
      {fitPanelOpen && activeItems.length > 0 && (
        <motion.div
          className="fit-drawer"
          initial={{ opacity: 0, y: 14, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.96 }}
          transition={SPRING_SNAPPY}
        >
          <div className="fit-drawer-head">
            <select
              className="select-xs"
              value={fitItemId}
              onChange={(e) => {
                const nextId = e.target.value;
                setFitItemId(nextId);
                const it = itemsById.get(nextId);
                const ov = liveFitOverrideRef.current.get(nextId);
                setFitY(ov?.yOffset ?? it?.fitAdjust?.yOffset ?? 0);
                setFitScale(ov?.scale ?? it?.fitAdjust?.scale ?? 1);
              }}
            >
              {activeItems.map(({ item }) => (
                <option key={item.id} value={item.id}>
                  微调：{item.subCategory} ({item.name.slice(0, 10)})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="micro-icon"
              title="复位该件位置与缩放"
              onClick={() => {
                setFitY(0);
                setFitScale(1);
                applyLiveFit(fitItemId, 0, 1);
              }}
            >
              <RotateCcw size={13} />
            </button>
          </div>

          <div className="fit-sliders">
            <label>
              <span>上下高度 ({fitY >= 0 ? `+${fitY.toFixed(2)}` : fitY.toFixed(2)})</span>
              <input
                type="range"
                min={-0.35}
                max={0.35}
                step={0.01}
                value={fitY}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setFitY(v);
                  applyLiveFit(fitItemId, v, fitScale);
                }}
              />
            </label>
            <label>
              <span>衣身缩放 ({Math.round(fitScale * 100)}%)</span>
              <input
                type="range"
                min={0.65}
                max={1.45}
                step={0.02}
                value={fitScale}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setFitScale(v);
                  applyLiveFit(fitItemId, fitY, v);
                }}
              />
            </label>
          </div>

          {onSaveFitAdjust && (
            <button
              type="button"
              className="btn btn-sm btn-primary btn-block"
              disabled={savingFit}
              onClick={handleCommitFit}
            >
              <Check size={13} /> {savingFit ? '正在保存微调…' : '永久记住此件上身位置'}
            </button>
          )}
        </motion.div>
      )}
      </AnimatePresence>

      <div className="stage-hud-bottom">
        <div className="hud-btn-group hud-scroll-group">
          <button
            type="button"
            className="hud-btn"
            onClick={() => setShowMannequin((v) => !v)}
            title="显示或隐藏 3D 人台"
          >
            {showMannequin ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{showMannequin ? '人台' : '纯衣物'}</span>
          </button>
          {(['slim', 'standard', 'athletic'] as BodyShapeKey[]).map((shape) => (
            <button
              key={shape}
              type="button"
              className={`hud-btn ${bodyShape === shape ? 'active' : ''}`}
              onClick={() => onChangeBodyShape(shape)}
            >
              <User size={12} />
              {shape === 'slim' ? '偏瘦' : shape === 'standard' ? '标准' : '运动'}
            </button>
          ))}
          {activeItems.length > 0 && (
            <button
              type="button"
              className={`hud-btn ${fitPanelOpen ? 'active' : ''}`}
              onClick={() => setFitPanelOpen((v) => !v)}
              title="实时微调衣物在 3D 人台上的高低与大小"
            >
              <SlidersHorizontal size={12} /> 微调
            </button>
          )}
        </div>

        {isBackView && missingBackItems.length > 0 && (
          <button
            type="button"
            className="hud-warn-pill"
            onClick={() => onEditItemBack?.(missingBackItems[0])}
          >
            {missingBackItems.length} 件未传背面图 · 点此补拍「{missingBackItems[0].subCategory}」
          </button>
        )}
      </div>
    </div>
  );
};
