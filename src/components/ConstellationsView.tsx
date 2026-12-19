import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Constellation } from '../types';
import { searchUniProtConstellation } from '../engine/uniprot';

const STARTER_QUERIES = [
  'MAP kinase',
  'Globin',
  'Ion channel',
  'Ribosomal protein',
  'Serpin',
  'Collagen',
  'Venom toxin',
];

const CONSTELLATION_COLORS = [
  '#38bdf8',
  '#a78bfa',
  '#fbbf24',
  '#34d399',
  '#fb7185',
  '#60a5fa',
];

interface ConstellationsViewProps {
  constellations: Constellation[];
  onAddConstellation: (cst: Constellation) => void;
  onToggleVisibility: (id: string) => void;
  onDeleteConstellation: (id: string) => void;
  onOpenOnSky: (cst: Constellation) => void;
  onCreateParallel: (cst: Constellation) => void;
}

export const ConstellationsView: React.FC<ConstellationsViewProps> = ({
  constellations,
  onAddConstellation,
  onToggleVisibility,
  onDeleteConstellation,
  onOpenOnSky,
  onCreateParallel,
}) => {
  const [query, setQuery] = useState('MAP kinase');
  const [reviewedOnly, setReviewedOnly] = useState(true);
  const [xrayOnly, setXrayOnly] = useState(true);
  const [limit, setLimit] = useState<20 | 50 | 100>(20);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (!q) return;
    if (overrideQuery) setQuery(overrideQuery);
    setLoading(true);
    setError(null);
    try {
      const members = await searchUniProtConstellation({
        query: q,
        reviewedOnly,
        xrayOnly,
        limit,
      });
      if (members.length === 0) {
        setError('No matching proteins found for this filter. Try turning off X-Ray Only or broadening your search.');
      } else {
        const color = CONSTELLATION_COLORS[constellations.length % CONSTELLATION_COLORS.length];
        const cst: Constellation = {
          id: `cst-${Date.now()}`,
          name: q,
          query: q,
          color,
          reviewedOnly,
          xrayOnly,
          members,
          createdAt: Date.now(),
          visible: true,
        };
        onAddConstellation(cst);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach UniProt right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#04070f] px-5 py-8">
      <div className="mx-auto max-w-4xl">
        <div className="flex items-center gap-2 text-sky-300">
          <Sparkles className="h-4 w-4" />
          <span className="text-xs font-medium uppercase tracking-wider">Live UniProt Constellations</span>
        </div>
        <h2 className="mt-1 text-2xl font-semibold text-white">
          Light up real protein families in the Sky
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Every search runs live against UniProtKB directly from your browser. No pre-baked datasets are stored in this app.
        </p>

        {/* Search box */}
        <div className="mt-6 rounded-2xl border border-slate-800 bg-[#080e1c]/90 p-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch();
            }}
            className="flex flex-col gap-3 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search a protein family, gene, or keyword (e.g. MAP kinase, Globin)"
                className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 py-2.5 pl-9 pr-3 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Build Constellation
            </button>
          </form>

          {/* Starter chips */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] text-slate-500">Try:</span>
            {STARTER_QUERIES.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => void runSearch(chip)}
                className="rounded-full border border-slate-700/70 bg-slate-900/70 px-2.5 py-0.5 text-[11px] text-slate-300 transition hover:border-sky-400/50 hover:text-sky-200"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Options */}
          <div className="mt-4 flex flex-wrap items-center gap-5 border-t border-slate-800/80 pt-3 text-xs text-slate-300">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={reviewedOnly}
                onChange={(e) => setReviewedOnly(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-sky-500 focus:ring-sky-500"
              />
              Reviewed Only (Swiss-Prot)
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={xrayOnly}
                onChange={(e) => setXrayOnly(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-sky-500 focus:ring-sky-500"
              />
              X-Ray Crystallography Only
            </label>
            <label className="flex items-center gap-2">
              <span className="text-slate-400">Max entries:</span>
              <select
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value) as 20 | 50 | 100)}
                className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
              >
                <option value={20}>20</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </label>
          </div>

          {error && (
            <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {error}
            </div>
          )}
        </div>

        {/* Saved/Active constellations */}
        <div className="mt-8">
          <h3 className="text-sm font-semibold text-slate-200">
            Active Constellations ({constellations.length})
          </h3>
          {constellations.length === 0 ? (
            <div className="mt-3 rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-5 py-8 text-center text-sm text-slate-500">
              No constellations loaded yet. Click a starter chip above like <strong className="text-slate-300">MAP kinase</strong> to fetch live stars from UniProt.
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {constellations.map((cst) => {
                const xrayCount = cst.members.filter((m) => m.xrayPdbId).length;
                const floors = cst.members.map((m) => m.length);
                const minF = Math.min(...floors);
                const maxF = Math.max(...floors);
                return (
                  <div
                    key={cst.id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#080e1c]/80 p-4"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: cst.color, boxShadow: `0 0 8px ${cst.color}` }}
                        />
                        <span className="font-semibold text-white">{cst.name}</span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                          {cst.members.length} stars
                        </span>
                        {xrayCount > 0 && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                            {xrayCount} X-ray
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-slate-400">
                        Floors {minF}–{maxF} aa • {cst.reviewedOnly ? 'Reviewed' : 'All'} •{' '}
                        {cst.xrayOnly ? 'X-Ray filter ON' : 'All methods'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => onOpenOnSky(cst)}
                        className="rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:bg-sky-500/30"
                      >
                        View on Sky
                      </button>
                      <button
                        onClick={() => onCreateParallel(cst)}
                        className="rounded-lg border border-pink-500/35 bg-pink-500/10 px-3 py-1.5 text-xs font-medium text-pink-200 transition hover:bg-pink-500/20"
                      >
                        Create Parallel Line
                      </button>
                      <button
                        onClick={() => onToggleVisibility(cst.id)}
                        className="rounded-lg border border-slate-700 bg-slate-900/70 p-1.5 text-slate-300 hover:text-white"
                        title={cst.visible ? 'Hide from Sky' : 'Show on Sky'}
                      >
                        {cst.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        onClick={() => onDeleteConstellation(cst.id)}
                        className="rounded-lg border border-slate-700 bg-slate-900/70 p-1.5 text-slate-400 hover:border-rose-400/50 hover:text-rose-200"
                        title="Remove constellation"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
