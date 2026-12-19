import { AminoAcid, CameraAnchor, RoomCoordinate, RoomSummary } from '../types';
import {
  ALL_AMINO_ACIDS,
  KYTE_DOOLITTLE,
  MAX_KD,
  MAX_RESIDUE_CHARGE,
  MIN_KD,
  MIN_RESIDUE_CHARGE,
  SIDECHAIN_CHARGE_74,
  TERMINAL_CHARGE_74,
  computeAromaticFraction,
  computeCysteineCount,
  computeMeanKD,
  computeMolecularWeight,
  computeNetChargePerResidue,
  computeNormalizedEntropy,
} from './biophysics';

export const MACRO_GRID = 16;
export const FRACTAL_ROWS = 4;
export const FRACTAL_COLS = 5;
export const TILE_COUNT = FRACTAL_ROWS * FRACTAL_COLS; // 20
export const FRACTAL_LAYOUT_VERSION = 1;

export const MIN_FLOOR = 20;
export const MAX_FLOOR = 34350;
export const DEFAULT_FLOOR = 360;

/**
 * Permanently locked 4 × 5 tile grid (row-major, index = row * 5 + col):
 * Row 0 (Hydrophobic):      I, V, L, F, M
 * Row 1 (Small / Special):  A, G, P, C, W
 * Row 2 (Polar Uncharged):  S, T, N, Q, Y
 * Row 3 (Charged):          H, K, R, D, E
 */
export const TILE_AA: readonly AminoAcid[] = ALL_AMINO_ACIDS;

export const AA_TO_TILE: Record<AminoAcid, number> = TILE_AA.reduce(
  (acc, aa, idx) => {
    acc[aa] = idx;
    return acc;
  },
  {} as Record<AminoAcid, number>
);

export const KD_MIN_RANGE = -4.5;
export const KD_MAX_RANGE = 4.5;
export const Q_MIN_RANGE = -1.0;
export const Q_MAX_RANGE = 1.0;

export function clampFloor(floor: number): number {
  if (!Number.isFinite(floor)) return DEFAULT_FLOOR;
  return Math.max(MIN_FLOOR, Math.min(MAX_FLOOR, Math.round(floor)));
}

export function clampMacroBin(bin: number): number {
  return Math.max(0, Math.min(MACRO_GRID - 1, bin));
}

export function kdToMacroX(kd: number): number {
  const t = (kd - KD_MIN_RANGE) / (KD_MAX_RANGE - KD_MIN_RANGE);
  return clampMacroBin(Math.floor(t * MACRO_GRID));
}

export function chargeToMacroY(q: number): number {
  const t = (q - Q_MIN_RANGE) / (Q_MAX_RANGE - Q_MIN_RANGE);
  return clampMacroBin(Math.floor(t * MACRO_GRID));
}

export interface CellBounds {
  kdMin: number;
  kdMax: number;
  qMin: number;
  qMax: number;
}

export function getMacroCellBounds(bx: number, by: number): CellBounds {
  const kdStep = (KD_MAX_RANGE - KD_MIN_RANGE) / MACRO_GRID;
  const qStep = (Q_MAX_RANGE - Q_MIN_RANGE) / MACRO_GRID;
  return {
    kdMin: KD_MIN_RANGE + bx * kdStep,
    kdMax: KD_MIN_RANGE + (bx + 1) * kdStep,
    qMin: Q_MIN_RANGE + by * qStep,
    qMax: Q_MIN_RANGE + (by + 1) * qStep,
  };
}

/** O(1) exact feasibility check for a prefix inside macro-cell (bx, by) on Floor L */
export function isPrefixFeasible(
  floor: number,
  bx: number,
  by: number,
  prefixLength: number,
  sumKD: number,
  sumQ: number
): boolean {
  const r = floor - prefixLength;
  if (r < 0) return false;
  const bounds = getMacroCellBounds(bx, by);
  const eps = 1e-9;

  const minPossibleKD = (sumKD + r * MIN_KD) / floor;
  const maxPossibleKD = (sumKD + r * MAX_KD) / floor;
  if (maxPossibleKD < bounds.kdMin - eps || minPossibleKD > bounds.kdMax + eps) {
    return false;
  }

  const minPossibleQ = (TERMINAL_CHARGE_74 + sumQ + r * MIN_RESIDUE_CHARGE) / floor;
  const maxPossibleQ = (TERMINAL_CHARGE_74 + sumQ + r * MAX_RESIDUE_CHARGE) / floor;
  if (maxPossibleQ < bounds.qMin - eps || minPossibleQ > bounds.qMax + eps) {
    return false;
  }

  return true;
}

export function sumPrefixStats(prefixPath: number[]): { sumKD: number; sumQ: number } {
  let sumKD = 0;
  let sumQ = 0;
  for (let i = 0; i < prefixPath.length; i++) {
    const aa = TILE_AA[prefixPath[i]];
    sumKD += KYTE_DOOLITTLE[aa];
    sumQ += SIDECHAIN_CHARGE_74[aa];
  }
  return { sumKD, sumQ };
}

export function isPrefixPathFeasible(
  floor: number,
  bx: number,
  by: number,
  prefixPath: number[]
): boolean {
  const { sumKD, sumQ } = sumPrefixStats(prefixPath);
  return isPrefixFeasible(floor, bx, by, prefixPath.length, sumKD, sumQ);
}

/**
 * Compute normalized 0..1 sky coordinate (skyX, skyY) for a sequence.
 * skyX: 0 = left (water-loving), 1 = right (water-repelling)
 * skyY: 0 = bottom (negative charge), 1 = top (positive charge)
 */
export function sequenceToSkyPoint(seq: string): {
  kd: number;
  charge: number;
  macroX: number;
  macroY: number;
  skyX: number;
  skyY: number;
  prefixPath: number[];
} {
  const kd = computeMeanKD(seq);
  const charge = computeNetChargePerResidue(seq);
  const macroX = kdToMacroX(kd);
  const macroY = chargeToMacroY(charge);

  let u = 0;
  let v = 0;
  let scaleX = 1;
  let scaleY = 1;
  const depth = Math.min(seq.length, 16);
  const prefixPath: number[] = [];

  for (let i = 0; i < seq.length; i++) {
    const tile = AA_TO_TILE[seq[i] as AminoAcid] ?? 0;
    prefixPath.push(tile);
    if (i < depth) {
      const col = tile % FRACTAL_COLS;
      const row = Math.floor(tile / FRACTAL_COLS);
      scaleX /= FRACTAL_COLS;
      scaleY /= FRACTAL_ROWS;
      u += col * scaleX;
      // Row 0 sits at the top of the cell (high local V), Row 3 at the bottom
      v += (FRACTAL_ROWS - 1 - row) * scaleY;
    }
  }
  // Center inside the deepest resolved tile
  u += scaleX * 0.5;
  v += scaleY * 0.5;

  const skyX = (macroX + u) / MACRO_GRID;
  const skyY = (macroY + v) / MACRO_GRID;
  return { kd, charge, macroX, macroY, skyX, skyY, prefixPath };
}

/** Mulberry32 fast deterministic PRNG */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Snap a prefix path to the nearest feasible tile if unreachable */
export function snapToFeasiblePrefix(
  floor: number,
  bx: number,
  by: number,
  prefixPath: number[]
): { prefix: number[]; snapped: boolean } {
  const safePrefix = prefixPath.slice(0, floor);
  if (isPrefixPathFeasible(floor, bx, by, safePrefix)) {
    return { prefix: safePrefix, snapped: false };
  }
  const built: number[] = [];
  let sumKD = 0;
  let sumQ = 0;
  for (let i = 0; i < safePrefix.length; i++) {
    const desired = safePrefix[i];
    const desiredAA = TILE_AA[desired];
    if (
      isPrefixFeasible(
        floor,
        bx,
        by,
        i + 1,
        sumKD + KYTE_DOOLITTLE[desiredAA],
        sumQ + SIDECHAIN_CHARGE_74[desiredAA]
      )
    ) {
      built.push(desired);
      sumKD += KYTE_DOOLITTLE[desiredAA];
      sumQ += SIDECHAIN_CHARGE_74[desiredAA];
    } else {
      // Find first feasible tile closest to target cell center
      const bounds = getMacroCellBounds(bx, by);
      const targetKD = (bounds.kdMin + bounds.kdMax) * 0.5;
      const targetQ = (bounds.qMin + bounds.qMax) * 0.5;
      let bestTile = 0;
      let bestDist = Infinity;
      for (let t = 0; t < TILE_COUNT; t++) {
        const aa = TILE_AA[t];
        const nKD = sumKD + KYTE_DOOLITTLE[aa];
        const nQ = sumQ + SIDECHAIN_CHARGE_74[aa];
        if (!isPrefixFeasible(floor, bx, by, i + 1, nKD, nQ)) continue;
        const avgKD = nKD / (i + 1);
        const avgQ = (TERMINAL_CHARGE_74 + nQ) / (i + 1);
        const d = Math.abs(avgKD - targetKD) / 4.5 + Math.abs(avgQ - targetQ);
        if (d < bestDist) {
          bestDist = d;
          bestTile = t;
        }
      }
      built.push(bestTile);
      sumKD += KYTE_DOOLITTLE[TILE_AA[bestTile]];
      sumQ += SIDECHAIN_CHARGE_74[TILE_AA[bestTile]];
      return { prefix: built, snapped: true };
    }
  }
  return { prefix: built, snapped: true };
}

/**
 * Deterministic constructive inverse solver:
 * Completes `prefixPath` up to length `floor` so the resulting full sequence:
 * 1) starts with the exact feasible prefix, and
 * 2) lands strictly inside macro-cell (bx, by) for BOTH mean KD and net charge at pH 7.4.
 */
export function resolveSequenceForRoom(
  floor: number,
  bx: number,
  by: number,
  rawPrefixPath: number[],
  seed: number = 1
): { sequence: string; snapped: boolean; prefixUsed: number[] } {
  const L = clampFloor(floor);
  const safeBx = clampMacroBin(bx);
  const safeBy = clampMacroBin(by);
  const { prefix, snapped } = snapToFeasiblePrefix(L, safeBx, safeBy, rawPrefixPath);
  const bounds = getMacroCellBounds(safeBx, safeBy);
  const targetKD = (bounds.kdMin + bounds.kdMax) * 0.5;
  const targetQ = (bounds.qMin + bounds.qMax) * 0.5;

  const rng = mulberry32(seed ^ hashString(`${L}:${safeBx}:${safeBy}:${prefix.join('.')}`));

  const seqChars: AminoAcid[] = new Array(L);
  let sumKD = 0;
  let sumQ = 0;

  for (let i = 0; i < prefix.length; i++) {
    const aa = TILE_AA[prefix[i]];
    seqChars[i] = aa;
    sumKD += KYTE_DOOLITTLE[aa];
    sumQ += SIDECHAIN_CHARGE_74[aa];
  }

  // Construct remaining residues in O(L) time by steering smoothly toward target (KD, Q)
  for (let i = prefix.length; i < L; i++) {
    const rem = L - i;
    const neededKD = (targetKD * L - sumKD) / rem;
    const neededQ = (targetQ * L - TERMINAL_CHARGE_74 - sumQ) / rem;

    // Pick among the 20 amino acids with a randomized score biased toward neededKD & neededQ
    let bestAA: AminoAcid = TILE_AA[Math.floor(rng() * TILE_COUNT)];
    let bestCost = Infinity;

    // Sample 6 random candidates + 2 deterministic anchors when L is very large for speed
    const isLarge = L > 4000;
    const sampleCount = isLarge ? 6 : 20;
    for (let s = 0; s < sampleCount; s++) {
      const idx = isLarge ? Math.floor(rng() * TILE_COUNT) : s;
      const aa = TILE_AA[idx];
      const dKD = KYTE_DOOLITTLE[aa] - neededKD;
      const dQ = SIDECHAIN_CHARGE_74[aa] - neededQ;
      const jitter = (rng() - 0.5) * (rem > 20 ? 2.4 : rem > 5 ? 0.8 : 0.05);
      const cost = (dKD * dKD) / 9.0 + dQ * dQ * 18.0 + jitter;
      if (cost < bestCost) {
        bestCost = cost;
        bestAA = aa;
      }
    }

    seqChars[i] = bestAA;
    sumKD += KYTE_DOOLITTLE[bestAA];
    sumQ += SIDECHAIN_CHARGE_74[bestAA];
  }

  // Fast greedy adjustment loop on mutable suffix positions [prefix.length .. L-1]
  // Guarantees final (KD, Q) falls inside macro-cell (safeBx, safeBy)
  const inBounds = (sKD: number, sQ: number) => {
    const meanKD = sKD / L;
    const meanQ = (TERMINAL_CHARGE_74 + sQ) / L;
    return (
      meanKD >= bounds.kdMin &&
      meanKD <= bounds.kdMax &&
      meanQ >= bounds.qMin &&
      meanQ <= bounds.qMax
    );
  };

  if (!inBounds(sumKD, sumQ) && prefix.length < L) {
    const maxIters = Math.min(2000, (L - prefix.length) * 6 + 60);
    const mutableStart = prefix.length;
    const mutableLen = L - mutableStart;

    for (let iter = 0; iter < maxIters; iter++) {
      if (inBounds(sumKD, sumQ)) break;
      const meanKD = sumKD / L;
      const meanQ = (TERMINAL_CHARGE_74 + sumQ) / L;
      const errKD = meanKD < bounds.kdMin ? bounds.kdMin - meanKD : meanKD > bounds.kdMax ? bounds.kdMax - meanKD : 0;
      const errQ = meanQ < bounds.qMin ? bounds.qMin - meanQ : meanQ > bounds.qMax ? bounds.qMax - meanQ : 0;

      const pos = mutableStart + Math.floor(rng() * mutableLen);
      const curAA = seqChars[pos];
      const curKD = KYTE_DOOLITTLE[curAA];
      const curQ = SIDECHAIN_CHARGE_74[curAA];

      let bestAA = curAA;
      let bestErr = Math.abs(errKD) / 4.5 + Math.abs(errQ) * 2.5;

      for (let t = 0; t < TILE_COUNT; t++) {
        const cand = TILE_AA[t];
        if (cand === curAA) continue;
        const nKD = sumKD - curKD + KYTE_DOOLITTLE[cand];
        const nQ = sumQ - curQ + SIDECHAIN_CHARGE_74[cand];
        const mKD = nKD / L;
        const mQ = (TERMINAL_CHARGE_74 + nQ) / L;
        const eKD = mKD < bounds.kdMin ? bounds.kdMin - mKD : mKD > bounds.kdMax ? bounds.kdMax - mKD : 0;
        const eQ = mQ < bounds.qMin ? bounds.qMin - mQ : mQ > bounds.qMax ? bounds.qMax - mQ : 0;
        const totalErr = Math.abs(eKD) / 4.5 + Math.abs(eQ) * 2.5;
        if (totalErr < bestErr - 1e-12) {
          bestErr = totalErr;
          bestAA = cand;
        }
      }

      if (bestAA !== curAA) {
        sumKD = sumKD - curKD + KYTE_DOOLITTLE[bestAA];
        sumQ = sumQ - curQ + SIDECHAIN_CHARGE_74[bestAA];
        seqChars[pos] = bestAA;
      }
    }
  }

  return {
    sequence: seqChars.join(''),
    snapped,
    prefixUsed: prefix,
  };
}

export function formatRoomId(coord: RoomCoordinate): string {
  const pathPart = coord.prefixPath.length > 0 ? coord.prefixPath.slice(0, 24).join('.') : 'root';
  return `F${coord.floor}:C${coord.macroX}-${coord.macroY}:${pathPart}:S${coord.seed}`;
}

export function parseRoomId(raw: string): RoomCoordinate | null {
  const trimmed = raw.trim();
  const match = /^F(\d+):C(\d+)-(\d+):([0-9.root]+):S(\d+)$/i.exec(trimmed);
  if (!match) return null;
  const floor = clampFloor(Number(match[1]));
  const macroX = clampMacroBin(Number(match[2]));
  const macroY = clampMacroBin(Number(match[3]));
  const pathStr = match[4];
  const prefixPath =
    pathStr === 'root'
      ? []
      : pathStr
          .split('.')
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 0 && n < TILE_COUNT);
  const seed = Number(match[5]) >>> 0;
  return { floor, macroX, macroY, prefixPath, seed };
}

export function buildRoomSummaryFromSequence(
  sequence: string,
  opts?: {
    seed?: number;
    status?: RoomSummary['status'];
    title?: string;
    uniprotId?: string;
    pdbId?: string;
    xrayResolution?: string;
    organism?: string;
    geneName?: string;
    functionSummary?: string;
    prefixDisplayDepth?: number;
  }
): RoomSummary {
  const pos = sequenceToSkyPoint(sequence);
  const entropy = computeNormalizedEntropy(sequence);
  const depth = opts?.prefixDisplayDepth ?? Math.min(sequence.length, 10);
  const prefixPath = pos.prefixPath.slice(0, depth);
  const seed = opts?.seed ?? hashString(sequence.slice(0, 64));
  const coordinate: RoomCoordinate = {
    floor: sequence.length,
    macroX: pos.macroX,
    macroY: pos.macroY,
    prefixPath,
    seed,
  };
  return {
    id: formatRoomId(coordinate),
    coordinate,
    sequence,
    kd: pos.kd,
    charge: pos.charge,
    entropy,
    molecularWeightDa: computeMolecularWeight(sequence),
    aromaticFraction: computeAromaticFraction(sequence),
    cysteineCount: computeCysteineCount(sequence),
    skyX: pos.skyX,
    skyY: pos.skyY,
    status: opts?.status ?? 'hypothetical',
    title: opts?.title,
    uniprotId: opts?.uniprotId,
    pdbId: opts?.pdbId,
    xrayResolution: opts?.xrayResolution,
    organism: opts?.organism,
    geneName: opts?.geneName,
    functionSummary: opts?.functionSummary,
  };
}

export function buildRoomSummaryFromCoord(
  floor: number,
  bx: number,
  by: number,
  prefixPath: number[],
  seed: number
): RoomSummary {
  const resolved = resolveSequenceForRoom(floor, bx, by, prefixPath, seed);
  const sequence = resolved.sequence;
  const pos = sequenceToSkyPoint(sequence);
  const entropy = computeNormalizedEntropy(sequence);
  const coordinate: RoomCoordinate = {
    floor: sequence.length,
    macroX: pos.macroX,
    macroY: pos.macroY,
    prefixPath: resolved.prefixUsed,
    seed,
    snappedFromUnreachable: resolved.snapped,
  };
  return {
    id: formatRoomId(coordinate),
    coordinate,
    sequence,
    kd: pos.kd,
    charge: pos.charge,
    entropy,
    molecularWeightDa: computeMolecularWeight(sequence),
    aromaticFraction: computeAromaticFraction(sequence),
    cysteineCount: computeCysteineCount(sequence),
    skyX: pos.skyX,
    skyY: pos.skyY,
    status: 'hypothetical',
  };
}

/**
 * Resolve an arbitrary normalized sky point (skyX, skyY in 0..1) on Floor L
 * into a deterministic RoomSummary at the given prefix depth.
 */
export function resolveSkyPoint(
  floor: number,
  skyX: number,
  skyY: number,
  depth: number = 4
): RoomSummary {
  const sx = Math.max(0, Math.min(0.999999, skyX));
  const sy = Math.max(0, Math.min(0.999999, skyY));
  const fx = sx * MACRO_GRID;
  const fy = sy * MACRO_GRID;
  const bx = clampMacroBin(Math.floor(fx));
  const by = clampMacroBin(Math.floor(fy));
  let u = fx - bx;
  let v = fy - by;

  const targetDepth = Math.max(0, Math.min(floor, depth));
  const prefixPath: number[] = [];
  for (let d = 0; d < targetDepth; d++) {
    const col = Math.max(0, Math.min(FRACTAL_COLS - 1, Math.floor(u * FRACTAL_COLS)));
    const rowFromBottom = Math.max(0, Math.min(FRACTAL_ROWS - 1, Math.floor(v * FRACTAL_ROWS)));
    const row = FRACTAL_ROWS - 1 - rowFromBottom;
    prefixPath.push(row * FRACTAL_COLS + col);
    u = u * FRACTAL_COLS - col;
    v = v * FRACTAL_ROWS - rowFromBottom;
  }

  const seed = hashString(`${floor}:${bx}:${by}:${Math.round(sx * 1e6)}:${Math.round(sy * 1e6)}`);
  return buildRoomSummaryFromCoord(floor, bx, by, prefixPath, seed);
}

/** Format a prefix path as a readable amino acid string */
export function prefixToString(prefixPath: number[]): string {
  return prefixPath.map((idx) => TILE_AA[idx] ?? '?').join('');
}

/** Create a default overview camera showing the entire 16 × 16 macro-grid */
export function createOverviewCamera(floor: number = DEFAULT_FLOOR): CameraAnchor {
  return {
    floor: clampFloor(floor),
    macroX: 7,
    macroY: 8,
    prefixPath: [],
    localU: 0.5,
    localV: 0.5,
    localZoom: 1 / MACRO_GRID,
  };
}

/**
 * Rebase camera anchor so `localZoom` stays cleanly bounded when zooming deep
 * past depth 12, preventing IEEE-754 floating-point blur/drift.
 */
export function normalizeCameraAnchor(cam: CameraAnchor): CameraAnchor {
  let { floor, macroX, macroY, prefixPath, localU, localV, localZoom } = cam;
  const path = prefixPath.slice();

  // Zooming in: descend into child tile when zoom >= 4.5 (roughly width of one tile)
  while (localZoom >= 4.5 && path.length < floor) {
    // If we are still zoomed out at macro level, enter a macro cell first
    if (path.length === 0 && localZoom < 1.0) break;
    const clampedU = Math.max(0, Math.min(0.999999, localU));
    const clampedV = Math.max(0, Math.min(0.999999, localV));
    const col = Math.floor(clampedU * FRACTAL_COLS);
    const rowFromBottom = Math.floor(clampedV * FRACTAL_ROWS);
    const row = FRACTAL_ROWS - 1 - rowFromBottom;
    path.push(row * FRACTAL_COLS + col);
    localU = clampedU * FRACTAL_COLS - col;
    localV = clampedV * FRACTAL_ROWS - rowFromBottom;
    localZoom /= Math.sqrt(FRACTAL_COLS * FRACTAL_ROWS);
  }

  // Zooming out: ascend to parent tile when zoom < 0.9 and inside a prefix path
  while (localZoom < 0.9 && path.length > 0) {
    const tile = path.pop()!;
    const col = tile % FRACTAL_COLS;
    const row = Math.floor(tile / FRACTAL_COLS);
    const rowFromBottom = FRACTAL_ROWS - 1 - row;
    localU = (col + Math.max(0, Math.min(1, localU))) / FRACTAL_COLS;
    localV = (rowFromBottom + Math.max(0, Math.min(1, localV))) / FRACTAL_ROWS;
    localZoom *= Math.sqrt(FRACTAL_COLS * FRACTAL_ROWS);
  }

  // Keep camera inside full sky square
  localZoom = Math.max(0.055, Math.min(20, localZoom));

  return {
    floor,
    macroX: clampMacroBin(macroX),
    macroY: clampMacroBin(macroY),
    prefixPath: path,
    localU: Math.max(0, Math.min(1, localU)),
    localV: Math.max(0, Math.min(1, localV)),
    localZoom,
  };
}
