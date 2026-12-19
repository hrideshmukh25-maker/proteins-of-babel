import React, { useEffect, useRef, useState } from 'react';
import {
  CameraAnchor,
  Constellation,
  ConstellationMember,
  MarkedRoom,
  PaintedLine,
  SkyTool,
} from '../types';
import {
  FRACTAL_COLS,
  FRACTAL_ROWS,
  KD_MAX_RANGE,
  KD_MIN_RANGE,
  MACRO_GRID,
  Q_MAX_RANGE,
  Q_MIN_RANGE,
  TILE_AA,
  isPrefixFeasible,
  normalizeCameraAnchor,
  resolveSkyPoint,
  sumPrefixStats,
} from '../engine/fractal';
import { KYTE_DOOLITTLE, SIDECHAIN_CHARGE_74, entropyToStarRgb } from '../engine/biophysics';
import {
  Point2D,
  buildFreehandLineCheckpoints,
  buildStraightLineCheckpoints,
  orderConstellationMembers,
} from '../engine/lines';

interface SkyCanvasProps {
  camera: CameraAnchor;
  onCameraChange: (cam: CameraAnchor) => void;
  tool: SkyTool;
  checkpointCount: number;
  showAxes: boolean;
  constellations: Constellation[];
  projectAcrossFloors: boolean;
  paintedLine: PaintedLine | null;
  onPaintedLineChange: (line: PaintedLine | null) => void;
  markedRooms: MarkedRoom[];
  selectedSkyPoint: { x: number; y: number } | null;
  onSelectRoomPoint: (skyX: number, skyY: number, depth: number) => void;
  onSelectConstellationMember: (member: ConstellationMember, constellation: Constellation) => void;
  onSelectMarkedRoom: (room: MarkedRoom) => void;
}

const FIB_PALETTE_STEPS = 64;
const GOLDEN_ANGLE = 2.399963229728653; // ~137.508° in radians

function createGlowSprite(r: number, g: number, b: number, size = 32): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(0.26, `rgba(${r},${g},${b},0.68)`);
  grad.addColorStop(0.62, `rgba(${r},${g},${b},0.16)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return c;
}

/** Deterministic organic jitter using golden angle so stars look spread naturally */
function organicOffset(seed: number): { dx: number; dy: number } {
  const angle = seed * GOLDEN_ANGLE;
  const radius = 0.28 + 0.2 * ((Math.sin(seed * 12.9898) * 43758.5453) % 1);
  const absR = Math.abs(radius) % 0.44;
  return {
    dx: Math.cos(angle) * absR,
    dy: Math.sin(angle) * absR,
  };
}

export const SkyCanvas: React.FC<SkyCanvasProps> = ({
  camera,
  onCameraChange,
  tool,
  checkpointCount,
  showAxes,
  constellations,
  projectAcrossFloors,
  paintedLine,
  onPaintedLineChange,
  markedRooms,
  selectedSkyPoint,
  onSelectRoomPoint,
  onSelectConstellationMember,
  onSelectMarkedRoom,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const spritesRef = useRef<HTMLCanvasElement[]>([]);
  const whiteSpriteRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 960, height: 640 });

  const cameraRef = useRef(camera);
  cameraRef.current = camera;

  const pinchRef = useRef<{ active: boolean; lastDist: number }>({
    active: false,
    lastDist: 0,
  });

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    stroke: Point2D[];
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    stroke: [],
  });

  const [previewStroke, setPreviewStroke] = useState<Point2D[]>([]);
  const [straightStart, setStraightStart] = useState<Point2D | null>(null);
  const [hoverPoint, setHoverPoint] = useState<Point2D | null>(null);

  // Build continuous 64-step Fibonacci glow sprite palette once
  useEffect(() => {
    const list: HTMLCanvasElement[] = [];
    for (let i = 0; i < FIB_PALETTE_STEPS; i++) {
      const t = i / (FIB_PALETTE_STEPS - 1);
      const [r, g, b] = entropyToStarRgb(t);
      list.push(createGlowSprite(r, g, b, 32));
    }
    spritesRef.current = list;
    whiteSpriteRef.current = createGlowSprite(255, 255, 255, 32);
  }, []);

  // Track container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Full-bleed viewport: use the entire screen so dots cover edge-to-edge
  const getViewportScale = () => {
    const sq = Math.max(size.width, size.height);
    const left = (size.width - sq) * 0.5;
    const top = (size.height - sq) * 0.5;
    return { left, top, sq };
  };

  const getCameraView = () => {
    const { left, top, sq } = getViewportScale();
    const zoomFactor =
      camera.prefixPath.length === 0
        ? Math.max(1, camera.localZoom * MACRO_GRID)
        : Math.pow(Math.sqrt(FRACTAL_COLS * FRACTAL_ROWS), camera.prefixPath.length) *
          camera.localZoom *
          MACRO_GRID;

    let cu = camera.localU;
    let cv = camera.localV;
    for (let i = camera.prefixPath.length - 1; i >= 0; i--) {
      const tile = camera.prefixPath[i];
      const col = tile % FRACTAL_COLS;
      const row = Math.floor(tile / FRACTAL_COLS);
      const rowFromBottom = FRACTAL_ROWS - 1 - row;
      cu = (col + cu) / FRACTAL_COLS;
      cv = (rowFromBottom + cv) / FRACTAL_ROWS;
    }

    const centerX =
      camera.prefixPath.length === 0 && camera.localZoom <= 0.08
        ? 0.5
        : (camera.macroX + cu) / MACRO_GRID;
    const centerY =
      camera.prefixPath.length === 0 && camera.localZoom <= 0.08
        ? 0.5
        : (camera.macroY + cv) / MACRO_GRID;

    return { left, top, sq, zoomFactor, centerX, centerY };
  };

  const skyToScreen = (sx: number, sy: number) => {
    const { zoomFactor, centerX, centerY, sq } = getCameraView();
    const px = size.width * 0.5 + (sx - centerX) * sq * zoomFactor;
    const py = size.height * 0.5 - (sy - centerY) * sq * zoomFactor;
    return { x: px, y: py };
  };

  const screenToSky = (px: number, py: number): Point2D => {
    const { zoomFactor, centerX, centerY, sq } = getCameraView();
    const sx = centerX + (px - size.width * 0.5) / (sq * zoomFactor);
    const sy = centerY - (py - size.height * 0.5) / (sq * zoomFactor);
    return {
      x: Math.max(0.0001, Math.min(0.9999, sx)),
      y: Math.max(0.0001, Math.min(0.9999, sy)),
    };
  };

  // Main render loop (full-bleed organic starfield)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Deep dark sky background
    ctx.fillStyle = '#04070f';
    ctx.fillRect(0, 0, size.width, size.height);

    const { sq, zoomFactor, centerX, centerY } = getCameraView();
    const sprites = spritesRef.current;
    const hasSprites = sprites.length === FIB_PALETTE_STEPS;

    // Subtle deep-space ambient gradient across full screen
    const bgGrad = ctx.createRadialGradient(
      size.width * 0.5,
      size.height * 0.48,
      20,
      size.width * 0.5,
      size.height * 0.5,
      Math.max(size.width, size.height) * 0.72
    );
    bgGrad.addColorStop(0, 'rgba(20, 32, 68, 0.28)');
    bgGrad.addColorStop(0.55, 'rgba(8, 14, 30, 0.14)');
    bgGrad.addColorStop(1, 'rgba(4, 7, 15, 0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size.width, size.height);

    // Ambient distant dust stars so the entire screen feels richly filled
    if (hasSprites) {
      const dustCount = Math.min(260, Math.floor((size.width * size.height) / 3600));
      for (let i = 0; i < dustCount; i++) {
        const fx = ((i * 0.61803398875) % 1);
        const fy = ((i * 0.38196601125 + Math.sin(i * 1.7) * 0.17 + 1) % 1);
        const px = fx * size.width;
        const py = fy * size.height;
        const spriteIdx = Math.floor(((i * 0.61803398875 * 7) % 1) * FIB_PALETTE_STEPS);
        const d = 3 + (i % 5) * 1.4;
        ctx.globalAlpha = 0.08 + (i % 4) * 0.03;
        ctx.drawImage(sprites[spriteIdx], px - d * 0.5, py - d * 0.5, d, d);
      }
      ctx.globalAlpha = 1;
    }

    // Ultra-subtle macro grid hairlines (no zone labels or banners)
    if (zoomFactor < 10 && showAxes) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.04)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < MACRO_GRID; i++) {
        const s = i / MACRO_GRID;
        const p1 = skyToScreen(s, 0);
        const p2 = skyToScreen(s, 1);
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        const q1 = skyToScreen(0, s);
        const q2 = skyToScreen(1, s);
        ctx.moveTo(q1.x, q1.y);
        ctx.lineTo(q2.x, q2.y);
      }
      ctx.stroke();
    }

    const halfSpanX = (size.width * 0.55) / (sq * zoomFactor);
    const halfSpanY = (size.height * 0.55) / (sq * zoomFactor);
    const minBx = Math.max(0, Math.floor((centerX - halfSpanX) * MACRO_GRID));
    const maxBx = Math.min(MACRO_GRID - 1, Math.floor((centerX + halfSpanX) * MACRO_GRID));
    const minBy = Math.max(0, Math.floor((centerY - halfSpanY) * MACRO_GRID));
    const maxBy = Math.min(MACRO_GRID - 1, Math.floor((centerY + halfSpanY) * MACRO_GRID));

    const drawMacroStarfield = () => {
      const cellScreenW = (sq * zoomFactor) / MACRO_GRID;
      for (let bx = minBx; bx <= maxBx; bx++) {
        for (let by = minBy; by <= maxBy; by++) {
          const cellOriginX = bx / MACRO_GRID;
          const cellOriginY = by / MACRO_GRID;

          for (let t = 0; t < 20; t++) {
            const aa = TILE_AA[t];
            if (
              !isPrefixFeasible(
                camera.floor,
                bx,
                by,
                1,
                KYTE_DOOLITTLE[aa],
                SIDECHAIN_CHARGE_74[aa]
              )
            ) {
              continue;
            }
            const col = t % FRACTAL_COLS;
            const row = Math.floor(t / FRACTAL_COLS);
            const rowFromBottom = FRACTAL_ROWS - 1 - row;
            const jitter = organicOffset(bx * 101 + by * 37 + t * 17);

            const tx =
              cellOriginX + (col + 0.5 + jitter.dx) / (FRACTAL_COLS * MACRO_GRID);
            const ty =
              cellOriginY + (rowFromBottom + 0.5 + jitter.dy) / (FRACTAL_ROWS * MACRO_GRID);
            const sp = skyToScreen(tx, ty);
            if (sp.x < -30 || sp.x > size.width + 30 || sp.y < -30 || sp.y > size.height + 30) {
              continue;
            }

            // Continuous Fibonacci hue index based on cell + tile position
            const ent = ((bx * 0.61803398875 + by * 0.38196601125 + t * 0.047) % 1);
            const spriteIdx = Math.min(
              FIB_PALETTE_STEPS - 1,
              Math.floor(ent * FIB_PALETTE_STEPS)
            );
            const dotSize = Math.max(4, Math.min(20, cellScreenW * 0.18));

            if (hasSprites) {
              ctx.globalAlpha = 0.42 + (t % 3) * 0.1;
              ctx.drawImage(
                sprites[spriteIdx],
                sp.x - dotSize * 0.5,
                sp.y - dotSize * 0.5,
                dotSize,
                dotSize
              );
            }

            // Deeper softly blurred layer when zoomed in
            if (cellScreenW > 85) {
              const sKD1 = KYTE_DOOLITTLE[aa];
              const sQ1 = SIDECHAIN_CHARGE_74[aa];
              for (let t2 = 0; t2 < 20; t2 += 2) {
                const aa2 = TILE_AA[t2];
                if (
                  !isPrefixFeasible(
                    camera.floor,
                    bx,
                    by,
                    2,
                    sKD1 + KYTE_DOOLITTLE[aa2],
                    sQ1 + SIDECHAIN_CHARGE_74[aa2]
                  )
                ) {
                  continue;
                }
                const j2 = organicOffset(bx * 211 + by * 89 + t * 31 + t2 * 7);
                const c2 = t2 % FRACTAL_COLS;
                const rb2 = FRACTAL_ROWS - 1 - Math.floor(t2 / FRACTAL_COLS);
                const tx2 =
                  cellOriginX +
                  (col + (c2 + 0.5 + j2.dx) / FRACTAL_COLS) / (FRACTAL_COLS * MACRO_GRID);
                const ty2 =
                  cellOriginY +
                  (rowFromBottom + (rb2 + 0.5 + j2.dy) / FRACTAL_ROWS) / (FRACTAL_ROWS * MACRO_GRID);
                const sp2 = skyToScreen(tx2, ty2);
                const s2 = Math.max(3, Math.min(13, (cellScreenW / FRACTAL_COLS) * 0.25));
                const si2 = (spriteIdx + t2 * 3) % FIB_PALETTE_STEPS;
                if (hasSprites) {
                  ctx.globalAlpha = 0.22;
                  ctx.drawImage(sprites[si2], sp2.x - s2 * 0.5, sp2.y - s2 * 0.5, s2, s2);
                }
              }
            }
          }
        }
      }
      ctx.globalAlpha = 1;
    };

    const drawDeepAnchorFractal = () => {
      const { sumKD, sumQ } = sumPrefixStats(camera.prefixPath);
      const depthNow = camera.prefixPath.length;
      const cellPx = Math.min(size.width, size.height) * camera.localZoom;
      const ox = size.width * 0.5 - camera.localU * cellPx;
      const oy = size.height * 0.5 - (1 - camera.localV) * cellPx;

      for (let t = 0; t < 20; t++) {
        const aa = TILE_AA[t];
        const feasible = isPrefixFeasible(
          camera.floor,
          camera.macroX,
          camera.macroY,
          depthNow + 1,
          sumKD + KYTE_DOOLITTLE[aa],
          sumQ + SIDECHAIN_CHARGE_74[aa]
        );
        if (!feasible) continue;

        const col = t % FRACTAL_COLS;
        const row = Math.floor(t / FRACTAL_COLS);
        const tw = cellPx / FRACTAL_COLS;
        const th = cellPx / FRACTAL_ROWS;
        const jitter = organicOffset(depthNow * 53 + t * 23);
        const cx = ox + (col + 0.5 + jitter.dx * 0.45) * tw;
        const cy = oy + (row + 0.5 + jitter.dy * 0.45) * th;

        const ent = ((depthNow * 0.61803398875 + t * 0.05) % 1);
        const si = Math.floor(ent * FIB_PALETTE_STEPS);
        const dot = Math.max(5, Math.min(30, Math.min(tw, th) * 0.28));

        if (hasSprites) {
          ctx.globalAlpha = 0.65;
          ctx.drawImage(sprites[si], cx - dot * 0.5, cy - dot * 0.5, dot, dot);
        }

        if (tw > 48 && th > 48) {
          ctx.globalAlpha = 0.45;
          ctx.fillStyle = '#e0f2fe';
          ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillText(aa, cx - 4, cy + 4);
        }

        // Deeper blurred stars
        if (tw > 55 && depthNow + 2 <= camera.floor) {
          const sKD2 = sumKD + KYTE_DOOLITTLE[aa];
          const sQ2 = sumQ + SIDECHAIN_CHARGE_74[aa];
          for (let t2 = 0; t2 < 20; t2++) {
            const aa2 = TILE_AA[t2];
            if (
              !isPrefixFeasible(
                camera.floor,
                camera.macroX,
                camera.macroY,
                depthNow + 2,
                sKD2 + KYTE_DOOLITTLE[aa2],
                sQ2 + SIDECHAIN_CHARGE_74[aa2]
              )
            ) {
              continue;
            }
            const j2 = organicOffset(depthNow * 97 + t * 41 + t2 * 11);
            const c2 = t2 % FRACTAL_COLS;
            const r2 = Math.floor(t2 / FRACTAL_COLS);
            const px2 = ox + col * tw + (c2 + 0.5 + j2.dx * 0.5) * (tw / FRACTAL_COLS);
            const py2 = oy + row * th + (r2 + 0.5 + j2.dy * 0.5) * (th / FRACTAL_ROWS);
            const d2 = Math.max(3, Math.min(14, (tw / FRACTAL_COLS) * 0.36));
            const si2 = (si + t2 * 3) % FIB_PALETTE_STEPS;
            if (hasSprites) {
              ctx.globalAlpha = 0.24;
              ctx.drawImage(sprites[si2], px2 - d2 * 0.5, py2 - d2 * 0.5, d2, d2);
            }
          }
        }
      }
      ctx.globalAlpha = 1;
    };

    if (camera.prefixPath.length === 0) {
      drawMacroStarfield();
    } else {
      drawDeepAnchorFractal();
    }

    // Active Constellations
    constellations.forEach((cst) => {
      if (!cst.visible) return;
      const filtered = projectAcrossFloors
        ? cst.members
        : cst.members.filter((m) => m.length === camera.floor);
      if (filtered.length === 0) return;

      const ordered = orderConstellationMembers(filtered);

      if (ordered.length >= 2) {
        ctx.save();
        ctx.strokeStyle = cst.color;
        ctx.lineWidth = 1.75;
        ctx.globalAlpha = 0.65;
        ctx.shadowColor = cst.color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ordered.forEach((m, i) => {
          const p = skyToScreen(m.skyX, m.skyY);
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.stroke();
        ctx.restore();
      }

      ordered.forEach((m) => {
        const p = skyToScreen(m.skyX, m.skyY);
        const haloSize = m.xrayPdbId ? 24 : 18;
        if (whiteSpriteRef.current) {
          ctx.globalAlpha = 0.85;
          ctx.drawImage(whiteSpriteRef.current, p.x - haloSize * 0.5, p.y - haloSize * 0.5, haloSize, haloSize);
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = cst.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, m.xrayPdbId ? 3.8 : 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      });
    });

    // Painted Line & Checkpoints
    if (paintedLine && paintedLine.checkpoints.length > 0) {
      ctx.save();
      ctx.strokeStyle = paintedLine.color;
      ctx.lineWidth = 2;
      ctx.setLineDash(paintedLine.mode === 'parallel' ? [6, 4] : []);
      ctx.shadowColor = paintedLine.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      paintedLine.checkpoints.forEach((cp, i) => {
        const p = skyToScreen(cp.skyX, cp.skyY);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      ctx.restore();

      paintedLine.checkpoints.forEach((cp) => {
        const p = skyToScreen(cp.skyX, cp.skyY);
        ctx.fillStyle = paintedLine.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#04070f';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      });
    }

    // Preview stroke
    if (previewStroke.length >= 2) {
      ctx.save();
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      previewStroke.forEach((pt, i) => {
        const p = skyToScreen(pt.x, pt.y);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      ctx.restore();
    }

    // Marked Rooms
    markedRooms.forEach((mr) => {
      const p = skyToScreen(mr.skyX, mr.skyY);
      ctx.save();
      ctx.strokeStyle = mr.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = mr.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // Selected room reticle
    if (selectedSkyPoint) {
      const p = skyToScreen(selectedSkyPoint.x, selectedSkyPoint.y);
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Quiet outer-edge axis ticks (floating minimally at screen edges)
    if (showAxes) {
      ctx.save();
      ctx.fillStyle = 'rgba(148, 163, 184, 0.52)';
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        'Water-Affinity (water-loving ← → water-repelling)',
        size.width * 0.5,
        size.height - 10
      );
      ctx.save();
      ctx.translate(14, size.height * 0.5);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillText('Electrical Charge', 0, 0);
      ctx.restore();
      ctx.restore();
    }
  }, [
    size,
    camera,
    showAxes,
    constellations,
    projectAcrossFloors,
    paintedLine,
    previewStroke,
    markedRooms,
    selectedSkyPoint,
  ]);

  const applySmoothZoom = (factor: number, focalX?: number, focalY?: number) => {
    const cam = cameraRef.current;
    if (cam.prefixPath.length === 0 && cam.localZoom < 0.85 && factor > 1 && focalX !== undefined && focalY !== undefined) {
      const skyPt = screenToSky(focalX, focalY);
      const bx = Math.max(0, Math.min(MACRO_GRID - 1, Math.floor(skyPt.x * MACRO_GRID)));
      const by = Math.max(0, Math.min(MACRO_GRID - 1, Math.floor(skyPt.y * MACRO_GRID)));
      onCameraChange(
        normalizeCameraAnchor({
          ...cam,
          macroX: bx,
          macroY: by,
          localU: skyPt.x * MACRO_GRID - bx,
          localV: skyPt.y * MACRO_GRID - by,
          localZoom: cam.localZoom * factor,
        })
      );
    } else {
      onCameraChange(
        normalizeCameraAnchor({
          ...cam,
          localZoom: cam.localZoom * factor,
        })
      );
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    // Smooth exponential wheel zoom
    const factor = Math.exp(-e.deltaY * 0.0018);
    const rect = e.currentTarget.getBoundingClientRect();
    applySmoothZoom(factor, e.clientX - rect.left, e.clientY - rect.top);
  };

  // Mobile two-finger pinch-to-zoom
  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = { active: true, lastDist: Math.hypot(dx, dy) };
      dragRef.current.active = false;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 2 && pinchRef.current.active) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (pinchRef.current.lastDist > 0) {
        const factor = Math.pow(dist / pinchRef.current.lastDist, 1.15);
        const rect = e.currentTarget.getBoundingClientRect();
        const midX = (e.touches[0].clientX + e.touches[1].clientX) * 0.5 - rect.left;
        const midY = (e.touches[0].clientY + e.touches[1].clientY) * 0.5 - rect.top;
        applySmoothZoom(factor, midX, midY);
      }
      pinchRef.current.lastDist = dist;
    }
  };

  const handleTouchEnd = () => {
    pinchRef.current.active = false;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pinchRef.current.active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const skyPt = screenToSky(mx, my);

    dragRef.current.active = true;
    dragRef.current.moved = false;
    dragRef.current.startX = mx;
    dragRef.current.startY = my;
    dragRef.current.lastX = mx;
    dragRef.current.lastY = my;

    if (tool === 'freehand') {
      dragRef.current.stroke = [skyPt];
      setPreviewStroke([skyPt]);
    } else if (tool === 'straight') {
      if (!straightStart) {
        setStraightStart(skyPt);
        setPreviewStroke([skyPt, skyPt]);
      } else {
        const cps = buildStraightLineCheckpoints(
          straightStart,
          skyPt,
          checkpointCount,
          camera.floor
        );
        onPaintedLineChange({
          id: `line-${Date.now()}`,
          name: 'Straight Line',
          color: '#f472b6',
          floor: camera.floor,
          mode: 'straight',
          checkpoints: cps,
          createdAt: Date.now(),
        });
        setStraightStart(null);
        setPreviewStroke([]);
      }
      dragRef.current.active = false;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pinchRef.current.active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const skyPt = screenToSky(mx, my);
    setHoverPoint(skyPt);

    if (tool === 'straight' && straightStart) {
      setPreviewStroke([straightStart, skyPt]);
      return;
    }

    if (!dragRef.current.active) return;

    const dx = mx - dragRef.current.lastX;
    const dy = my - dragRef.current.lastY;
    dragRef.current.lastX = mx;
    dragRef.current.lastY = my;

    if (Math.hypot(mx - dragRef.current.startX, my - dragRef.current.startY) > 4) {
      dragRef.current.moved = true;
    }

    if (tool === 'freehand') {
      dragRef.current.stroke.push(skyPt);
      setPreviewStroke([...dragRef.current.stroke]);
    } else if (tool === 'inspect') {
      const { sq } = getViewportScale();
      const cellPx = sq * camera.localZoom;
      const du = -dx / cellPx;
      const dv = dy / cellPx;

      let nextMacroX = camera.macroX;
      let nextMacroY = camera.macroY;
      let nextU = camera.localU + du;
      let nextV = camera.localV + dv;

      if (camera.prefixPath.length === 0) {
        while (nextU < 0 && nextMacroX > 0) { nextU += 1; nextMacroX--; }
        while (nextU >= 1 && nextMacroX < MACRO_GRID - 1) { nextU -= 1; nextMacroX++; }
        while (nextV < 0 && nextMacroY > 0) { nextV += 1; nextMacroY--; }
        while (nextV >= 1 && nextMacroY < MACRO_GRID - 1) { nextV -= 1; nextMacroY++; }
      }

      onCameraChange({
        ...camera,
        macroX: nextMacroX,
        macroY: nextMacroY,
        localU: Math.max(0, Math.min(1, nextU)),
        localV: Math.max(0, Math.min(1, nextV)),
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;

    if (tool === 'freehand') {
      if (dragRef.current.stroke.length >= 2) {
        const cps = buildFreehandLineCheckpoints(
          dragRef.current.stroke,
          checkpointCount,
          camera.floor
        );
        onPaintedLineChange({
          id: `line-${Date.now()}`,
          name: 'Painted Line',
          color: '#f472b6',
          floor: camera.floor,
          mode: 'freehand',
          checkpoints: cps,
          createdAt: Date.now(),
        });
      }
      dragRef.current.stroke = [];
      setPreviewStroke([]);
      return;
    }

    if (tool === 'inspect' && !dragRef.current.moved) {
      const rect = e.currentTarget.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      for (const cst of constellations) {
        if (!cst.visible) continue;
        const members = projectAcrossFloors
          ? cst.members
          : cst.members.filter((m) => m.length === camera.floor);
        for (const m of members) {
          const sp = skyToScreen(m.skyX, m.skyY);
          if (Math.hypot(mx - sp.x, my - sp.y) <= 12) {
            onSelectConstellationMember(m, cst);
            return;
          }
        }
      }

      for (const mr of markedRooms) {
        const sp = skyToScreen(mr.skyX, mr.skyY);
        if (Math.hypot(mx - sp.x, my - sp.y) <= 12) {
          onSelectMarkedRoom(mr);
          return;
        }
      }

      const skyPt = screenToSky(mx, my);
      const clickDepth = Math.min(camera.floor, Math.max(4, camera.prefixPath.length + 2));
      onSelectRoomPoint(skyPt.x, skyPt.y, clickDepth);
    }
  };

  const cursorClass =
    tool === 'freehand' || tool === 'straight'
      ? 'cursor-crosshair'
      : 'cursor-grab active:cursor-grabbing';

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#04070f]">
      <canvas
        ref={canvasRef}
        className={`block h-full w-full touch-none ${cursorClass}`}
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          dragRef.current.active = false;
          setHoverPoint(null);
        }}
      />

      {hoverPoint && (
        <div className="pointer-events-none absolute bottom-2 right-3 rounded bg-[#070c18]/75 px-2 py-0.5 font-mono text-[10px] text-slate-400 backdrop-blur-sm">
          W {(KD_MIN_RANGE + hoverPoint.x * (KD_MAX_RANGE - KD_MIN_RANGE)).toFixed(2)} • Q{' '}
          {(Q_MIN_RANGE + hoverPoint.y * (Q_MAX_RANGE - Q_MIN_RANGE)).toFixed(2)} •{' '}
          {resolveSkyPoint(camera.floor, hoverPoint.x, hoverPoint.y, 2).coordinate.prefixPath.length > 0
            ? `Cell ${Math.floor(hoverPoint.x * MACRO_GRID)}-${Math.floor(hoverPoint.y * MACRO_GRID)}`
            : ''}
        </div>
      )}
    </div>
  );
};
