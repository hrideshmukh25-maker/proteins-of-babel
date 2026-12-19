import React from 'react';
import { Compass, Dices, Search, Sparkles } from 'lucide-react';

interface HomeViewProps {
  onEnterSky: () => void;
  onRandomRoom: () => void;
  onOpenSearch: () => void;
  onBrowseConstellations: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  onEnterSky,
  onRandomRoom,
  onOpenSearch,
  onBrowseConstellations,
}) => {
  return (
    <div className="relative h-full w-full overflow-y-auto bg-[#04070f]">
      {/* Subtle ambient deep-space glow */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 65% 45% at 50% 28%, rgba(56, 189, 248, 0.11), transparent 70%), radial-gradient(ellipse 45% 35% at 72% 65%, rgba(167, 139, 250, 0.08), transparent 70%), radial-gradient(ellipse 40% 30% at 28% 70%, rgba(251, 191, 36, 0.06), transparent 70%)',
        }}
      />

      <div className="relative mx-auto flex min-h-full max-w-4xl flex-col items-center justify-center px-6 py-16 text-center">
        <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-sky-400/20 bg-sky-500/10 px-3.5 py-1 text-xs font-medium tracking-wide text-sky-300">
          <Sparkles className="h-3.5 w-3.5" />
          Live Observatory • Zero Backend
        </div>

        <h1 className="text-4xl font-semibold tracking-tight text-white sm:text-6xl">
          Proteins of Babel
        </h1>

        <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
          Imagine every possible protein sequence placed in one permanent, dark sky—arranged by
          how much it loves water and its electrical charge, with a nested fractal address that
          stays razor-sharp no matter how far you zoom in.
        </p>

        <p className="mt-3 max-w-xl text-sm text-slate-400">
          Every click resolves to a real or hypothetical sequence at an exact length floor.
          Light up real protein families live from UniProt, sketch painted lines to compare
          unknown rooms, and inspect experimental X-ray crystal structures in 3D.
        </p>

        <div className="mt-10 grid w-full max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            onClick={onEnterSky}
            className="group flex items-center justify-center gap-2.5 rounded-xl bg-sky-500 px-5 py-3.5 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400"
          >
            <Compass className="h-4 w-4 transition-transform group-hover:rotate-12" />
            Enter the Sky
          </button>

          <button
            onClick={onRandomRoom}
            className="flex items-center justify-center gap-2.5 rounded-xl border border-slate-700/80 bg-slate-900/70 px-5 py-3.5 text-sm font-medium text-slate-100 transition hover:border-sky-400/50 hover:bg-slate-800/80"
          >
            <Dices className="h-4 w-4 text-amber-300" />
            Jump to a Random Room
          </button>

          <button
            onClick={onOpenSearch}
            className="flex items-center justify-center gap-2.5 rounded-xl border border-slate-700/80 bg-slate-900/70 px-5 py-3.5 text-sm font-medium text-slate-100 transition hover:border-sky-400/50 hover:bg-slate-800/80"
          >
            <Search className="h-4 w-4 text-sky-300" />
            Find a Sequence / UniProt / PDB ID
          </button>

          <button
            onClick={onBrowseConstellations}
            className="flex items-center justify-center gap-2.5 rounded-xl border border-slate-700/80 bg-slate-900/70 px-5 py-3.5 text-sm font-medium text-slate-100 transition hover:border-violet-400/50 hover:bg-slate-800/80"
          >
            <Sparkles className="h-4 w-4 text-violet-300" />
            Browse Live Constellations
          </button>
        </div>

        <div className="mt-12 flex flex-wrap items-center justify-center gap-6 text-xs text-slate-500">
          <span>Opening floor: Floor 360 (human MAPK1 &amp; MAPK14)</span>
          <span>•</span>
          <span>Range: 20 to 34,350 amino acids</span>
          <span>•</span>
          <span>Data: UniProt • RCSB PDB • 3Dmol.js</span>
        </div>
      </div>
    </div>
  );
};
