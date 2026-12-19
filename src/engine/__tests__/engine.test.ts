import { describe, expect, it } from 'vitest';
import {
  KYTE_DOOLITTLE,
  MAX_RESIDUE_CHARGE,
  MIN_RESIDUE_CHARGE,
  SIDECHAIN_CHARGE_74,
  computeMeanKD,
  computeMolecularWeight,
  computeNetChargePerResidue,
  computeNormalizedEntropy,
  sanitizeSequence,
} from '../biophysics';
import {
  MACRO_GRID,
  TILE_AA,
  chargeToMacroY,
  createOverviewCamera,
  formatRoomId,
  getMacroCellBounds,
  isPrefixPathFeasible,
  kdToMacroX,
  normalizeCameraAnchor,
  parseRoomId,
  resolveSequenceForRoom,
  sequenceToSkyPoint,
} from '../fractal';
import {
  quickLetterOverlap,
  resamplePolyline,
  skyDistance,
} from '../lines';

describe('Biophysics exactness', () => {
  it('uses exact Kyte-Doolittle hydropathy values', () => {
    expect(KYTE_DOOLITTLE.I).toBe(4.5);
    expect(KYTE_DOOLITTLE.R).toBe(-4.5);
    expect(computeMeanKD('IIII')).toBeCloseTo(4.5, 10);
    expect(computeMeanKD('RRRR')).toBeCloseTo(-4.5, 10);
    expect(computeMeanKD('IR')).toBeCloseTo(0, 10);
  });

  it('uses exact EMBOSS pKa net charge at pH 7.4', () => {
    expect(MAX_RESIDUE_CHARGE).toBeCloseTo(SIDECHAIN_CHARGE_74.R, 8);
    expect(MIN_RESIDUE_CHARGE).toBeCloseTo(SIDECHAIN_CHARGE_74.D, 8);
    expect(SIDECHAIN_CHARGE_74.R).toBeGreaterThan(0.99);
    expect(SIDECHAIN_CHARGE_74.D).toBeLessThan(-0.99);
    expect(computeNetChargePerResidue('RRRRRRRRRR')).toBeGreaterThan(0.9);
    expect(computeNetChargePerResidue('DDDDDDDDDD')).toBeLessThan(-0.9);
  });

  it('computes normalized entropy and molecular weight cleanly', () => {
    expect(computeNormalizedEntropy('AAAAAAAAAA')).toBeCloseTo(0, 8);
    expect(computeNormalizedEntropy(TILE_AA.join(''))).toBeCloseTo(1, 8);
    expect(computeMolecularWeight('G')).toBeGreaterThan(70);
    expect(sanitizeSequence('acdef-123*xyz')).toBe('ACDEFY');
  });
});

describe('Chemistry-First Hybrid Fractal engine', () => {
  it('maps sequences to distinct non-overlapping sky spots', () => {
    const a = sequenceToSkyPoint('MAAAAA');
    const b = sequenceToSkyPoint('MAAAAC');
    const c = sequenceToSkyPoint('MAAAAS');
    expect(a.skyX).not.toBe(b.skyX);
    expect(a.skyY).not.toBe(c.skyY);
    expect(a.macroX).toBeGreaterThanOrEqual(0);
    expect(a.macroX).toBeLessThan(MACRO_GRID);
  });

  it('prunes impossible prefixes in O(1)', () => {
    // 20 Isoleucines cannot land in the most water-loving macro cell (bx=0)
    const allI = new Array(20).fill(0); // index 0 is I
    expect(isPrefixPathFeasible(20, 0, 8, allI)).toBe(false);
    // And cannot land in the most positively charged cell (by=15)
    expect(isPrefixPathFeasible(20, 15, 15, allI)).toBe(false);
    // Short prefix of 1 I on floor 360 CAN still reach a balanced cell
    expect(isPrefixPathFeasible(360, 7, 8, [0])).toBe(true);
  });

  it('round-trips inverse solver into exact macro-cell and prefix for L=20, 100, 360, 34350', () => {
    const cases = [
      { floor: 20, bx: 7, by: 8, prefix: [0, 5] },
      { floor: 100, bx: 6, by: 8, prefix: [4, 5, 10] },
      { floor: 360, bx: 7, by: 8, prefix: [4, 5, 11, 16] },
      { floor: 34350, bx: 7, by: 8, prefix: [4, 5, 11] },
    ];
    for (const c of cases) {
      const res = resolveSequenceForRoom(c.floor, c.bx, c.by, c.prefix, 42);
      expect(res.sequence.length).toBe(c.floor);
      expect(res.snapped).toBe(false);
      // Verify prefix preserved exactly
      for (let i = 0; i < c.prefix.length; i++) {
        expect(res.sequence[i]).toBe(TILE_AA[c.prefix[i]]);
      }
      // Verify true (KD, Q) lands inside target macro-cell
      const kd = computeMeanKD(res.sequence);
      const q = computeNetChargePerResidue(res.sequence);
      const bounds = getMacroCellBounds(c.bx, c.by);
      expect(kd).toBeGreaterThanOrEqual(bounds.kdMin - 1e-6);
      expect(kd).toBeLessThanOrEqual(bounds.kdMax + 1e-6);
      expect(q).toBeGreaterThanOrEqual(bounds.qMin - 1e-6);
      expect(q).toBeLessThanOrEqual(bounds.qMax + 1e-6);
      expect(kdToMacroX(kd)).toBe(c.bx);
      expect(chargeToMacroY(q)).toBe(c.by);
    }
  });

  it('round-trips room ID formatting and parsing', () => {
    const coord = { floor: 360, macroX: 7, macroY: 8, prefixPath: [4, 5, 10, 17], seed: 12345 };
    const id = formatRoomId(coord);
    const parsed = parseRoomId(id);
    expect(parsed).toEqual(coord);
  });

  it('rebases camera anchor cleanly past depth 15', () => {
    let cam = createOverviewCamera(360);
    cam = { ...cam, prefixPath: [0, 1, 2, 3, 4], localZoom: 12 };
    const next = normalizeCameraAnchor(cam);
    expect(next.prefixPath.length).toBeGreaterThan(cam.prefixPath.length);
    expect(next.localZoom).toBeLessThan(4.5);
  });
});

describe('Line math and overlap', () => {
  it('resamples polylines evenly', () => {
    const pts = resamplePolyline(
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
      5
    );
    expect(pts.length).toBe(5);
    expect(pts[0].x).toBeCloseTo(0, 6);
    expect(pts[2].x).toBeCloseTo(0.5, 6);
    expect(pts[4].x).toBeCloseTo(1, 6);
  });

  it('computes sky distance and quick letter overlap', () => {
    expect(skyDistance({ x: 0, y: 0 }, { x: 0.3, y: 0.4 })).toBeCloseTo(0.5, 8);
    expect(quickLetterOverlap('MAAAAAA', 'MAAAAAA')).toBe(100);
    expect(quickLetterOverlap('IIIIIII', 'RRRRRRR')).toBe(0);
  });
});
