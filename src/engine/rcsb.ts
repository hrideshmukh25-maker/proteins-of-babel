import { RcsbHit, RcsbLookupResult } from '../types';

const SEARCH_URL = 'https://search.rcsb.org/rcsbsearch/v2/query';
const DATA_BASE = 'https://data.rcsb.org/rest/v1/core';

export async function searchRcsbBySequence(
  sequence: string,
  xrayOnly: boolean = false
): Promise<RcsbLookupResult> {
  const clean = sequence.trim().toUpperCase();
  if (!clean) {
    return { hits: [], checkedAt: Date.now(), xrayOnly };
  }

  // Keep payload reasonable for giant sequences (e.g. Floor 34,350)
  const querySeq = clean.length > 5000 ? clean.slice(0, 5000) : clean;

  const nodes: unknown[] = [
    {
      type: 'terminal',
      service: 'sequence',
      parameters: {
        value: querySeq,
        evalue_cutoff: 1,
        identity_cutoff: 0.3,
        sequence_type: 'protein',
      },
    },
  ];

  if (xrayOnly) {
    nodes.push({
      type: 'terminal',
      service: 'text',
      parameters: {
        attribute: 'exptl.method',
        operator: 'exact_match',
        value: 'X-RAY DIFFRACTION',
      },
    });
  }

  const body = {
    query: {
      type: 'group',
      logical_operator: 'and',
      nodes,
    },
    return_type: 'polymer_entity',
    request_options: {
      paginate: { start: 0, rows: 5 },
    },
  };

  try {
    const res = await fetch(SEARCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    // HTTP 204 No Content is the normal "0 matches" response from RCSB Search API v2
    if (res.status === 204) {
      return { hits: [], checkedAt: Date.now(), xrayOnly };
    }

    if (!res.ok) {
      return {
        hits: [],
        checkedAt: Date.now(),
        xrayOnly,
        error: `RCSB Search returned HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as {
      result_set?: { identifier: string; score: number }[];
    };
    const rawHits = data.result_set ?? [];

    const enriched: RcsbHit[] = await Promise.all(
      rawHits.slice(0, 5).map(async (item) => {
        const [pdbId, entityId = '1'] = item.identifier.split('_');
        const info = await fetchRcsbEntrySummary(pdbId, entityId);
        return {
          pdbId,
          entityId,
          score: item.score,
          title: info.title,
          method: info.method,
          resolution: info.resolution,
          uniprotIds: info.uniprotIds,
        };
      })
    );

    return { hits: enriched, checkedAt: Date.now(), xrayOnly };
  } catch (err) {
    return {
      hits: [],
      checkedAt: Date.now(),
      xrayOnly,
      error: err instanceof Error ? err.message : 'Unable to reach RCSB PDB',
    };
  }
}

export async function fetchRcsbEntrySummary(
  pdbId: string,
  entityId: string = '1'
): Promise<{
  title: string;
  method: string;
  resolution?: number;
  uniprotIds: string[];
}> {
  const id = pdbId.trim().toUpperCase();
  let title = id;
  let method = 'Unknown';
  let resolution: number | undefined;
  let uniprotIds: string[] = [];

  try {
    const [entryRes, polyRes] = await Promise.all([
      fetch(`${DATA_BASE}/entry/${encodeURIComponent(id)}`),
      fetch(`${DATA_BASE}/polymer_entity/${encodeURIComponent(id)}/${encodeURIComponent(entityId)}`),
    ]);

    if (entryRes.ok) {
      const entry = (await entryRes.json()) as {
        struct?: { title?: string };
        exptl?: { method?: string }[];
        rcsb_entry_info?: { resolution_combined?: number[] };
      };
      title = entry.struct?.title ?? id;
      method = entry.exptl?.[0]?.method ?? 'Unknown';
      resolution = entry.rcsb_entry_info?.resolution_combined?.[0];
    }

    if (polyRes.ok) {
      const poly = (await polyRes.json()) as {
        rcsb_polymer_entity_container_identifiers?: { uniprot_ids?: string[] };
      };
      uniprotIds = poly.rcsb_polymer_entity_container_identifiers?.uniprot_ids ?? [];
    }
  } catch {
    // gracefully return partial metadata
  }

  return { title, method, resolution, uniprotIds };
}

export function getRcsbStructureCifUrl(pdbId: string): string {
  return `https://files.rcsb.org/download/${encodeURIComponent(pdbId.toUpperCase())}.cif`;
}
