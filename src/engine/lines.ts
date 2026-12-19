import { ConstellationMember, PaintedCheckpoint, PaintedLine } from '../types';
import { resolveSkyPoint } from './fractal';

export interface Point2D {
  x: number;
  y: number;
}

/** Resample a polyline into `count` evenly spaced points by arc length */
export function resamplePolyline(points: Point2D[], count: number): Point2D[] {
  if (points.length === 0) return [];
  if (points.length === 1 || count <= 1) return [points[0]];

  const dists: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    total += Math.hypot(dx, dy);
    dists.push(total);
  }

  if (total < 1e-12) {
    return Array.from({ length: count }, () => ({ ...points[0] }));
  }

  const out: Point2D[] = [];
  const step = total / (count - 1);
  let seg = 0;

  for (let i = 0; i < count; i++) {
    const target = i === count - 1 ? total : i * step;
    while (seg < dists.length - 2 && dists[seg + 1] < target) {
      seg++;
    }
    const segLen = dists[seg + 1] - dists[seg];
    const t = segLen > 1e-12 ? (target - dists[seg]) / segLen : 0;
    out.push({
      x: points[seg].x + (points[seg + 1].x - points[seg].x) * t,
      y: points[seg].y + (points[seg + 1].y - points[seg].y) * t,
    });
  }
  return out;
}

export function buildStraightLineCheckpoints(
  start: Point2D,
  end: Point2D,
  count: number,
  floor: number
): PaintedCheckpoint[] {
  const n = Math.max(2, Math.min(50, Math.round(count)));
  const out: PaintedCheckpoint[] = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1);
    const sx = start.x + (end.x - start.x) * t;
    const sy = start.y + (end.y - start.y) * t;
    out.push({
      index: i + 1,
      skyX: sx,
      skyY: sy,
      room: resolveSkyPoint(floor, sx, sy, 4),
    });
  }
  return out;
}

export function buildFreehandLineCheckpoints(
  rawStroke: Point2D[],
  count: number,
  floor: number
): PaintedCheckpoint[] {
  const n = Math.max(2, Math.min(50, Math.round(count)));
  const sampled = resamplePolyline(rawStroke, n);
  return sampled.map((pt, i) => ({
    index: i + 1,
    skyX: pt.x,
    skyY: pt.y,
    room: resolveSkyPoint(floor, pt.x, pt.y, 4),
  }));
}

/** Order constellation members cleanly into a smooth connected polyline */
export function orderConstellationMembers(members: ConstellationMember[]): ConstellationMember[] {
  if (members.length <= 2) return [...members];
  return [...members].sort((a, b) => a.length - b.length || a.skyX - b.skyX);
}

/** Clone a constellation's polyline beside it with (offsetX, offsetY) */
export function createParallelLineFromConstellation(
  constellationId: string,
  constellationName: string,
  members: ConstellationMember[],
  floor: number,
  offsetX: number = 0.06,
  offsetY: number = 0.04,
  color: string = '#f472b6'
): PaintedLine {
  const ordered = orderConstellationMembers(members);
  const checkpoints: PaintedCheckpoint[] = ordered.map((m, i) => {
    const sx = Math.max(0.005, Math.min(0.995, m.skyX + offsetX));
    const sy = Math.max(0.005, Math.min(0.995, m.skyY + offsetY));
    return {
      index: i + 1,
      skyX: sx,
      skyY: sy,
      room: resolveSkyPoint(floor, sx, sy, 4),
    };
  });
  return {
    id: `pline-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    name: `Parallel to ${constellationName}`,
    color,
    floor,
    mode: 'parallel',
    checkpoints,
    sourceConstellationId: constellationId,
    offsetX,
    offsetY,
    createdAt: Date.now(),
  };
}

/** Re-resolve checkpoints of a parallel line when nudging offsetX / offsetY */
export function shiftParallelLine(
  line: PaintedLine,
  members: ConstellationMember[],
  newOffsetX: number,
  newOffsetY: number
): PaintedLine {
  const ordered = orderConstellationMembers(members);
  const checkpoints: PaintedCheckpoint[] = ordered.map((m, i) => {
    const sx = Math.max(0.005, Math.min(0.995, m.skyX + newOffsetX));
    const sy = Math.max(0.005, Math.min(0.995, m.skyY + newOffsetY));
    return {
      index: i + 1,
      skyX: sx,
      skyY: sy,
      room: resolveSkyPoint(line.floor, sx, sy, 4),
    };
  });
  return {
    ...line,
    offsetX: newOffsetX,
    offsetY: newOffsetY,
    checkpoints,
  };
}

export function skyDistance(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Lightweight "Quick Letter Overlap" (0..100%) comparing two sequences
 * using shared 2-mer Jaccard similarity (fast, client-side, NOT BLAST).
 */
export function quickLetterOverlap(seqA: string, seqB: string): number {
  if (!seqA || !seqB) return 0;
  if (seqA.length < 2 || seqB.length < 2) {
    return seqA[0] === seqB[0] ? 100 : 0;
  }
  const setA = new Set<string>();
  const setB = new Set<string>();
  const limA = Math.min(seqA.length - 1, 1500);
  const limB = Math.min(seqB.length - 1, 1500);
  for (let i = 0; i < limA; i++) setA.add(seqA.slice(i, i + 2));
  for (let i = 0; i < limB; i++) setB.add(seqB.slice(i, i + 2));

  let inter = 0;
  setA.forEach((k) => {
    if (setB.has(k)) inter++;
  });
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : Math.round((inter / union) * 100);
}

export function findNearestMember(
  pt: Point2D,
  members: ConstellationMember[]
): { member: ConstellationMember; distance: number } | null {
  if (members.length === 0) return null;
  let best = members[0];
  let bestD = skyDistance(pt, { x: best.skyX, y: best.skyY });
  for (let i = 1; i < members.length; i++) {
    const d = skyDistance(pt, { x: members[i].skyX, y: members[i].skyY });
    if (d < bestD) {
      bestD = d;
      best = members[i];
    }
  }
  return { member: best, distance: bestD };
}
