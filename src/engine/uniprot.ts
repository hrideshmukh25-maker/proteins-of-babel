import { ConstellationMember } from '../types';
import { computeNormalizedEntropy, sanitizeSequence } from './biophysics';
import { sequenceToSkyPoint } from './fractal';

const UNIPROT_BASE = 'https://rest.uniprot.org/uniprotkb';
const memoryCache = new Map<string, ConstellationMember[]>();

export interface UniProtSearchOptions {
  query: string;
  reviewedOnly: boolean;
  xrayOnly: boolean;
  limit: 20 | 50 | 100;
}

interface UniProtEntry {
  primaryAccession?: string;
  proteinDescription?: {
    recommendedName?: { fullName?: { value?: string } };
    submissionNames?: { fullName?: { value?: string } }[];
  };
  genes?: { geneName?: { value?: string } }[];
  organism?: { scientificName?: string };
  sequence?: { value?: string; length?: number };
  comments?: { commentType?: string; texts?: { value?: string }[] }[];
  uniProtKBCrossReferences?: {
    database?: string;
    id?: string;
    properties?: { key?: string; value?: string }[];
  }[];
}

function parseEntry(entry: UniProtEntry): ConstellationMember | null {
  const rawSeq = entry.sequence?.value;
  const uniprotId = entry.primaryAccession;
  if (!rawSeq || !uniprotId) return null;

  const seq = sanitizeSequence(rawSeq);
  if (seq.length < 20) return null;

  const pos = sequenceToSkyPoint(seq);
  const entropy = computeNormalizedEntropy(seq);

  const proteinName =
    entry.proteinDescription?.recommendedName?.fullName?.value ??
    entry.proteinDescription?.submissionNames?.[0]?.fullName?.value ??
    uniprotId;
  const geneName = entry.genes?.[0]?.geneName?.value ?? '';
  const organism = entry.organism?.scientificName ?? 'Unknown organism';

  const fnComment = entry.comments?.find((c) => c.commentType === 'FUNCTION');
  const functionSummary = fnComment?.texts?.[0]?.value;

  const xrefs = entry.uniProtKBCrossReferences ?? [];
  const pdbIds: string[] = [];
  let xrayPdbId: string | undefined;
  let xrayResolution: string | undefined;

  for (const x of xrefs) {
    if (x.database !== 'PDB' || !x.id) continue;
    pdbIds.push(x.id);
    const props = x.properties ?? [];
    const method = props.find((p) => p.key === 'Method')?.value;
    if (method && method.toLowerCase().includes('x-ray') && !xrayPdbId) {
      xrayPdbId = x.id;
      xrayResolution = props.find((p) => p.key === 'Resolution')?.value;
    }
  }

  return {
    uniprotId,
    proteinName,
    geneName,
    organism,
    length: seq.length,
    sequence: seq,
    kd: pos.kd,
    charge: pos.charge,
    entropy,
    macroX: pos.macroX,
    macroY: pos.macroY,
    skyX: pos.skyX,
    skyY: pos.skyY,
    pdbIds,
    xrayPdbId,
    xrayResolution,
    functionSummary,
  };
}

async function fetchWithRetry(url: string, retries = 2): Promise<Response> {
  let attempt = 0;
  while (true) {
    const res = await fetch(url);
    if (res.status !== 429 || attempt >= retries) return res;
    attempt++;
    await new Promise((r) => setTimeout(r, 800 * attempt));
  }
}

export async function searchUniProtConstellation(
  opts: UniProtSearchOptions
): Promise<ConstellationMember[]> {
  const clean = opts.query.trim();
  if (!clean) return [];

  const cacheKey = `uniprot:${clean}:${opts.reviewedOnly}:${opts.xrayOnly}:${opts.limit}`;
  const inMem = memoryCache.get(cacheKey);
  if (inMem) return inMem;

  try {
    const inSession = sessionStorage.getItem(cacheKey);
    if (inSession) {
      const parsed = JSON.parse(inSession) as ConstellationMember[];
      memoryCache.set(cacheKey, parsed);
      return parsed;
    }
  } catch {
    // ignore storage errors
  }

  const parts: string[] = [
    `(family:"${clean}" OR protein_name:"${clean}" OR "${clean}")`,
    'NOT fragment:true',
  ];
  if (opts.reviewedOnly) parts.push('reviewed:true');
  if (opts.xrayOnly) parts.push('xref:pdb');

  const queryStr = parts.join(' AND ');
  const url = `${UNIPROT_BASE}/search?query=${encodeURIComponent(queryStr)}&format=json&size=${opts.limit}`;

  const res = await fetchWithRetry(url);
  if (!res.ok) {
    throw new Error(`UniProt search returned HTTP ${res.status}`);
  }

  const data = (await res.json()) as { results?: UniProtEntry[] };
  const rawResults = data.results ?? [];

  let members = rawResults
    .map(parseEntry)
    .filter((m): m is ConstellationMember => m !== null);

  if (opts.xrayOnly) {
    members = members.filter((m) => Boolean(m.xrayPdbId));
  }

  memoryCache.set(cacheKey, members);
  try {
    sessionStorage.setItem(cacheKey, JSON.stringify(members));
  } catch {
    // ignore quota errors
  }

  return members;
}

export async function fetchUniProtByAccession(
  accession: string
): Promise<ConstellationMember | null> {
  const clean = accession.trim().toUpperCase();
  if (!clean) return null;

  const url = `${UNIPROT_BASE}/${encodeURIComponent(clean)}.json`;
  const res = await fetchWithRetry(url);
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`UniProt lookup returned HTTP ${res.status}`);
  }
  const entry = (await res.json()) as UniProtEntry;
  return parseEntry(entry);
}
