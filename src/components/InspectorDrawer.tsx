import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Database,
  ExternalLink,
  Loader2,
  RotateCw,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AminoAcid, MarkedRoom, RcsbLookupResult, RoomSummary } from '../types';
import { ALL_AMINO_ACIDS, describeProteinPhysics } from '../engine/biophysics';
import { prefixToString } from '../engine/fractal';
import { getRcsbStructureCifUrl, searchRcsbBySequence } from '../engine/rcsb';

declare global {
  interface Window {
    $3Dmol?: unknown;
  }
}

interface InspectorDrawerProps {
  room: RoomSummary;
  onClose: () => void;
  onMutateSequence: (newSeq: string) => void;
  onJumpToFloor: (floor: number) => void;
  existingMark: MarkedRoom | undefined;
  onSaveMark: (mark: MarkedRoom) => void;
  onRemoveMark: (id: string) => void;
  onCopyShareLink: () => void;
}

const TAG_COLORS = ['#38bdf8', '#a78bfa', '#fbbf24', '#34d399', '#f472b6', '#fb923c'];

export const InspectorDrawer: React.FC<InspectorDrawerProps> = ({
  room,
  onClose,
  onMutateSequence,
  onJumpToFloor,
  existingMark,
  onSaveMark,
  onRemoveMark,
  onCopyShareLink,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [seqPage, setSeqPage] = useState(0);
  const pageSize = 600;
  const totalSeqPages = Math.max(1, Math.ceil(room.sequence.length / pageSize));

  // One-Letter-Change Stepper
  const [mutPos, setMutPos] = useState(1);
  const [mutAA, setMutAA] = useState<AminoAcid>((room.sequence[0] as AminoAcid) || 'A');

  // Universal Label & Note Editor
  const [label, setLabel] = useState(existingMark?.label ?? '');
  const [note, setNote] = useState(existingMark?.note ?? '');
  const [color, setColor] = useState(existingMark?.color ?? TAG_COLORS[0]);
  const [afQueued, setAfQueued] = useState(existingMark?.alphaFoldQueued ?? false);

  // AlphaFold 5,000-aa window slicer
  const [afStart, setAfStart] = useState(0);

  // Live RCSB PDB check
  const [checking, setChecking] = useState(false);
  const [rcsbResult, setRcsbResult] = useState<RcsbLookupResult | null>(null);
  const [selectedPdbId, setSelectedPdbId] = useState<string | null>(room.pdbId ?? null);

  // 3Dmol viewer ref
  const viewerDivRef = useRef<HTMLDivElement>(null);
  const viewerInstanceRef = useRef<{
    spin: (b: boolean) => void;
    zoomTo: () => void;
    render: () => void;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    addSurface?: (stype: any, style?: any) => any;
    removeAllSurfaces?: () => void;
  } | null>(null);
  const [spinning, setSpinning] = useState(true);
  const [showSurface, setShowSurface] = useState(false);
  const [viewerError, setViewerError] = useState<string | null>(null);

  useEffect(() => {
    setSeqPage(0);
    setMutPos(1);
    setMutAA((room.sequence[0] as AminoAcid) || 'A');
    setLabel(existingMark?.label ?? '');
    setNote(existingMark?.note ?? '');
    setColor(existingMark?.color ?? TAG_COLORS[0]);
    setAfQueued(existingMark?.alphaFoldQueued ?? false);
    setSelectedPdbId(room.pdbId ?? null);
    setRcsbResult(null);
    setViewerError(null);
    setAfStart(0);
  }, [room.id, room.pdbId, existingMark]);

  // Load 3dmol structure whenever selectedPdbId is set
  useEffect(() => {
    if (!selectedPdbId || !viewerDivRef.current) return;
    let cancelled = false;

    const load3D = async () => {
      try {
        setViewerError(null);
        const mod = await import('3dmol');
        if (cancelled || !viewerDivRef.current) return;
        viewerDivRef.current.innerHTML = '';

        const cifRes = await fetch(getRcsbStructureCifUrl(selectedPdbId));
        if (!cifRes.ok) {
          throw new Error(`Could not download structure ${selectedPdbId}`);
        }
        const cifText = await cifRes.text();
        if (cancelled || !viewerDivRef.current) return;

        const viewer = mod.createViewer(viewerDivRef.current, {
          backgroundColor: '#050914',
        });
        viewer.addModel(cifText, 'cif');
        viewer.setStyle({}, { cartoon: { color: 'spectrum' } });
        viewer.zoomTo();
        viewer.spin(true);
        viewer.render();
        viewerInstanceRef.current = viewer;
        setSpinning(true);
        setShowSurface(false);
      } catch (err) {
        if (!cancelled) {
          setViewerError(err instanceof Error ? err.message : '3D preview unavailable.');
        }
      }
    };

    void load3D();
    return () => {
      cancelled = true;
    };
  }, [selectedPdbId]);

  const copyText = (text: string, key: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleCheckRcsb = async () => {
    setChecking(true);
    const res = await searchRcsbBySequence(room.sequence, false);
    setRcsbResult(res);
    setChecking(false);
    if (res.hits.length > 0 && !selectedPdbId) {
      setSelectedPdbId(res.hits[0].pdbId);
    }
  };

  const handleApplyMutation = () => {
    const idx = Math.max(0, Math.min(room.sequence.length - 1, mutPos - 1));
    const next = room.sequence.slice(0, idx) + mutAA + room.sequence.slice(idx + 1);
    onMutateSequence(next);
  };

  const handleSaveMark = () => {
    const mark: MarkedRoom = {
      id: existingMark?.id ?? `mark-${Date.now()}`,
      label: label.trim() || room.title || `Room F${room.coordinate.floor}`,
      color,
      note: note.trim(),
      roomId: room.id,
      floor: room.coordinate.floor,
      macroX: room.coordinate.macroX,
      macroY: room.coordinate.macroY,
      prefixPath: room.coordinate.prefixPath,
      seed: room.coordinate.seed,
      sequence: room.sequence,
      kd: room.kd,
      charge: room.charge,
      skyX: room.skyX,
      skyY: room.skyY,
      status:
        room.pdbId || (rcsbResult?.hits.length ?? 0) > 0
          ? 'real'
          : room.status === 'checking'
            ? 'unknown'
            : room.status,
      uniprotId: room.uniprotId,
      pdbId: selectedPdbId ?? room.pdbId,
      alphaFoldQueued: afQueued,
      createdAt: existingMark?.createdAt ?? Date.now(),
    };
    onSaveMark(mark);
  };

  const afSlice =
    room.sequence.length > 5000
      ? room.sequence.slice(afStart, afStart + 5000)
      : room.sequence;
  const afFasta = `>${room.uniprotId || room.id}\n${afSlice.replace(/(.{80})/g, '$1\n')}`;

  const isReal =
    room.status === 'real' ||
    Boolean(room.uniprotId) ||
    Boolean(selectedPdbId) ||
    (rcsbResult?.hits.length ?? 0) > 0;

  return (
    <aside className="flex h-full w-full max-w-md flex-col border-l border-slate-800/90 bg-[#070c18]/96 text-slate-100 shadow-2xl backdrop-blur-md">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-slate-800/80 px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                isReal
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-violet-500/20 text-violet-200'
              }`}
            >
              {isReal ? 'Real Match' : 'Hypothetical Room'}
            </span>
            <span className="font-mono text-[10px] text-slate-400">
              Floor {room.coordinate.floor} • Cell {room.coordinate.macroX}-{room.coordinate.macroY}
            </span>
          </div>
          <h3 className="mt-1 truncate text-sm font-semibold text-white">
            {room.title || `Room ${room.id.slice(0, 22)}`}
          </h3>
          {room.coordinate.snappedFromUnreachable && (
            <p className="mt-0.5 text-[10px] text-amber-300">
              That corner was mathematically unreachable for Floor {room.coordinate.floor}, so we gently snapped to the nearest valid tile.
            </p>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={onCopyShareLink}
            title="Copy shareable room link"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-sky-200"
          >
            <Share2 className="h-4 w-4" />
          </button>
          <button
            onClick={onClose}
            aria-label="Close inspector"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 text-xs">
        {/* Room Coordinate & Jump */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">
              Permanent Room Coordinate
            </span>
            <button
              onClick={() => copyText(room.id, 'id')}
              className="inline-flex items-center gap-1 text-[10px] text-sky-300 hover:text-sky-200"
            >
              {copiedKey === 'id' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              Copy Address
            </button>
          </div>
          <div className="mt-1 break-all font-mono text-[11px] text-sky-200">{room.id}</div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
            <span>
              Prefix: <strong className="font-mono text-slate-200">{prefixToString(room.coordinate.prefixPath) || '(top level)'}</strong>
            </span>
            <button
              onClick={() => onJumpToFloor(room.coordinate.floor)}
              className="text-sky-300 hover:underline"
            >
              Jump to Floor {room.coordinate.floor}
            </button>
          </div>
        </div>

        {/* Summary & Readable Properties */}
        <div>
          <p className="mb-2 text-xs leading-relaxed text-slate-300">
            {describeProteinPhysics(room.kd, room.charge, room.entropy)}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-slate-800/80 bg-slate-900/50 p-2">
              <div className="text-[10px] text-slate-500">Length</div>
              <div className="font-mono text-sm text-white">{room.sequence.length.toLocaleString()} aa</div>
            </div>
            <div className="rounded-lg border border-slate-800/80 bg-slate-900/50 p-2">
              <div className="text-[10px] text-slate-500">Approx. Weight</div>
              <div className="font-mono text-sm text-white">
                {(room.molecularWeightDa / 1000).toFixed(1)} kDa
              </div>
            </div>
            <div className="rounded-lg border border-slate-800/80 bg-slate-900/50 p-2">
              <div className="text-[10px] text-slate-500">Water-Affinity</div>
              <div className="font-mono text-sm text-sky-200">
                {room.kd >= 0 ? '+' : ''}
                {room.kd.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800/80 bg-slate-900/50 p-2">
              <div className="text-[10px] text-slate-500">Charge (pH 7.4)</div>
              <div className="font-mono text-sm text-violet-200">
                {room.charge >= 0 ? '+' : ''}
                {room.charge.toFixed(3)} / aa
              </div>
            </div>
            <div className="rounded-lg border border-slate-800/80 bg-slate-900/50 p-2">
              <div className="text-[10px] text-slate-500">Letter Variety</div>
              <div className="font-mono text-sm text-amber-200">
                {Math.round(room.entropy * 100)}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-800/80 bg-slate-900/50 p-2">
              <div className="text-[10px] text-slate-500">Cysteines / Aromatic</div>
              <div className="font-mono text-sm text-slate-200">
                {room.cysteineCount} C • {Math.round(room.aromaticFraction * 100)}%
              </div>
            </div>
          </div>
          {room.functionSummary && (
            <p className="mt-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-2.5 text-[11px] leading-relaxed text-slate-300">
              <strong className="text-emerald-300">Function: </strong>
              {room.functionSummary}
            </p>
          )}
        </div>

        {/* Live Database Check & 3Dmol Crystal Viewer */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
              <Database className="h-3.5 w-3.5 text-sky-300" />
              Experimental Structure Check
            </span>
            <button
              onClick={() => void handleCheckRcsb()}
              disabled={checking}
              className="inline-flex items-center gap-1 rounded-md bg-sky-500/20 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/30 disabled:opacity-60"
            >
              {checking ? <Loader2 className="h-3 w-3 animate-spin" /> : <Database className="h-3 w-3" />}
              Check Real Databases
            </button>
          </div>

          {rcsbResult && rcsbResult.hits.length === 0 && !rcsbResult.error && (
            <div className="mt-2.5 rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 text-[11px] text-slate-300">
              <p className="text-slate-200">
                No experimental PDB match found — likely hypothetical or unsolved.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <a
                  href={`https://www.uniprot.org/uniprotkb?query=${encodeURIComponent(room.sequence.slice(0, 30))}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                >
                  UniProt <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href="https://blast.ncbi.nlm.nih.gov/Blast.cgi?PAGE=Proteins"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                >
                  NCBI Protein BLAST <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          )}

          {rcsbResult?.error && (
            <div className="mt-2 text-[11px] text-amber-300">{rcsbResult.error}</div>
          )}

          {rcsbResult && rcsbResult.hits.length > 0 && (
            <div className="mt-2 space-y-1.5">
              {rcsbResult.hits.map((hit) => (
                <button
                  key={`${hit.pdbId}_${hit.entityId}`}
                  onClick={() => setSelectedPdbId(hit.pdbId)}
                  className={`w-full rounded-lg border p-2 text-left transition ${
                    selectedPdbId === hit.pdbId
                      ? 'border-emerald-400/50 bg-emerald-500/10'
                      : 'border-slate-800 bg-slate-900/60 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-emerald-300">{hit.pdbId}</span>
                    <span className="text-[10px] text-slate-400">
                      {hit.method} {hit.resolution ? `• ${hit.resolution} Å` : ''}
                    </span>
                  </div>
                  <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-300">{hit.title}</div>
                </button>
              ))}
            </div>
          )}

          {selectedPdbId && (
            <div className="mt-3">
              <div className="relative h-56 w-full overflow-hidden rounded-lg border border-slate-800 bg-[#050914]">
                <div ref={viewerDivRef} className="h-full w-full" />
                {viewerError && (
                  <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-[11px] text-slate-400">
                    {viewerError}
                  </div>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      const next = !spinning;
                      setSpinning(next);
                      viewerInstanceRef.current?.spin(next);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300 hover:text-white"
                  >
                    <RotateCw className="h-3 w-3" /> {spinning ? 'Pause' : 'Spin'}
                  </button>
                  <button
                    onClick={() => {
                      const next = !showSurface;
                      setShowSurface(next);
                      if (next) {
                        viewerInstanceRef.current?.addSurface?.(1, { opacity: 0.45 });
                      } else {
                        viewerInstanceRef.current?.removeAllSurfaces?.();
                      }
                      viewerInstanceRef.current?.render();
                    }}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300 hover:text-white"
                  >
                    {showSurface ? 'Hide Surface' : 'Surface'}
                  </button>
                  <button
                    onClick={() => {
                      viewerInstanceRef.current?.zoomTo();
                      viewerInstanceRef.current?.render();
                    }}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300 hover:text-white"
                  >
                    Reset
                  </button>
                </div>
                <a
                  href={`https://www.rcsb.org/structure/${selectedPdbId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-300 hover:underline"
                >
                  RCSB {selectedPdbId} <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          )}
        </div>

        {/* Sequence Viewer + One-Letter-Change Stepper */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-200">Sequence</span>
            <div className="flex items-center gap-2">
              {totalSeqPages > 1 && (
                <div className="flex items-center gap-1 text-[10px] text-slate-400">
                  <button
                    onClick={() => setSeqPage((p) => Math.max(0, p - 1))}
                    disabled={seqPage === 0}
                    className="rounded border border-slate-700 px-1.5 py-0.5 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <span>
                    {seqPage + 1}/{totalSeqPages}
                  </span>
                  <button
                    onClick={() => setSeqPage((p) => Math.min(totalSeqPages - 1, p + 1))}
                    disabled={seqPage >= totalSeqPages - 1}
                    className="rounded border border-slate-700 px-1.5 py-0.5 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
              <button
                onClick={() => copyText(room.sequence, 'seq')}
                className="inline-flex items-center gap-1 text-[10px] text-sky-300 hover:text-sky-200"
              >
                {copiedKey === 'seq' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                Copy
              </button>
            </div>
          </div>

          <div className="mt-2 max-h-32 overflow-y-auto break-all rounded-lg bg-[#04070f] p-2 font-mono text-[11px] leading-relaxed tracking-wider text-slate-300">
            {room.sequence.slice(seqPage * pageSize, (seqPage + 1) * pageSize)}
          </div>

          {/* One-Letter-Change Stepper */}
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-2.5 text-[11px]">
            <span className="text-slate-400">One-Letter-Change:</span>
            <input
              type="number"
              min={1}
              max={room.sequence.length}
              value={mutPos}
              onChange={(e) => {
                const p = Math.max(1, Math.min(room.sequence.length, Number(e.target.value) || 1));
                setMutPos(p);
                setMutAA((room.sequence[p - 1] as AminoAcid) || 'A');
              }}
              className="w-16 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-slate-100"
            />
            <span className="text-slate-500">→</span>
            <select
              value={mutAA}
              onChange={(e) => setMutAA(e.target.value as AminoAcid)}
              className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-slate-100"
            >
              {ALL_AMINO_ACIDS.map((aa) => (
                <option key={aa} value={aa}>
                  {aa}
                </option>
              ))}
            </select>
            <button
              onClick={handleApplyMutation}
              className="rounded bg-sky-500/20 px-2.5 py-0.5 font-medium text-sky-200 hover:bg-sky-500/30"
            >
              Step
            </button>
          </div>
        </div>

        {/* AlphaFold Server Handoff */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
            AlphaFold Server Handoff
          </div>
          <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
            AlphaFold Server runs externally (Google account required, non-commercial use, 30 jobs/day quota, max 5,000 amino acids/tokens per job).
          </p>
          {room.sequence.length > 5000 && (
            <div className="mt-2 flex items-center gap-2 text-[10px] text-amber-200">
              <span>Slice 5,000-aa window start:</span>
              <input
                type="number"
                min={0}
                max={room.sequence.length - 5000}
                value={afStart}
                onChange={(e) =>
                  setAfStart(Math.max(0, Math.min(room.sequence.length - 5000, Number(e.target.value) || 0)))
                }
                className="w-20 rounded border border-amber-500/40 bg-slate-900 px-1.5 py-0.5 font-mono text-amber-100"
              />
            </div>
          )}
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              onClick={() => copyText(afSlice, 'af-raw')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200 hover:border-sky-400/50"
            >
              {copiedKey === 'af-raw' ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
              Copy Raw Sequence
            </button>
            <button
              onClick={() => copyText(afFasta, 'af-fasta')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200 hover:border-sky-400/50"
            >
              {copiedKey === 'af-fasta' ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
              Copy FASTA
            </button>
            <a
              href="https://alphafoldserver.com/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/30"
            >
              Open AlphaFold Server <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        {/* Universal Label & Note Editor */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
            <Bookmark className="h-3.5 w-3.5 text-pink-300" />
            Pin &amp; Label This Room
          </div>
          <div className="mt-2 space-y-2">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Custom label (works for real OR hypothetical rooms)"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Personal observation or note..."
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                {TAG_COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => setColor(c)}
                    className={`h-4 w-4 rounded-full transition ${
                      color === c ? 'scale-110 ring-2 ring-white ring-offset-1 ring-offset-slate-950' : ''
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Choose color ${c}`}
                  />
                ))}
              </div>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={afQueued}
                  onChange={(e) => setAfQueued(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-900 text-amber-400"
                />
                Queue for AlphaFold
              </label>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={handleSaveMark}
                className="flex-1 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                {existingMark ? 'Update Pin' : 'Save to Marked Places'}
              </button>
              {existingMark && (
                <button
                  onClick={() => onRemoveMark(existingMark.id)}
                  className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-400 hover:border-rose-400/50 hover:text-rose-200"
                  title="Remove pin"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};
