import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Database,
  Loader2,
  Save,
  Trash2,
} from 'lucide-react';
import { Constellation, PaintedCheckpoint, PaintedLine } from '../types';
import { findNearestMember, quickLetterOverlap } from '../engine/lines';

interface LineCompareStripProps {
  line: PaintedLine;
  activeConstellation: Constellation | null;
  onSelectCheckpoint: (cp: PaintedCheckpoint) => void;
  onCheckCheckpoint: (cpIndex: number) => void;
  onSaveLine: () => void;
  onClearLine: () => void;
  onShiftParallel?: (offsetX: number, offsetY: number) => void;
  isSaved: boolean;
}

export const LineCompareStrip: React.FC<LineCompareStripProps> = ({
  line,
  activeConstellation,
  onSelectCheckpoint,
  onCheckCheckpoint,
  onSaveLine,
  onClearLine,
  onShiftParallel,
  isSaved,
}) => {
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="pointer-events-auto mx-auto w-full max-w-5xl overflow-hidden rounded-t-xl border border-b-0 border-slate-700/80 bg-[#070c18]/92 shadow-2xl backdrop-blur-md">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-2">
        <div className="flex items-center gap-2.5">
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: line.color, boxShadow: `0 0 8px ${line.color}` }}
          />
          <span className="text-xs font-semibold text-slate-100">{line.name}</span>
          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
            {line.checkpoints.length} checkpoints • Floor {line.floor}
          </span>
          {activeConstellation && (
            <span className="hidden text-[11px] text-slate-400 md:inline">
              vs. <strong className="text-sky-300">{activeConstellation.name}</strong>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {line.mode === 'parallel' && onShiftParallel && (
            <div className="flex items-center gap-2 rounded-md border border-slate-700/70 bg-slate-900/80 px-2 py-0.5 text-[10px] text-slate-300">
              <label className="flex items-center gap-1">
                ΔX
                <input
                  type="range"
                  min={-0.3}
                  max={0.3}
                  step={0.01}
                  value={line.offsetX ?? 0.06}
                  onChange={(e) =>
                    onShiftParallel(Number(e.target.value), line.offsetY ?? 0.04)
                  }
                  className="babel-slider w-16"
                />
              </label>
              <label className="flex items-center gap-1">
                ΔY
                <input
                  type="range"
                  min={-0.3}
                  max={0.3}
                  step={0.01}
                  value={line.offsetY ?? 0.04}
                  onChange={(e) =>
                    onShiftParallel(line.offsetX ?? 0.06, Number(e.target.value))
                  }
                  className="babel-slider w-16"
                />
              </label>
            </div>
          )}

          <button
            onClick={onSaveLine}
            disabled={isSaved}
            className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-50"
          >
            <Save className="h-3 w-3" />
            {isSaved ? 'Saved' : 'Save Line'}
          </button>

          <button
            onClick={onClearLine}
            className="inline-flex items-center gap-1 rounded-md border border-slate-700/70 bg-slate-900/70 px-2 py-1 text-[11px] text-slate-300 transition hover:border-rose-400/50 hover:text-rose-200"
            title="Clear painted line"
          >
            <Trash2 className="h-3 w-3" />
          </button>

          <button
            onClick={() => setExpanded((v) => !v)}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label={expanded ? 'Collapse comparison strip' : 'Expand comparison strip'}
          >
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Table */}
      {expanded && (
        <div className="max-h-48 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-[#0b1222] text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-3 py-1.5">#</th>
                <th className="px-3 py-1.5">Room Address</th>
                <th className="px-3 py-1.5">Sequence Start</th>
                {activeConstellation && (
                  <>
                    <th className="px-3 py-1.5">Nearest Star</th>
                    <th className="px-3 py-1.5">Sky Distance</th>
                    <th className="px-3 py-1.5">Floor Gap</th>
                    <th className="px-3 py-1.5">Quick Letter Overlap</th>
                  </>
                )}
                <th className="px-3 py-1.5 text-right">Real DB Check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {line.checkpoints.map((cp) => {
                const nearest = activeConstellation
                  ? findNearestMember({ x: cp.skyX, y: cp.skyY }, activeConstellation.members)
                  : null;
                const overlap = nearest
                  ? quickLetterOverlap(cp.room.sequence, nearest.member.sequence)
                  : 0;
                const dKD = nearest ? cp.room.kd - nearest.member.kd : 0;
                const dQ = nearest ? cp.room.charge - nearest.member.charge : 0;
                const hasHit = (cp.liveCheck?.hits.length ?? 0) > 0;

                return (
                  <tr
                    key={cp.index}
                    className="cursor-pointer transition hover:bg-slate-800/45"
                    onClick={() => onSelectCheckpoint(cp)}
                  >
                    <td className="px-3 py-1.5 font-mono text-slate-400">{cp.index}</td>
                    <td className="px-3 py-1.5 font-mono text-[11px] text-sky-200">
                      {cp.room.id.slice(0, 26)}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[11px] text-slate-300">
                      {cp.room.sequence.slice(0, 14)}…
                    </td>
                    {activeConstellation && nearest && (
                      <>
                        <td className="px-3 py-1.5 text-slate-200">
                          {nearest.member.geneName || nearest.member.uniprotId}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[11px] text-slate-300">
                          {nearest.distance.toFixed(3)}
                          <span className="ml-1.5 text-[10px] text-slate-500">
                            (ΔW {dKD >= 0 ? '+' : ''}{dKD.toFixed(2)}, ΔQ {dQ >= 0 ? '+' : ''}{dQ.toFixed(2)})
                          </span>
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[11px] text-slate-400">
                          {Math.abs(cp.room.coordinate.floor - nearest.member.length)} aa
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[11px] text-amber-200">
                          {overlap}%
                        </td>
                      </>
                    )}
                    <td
                      className="px-3 py-1.5 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {cp.checking ? (
                        <span className="inline-flex items-center gap-1 text-[10px] text-sky-300">
                          <Loader2 className="h-3 w-3 animate-spin" /> Checking
                        </span>
                      ) : cp.liveCheck ? (
                        hasHit ? (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                            PDB: {cp.liveCheck.hits[0].pdbId}
                          </span>
                        ) : (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                            No PDB match
                          </span>
                        )
                      ) : (
                        <button
                          onClick={() => onCheckCheckpoint(cp.index)}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900/70 px-2 py-0.5 text-[10px] text-slate-300 transition hover:border-sky-400/50 hover:text-sky-200"
                        >
                          <Database className="h-2.5 w-2.5" />
                          Check RCSB
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
