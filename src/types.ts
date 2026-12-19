export type AminoAcid =
  | 'I' | 'V' | 'L' | 'F' | 'M'
  | 'A' | 'G' | 'P' | 'C' | 'W'
  | 'S' | 'T' | 'N' | 'Q' | 'Y'
  | 'H' | 'K' | 'R' | 'D' | 'E';

export interface CameraAnchor {
  floor: number;
  macroX: number; // 0..15 (or -1 when zoomed all the way out to view full macro grid)
  macroY: number; // 0..15
  prefixPath: number[]; // tile indices 0..19
  localU: number; // 0..1 inside the current cell
  localV: number; // 0..1 inside the current cell
  localZoom: number; // 1 = current cell fills view, <1 = zoomed out toward macro grid
}

export interface RoomCoordinate {
  floor: number;
  macroX: number; // 0..15 (Water-Affinity bin)
  macroY: number; // 0..15 (Electrical Charge bin)
  prefixPath: number[]; // visible prefix tile indices
  seed: number; // deterministic completion seed
  snappedFromUnreachable?: boolean;
}

export interface RoomSummary {
  id: string; // stable unique room address string
  coordinate: RoomCoordinate;
  sequence: string;
  kd: number;
  charge: number;
  entropy: number;
  molecularWeightDa: number;
  aromaticFraction: number;
  cysteineCount: number;
  skyX: number; // normalized 0..1 on full floor plane
  skyY: number; // normalized 0..1 on full floor plane (0 = bottom negative charge, 1 = top positive charge)
  status: 'hypothetical' | 'real' | 'checking' | 'unknown';
  title?: string;
  uniprotId?: string;
  pdbId?: string;
  xrayResolution?: string;
  organism?: string;
  geneName?: string;
  functionSummary?: string;
}

export interface PaintedCheckpoint {
  index: number;
  skyX: number;
  skyY: number;
  room: RoomSummary;
  liveCheck?: RcsbLookupResult | null;
  checking?: boolean;
}

export interface PaintedLine {
  id: string;
  name: string;
  color: string;
  floor: number;
  mode: 'freehand' | 'straight' | 'parallel';
  checkpoints: PaintedCheckpoint[];
  sourceConstellationId?: string;
  offsetX?: number;
  offsetY?: number;
  createdAt: number;
}

export interface ConstellationMember {
  uniprotId: string;
  proteinName: string;
  geneName: string;
  organism: string;
  length: number;
  sequence: string;
  kd: number;
  charge: number;
  entropy: number;
  macroX: number;
  macroY: number;
  skyX: number;
  skyY: number;
  pdbIds: string[];
  xrayPdbId?: string;
  xrayResolution?: string;
  functionSummary?: string;
}

export interface Constellation {
  id: string;
  name: string;
  query: string;
  color: string;
  reviewedOnly: boolean;
  xrayOnly: boolean;
  members: ConstellationMember[];
  createdAt: number;
  visible: boolean;
}

export interface MarkedRoom {
  id: string;
  label: string;
  color: string;
  note: string;
  roomId: string;
  floor: number;
  macroX: number;
  macroY: number;
  prefixPath: number[];
  seed: number;
  sequence: string;
  kd: number;
  charge: number;
  skyX: number;
  skyY: number;
  status: 'hypothetical' | 'real' | 'unknown';
  uniprotId?: string;
  pdbId?: string;
  alphaFoldQueued: boolean;
  createdAt: number;
}

export interface RcsbHit {
  pdbId: string;
  entityId: string;
  score: number;
  title: string;
  method: string;
  resolution?: number;
  uniprotIds: string[];
}

export interface RcsbLookupResult {
  hits: RcsbHit[];
  checkedAt: number;
  xrayOnly: boolean;
  error?: string;
}

export type AppTab = 'home' | 'sky' | 'constellations' | 'marked';
export type SkyTool = 'inspect' | 'freehand' | 'straight';
