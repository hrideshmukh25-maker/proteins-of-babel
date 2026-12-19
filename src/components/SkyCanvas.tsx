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

/** Pre-rendered soft glow sprite for fast 60fps depth-blurred star dots */
function createGlowSprite(r: number, g: number, b: number, size = 32): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(0.28, `rgba(${r},${g},${b},0.65)`);
  grad.addColorStop(0.65, `rgba(${r},${g},${b},0.14)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return c;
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
  const [size, setSize] = useState({ width: 960, height: 640 });

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    stroke: Point2D[];
    straightStart: Point2D | null;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    stroke: [],
    straightStart: null,
  });

  const [previewStroke, setPreviewStroke] = useState<Point2D[]>([]);
  const [straightStart, setStraightStart] = useState<Point2D | null>(null);
  const [hoverPoint, setHoverPoint] = useState<Point2D | null>(null);

  // Build soft glow sprites once
  useEffect(() => {
    const palette: [number, number, number][] = [
      [148, 130, 255], // cool violet (low variety)
      [115, 195, 245], // slate cyan (medium variety)
      [252, 225, 165], // soft warm gold (high variety)
      [255, 255, 255], // bright star highlight
    ];
    spritesRef.current = palette.map(([r, g, b]) => createGlowSprite(r, g, b, 32));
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

  // Convert between normalized sky (0..1, y=0 bottom) and screen pixels
  const getViewportSquare = (w: number, h: number) => {
    const padX = showAxes ? 48 : 16;
    const padY = showAxes ? 42 : 16;
    const sq = Math.max(120, Math.min(w - padX * 2, h - padY * 2));
    const left = (w - sq) * 0.5;
    const top = (h - sq) * 0.5;
    return { left, top, sq };
  };

  // Compute current camera center in full-sky normalized coordinates (only used for overview overlays)
  const getCameraView = () => {
    const { left, top, sq } = getViewportSquare(size.width, size.height);
    const cellScale =
      camera.prefixPath.length === 0 && camera.localZoom < 1
        ? 1 / MACRO_GRID
        : 1 / MACRO_GRID;
    // Scale factor relative to the full 0..1 sky square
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

    const centerX = camera.prefixPath.length === 0 && camera.localZoom <= 0.08
      ? 0.5
      : (camera.macroX + cu) * cellScale;
    const centerY = camera.prefixPath.length === 0 && camera.localZoom <= 0.08
      ? 0.5
      : (camera.macroY + cv) * cellScale;

    return { left, top, sq, zoomFactor, centerX, centerY };
  };

  const skyToScreen = (sx: number, sy: number) => {
    const { left, top, sq, zoomFactor, centerX, centerY } = getCameraView();
    const px = left + sq * 0.5 + (sx - centerX) * sq * zoomFactor;
    const py = top + sq * 0.5 - (sy - centerY) * sq * zoomFactor;
    return { x: px, y: py };
  };

  const screenToSky = (px: number, py: number): Point2D => {
    const { left, top, sq, zoomFactor, centerX, centerY } = getCameraView();
    const sx = centerX + (px - (left + sq * 0.5)) / (sq * zoomFactor);
    const sy = centerY - (py - (top + sq * 0.5)) / (sq * zoomFactor);
    return {
      x: Math.max(0.0001, Math.min(0.9999, sx)),
      y: Math.max(0.0001, Math.min(0.9999, sy)),
    };
  };

  // Main render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Clear deep space
    ctx.fillStyle = '#04070f';
    ctx.fillRect(0, 0, size.width, size.height);

    const { left, top, sq, zoomFactor, centerX, centerY } = getCameraView();
    const sprites = spritesRef.current;
    const hasSprites = sprites.length === 4;

    // Subtle radial depth glow in the sky viewport
    const bgGrad = ctx.createRadialGradient(
      size.width * 0.5,
      size.height * 0.5,
      sq * 0.05,
      size.width * 0.5,
      size.height * 0.5,
      sq * 0.78
    );
    bgGrad.addColorStop(0, 'rgba(18, 28, 56, 0.28)');
    bgGrad.addColorStop(1, 'rgba(4, 7, 15, 0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size.width, size.height);

    // Clip to the sky square
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, sq, sq);
    ctx.clip();

    // 1. Macro-grid subtle hairlines (no zone labels or banners!)
    if (zoomFactor < 12) {
      const lineAlpha = Math.max(0.03, Math.min(0.11, 0.14 / Math.sqrt(zoomFactor)));
      ctx.strokeStyle = `rgba(148, 163, 184, ${lineAlpha})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= MACRO_GRID; i++) {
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

    // 2. Layered fractal star field (exact O(1) feasibility pruning per macro-cell)
    const minVisibleSkyX = Math.max(0, centerX - 0.5 / zoomFactor);
    const maxVisibleSkyX = Math.min(1, centerX + 0.5 / zoomFactor);
    const minVisibleSkyY = Math.max(0, centerY - 0.5 / zoomFactor);
    const maxVisibleSkyY = Math.min(1, centerY + 0.5 / zoomFactor);

    const startBx = Math.max(0, Math.floor(minVisibleSkyX * MACRO_GRID));
    const endBx = Math.min(MACRO_GRID - 1, Math.floor(maxVisibleSkyX * MACRO_GRID));
    const startBy = Math.max(0, Math.floor(minVisibleSkyY * MACRO_GRID));
    const endBy = Math.min(MACRO_GRID - 1, Math.floor(maxVisibleSkyY * MACRO_GRID));

    const drawMacroBackgroundStars = () => {
      for (let bx = startBx; bx <= endBx; bx++) {
        for (let by = startBy; by <= endBy; by++) {
          const cellScreenW = (sq * zoomFactor) / MACRO_GRID;
          // Draw the 20 first-level tiles inside each visible macro cell
          const cellOriginX = bx / MACRO_GRID;
          const cellOriginY = by / MACRO_GRID;

          for (let t = 0; t < 20; t++) {
            const aa = TILE_AA[t];
            const feasible = isPrefixFeasible(
              camera.floor,
              bx,
              by,
              1,
              KYTE_DOOLITTLE[aa],
              SIDECHAIN_CHARGE_74[aa]
            );
            const col = t % FRACTAL_COLS;
            const row = Math.floor(t / FRACTAL_COLS);
            const rowFromBottom = FRACTAL_ROWS - 1 - row;

            const tx = cellOriginX + (col + 0.5) / (FRACTAL_COLS * MACRO_GRID);
            const ty = cellOriginY + (rowFromBottom + 0.5) / (FRACTAL_ROWS * MACRO_GRID);
            const sp = skyToScreen(tx, ty);

            if (!feasible) continue;

            // Deterministic pseudo-entropy from cell + tile
            const ent = ((bx * 31 + by * 17 + t * 13) % 100) / 100;
            const spriteIdx = ent < 0.33 ? 0 : ent < 0.66 ? 1 : 2;
            const dotSize = Math.max(3, Math.min(18, cellScreenW * 0.19));

            if (hasSprites) {
              ctx.globalAlpha = zoomFactor > 2 ? 0.32 : 0.42;
              ctx.drawImage(sprites[spriteIdx], sp.x - dotSize * 0.5, sp.y - dotSize * 0.5, dotSize, dotSize);
            } else {
              const [r, g, b] = entropyToStarRgb(ent);
              ctx.fillStyle = `rgba(${r},${g},${b},0.4)`;
              ctx.beginPath();
              ctx.arc(sp.x, sp.y, dotSize * 0.25, 0, Math.PI * 2);
              ctx.fill();
            }

            // When zoomed in closer, render softly blurred deeper sub-tiles
            if (cellScreenW > 95) {
              const sumKD1 = KYTE_DOOLITTLE[aa];
              const sumQ1 = SIDECHAIN_CHARGE_74[aa];
              const subW = cellScreenW / FRACTAL_COLS;
              for (let t2 = 0; t2 < 20; t2++) {
                const aa2 = TILE_AA[t2];
                if (
                  !isPrefixFeasible(
                    camera.floor,
                    bx,
                    by,
                    2,
                    sumKD1 + KYTE_DOOLITTLE[aa2],
                    sumQ1 + SIDECHAIN_CHARGE_74[aa2]
                  )
                ) {
                  continue;
                }
                const c2 = t2 % FRACTAL_COLS;
                const r2 = Math.floor(t2 / FRACTAL_COLS);
                const rb2 = FRACTAL_ROWS - 1 - r2;
                const tx2 =
                  cellOriginX +
                  (col + (c2 + 0.5) / FRACTAL_COLS) / (FRACTAL_COLS * MACRO_GRID);
                const ty2 =
                  cellOriginY +
                  (rowFromBottom + (rb2 + 0.5) / FRACTAL_ROWS) / (FRACTAL_ROWS * MACRO_GRID);
                const sp2 = skyToScreen(tx2, ty2);
                const s2 = Math.max(2, Math.min(14, subW * 0.24));
                if (hasSprites) {
                  ctx.globalAlpha = 0.22;
                  const si = (spriteIdx + (t2 % 3)) % 3;
                  ctx.drawImage(sprites[si], sp2.x - s2 * 0.5, sp2.y - s2 * 0.5, s2, s2);
                }
              }
            }
          }
        }
      }
      ctx.globalAlpha = 1;
    };

    const drawDeepAnchorFractal = () => {
      // Razor-sharp arbitrary-depth recursive rendering relative to the current camera prefixPath
      const { sumKD, sumQ } = sumPrefixStats(camera.prefixPath);
      const depthNow = camera.prefixPath.length;
      const cellPx = sq * camera.localZoom;
      const ox = left + sq * 0.5 - camera.localU * cellPx;
      const oy = top + sq * 0.5 - (1 - camera.localV) * cellPx;

      // Subtle border of current tile
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox, oy, cellPx, cellPx);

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
        const col = t % FRACTAL_COLS;
        const row = Math.floor(t / FRACTAL_COLS);
        const tw = cellPx / FRACTAL_COLS;
        const th = cellPx / FRACTAL_ROWS;
        const tx = ox + col * tw;
        const ty = oy + row * th;

        ctx.strokeStyle = feasible
          ? 'rgba(148, 163, 184, 0.10)'
          : 'rgba(15, 23, 42, 0.35)';
        ctx.strokeRect(tx, ty, tw, th);

        if (!feasible) continue;

        // Crisp near-layer star dot
        const ent = ((depthNow * 19 + t * 37) % 100) / 100;
        const si = ent < 0.33 ? 0 : ent < 0.66 ? 1 : 2;
        const dot = Math.max(4, Math.min(26, Math.min(tw, th) * 0.28));
        if (hasSprites) {
          ctx.globalAlpha = 0.55;
          ctx.drawImage(sprites[si], tx + tw * 0.5 - dot * 0.5, ty + th * 0.5 - dot * 0.5, dot, dot);
        }

        // Faint letter label inside larger tiles when deeply zoomed
        if (tw > 46 && th > 46) {
          ctx.globalAlpha = 0.38;
          ctx.fillStyle = '#bae6fd';
          ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillText(aa, tx + 6, ty + 15);
        }

        // Softly blurred deeper layer (depth + 2)
        if (tw > 60 && depthNow + 2 <= camera.floor) {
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
            const c2 = t2 % FRACTAL_COLS;
            const r2 = Math.floor(t2 / FRACTAL_COLS);
            const px2 = tx + (c2 + 0.5) * (tw / FRACTAL_COLS);
            const py2 = ty + (r2 + 0.5) * (th / FRACTAL_ROWS);
            const d2 = Math.max(2, Math.min(12, (tw / FRACTAL_COLS) * 0.35));
            if (hasSprites) {
              ctx.globalAlpha = 0.2;
              ctx.drawImage(sprites[(si + t2) % 3], px2 - d2 * 0.5, py2 - d2 * 0.5, d2, d2);
            }
          }
        }
      }
      ctx.globalAlpha = 1;
    };

    if (camera.prefixPath.length === 0) {
      drawMacroBackgroundStars();
    } else {
      drawDeepAnchorFractal();
    }

    // 3. Draw Active Constellations
    constellations.forEach((cst) => {
      if (!cst.visible) return;
      const filtered = projectAcrossFloors
        ? cst.members
        : cst.members.filter((m) => m.length === camera.floor);
      if (filtered.length === 0) return;

      const ordered = orderConstellationMembers(filtered);

      // Glowing connecting line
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

      // Bright star nodes
      ordered.forEach((m) => {
        const p = skyToScreen(m.skyX, m.skyY);
        const haloSize = m.xrayPdbId ? 24 : 18;
        if (hasSprites) {
          ctx.globalAlpha = 0.85;
          ctx.drawImage(sprites[3], p.x - haloSize * 0.5, p.y - haloSize * 0.5, haloSize, haloSize);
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

    // 4. Draw Painted Line & Checkpoints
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

    // 5. Preview stroke while painting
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

    // 6. Marked Room pins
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

    // 7. Selected room reticle
    if (selectedSkyPoint) {
      const p = skyToScreen(selectedSkyPoint.x, selectedSkyPoint.y);
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.x - 14, p.y);
      ctx.lineTo(p.x - 6, p.y);
      ctx.moveTo(p.x + 6, p.y);
      ctx.lineTo(p.x + 14, p.y);
      ctx.moveTo(p.x, p.y - 14);
      ctx.lineTo(p.x, p.y - 6);
      ctx.moveTo(p.x, p.y + 6);
      ctx.lineTo(p.x, p.y + 14);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore(); // end clip

    // 8. Quiet outer-edge axis ticks (toggleable)
    if (showAxes) {
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.lineWidth = 1;

      // Subtle border frame
      ctx.strokeRect(left, top, sq, sq);

      // X-axis ticks (Water-Affinity: -4.5 to +4.5)
      ctx.textAlign = 'center';
      for (const kd of [-4.5, -2.25, 0, 2.25, 4.5]) {
        const s = (kd - KD_MIN_RANGE) / (KD_MAX_RANGE - KD_MIN_RANGE);
        const x = left + s * sq;
        ctx.beginPath();
        ctx.moveTo(x, top + sq);
        ctx.lineTo(x, top + sq + 5);
        ctx.stroke();
        ctx.fillText(kd > 0 ? `+${kd}` : `${kd}`, x, top + sq + 16);
      }
      ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.fillText('Water-Affinity (water-loving ← → water-repelling)', left + sq * 0.5, top + sq + 31);

      // Y-axis ticks (Electrical Charge: -1.0 to +1.0)
      ctx.textAlign = 'right';
      for (const q of [-1.0, -0.5, 0, 0.5, 1.0]) {
        const s = (q - Q_MIN_RANGE) / (Q_MAX_RANGE - Q_MIN_RANGE);
        const y = top + (1 - s) * sq;
        ctx.beginPath();
        ctx.moveTo(left - 5, y);
        ctx.lineTo(left, y);
        ctx.stroke();
        ctx.fillText(q > 0 ? `+${q.toFixed(1)}` : q.toFixed(1), left - 8, y + 3);
      }

      ctx.save();
      ctx.translate(left - 34, top + sq * 0.5);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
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

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const zoomStep = e.deltaY < 0 ? 1.28 : 1 / 1.28;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (camera.prefixPath.length === 0 && camera.localZoom < 0.85 && zoomStep > 1) {
      // Smoothly zoom toward hovered macro cell
      const skyPt = screenToSky(mx, my);
      const bx = Math.max(0, Math.min(MACRO_GRID - 1, Math.floor(skyPt.x * MACRO_GRID)));
      const by = Math.max(0, Math.min(MACRO_GRID - 1, Math.floor(skyPt.y * MACRO_GRID)));
      const next = normalizeCameraAnchor({
        ...camera,
        macroX: bx,
        macroY: by,
        localU: skyPt.x * MACRO_GRID - bx,
        localV: skyPt.y * MACRO_GRID - by,
        localZoom: camera.localZoom * zoomStep,
      });
      onCameraChange(next);
    } else {
      const next = normalizeCameraAnchor({
        ...camera,
        localZoom: camera.localZoom * zoomStep,
      });
      onCameraChange(next);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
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
      const { sq } = getViewportSquare(size.width, size.height);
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

      // Hit-test visible constellation stars first
      for (const cst of constellations) {
        if (!cst.visible) continue;
        const members = projectAcrossFloors
          ? cst.members
          : cst.members.filter((m) => m.length === camera.floor);
        for (const m of members) {
          const sp = skyToScreen(m.skyX, m.skyY);
          if (Math.hypot(mx - sp.x, my - sp.y) <= 10) {
            onSelectConstellationMember(m, cst);
            return;
          }
        }
      }

      // Hit-test marked rooms
      for (const mr of markedRooms) {
        const sp = skyToScreen(mr.skyX, mr.skyY);
        if (Math.hypot(mx - sp.x, my - sp.y) <= 10) {
          onSelectMarkedRoom(mr);
          return;
        }
      }

      // Otherwise resolve locked fractal room at clicked sky point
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
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          dragRef.current.active = false;
          setHoverPoint(null);
        }}
      />

      {/* Tiny quiet coordinate readout in bottom-right corner */}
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
