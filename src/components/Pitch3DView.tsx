import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Eye, Compass, Video as VideoCamIcon } from 'lucide-react';
import {
  AnimationFrame,
  PitchArrow,
  PitchBall,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchZone,
  TeamAppearance,
  resolvePlayerColors,
} from '../types/tactical';
import { clampEquipmentScale, clampFillOpacity } from '../engine/polygonValidation';
import { resolveInterpolatedSample } from '../engine/animationEngine';
import {
  drawPitchOverlaysCanvas,
  getBasePitchMode,
  isHalfOrAreaMode,
} from '../utils/pitchOverlays';
import { getDisplayPlayerName } from '../utils/coordinates';
import { drawTacticalArrowCanvas, getTriangleVertices } from '../utils/drawingGeometry';

export type CameraPreset3D = 'aerea' | 'tribuna' | 'cesped';

export interface Pitch3DViewHandle {
  getCanvas: () => HTMLCanvasElement | null;
  getCameraPreset: () => CameraPreset3D;
  /**
   * Synchronously updates 3D scene entities/turf to the exact interpolated state
   * between `fromFrame` and `toFrame` at `tRaw` (0..1) and renders one WebGL frame
   * immediately for deterministic 3D video export.
   */
  renderInterpolatedFrame: (
    fromFrame: AnimationFrame,
    toFrame: AnimationFrame,
    tRaw: number,
    smartPassingEnabled?: boolean
  ) => void;
  /** Restores the live scene after an off-timeline export pass finishes or cancels. */
  restoreLiveFrame: () => void;
}

interface Pitch3DViewProps {
  pitchMode: PitchMode;
  isPitchFlipped?: boolean;
  showThirdsZones?: boolean;
  players: PitchPlayer[];
  balls: PitchBall[];
  prevFrameBalls?: ReadonlyArray<PitchBall>;
  isFinalFrame?: boolean;
  equipment: PitchEquipment[];
  arrows: PitchArrow[];
  zones: PitchZone[];
  teamAppearance: TeamAppearance;
  showPlayerNames?: boolean;
  isPlaying: boolean;
}

const WORLD_W = 100; // X axis (-50 .. +50)
const WORLD_D = 65; // Z axis (-32.5 .. +32.5)
const BALL_RADIUS = 0.62;

interface DynamicTarget {
  mesh: THREE.Object3D;
  kind: 'player' | 'ball';
  tx: number;
  tz: number;
  startX: number;
  startZ: number;
  totalDist: number;
  isAerial: boolean;
  apexY: number;
}

function normToWorldX(nx: number): number {
  return (nx / 100 - 0.5) * WORLD_W;
}

function normToWorldZ(ny: number): number {
  return (ny / 100 - 0.5) * WORLD_D;
}

/**
 * Recursively disposes all Three.js geometries, materials, and attached textures
 * inside an Object3D subtree to prevent WebGL memory leaks on tablets/desktop.
 */
function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = (mesh as { material?: THREE.Material | THREE.Material[] }).material;
    if (mat) {
      const mats = Array.isArray(mat) ? mat : [mat];
      for (const m of mats) {
        const textured = m as THREE.Material & {
          map?: THREE.Texture | null;
          normalMap?: THREE.Texture | null;
          roughnessMap?: THREE.Texture | null;
        };
        const isSharedMap = Boolean(
          (textured.map?.userData as { sharedAsset?: boolean } | undefined)?.sharedAsset
        );
        if (!isSharedMap) {
          textured.map?.dispose();
        }
        textured.normalMap?.dispose();
        textured.roughnessMap?.dispose();
        m.dispose();
      }
    }
  });
}

function clearGroupWithDispose(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    disposeObject3D(child);
  }
}

/**
 * Generates a procedural classic 32-panel soccer ball texture via icosahedral
 * spherical Voronoi (12 pentagons + stitched hexagonal white panels), cached once
 * per WebGL view so bundle weight and runtime FPS remain completely unaffected.
 */
function createSoccerBallTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(w, h);
  const data = imgData.data;

  const phi = (1 + Math.sqrt(5)) / 2;
  const rawVerts: Array<[number, number, number]> = [
    [0, 1, phi],
    [0, -1, phi],
    [0, 1, -phi],
    [0, -1, -phi],
    [1, phi, 0],
    [-1, phi, 0],
    [1, -phi, 0],
    [-1, -phi, 0],
    [phi, 0, 1],
    [-phi, 0, 1],
    [phi, 0, -1],
    [-phi, 0, -1],
  ];
  const verts = rawVerts.map(([vx, vy, vz]) => {
    const len = Math.hypot(vx, vy, vz);
    return [vx / len, vy / len, vz / len] as const;
  });

  for (let py = 0; py < h; py++) {
    const v = py / (h - 1);
    const lat = (0.5 - v) * Math.PI;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);

    for (let px = 0; px < w; px++) {
      const u = px / (w - 1);
      const lon = u * Math.PI * 2;
      const dx = cosLat * Math.cos(lon);
      const dy = sinLat;
      const dz = cosLat * Math.sin(lon);

      let d1 = -2;
      let d2 = -2;
      for (let k = 0; k < 12; k++) {
        const dot = dx * verts[k][0] + dy * verts[k][1] + dz * verts[k][2];
        if (dot > d1) {
          d2 = d1;
          d1 = dot;
        } else if (dot > d2) {
          d2 = dot;
        }
      }

      const idx = (py * w + px) * 4;
      const edgeGap = d1 - d2;

      if (d1 > 0.905) {
        // Classic black pentagon panel with subtle chamfer shading
        const rim = d1 < 0.916 ? 42 : 18;
        data[idx] = rim;
        data[idx + 1] = rim + 4;
        data[idx + 2] = rim + 12;
        data[idx + 3] = 255;
      } else if (edgeGap < 0.022) {
        // Crisp dark-slate stitched seam between hexagon panels
        data[idx] = 51;
        data[idx + 1] = 65;
        data[idx + 2] = 85;
        data[idx + 3] = 255;
      } else {
        // Off-white leather hexagon panel with soft tonal micro-gradient
        const shade = Math.max(0.9, Math.min(1, 1 - 0.12 * (1 - d1)));
        data[idx] = Math.round(248 * shade);
        data[idx + 1] = Math.round(250 * shade);
        data[idx + 2] = Math.round(252 * shade);
        data[idx + 3] = 255;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.userData = { sharedAsset: true };
  return tex;
}

function buildTurfCanvasTexture(
  pitchMode: PitchMode,
  zones: PitchZone[],
  arrows: PitchArrow[],
  isPitchFlipped = false,
  showThirdsZones = false
): THREE.CanvasTexture {
  const baseMode = getBasePitchMode(pitchMode);
  const flipAsymmetric = Boolean(isPitchFlipped) && isHalfOrAreaMode(pitchMode);
  const canvas = document.createElement('canvas');
  canvas.width = 1000;
  canvas.height = 650;
  const ctx = canvas.getContext('2d')!;

  // Mowed grass stripes
  for (let i = 0; i < 20; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#0f7347' : '#0c633d';
    ctx.fillRect(i * 50, 0, 51, 650);
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 3;

  if (baseMode === 'f11') {
    ctx.strokeRect(35, 30, 930, 590);
    ctx.beginPath();
    ctx.moveTo(500, 30);
    ctx.lineTo(500, 620);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(500, 325, 80, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(500, 325, 4.5, 0, Math.PI * 2);
    ctx.fill();

    const arcA = Math.acos(49 / 78);
    ctx.strokeRect(35, 150, 148, 350);
    ctx.strokeRect(35, 242, 52, 166);
    ctx.beginPath();
    ctx.arc(134, 325, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(134, 325, 78, -arcA, arcA);
    ctx.stroke();

    ctx.strokeRect(817, 150, 148, 350);
    ctx.strokeRect(913, 242, 52, 166);
    ctx.beginPath();
    ctx.arc(866, 325, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(866, 325, 78, Math.PI - arcA, Math.PI + arcA);
    ctx.stroke();
  } else if (baseMode === 'f9') {
    ctx.strokeRect(55, 55, 890, 540);
    ctx.beginPath();
    ctx.moveTo(500, 55);
    ctx.lineTo(500, 595);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(500, 325, 66, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeRect(55, 185, 115, 280);
    ctx.strokeRect(55, 255, 42, 140);
    ctx.strokeRect(830, 185, 115, 280);
    ctx.strokeRect(903, 255, 42, 140);
  } else if (baseMode === 'media') {
    if (flipAsymmetric) {
      ctx.save();
      ctx.translate(1000, 0);
      ctx.scale(-1, 1);
    }
    ctx.strokeRect(40, 30, 915, 590);
    ctx.beginPath();
    ctx.arc(40, 325, 110, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    ctx.strokeRect(680, 120, 275, 410);
    ctx.strokeRect(855, 218, 100, 214);
    ctx.beginPath();
    ctx.arc(772, 325, 4.5, 0, Math.PI * 2);
    ctx.fill();
    const mediaArc = Math.acos(92 / 122);
    ctx.beginPath();
    ctx.arc(772, 325, 122, Math.PI - mediaArc, Math.PI + mediaArc);
    ctx.stroke();
    if (flipAsymmetric) {
      ctx.restore();
    }
  } else if (baseMode === 'area') {
    if (flipAsymmetric) {
      ctx.save();
      ctx.translate(1000, 0);
      ctx.scale(-1, 1);
    }
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(35, 25);
    ctx.lineTo(935, 25);
    ctx.lineTo(935, 625);
    ctx.lineTo(35, 625);
    ctx.stroke();
    ctx.strokeRect(395, 75, 540, 500);
    ctx.strokeRect(755, 195, 180, 260);
    ctx.beginPath();
    ctx.arc(575, 325, 5, 0, Math.PI * 2);
    ctx.fill();
    const areaArc = Math.acos(180 / 215);
    ctx.beginPath();
    ctx.arc(575, 325, 215, Math.PI - areaArc, Math.PI + areaArc);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(935, 25, 26, Math.PI / 2, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(935, 625, 26, Math.PI, Math.PI * 1.5);
    ctx.stroke();
    if (flipAsymmetric) {
      ctx.restore();
    }
  } else {
    ctx.save();
    ctx.setLineDash([12, 8]);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.strokeRect(35, 30, 930, 590);
    ctx.restore();
  }

  // Project 4-lane & 3-thirds tactical overlays cleanly without mirroring text
  drawPitchOverlaysCanvas(ctx, pitchMode, isPitchFlipped, showThirdsZones, 1);

  // Project zones onto turf texture
  for (const z of zones) {
    ctx.save();
    const fill = z.fillColor || z.color;
    const stroke = z.strokeColor || z.color;
    const op = clampFillOpacity(z.fillOpacity, 0.24);
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 3;
    ctx.setLineDash(z.strokeStyle === 'solid' ? [] : [8, 6]);
    ctx.lineDashOffset = 0;
    ctx.beginPath();
    if (z.forma === 'rect') {
      ctx.rect(
        (z.x / 100) * 1000,
        (z.y / 100) * 650,
        (z.width / 100) * 1000,
        (z.height / 100) * 650
      );
    } else if (z.forma === 'ellipse') {
      const w = (z.width / 100) * 1000;
      const h = (z.height / 100) * 650;
      ctx.ellipse(
        (z.x / 100) * 1000 + w / 2,
        (z.y / 100) * 650 + h / 2,
        w / 2,
        h / 2,
        0,
        0,
        Math.PI * 2
      );
    } else if (z.forma === 'triangle') {
      const triPts = getTriangleVertices(z.x, z.y, z.width, z.height);
      triPts.forEach((p, idx) => {
        const px = (p.x / 100) * 1000;
        const py = (p.y / 100) * 650;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
    } else if (z.points && z.points.length >= 3) {
      z.points.forEach((p, idx) => {
        const px = (p.x / 100) * 1000;
        const py = (p.y / 100) * 650;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
    }
    ctx.globalAlpha = op;
    ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.stroke();
    ctx.restore();
  }

  // Project tactical arrows & free-drawing strokes onto turf texture
  for (const a of arrows) {
    drawTacticalArrowCanvas(ctx, a, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createBadgeSprite(
  label: string,
  bgColor: string,
  textColor: string,
  isStaff: boolean,
  nameLabel?: string
): THREE.Sprite {
  const c = document.createElement('canvas');
  const hasName = Boolean(nameLabel);
  c.width = hasName ? 256 : 128;
  c.height = hasName ? 192 : 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);

  const cx = hasName ? 128 : 64;

  if (isStaff) {
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = bgColor;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.roundRect(cx - 50, 14, 100, 100, 22);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(cx - 30, 14, 60, 12);
  } else {
    ctx.fillStyle = bgColor;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(cx, 64, 50, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.fillStyle = isStaff ? '#fde68a' : textColor;
  ctx.font = `900 ${isStaff ? 38 : 48}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, 68);

  if (nameLabel) {
    ctx.font = '700 26px system-ui, -apple-system, sans-serif';
    const textW = ctx.measureText(nameLabel).width;
    const pillW = Math.min(244, Math.max(118, textW + 32));
    const pillH = 42;
    const rx = cx - pillW / 2;
    const ry = 128;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(rx, ry, pillW, pillH, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(nameLabel, cx, ry + pillH / 2 + 1);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  if (hasName) {
    sprite.scale.set(5.6, 4.2, 1);
  } else {
    sprite.scale.set(2.8, 2.8, 1);
  }
  return sprite;
}

function buildRegulationGoal3D(
  widthZ: number,
  heightY: number,
  depthX: number,
  facingLeft: boolean
): THREE.Group {
  const group = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.25,
    metalness: 0.1,
  });
  const netMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.32,
    wireframe: true,
    side: THREE.DoubleSide,
  });

  const postGeo = new THREE.CylinderGeometry(0.18, 0.18, heightY, 10);
  const leftPost = new THREE.Mesh(postGeo, postMat);
  leftPost.position.set(0, heightY / 2, -widthZ / 2);
  const rightPost = new THREE.Mesh(postGeo, postMat);
  rightPost.position.set(0, heightY / 2, widthZ / 2);

  const crossbarGeo = new THREE.CylinderGeometry(0.18, 0.18, widthZ + 0.36, 10);
  crossbarGeo.rotateX(Math.PI / 2);
  const crossbar = new THREE.Mesh(crossbarGeo, postMat);
  crossbar.position.set(0, heightY, 0);

  const dir = facingLeft ? 1 : -1;
  const backNetGeo = new THREE.PlaneGeometry(widthZ, heightY, 10, 5);
  backNetGeo.rotateY(Math.PI / 2);
  const backNet = new THREE.Mesh(backNetGeo, netMat);
  backNet.position.set(dir * depthX, heightY / 2, 0);

  const topNetGeo = new THREE.PlaneGeometry(depthX, widthZ, 4, 10);
  topNetGeo.rotateX(Math.PI / 2);
  const topNet = new THREE.Mesh(topNetGeo, netMat);
  topNet.position.set((dir * depthX) / 2, heightY, 0);

  const sideNetGeo = new THREE.PlaneGeometry(depthX, heightY, 4, 5);
  const sideNet1 = new THREE.Mesh(sideNetGeo, netMat);
  sideNet1.position.set((dir * depthX) / 2, heightY / 2, -widthZ / 2);
  const sideNet2 = new THREE.Mesh(sideNetGeo, netMat);
  sideNet2.position.set((dir * depthX) / 2, heightY / 2, widthZ / 2);

  group.add(leftPost, rightPost, crossbar, backNet, topNet, sideNet1, sideNet2);
  return group;
}

function populateEntitiesGroup(
  group: THREE.Group,
  players: ReadonlyArray<PitchPlayer>,
  balls: ReadonlyArray<PitchBall>,
  equipment: ReadonlyArray<PitchEquipment>,
  teamAppearance: TeamAppearance,
  prevPositions: Map<string, { x: number; z: number }>,
  prevQuaternions: Map<string, THREE.Quaternion>,
  dynamicTargets: Map<string, DynamicTarget>,
  snapImmediately: boolean,
  ballTexture: THREE.Texture | null,
  prevFrameBalls?: ReadonlyArray<PitchBall>,
  isFinalFrame = false,
  showPlayerNames = false
): void {
  clearGroupWithDispose(group);
  dynamicTargets.clear();

  // 1. Players & Technical Staff
  for (const p of players) {
    const isStaff = p.rolEntidad === 'staff';
    const { fill: fillHex, text: textHex } = resolvePlayerColors(p, teamAppearance);

    const figure = new THREE.Group();

    const baseGeo = new THREE.CylinderGeometry(1.1, 1.2, 0.22, isStaff ? 6 : 18);
    const baseMat = new THREE.MeshStandardMaterial({
      color: isStaff ? 0x0f172a : new THREE.Color(fillHex),
      roughness: 0.4,
    });
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.y = 0.11;
    base.castShadow = true;
    figure.add(base);

    const bodyGeo = new THREE.CylinderGeometry(0.65, 0.85, isStaff ? 2.1 : 1.9, 12);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: isStaff ? 0x1e293b : new THREE.Color(fillHex),
      roughness: 0.5,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 1.15;
    body.castShadow = true;
    figure.add(body);

    if (isStaff) {
      const collarGeo = new THREE.TorusGeometry(0.68, 0.14, 8, 18);
      collarGeo.rotateX(Math.PI / 2);
      const collarMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35 });
      const collar = new THREE.Mesh(collarGeo, collarMat);
      collar.position.y = 2.1;
      figure.add(collar);
    }

    const headGeo = new THREE.SphereGeometry(0.52, 14, 14);
    const headMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.6 });
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.y = isStaff ? 2.65 : 2.5;
    head.castShadow = true;
    figure.add(head);

    const badgeLabel = isStaff
      ? p.sigla || p.posicion || 'DT'
      : p.equipo === 'neutral'
        ? p.sigla || `C${p.dorsal}`
        : String(p.dorsal);
    const nameLabel = showPlayerNames ? getDisplayPlayerName(p.nombre) : '';
    const sprite = createBadgeSprite(
      badgeLabel,
      fillHex,
      textHex,
      isStaff,
      nameLabel || undefined
    );
    sprite.position.set(0, nameLabel ? 4.55 : 4.3, 0);
    figure.add(sprite);

    const tx = normToWorldX(p.x);
    const tz = normToWorldZ(p.y);
    const prev = snapImmediately ? undefined : prevPositions.get(`p:${p.id}`);
    const sx = prev ? prev.x : tx;
    const sz = prev ? prev.z : tz;
    figure.position.set(sx, 0, sz);
    group.add(figure);
    dynamicTargets.set(`p:${p.id}`, {
      mesh: figure,
      kind: 'player',
      tx,
      tz,
      startX: sx,
      startZ: sz,
      totalDist: Math.hypot(tx - sx, tz - sz),
      isAerial: false,
      apexY: 0,
    });
  }

  // 2. Balls (Classic Procedural 32-Panel Texture + Aerial Arc + Spin)
  for (const b of balls) {
    const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 24, 24);
    const ballMat = ballTexture
      ? new THREE.MeshStandardMaterial({
          map: ballTexture,
          roughness: 0.36,
          metalness: 0.04,
        })
      : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 });
    const ballMesh = new THREE.Mesh(ballGeo, ballMat);
    ballMesh.castShadow = true;
    const tx = normToWorldX(b.x);
    const tz = normToWorldZ(b.y);
    const prev = snapImmediately ? undefined : prevPositions.get(`b:${b.id}`);
    const sx = prev ? prev.x : tx;
    const sz = prev ? prev.z : tz;
    const prevQuat = snapImmediately ? undefined : prevQuaternions.get(`b:${b.id}`);
    if (prevQuat) {
      ballMesh.quaternion.copy(prevQuat);
    }

    const prevBall = prevFrameBalls?.find((pb) => pb.id === b.id);
    const totalDist = Math.hypot(tx - sx, tz - sz);
    const normDist = prevBall ? Math.hypot(b.x - prevBall.x, b.y - prevBall.y) : totalDist;
    const isAerial =
      !snapImmediately &&
      totalDist > 0.8 &&
      (prevBall?.trajectory === 'aereo' || (isFinalFrame && b.trajectory === 'aereo'));
    const apexY = isAerial ? Math.min(8.5, Math.max(2.6, normDist * 0.14)) : 0;

    ballMesh.position.set(sx, BALL_RADIUS, sz);
    group.add(ballMesh);
    dynamicTargets.set(`b:${b.id}`, {
      mesh: ballMesh,
      kind: 'ball',
      tx,
      tz,
      startX: sx,
      startZ: sz,
      totalDist,
      isAerial,
      apexY,
    });
  }

  // 3. Training Equipment
  for (const eq of equipment) {
    const eqGroup = new THREE.Group();
    const s = clampEquipmentScale(eq.scale);
    const col = new THREE.Color(eq.color || '#f97316');

    if (eq.tipo === 'cono') {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.7, 1.5, 14),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.4 })
      );
      cone.position.y = 0.75;
      cone.castShadow = true;
      eqGroup.add(cone);
    } else if (eq.tipo === 'plato') {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.75, 0.9, 0.22, 16),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.45 })
      );
      disc.position.y = 0.11;
      eqGroup.add(disc);
    } else if (eq.tipo === 'valla') {
      const barMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.35 });
      const legMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 });
      const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.4, 8), barMat);
      topBar.rotation.z = Math.PI / 2;
      topBar.position.y = 1.1;
      const l1 = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.1, 8), legMat);
      l1.position.set(-1.1, 0.55, 0);
      const l2 = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.1, 8), legMat);
      l2.position.set(1.1, 0.55, 0);
      eqGroup.add(topBar, l1, l2);
    } else if (eq.tipo === 'escalera') {
      const railMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.5 });
      const r1 = new THREE.Mesh(new THREE.BoxGeometry(5, 0.08, 0.12), railMat);
      r1.position.set(0, 0.06, -0.7);
      const r2 = new THREE.Mesh(new THREE.BoxGeometry(5, 0.08, 0.12), railMat);
      r2.position.set(0, 0.06, 0.7);
      eqGroup.add(r1, r2);
      const rungMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
      [-2, -1, 0, 1, 2].forEach((rx) => {
        const rung = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 1.4), rungMat);
        rung.position.set(rx, 0.06, 0);
        eqGroup.add(rung);
      });
    } else if (eq.tipo === 'arco') {
      const miniGoal = buildRegulationGoal3D(4.6, 1.9, 1.4, true);
      miniGoal.rotation.y = Math.PI / 2;
      eqGroup.add(miniGoal);
    } else if (eq.tipo === 'estaca') {
      const dummyMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.4 });
      const baseMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.5 });
      const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.72, 0.16, 14), baseMat);
      basePlate.position.y = 0.08;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.7, 10), baseMat);
      pole.position.y = 0.45;
      const torso = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.55, 0.24), dummyMat);
      torso.position.y = 1.52;
      torso.castShadow = true;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 12), dummyMat);
      head.position.y = 2.65;
      head.castShadow = true;
      eqGroup.add(basePlate, pole, torso, head);
    }

    eqGroup.scale.set(s, s, s);
    eqGroup.rotation.y = -((eq.rotation || 0) * Math.PI) / 180;
    eqGroup.position.set(normToWorldX(eq.x), 0, normToWorldZ(eq.y));
    group.add(eqGroup);
  }
}

const CAMERA_PRESETS: Record<
  CameraPreset3D,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  aerea: { pos: [0, 82, 22], target: [0, 0, 0] },
  tribuna: { pos: [0, 42, 62], target: [0, 0, 0] },
  cesped: { pos: [-44, 7.5, 16], target: [16, 1.5, 0] },
};

export const Pitch3DView = forwardRef<Pitch3DViewHandle, Pitch3DViewProps>(
  (
    {
      pitchMode,
      isPitchFlipped = false,
      showThirdsZones = false,
      players,
      balls,
      prevFrameBalls,
      isFinalFrame = false,
      equipment,
      arrows,
      zones,
      teamAppearance,
      showPlayerNames = false,
      isPlaying,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const [preset, setPreset] = useState<CameraPreset3D>('tribuna');

    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const turfMeshRef = useRef<THREE.Mesh | null>(null);
    const goalsGroupRef = useRef<THREE.Group | null>(null);
    const entitiesGroupRef = useRef<THREE.Group | null>(null);
    const ballTextureRef = useRef<THREE.CanvasTexture | null>(null);
    const dynamicTargetsRef = useRef<Map<string, DynamicTarget>>(new Map());
    const lastTurfOverlayKeyRef = useRef<string>('');
    const isExporting3DRef = useRef<boolean>(false);

    const latestPropsRef = useRef({
      pitchMode,
      isPitchFlipped,
      showThirdsZones,
      players,
      balls,
      prevFrameBalls,
      isFinalFrame,
      equipment,
      arrows,
      zones,
      teamAppearance,
      showPlayerNames,
      isPlaying,
      preset,
    });
    latestPropsRef.current = {
      pitchMode,
      isPitchFlipped,
      showThirdsZones,
      players,
      balls,
      prevFrameBalls,
      isFinalFrame,
      equipment,
      arrows,
      zones,
      teamAppearance,
      showPlayerNames,
      isPlaying,
      preset,
    };

    const updateTurfOverlay = (
      mode: PitchMode,
      nextZones: PitchZone[],
      nextArrows: PitchArrow[],
      flipped = false,
      thirds = false
    ) => {
      const turfMesh = turfMeshRef.current;
      if (!turfMesh) return;
      const zoneSig = nextZones
        .map(
          (z) =>
            `${z.id}:${z.forma}:${z.x},${z.y},${z.width},${z.height}:${z.strokeStyle ?? 'dashed'}:${z.fillColor ?? z.color}:${z.strokeColor ?? z.color}:${z.fillOpacity ?? 0.24}:${
              z.points ? z.points.map((pt) => `${pt.x},${pt.y}`).join(';') : ''
            }`
        )
        .join('|');
      const overlayKey = `${mode}|${flipped ? '1' : '0'}|${thirds ? '1' : '0'}|${zoneSig}|${nextArrows
        .map((a) => `${a.id}:${a.tipo}:${a.x1},${a.y1},${a.x2},${a.y2},${a.cx ?? ''},${a.cy ?? ''}`)
        .join(',')}`;
      if (overlayKey === lastTurfOverlayKeyRef.current) return;
      lastTurfOverlayKeyRef.current = overlayKey;

      const mat = turfMesh.material as THREE.MeshStandardMaterial;
      if (mat.map) mat.map.dispose();
      mat.map = buildTurfCanvasTexture(mode, nextZones, nextArrows, flipped, thirds);
      mat.needsUpdate = true;
    };

    useImperativeHandle(
      ref,
      () => ({
        getCanvas: () => rendererRef.current?.domElement ?? null,
        getCameraPreset: () => latestPropsRef.current.preset,
        renderInterpolatedFrame: (
          fromFrame: AnimationFrame,
          toFrame: AnimationFrame,
          tRaw: number,
          smartPassingEnabled = true
        ) => {
          const renderer = rendererRef.current;
          const scene = sceneRef.current;
          const camera = cameraRef.current;
          const entitiesGroup = entitiesGroupRef.current;
          if (!renderer || !scene || !camera || !entitiesGroup) return;

          isExporting3DRef.current = true;
          const {
            pitchMode: mode,
            isPitchFlipped: flipped,
            showThirdsZones: thirds,
            equipment: eqList,
            teamAppearance: appearance,
            showPlayerNames: showNames,
          } = latestPropsRef.current;

          const sample = resolveInterpolatedSample(
            fromFrame,
            toFrame,
            tRaw,
            0,
            smartPassingEnabled
          );

          const activeOverlayFrame = sample.tEased >= 0.5 ? toFrame : fromFrame;
          updateTurfOverlay(
            mode,
            activeOverlayFrame.zonas,
            activeOverlayFrame.flechas,
            flipped,
            thirds
          );

          // Fast path: move existing meshes in place if all IDs match, otherwise rebuild cleanly
          const targets = dynamicTargetsRef.current;
          const allMatch =
            sample.players.every((p) => targets.has(`p:${p.id}`)) &&
            sample.balls.every((b) => targets.has(`b:${b.id}`)) &&
            targets.size === sample.players.length + sample.balls.length;

          if (allMatch) {
            const rollAxis = new THREE.Vector3();
            for (const p of sample.players) {
              const entry = targets.get(`p:${p.id}`);
              if (entry) {
                const wx = normToWorldX(p.x);
                const wz = normToWorldZ(p.y);
                entry.mesh.position.x = wx;
                entry.mesh.position.z = wz;
                entry.tx = wx;
                entry.tz = wz;
              }
            }
            for (const b of sample.balls) {
              const entry = targets.get(`b:${b.id}`);
              if (entry) {
                const wx = normToWorldX(b.x);
                const wz = normToWorldZ(b.y);
                const dx = wx - entry.mesh.position.x;
                const dz = wz - entry.mesh.position.z;
                const stepDist = Math.hypot(dx, dz);
                if (stepDist > 0.0005) {
                  rollAxis.set(dz, 0, -dx).normalize();
                  entry.mesh.rotateOnWorldAxis(rollAxis, stepDist / BALL_RADIUS);
                }
                entry.mesh.position.x = wx;
                entry.mesh.position.y = BALL_RADIUS + b.elevation * b.apexHeight;
                entry.mesh.position.z = wz;
                entry.tx = wx;
                entry.tz = wz;
              }
            }
          } else {
            populateEntitiesGroup(
              entitiesGroup,
              sample.players,
              sample.balls,
              eqList,
              appearance,
              new Map(),
              new Map(),
              targets,
              true,
              ballTextureRef.current,
              undefined,
              false,
              Boolean(showNames)
            );
            for (const b of sample.balls) {
              const entry = targets.get(`b:${b.id}`);
              if (entry) {
                entry.mesh.position.y = BALL_RADIUS + b.elevation * b.apexHeight;
              }
            }
          }

          renderer.render(scene, camera);
        },
        restoreLiveFrame: () => {
          isExporting3DRef.current = false;
          const renderer = rendererRef.current;
          const scene = sceneRef.current;
          const camera = cameraRef.current;
          const entitiesGroup = entitiesGroupRef.current;
          if (!renderer || !scene || !camera || !entitiesGroup) return;

          const live = latestPropsRef.current;
          lastTurfOverlayKeyRef.current = '';
          updateTurfOverlay(
            live.pitchMode,
            live.zones,
            live.arrows,
            live.isPitchFlipped,
            live.showThirdsZones
          );
          populateEntitiesGroup(
            entitiesGroup,
            live.players,
            live.balls,
            live.equipment,
            live.teamAppearance,
            new Map(),
            new Map(),
            dynamicTargetsRef.current,
            true,
            ballTextureRef.current,
            live.prevFrameBalls,
            live.isFinalFrame,
            Boolean(live.showPlayerNames)
          );
          renderer.render(scene, camera);
        },
      }),
      []
    );

    // Initialize WebGLRenderer (with preserveDrawingBuffer: true), Scene, Lights, OrbitControls
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x020617);
      scene.fog = new THREE.FogExp2(0x020617, 0.0038);
      sceneRef.current = scene;

      const camera = new THREE.PerspectiveCamera(45, 1000 / 650, 0.5, 400);
      camera.position.set(...CAMERA_PRESETS.tribuna.pos);
      cameraRef.current = camera;

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(1, 1, false);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      container.appendChild(renderer.domElement);
      rendererRef.current = renderer;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.maxPolarAngle = Math.PI / 2 - 0.04;
      controls.minDistance = 14;
      controls.maxDistance = 140;
      controls.target.set(...CAMERA_PRESETS.tribuna.target);
      controls.update();
      controlsRef.current = controls;

      // Stadium Lighting
      const hemi = new THREE.HemisphereLight(0xf8fafc, 0x064e3b, 0.9);
      scene.add(hemi);

      const sun = new THREE.DirectionalLight(0xffffff, 1.25);
      sun.position.set(28, 65, 35);
      sun.castShadow = true;
      sun.shadow.mapSize.width = 1024;
      sun.shadow.mapSize.height = 1024;
      sun.shadow.camera.left = -60;
      sun.shadow.camera.right = 60;
      sun.shadow.camera.top = 45;
      sun.shadow.camera.bottom = -45;
      scene.add(sun);

      // Base stadium surround
      const surroundGeo = new THREE.PlaneGeometry(WORLD_W + 24, WORLD_D + 20);
      surroundGeo.rotateX(-Math.PI / 2);
      const surroundMat = new THREE.MeshStandardMaterial({ color: 0x062c1c, roughness: 0.95 });
      const surround = new THREE.Mesh(surroundGeo, surroundMat);
      surround.position.y = -0.08;
      scene.add(surround);

      // Turf Plane
      const turfGeo = new THREE.PlaneGeometry(WORLD_W, WORLD_D);
      turfGeo.rotateX(-Math.PI / 2);
      const turfMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.02 });
      const turfMesh = new THREE.Mesh(turfGeo, turfMat);
      turfMesh.receiveShadow = true;
      scene.add(turfMesh);
      turfMeshRef.current = turfMesh;

      const goalsGroup = new THREE.Group();
      scene.add(goalsGroup);
      goalsGroupRef.current = goalsGroup;

      const entitiesGroup = new THREE.Group();
      scene.add(entitiesGroup);
      entitiesGroupRef.current = entitiesGroup;

      if (!ballTextureRef.current) {
        ballTextureRef.current = createSoccerBallTexture();
      }

      const ro = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const nw = Math.max(1, Math.floor(entry.contentRect.width));
        const nh = Math.max(1, Math.floor(entry.contentRect.height));
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh, false);
      });
      ro.observe(container);

      const rollAxisScratch = new THREE.Vector3();
      let rafId = 0;
      const animate = () => {
        rafId = requestAnimationFrame(animate);
        if (isExporting3DRef.current) {
          controls.update();
          return;
        }
        const lerpAlpha = latestPropsRef.current.isPlaying ? 0.14 : 0.32;
        for (const entry of dynamicTargetsRef.current.values()) {
          const oldX = entry.mesh.position.x;
          const oldZ = entry.mesh.position.z;
          const nx = oldX + (entry.tx - oldX) * lerpAlpha;
          const nz = oldZ + (entry.tz - oldZ) * lerpAlpha;
          entry.mesh.position.x = nx;
          entry.mesh.position.z = nz;

          if (entry.kind === 'ball') {
            const dx = nx - oldX;
            const dz = nz - oldZ;
            const stepDist = Math.hypot(dx, dz);
            if (stepDist > 0.0005) {
              rollAxisScratch.set(dz, 0, -dx).normalize();
              entry.mesh.rotateOnWorldAxis(rollAxisScratch, stepDist / BALL_RADIUS);
            }
            if (entry.isAerial && entry.totalDist > 0.8) {
              const rem = Math.hypot(entry.tx - nx, entry.tz - nz);
              const progress = Math.max(0, Math.min(1, 1 - rem / entry.totalDist));
              entry.mesh.position.y =
                BALL_RADIUS + 4 * progress * (1 - progress) * entry.apexY;
            } else {
              entry.mesh.position.y = BALL_RADIUS;
            }
          }
        }
        controls.update();
        renderer.render(scene, camera);
      };
      animate();

      return () => {
        cancelAnimationFrame(rafId);
        ro.disconnect();
        controls.dispose();
        clearGroupWithDispose(goalsGroup);
        clearGroupWithDispose(entitiesGroup);
        disposeObject3D(scene);
        ballTextureRef.current?.dispose();
        ballTextureRef.current = null;
        dynamicTargetsRef.current.clear();
        renderer.dispose();
        rendererRef.current = null;
        sceneRef.current = null;
        cameraRef.current = null;
        controlsRef.current = null;
        turfMeshRef.current = null;
        goalsGroupRef.current = null;
        entitiesGroupRef.current = null;
        lastTurfOverlayKeyRef.current = '';
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    }, []);

    // Update Camera Preset smoothly
    useEffect(() => {
      const cam = cameraRef.current;
      const ctrl = controlsRef.current;
      if (!cam || !ctrl) return;
      const cfg = CAMERA_PRESETS[preset];
      cam.position.set(...cfg.pos);
      ctrl.target.set(...cfg.target);
      ctrl.update();
    }, [preset]);

    // Update Turf Texture & 3D Regulation Goals when pitchMode / zones / arrows / isPitchFlipped / showThirdsZones change
    useEffect(() => {
      if (isExporting3DRef.current) return;
      const goalsGroup = goalsGroupRef.current;
      if (!goalsGroup) return;

      lastTurfOverlayKeyRef.current = '';
      updateTurfOverlay(pitchMode, zones, arrows, isPitchFlipped, showThirdsZones);
      clearGroupWithDispose(goalsGroup);

      const baseMode = getBasePitchMode(pitchMode);
      if (baseMode === 'f11') {
        const gLeft = buildRegulationGoal3D(7.6, 2.7, 2.2, false);
        gLeft.position.set(normToWorldX(3.5), 0, 0);
        const gRight = buildRegulationGoal3D(7.6, 2.7, 2.2, true);
        gRight.position.set(normToWorldX(96.5), 0, 0);
        goalsGroup.add(gLeft, gRight);
      } else if (baseMode === 'f9') {
        const gLeft = buildRegulationGoal3D(7.0, 2.4, 2.0, false);
        gLeft.position.set(normToWorldX(5.5), 0, 0);
        const gRight = buildRegulationGoal3D(7.0, 2.4, 2.0, true);
        gRight.position.set(normToWorldX(94.5), 0, 0);
        goalsGroup.add(gLeft, gRight);
      } else if (baseMode === 'media') {
        const gGoal = buildRegulationGoal3D(10.0, 3.0, 2.6, !isPitchFlipped);
        gGoal.position.set(normToWorldX(isPitchFlipped ? 4.5 : 95.5), 0, 0);
        goalsGroup.add(gGoal);
      } else if (baseMode === 'area') {
        const gGoal = buildRegulationGoal3D(15.0, 4.0, 3.6, !isPitchFlipped);
        gGoal.position.set(normToWorldX(isPitchFlipped ? 6.5 : 93.5), 0, 0);
        goalsGroup.add(gGoal);
      }
    }, [pitchMode, zones, arrows, isPitchFlipped, showThirdsZones]);

    // Sync Players, Technical Staff, Balls, and Equipment in real time
    useEffect(() => {
      if (isExporting3DRef.current) return;
      const group = entitiesGroupRef.current;
      if (!group) return;

      const prevPositions = new Map<string, { x: number; z: number }>();
      const prevQuaternions = new Map<string, THREE.Quaternion>();
      for (const [key, val] of dynamicTargetsRef.current.entries()) {
        prevPositions.set(key, { x: val.mesh.position.x, z: val.mesh.position.z });
        if (val.kind === 'ball') {
          prevQuaternions.set(key, val.mesh.quaternion.clone());
        }
      }

      populateEntitiesGroup(
        group,
        players,
        balls,
        equipment,
        teamAppearance,
        prevPositions,
        prevQuaternions,
        dynamicTargetsRef.current,
        false,
        ballTextureRef.current,
        prevFrameBalls,
        isFinalFrame,
        showPlayerNames
      );
    }, [players, balls, equipment, teamAppearance, prevFrameBalls, isFinalFrame, showPlayerNames]);

    return (
      <div className="relative w-full h-full min-h-0 rounded-xl overflow-hidden border border-emerald-900/70 shadow-2xl bg-slate-950">
        <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

        {/* Interactive 3D Camera Presets Bar */}
        <div className="absolute top-2 right-2 md:top-3 md:right-3 z-20 flex items-center gap-0.5 md:gap-1 bg-slate-900/90 backdrop-blur border border-slate-700/80 p-0.5 md:p-1 rounded-xl shadow-xl text-[10px] md:text-xs">
          <span className="px-2 text-[10px] font-bold uppercase tracking-wider text-emerald-400 hidden sm:inline">
            Cámara 3D
          </span>
          {(
            [
              { id: 'aerea', label: 'Aérea', icon: <Compass className="w-3 h-3 md:w-3.5 md:h-3.5" /> },
              { id: 'tribuna', label: 'Tribuna', icon: <Eye className="w-3 h-3 md:w-3.5 md:h-3.5" /> },
              {
                id: 'cesped',
                label: 'Ras de Césped',
                icon: <VideoCamIcon className="w-3 h-3 md:w-3.5 md:h-3.5" />,
              },
            ] as Array<{ id: CameraPreset3D; label: string; icon: React.ReactNode }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPreset(item.id)}
              className={`px-2 md:px-2.5 py-1 md:py-1.5 rounded-lg font-bold flex items-center gap-1 transition-all whitespace-nowrap touch-manipulation ${
                preset === item.id
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className="absolute bottom-3 left-3 z-20 px-2.5 py-1 rounded-lg bg-slate-950/80 border border-slate-800 text-[10px] text-slate-400 pointer-events-none">
          Arrastra para orbitar · Rueda para zoom · Sincronizado con Timeline
        </div>
      </div>
    );
  }
);

Pitch3DView.displayName = 'Pitch3DView';
