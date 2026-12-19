import React, { useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Download,
  ExternalLink,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { Constellation, MarkedRoom, PaintedLine } from '../types';
import { PersistedState, exportStateAsJson, parseImportedState } from '../engine/storage';

interface MarkedPlacesViewProps {
  markedRooms: MarkedRoom[];
  savedLines: PaintedLine[];
  savedConstellations: Constellation[];
  onJumpToRoom: (room: MarkedRoom) => void;
  onRemoveRoom: (id: string) => void;
  onLoadLine: (line: PaintedLine) => void;
  onRemoveLine: (id: string) => void;
  onImportState: (state: PersistedState) => void;
}

export const MarkedPlacesView: React.FC<MarkedPlacesViewProps> = ({
  markedRooms,
  savedLines,
  savedConstellations,
  onJumpToRoom,
  onRemoveRoom,
  onLoadLine,
  onRemoveLine,
  onImportState,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const afQueue = markedRooms.filter((r) => r.alphaFoldQueued);

  const handleExport = () => {
    const json = exportStateAsJson({
      markedRooms,
      savedLines,
      savedConstellations,
    });
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `proteins-of-babel-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseImportedState(String(reader.result || ''));
      if (parsed) {
        onImportState(parsed);
        setImportMsg(`Imported ${parsed.markedRooms.length} rooms and ${parsed.savedLines.length} lines.`);
      } else {
        setImportMsg('Could not read that JSON backup file.');
      }
    };
    reader.readAsText(file);
  };

  const copySeq = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="h-full overflow-y-auto bg-[#04070f] px-5 py-8">
      <div className="mx-auto max-w-4xl space-y-8">
        {/* Header + Export/Import */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-pink-300">
              <Bookmark className="h-4 w-4" />
              <span className="text-xs font-medium uppercase tracking-wider">Personal Observatory Log</span>
            </div>
            <h2 className="mt-1 text-2xl font-semibold text-white">Marked Places</h2>
            <p className="mt-1 text-sm text-slate-400">
              Everything you pin is stored privately in your browser. Export a JSON backup anytime.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-200 hover:border-sky-400/50"
            >
              <Download className="h-3.5 w-3.5" /> Export JSON
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-200 hover:border-sky-400/50"
            >
              <Upload className="h-3.5 w-3.5" /> Import JSON
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={handleFileChange}
            />
          </div>
        </div>

        {importMsg && (
          <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
            {importMsg}
          </div>
        )}

        {/* Labeled Rooms */}
        <section>
          <h3 className="text-sm font-semibold text-slate-200">
            Labeled Rooms ({markedRooms.length})
          </h3>
          {markedRooms.length === 0 ? (
            <div className="mt-2 rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 py-6 text-center text-xs text-slate-500">
              Click any dot in the Sky and pin it in the Inspector to save it here.
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {markedRooms.map((mr) => (
                <div
                  key={mr.id}
                  className="rounded-xl border border-slate-800 bg-[#080e1c]/80 p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: mr.color }}
                      />
                      <span className="font-semibold text-white">{mr.label}</span>
                    </div>
                    <button
                      onClick={() => onRemoveRoom(mr.id)}
                      className="text-slate-500 hover:text-rose-300"
                      title="Remove pin"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-slate-400">
                    Floor {mr.floor} • Cell {mr.macroX}-{mr.macroY} • {mr.sequence.slice(0, 12)}…
                  </div>
                  {mr.note && <p className="mt-1.5 text-xs text-slate-300">{mr.note}</p>}
                  <div className="mt-3 flex items-center justify-between">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                        mr.status === 'real'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-violet-500/20 text-violet-200'
                      }`}
                    >
                      {mr.status === 'real' ? 'Real Match' : 'Hypothetical'}
                    </span>
                    <button
                      onClick={() => onJumpToRoom(mr)}
                      className="text-xs font-medium text-sky-300 hover:underline"
                    >
                      Jump Back →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Saved Lines */}
        <section>
          <h3 className="text-sm font-semibold text-slate-200">
            Saved Lines ({savedLines.length})
          </h3>
          {savedLines.length === 0 ? (
            <div className="mt-2 rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 py-6 text-center text-xs text-slate-500">
              Draw a freehand, straight, or parallel line in the Sky and click Save Line.
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              {savedLines.map((line) => (
                <div
                  key={line.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#080e1c]/80 px-4 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: line.color }}
                      />
                      <span className="text-sm font-medium text-white">{line.name}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      {line.checkpoints.length} checkpoints • Floor {line.floor} • {line.mode}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onLoadLine(line)}
                      className="rounded-lg bg-sky-500/20 px-3 py-1 text-xs text-sky-200 hover:bg-sky-500/30"
                    >
                      Load on Sky
                    </button>
                    <button
                      onClick={() => onRemoveLine(line.id)}
                      className="p-1.5 text-slate-500 hover:text-rose-300"
                      title="Delete saved line"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* AlphaFold Queue */}
        <section>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-300" />
            <h3 className="text-sm font-semibold text-slate-200">
              AlphaFold Handoff Queue ({afQueue.length})
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            AlphaFold Server runs externally (Google account required, non-commercial use, 30 jobs/day quota, max 5,000 amino acids/tokens per job).
          </p>
          {afQueue.length === 0 ? (
            <div className="mt-2 rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 py-6 text-center text-xs text-slate-500">
              Check &ldquo;Queue for AlphaFold&rdquo; when pinning any room in the Inspector to collect candidates here.
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              {afQueue.map((item) => {
                const slice = item.sequence.slice(0, 5000);
                const fasta = `>${item.label.replace(/\s+/g, '_')}\n${slice}`;
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/20 bg-[#0c111e] px-4 py-3"
                  >
                    <div>
                      <div className="text-sm font-medium text-white">{item.label}</div>
                      <div className="font-mono text-[10px] text-slate-400">
                        Floor {item.floor} ({item.sequence.length > 5000 ? 'sliced to 5,000 aa' : `${item.sequence.length} aa`})
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => copySeq(`raw-${item.id}`, slice)}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200 hover:border-sky-400/50"
                      >
                        {copiedId === `raw-${item.id}` ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
                        Raw
                      </button>
                      <button
                        onClick={() => copySeq(`fa-${item.id}`, fasta)}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200 hover:border-sky-400/50"
                      >
                        {copiedId === `fa-${item.id}` ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
                        FASTA
                      </button>
                      <a
                        href="https://alphafoldserver.com/"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/30"
                      >
                        AlphaFold Server <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
