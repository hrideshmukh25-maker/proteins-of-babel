import { AminoAcid } from '../types';

export const PH = 7.4;

/** Exact Kyte & Doolittle (1982) / ExPASy hydropathy values */
export const KYTE_DOOLITTLE: Record<AminoAcid, number> = {
  I: 4.5,
  V: 4.2,
  L: 3.8,
  F: 2.8,
  C: 2.5,
  M: 1.9,
  A: 1.8,
  G: -0.4,
  T: -0.7,
  S: -0.8,
  W: -0.9,
  Y: -1.3,
  P: -1.6,
  H: -3.2,
  E: -3.5,
  Q: -3.5,
  D: -3.5,
  N: -3.5,
  K: -3.9,
  R: -4.5,
};

/** Exact EMBOSS pKa values */
export const EMBOSS_PKA = {
  nTerm: 8.6,
  cTerm: 3.6,
  C: 8.5,
  D: 3.9,
  E: 4.1,
  H: 6.5,
  K: 10.8,
  R: 12.5,
  Y: 10.1,
} as const;

/** Average residue molecular weights (Da) + water (18.015 Da) for full chain */
export const RESIDUE_MW: Record<AminoAcid, number> = {
  G: 57.0519,
  A: 71.0788,
  S: 87.0782,
  P: 97.1167,
  V: 99.1326,
  T: 101.1051,
  C: 103.1388,
  I: 113.1594,
  L: 113.1594,
  N: 114.1038,
  D: 115.0886,
  Q: 128.1307,
  K: 128.1741,
  E: 129.1155,
  M: 131.1926,
  H: 137.1411,
  F: 147.1766,
  R: 156.1875,
  Y: 163.176,
  W: 186.2132,
};

export const WATER_MW = 18.01528;

export const ALL_AMINO_ACIDS: readonly AminoAcid[] = [
  'I', 'V', 'L', 'F', 'M',
  'A', 'G', 'P', 'C', 'W',
  'S', 'T', 'N', 'Q', 'Y',
  'H', 'K', 'R', 'D', 'E',
] as const;

const VALID_AA_SET = new Set<string>(ALL_AMINO_ACIDS);

export function posChargeContribution(pKa: number, pH: number = PH): number {
  return 1 / (1 + Math.pow(10, pH - pKa));
}

export function negChargeContribution(pKa: number, pH: number = PH): number {
  return -1 / (1 + Math.pow(10, pKa - pH));
}

/** Charge contributed by a single side chain at pH 7.4 */
export const SIDECHAIN_CHARGE_74: Record<AminoAcid, number> = {
  I: 0, V: 0, L: 0, F: 0, M: 0,
  A: 0, G: 0, P: 0, W: 0,
  S: 0, T: 0, N: 0, Q: 0,
  H: posChargeContribution(EMBOSS_PKA.H, PH),
  K: posChargeContribution(EMBOSS_PKA.K, PH),
  R: posChargeContribution(EMBOSS_PKA.R, PH),
  D: negChargeContribution(EMBOSS_PKA.D, PH),
  E: negChargeContribution(EMBOSS_PKA.E, PH),
  C: negChargeContribution(EMBOSS_PKA.C, PH),
  Y: negChargeContribution(EMBOSS_PKA.Y, PH),
};

export const TERMINAL_CHARGE_74 =
  posChargeContribution(EMBOSS_PKA.nTerm, PH) +
  negChargeContribution(EMBOSS_PKA.cTerm, PH);

export const MIN_KD = -4.5;
export const MAX_KD = 4.5;

export const MIN_RESIDUE_CHARGE = Math.min(...Object.values(SIDECHAIN_CHARGE_74));
export const MAX_RESIDUE_CHARGE = Math.max(...Object.values(SIDECHAIN_CHARGE_74));

export function isValidSequence(raw: string): boolean {
  if (!raw || raw.length === 0) return false;
  for (let i = 0; i < raw.length; i++) {
    if (!VALID_AA_SET.has(raw[i])) return false;
  }
  return true;
}

export function sanitizeSequence(raw: string): string {
  const upper = raw.toUpperCase().replace(/[^A-Z]/g, '');
  let out = '';
  for (let i = 0; i < upper.length; i++) {
    if (VALID_AA_SET.has(upper[i])) out += upper[i];
  }
  return out;
}

export function computeMeanKD(seq: string): number {
  if (seq.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < seq.length; i++) {
    const ch = seq[i] as AminoAcid;
    sum += KYTE_DOOLITTLE[ch] ?? 0;
  }
  return sum / seq.length;
}

export function computeNetChargePerResidue(seq: string): number {
  if (seq.length === 0) return 0;
  let sum = TERMINAL_CHARGE_74;
  for (let i = 0; i < seq.length; i++) {
    const ch = seq[i] as AminoAcid;
    sum += SIDECHAIN_CHARGE_74[ch] ?? 0;
  }
  return sum / seq.length;
}

export function computeNormalizedEntropy(seq: string): number {
  const n = seq.length;
  if (n <= 1) return 0;
  const counts = new Int32Array(26);
  for (let i = 0; i < n; i++) {
    const code = seq.charCodeAt(i) - 65;
    if (code >= 0 && code < 26) counts[code]++;
  }
  let h = 0;
  for (let i = 0; i < 26; i++) {
    if (counts[i] === 0) continue;
    const p = counts[i] / n;
    h -= p * Math.log2(p);
  }
  return Math.max(0, Math.min(1, h / Math.log2(20)));
}

export function computeMolecularWeight(seq: string): number {
  if (seq.length === 0) return 0;
  let mw = WATER_MW;
  for (let i = 0; i < seq.length; i++) {
    const ch = seq[i] as AminoAcid;
    mw += RESIDUE_MW[ch] ?? 110;
  }
  return mw;
}

export function computeAromaticFraction(seq: string): number {
  if (seq.length === 0) return 0;
  let count = 0;
  for (let i = 0; i < seq.length; i++) {
    const ch = seq[i];
    if (ch === 'F' || ch === 'W' || ch === 'Y') count++;
  }
  return count / seq.length;
}

export function computeCysteineCount(seq: string): number {
  let count = 0;
  for (let i = 0; i < seq.length; i++) {
    if (seq[i] === 'C') count++;
  }
  return count;
}

export function describeProteinPhysics(kd: number, charge: number, entropy: number): string {
  const waterWord =
    kd > 1.2 ? 'strongly water-repelling (oily/membrane-like)' :
    kd > 0.2 ? 'moderately water-repelling' :
    kd < -1.2 ? 'strongly water-loving' :
    kd < -0.2 ? 'mildly water-loving' :
    'balanced between water and oil';

  const chargeWord =
    charge > 0.08 ? 'clearly positively charged' :
    charge > 0.02 ? 'lightly positively charged' :
    charge < -0.08 ? 'clearly negatively charged' :
    charge < -0.02 ? 'lightly negatively charged' :
    'near electrically neutral';

  const varietyWord =
    entropy > 0.85 ? 'richly varied letters' :
    entropy > 0.65 ? 'typical letter variety' :
    'repetitive letter patterns';

  return `A ${waterWord} chain that is ${chargeWord} at neutral pH, with ${varietyWord}.`;
}

/** Map normalized entropy (0..1) to a subtle star RGB color */
export function entropyToStarRgb(entropy: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, entropy));
  if (t < 0.5) {
    // Cool violet/indigo (repetitive) -> slate/cyan
    const u = t * 2;
    const r = Math.round(145 + (115 - 145) * u);
    const g = Math.round(125 + (195 - 125) * u);
    const b = Math.round(255 + (245 - 255) * u);
    return [r, g, b];
  } else {
    // Slate/cyan -> warm soft gold (diverse)
    const u = (t - 0.5) * 2;
    const r = Math.round(115 + (252 - 115) * u);
    const g = Math.round(195 + (225 - 195) * u);
    const b = Math.round(245 + (165 - 245) * u);
    return [r, g, b];
  }
}
