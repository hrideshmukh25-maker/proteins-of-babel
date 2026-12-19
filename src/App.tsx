import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Compass,
  CopyPlus,
  Home,
  Loader2,
  MousePointer2,
  Pencil,
  Search,
  Slash,
  Sparkles,
} from 'lucide-react';
import {
  AppTab,
  CameraAnchor,
  Constellation,
  ConstellationMember,
  MarkedRoom,
  PaintedCheckpoint,
  PaintedLine,
  RoomSummary,
  SkyTool,
} from './types';
import {
  DEFAULT_FLOOR,
  buildRoomSummaryFromCoord,
  buildRoomSummaryFromSequence,
  clampFloor,
  createOverviewCamera,
  parseRoomId,
  resolveSkyPoint,
} from './engine/fractal';
import { isValidSequence, sanitizeSequence } from './engine/biophysics';
import {
  createParallelLineFromConstellation,
  shiftParallelLine,
} from './engine/lines';
import { fetchUniProtByAccession } from './engine/uniprot';
import { fetchRcsbEntrySummary, searchRcsbBySequence } from './engine/rcsb';
import {
  PersistedState,
  loadPersistedState,
  savePersistedState,
} from './engine/storage';
import { HomeView } from './components/HomeView';
import { SkyCanvas } from './components/SkyCanvas';
import { FloorBar } from './components/FloorBar';
import { LineCompareStrip } from './components/LineCompareStrip';
import { InspectorDrawer } from './components/InspectorDrawer';
import { ConstellationsView } from './components/ConstellationsView';
import { MarkedPlacesView } from './components/MarkedPlacesView';

export default function App() {
  const persisted = useMemo(() => loadPersistedState(), []);

  const [tab, setTab] = useState<AppTab>('home');
  const [camera, setCamera] = useState<CameraAnchor>(() =>
    createOverviewCamera(DEFAULT_FLOOR)
  );
  const [showAxes, setShowAxes] = useState(true);
  const [tool, setTool] = useState<SkyTool>('inspect');
  const [checkpointCount, setCheckpointCount] = useState(15);

  const [constellations, setConstellations] = useState<Constellation[]>(
    persisted.savedConstellations
  );
  const [projectAcrossFloors, setProjectAcrossFloors] = useState(true);

  const [paintedLine, setPaintedLine] = useState<PaintedLine | null>(null);
  const [savedLines, setSavedLines] = useState<PaintedLine[]>(persisted.savedLines);
  const [markedRooms, setMarkedRooms] = useState<MarkedRoom[]>(persisted.markedRooms);

  const [selectedRoom, setSelectedRoom] = useState<RoomSummary | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [searchBusy, setSearchBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  };

  // Persist user data automatically
  useEffect(() => {
    savePersistedState({
      markedRooms,
      savedLines,
      savedConstellations: constellations,
    });
  }, [markedRooms, savedLines, constellations]);

  // Parse URL deep-link on first load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const seq = params.get('seq');
    const floorParam = Number(params.get('floor'));
    const cellParam = params.get('cell');
    const pathParam = params.get('path');
    const seedParam = Number(params.get('seed')) || 1;

    if (seq) {
      const clean = sanitizeSequence(seq);
      if (clean.length >= 20) {
        const room = buildRoomSummaryFromSequence(clean, { status: 'hypothetical' });
        setSelectedRoom(room);
        setCamera(createOverviewCamera(room.coordinate.floor));
        setTab('sky');
      }
      return;
    }

    if (floorParam && cellParam) {
      const [bxStr, byStr] = cellParam.split('-');
      const bx = Number(bxStr);
      const by = Number(byStr);
      const prefixPath = pathParam
        ? pathParam
            .split('.')
            .map(Number)
            .filter((n) => Number.isInteger(n) && n >= 0 && n < 20)
        : [];
      if (Number.isInteger(bx) && Number.isInteger(by)) {
        const room = buildRoomSummaryFromCoord(
          clampFloor(floorParam),
          bx,
          by,
          prefixPath,
          seedParam
        );
        setSelectedRoom(room);
        setCamera(createOverviewCamera(room.coordinate.floor));
        setTab('sky');
      }
    }
  }, []);

  const activeConstellation = useMemo(
    () => constellations.find((c) => c.visible) ?? null,
    [constellations]
  );

  const handleJumpToFloor = (floor: number) => {
    const nextFloor = clampFloor(floor);
    setCamera(createOverviewCamera(nextFloor));
    setTab('sky');
  };

  const handleRandomRoom = () => {
    const sx = 0.15 + Math.random() * 0.7;
    const sy = 0.25 + Math.random() * 0.5;
    const room = resolveSkyPoint(camera.floor, sx, sy, 4);
    setSelectedRoom(room);
    setTab('sky');
  };

  const handleSelectRoomPoint = (skyX: number, skyY: number, depth: number) => {
    const room = resolveSkyPoint(camera.floor, skyX, skyY, depth);
    setSelectedRoom(room);
  };

  const handleSelectConstellationMember = (
    member: ConstellationMember,
    _cst: Constellation
  ) => {
    const room = buildRoomSummaryFromSequence(member.sequence, {
      status: 'real',
      title: member.proteinName,
      uniprotId: member.uniprotId,
      pdbId: member.xrayPdbId ?? member.pdbIds[0],
      xrayResolution: member.xrayResolution,
      organism: member.organism,
      geneName: member.geneName,
      functionSummary: member.functionSummary,
    });
    setSelectedRoom(room);
  };

  const handleSelectMarkedRoom = (mr: MarkedRoom) => {
    const room = buildRoomSummaryFromCoord(
      mr.floor,
      mr.macroX,
      mr.macroY,
      mr.prefixPath,
      mr.seed
    );
    room.title = mr.label;
    room.status = mr.status;
    room.uniprotId = mr.uniprotId;
    room.pdbId = mr.pdbId;
    setCamera(createOverviewCamera(mr.floor));
    setSelectedRoom(room);
    setTab('sky');
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = searchInput.trim();
    if (!raw) return;

    // 1. Room address?
    const parsedCoord = parseRoomId(raw);
    if (parsedCoord) {
      const room = buildRoomSummaryFromCoord(
        parsedCoord.floor,
        parsedCoord.macroX,
        parsedCoord.macroY,
        parsedCoord.prefixPath,
        parsedCoord.seed
      );
      setCamera(createOverviewCamera(parsedCoord.floor));
      setSelectedRoom(room);
      setTab('sky');
      return;
    }

    // 2. 4-char PDB ID?
    if (/^[0-9][A-Za-z0-9]{3}$/.test(raw)) {
      setSearchBusy(true);
      try {
        const info = await fetchRcsbEntrySummary(raw.toUpperCase(), '1');
        if (info.uniprotIds.length > 0) {
          const member = await fetchUniProtByAccession(info.uniprotIds[0]);
          if (member) {
            const room = buildRoomSummaryFromSequence(member.sequence, {
              status: 'real',
              title: `${info.title} (${raw.toUpperCase()})`,
              uniprotId: member.uniprotId,
              pdbId: raw.toUpperCase(),
              xrayResolution: info.resolution ? `${info.resolution} Å` : undefined,
              organism: member.organism,
              geneName: member.geneName,
              functionSummary: member.functionSummary,
            });
            setCamera(createOverviewCamera(room.coordinate.floor));
            setSelectedRoom(room);
            setTab('sky');
            return;
          }
        }
        showToast(`PDB ${raw.toUpperCase()} found: ${info.title}`);
      } finally {
        setSearchBusy(false);
      }
      return;
    }

    // 3. Raw amino acid sequence (>= 20 aa)?
    const cleaned = sanitizeSequence(raw);
    if (cleaned.length >= 20 && isValidSequence(raw.toUpperCase().replace(/\s+/g, ''))) {
      const room = buildRoomSummaryFromSequence(cleaned, { status: 'hypothetical' });
      setCamera(createOverviewCamera(room.coordinate.floor));
      setSelectedRoom(room);
      setTab('sky');
      return;
    }

    // 4. UniProt accession (e.g. P28482)?
    setSearchBusy(true);
    try {
      const member = await fetchUniProtByAccession(raw);
      if (member) {
        const room = buildRoomSummaryFromSequence(member.sequence, {
          status: 'real',
          title: member.proteinName,
          uniprotId: member.uniprotId,
          pdbId: member.xrayPdbId ?? member.pdbIds[0],
          xrayResolution: member.xrayResolution,
          organism: member.organism,
          geneName: member.geneName,
          functionSummary: member.functionSummary,
        });
        setCamera(createOverviewCamera(room.coordinate.floor));
        setSelectedRoom(room);
        setTab('sky');
      } else {
        showToast('No matching UniProt ID, PDB ID, Room Address, or sequence found.');
      }
    } catch {
      showToast('Could not reach UniProt right now. Please try again.');
    } finally {
      setSearchBusy(false);
    }
  };

  const handleCreateParallel = (cst: Constellation) => {
    const line = createParallelLineFromConstellation(
      cst.id,
      cst.name,
      cst.members,
      camera.floor,
      0.06,
      0.04,
      '#f472b6'
    );
    setPaintedLine(line);
    setTab('sky');
    showToast(`Created parallel line beside ${cst.name}`);
  };

  const handleShiftParallel = (offsetX: number, offsetY: number) => {
    if (!paintedLine || !paintedLine.sourceConstellationId) return;
    const src = constellations.find((c) => c.id === paintedLine.sourceConstellationId);
    if (!src) return;
    setPaintedLine(shiftParallelLine(paintedLine, src.members, offsetX, offsetY));
  };

  const handleCheckCheckpoint = async (cpIndex: number) => {
    if (!paintedLine) return;
    const target = paintedLine.checkpoints.find((c) => c.index === cpIndex);
    if (!target) return;

    setPaintedLine((prev) =>
      prev
        ? {
            ...prev,
            checkpoints: prev.checkpoints.map((c) =>
              c.index === cpIndex ? { ...c, checking: true } : c
            ),
          }
        : null
    );

    const res = await searchRcsbBySequence(target.room.sequence, false);

    setPaintedLine((prev) =>
      prev
        ? {
            ...prev,
            checkpoints: prev.checkpoints.map((c) =>
              c.index === cpIndex ? { ...c, checking: false, liveCheck: res } : c
            ),
          }
        : null
    );
  };

  const handleCopyShareLink = () => {
    if (!selectedRoom) return;
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('floor', String(selectedRoom.coordinate.floor));
    url.searchParams.set('cell', `${selectedRoom.coordinate.macroX}-${selectedRoom.coordinate.macroY}`);
    if (selectedRoom.coordinate.prefixPath.length > 0) {
      url.searchParams.set('path', selectedRoom.coordinate.prefixPath.join('.'));
    }
    url.searchParams.set('seed', String(selectedRoom.coordinate.seed));
    void navigator.clipboard.writeText(url.toString());
    showToast('Copied shareable room link!');
  };

  const existingMark = selectedRoom
    ? markedRooms.find((m) => m.roomId === selectedRoom.id)
    : undefined;

  const isLineSaved = paintedLine
    ? savedLines.some((l) => l.id === paintedLine.id)
    : false;

  const handleImportState = (state: PersistedState) => {
    setMarkedRooms(state.markedRooms);
    setSavedLines(state.savedLines);
    setConstellations(state.savedConstellations);
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#04070f] text-slate-100">
      {/* Top Navigation Bar */}
      <header className="z-20 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#060b16]/92 px-3 py-2 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setTab('home')}
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-white"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-sky-400 shadow-[0_0_10px_#38bdf8]" />
            Proteins of Babel
          </button>

          <nav className="flex items-center gap-1 rounded-lg bg-slate-900/70 p-0.5 text-xs">
            {[
              { id: 'home', label: 'Home', icon: Home },
              { id: 'sky', label: 'Sky', icon: Compass },
              { id: 'constellations', label: 'Constellations', icon: Sparkles },
              { id: 'marked', label: 'Marked Places', icon: Bookmark },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id as AppTab)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition ${
                    active
                      ? 'bg-sky-500/20 font-medium text-sky-200'
                      : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Compact Top Search Bar */}
        <form onSubmit={(e) => void handleSearch(e)} className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="UniProt (P28482), PDB (2OJG), sequence, or Room ID"
            className="w-56 rounded-lg border border-slate-700/80 bg-slate-950/80 py-1.5 pl-8 pr-8 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none sm:w-72"
          />
          {searchBusy && (
            <Loader2 className="absolute right-2.5 h-3.5 w-3.5 animate-spin text-sky-300" />
          )}
        </form>
      </header>

      {/* Main Content */}
      <main className="relative flex flex-1 overflow-hidden">
        {tab === 'home' && (
          <HomeView
            onEnterSky={() => setTab('sky')}
            onRandomRoom={handleRandomRoom}
            onOpenSearch={() => setTab('sky')}
            onBrowseConstellations={() => setTab('constellations')}
          />
        )}

        {tab === 'sky' && (
          <div className="relative flex flex-1 overflow-hidden">
            {/* Full-viewport Sky Canvas */}
            <div className="relative flex-1 overflow-hidden">
              <SkyCanvas
                camera={camera}
                onCameraChange={setCamera}
                tool={tool}
                checkpointCount={checkpointCount}
                showAxes={showAxes}
                constellations={constellations}
                projectAcrossFloors={projectAcrossFloors}
                paintedLine={paintedLine}
                onPaintedLineChange={setPaintedLine}
                markedRooms={markedRooms}
                selectedSkyPoint={
                  selectedRoom ? { x: selectedRoom.skyX, y: selectedRoom.skyY } : null
                }
                onSelectRoomPoint={handleSelectRoomPoint}
                onSelectConstellationMember={handleSelectConstellationMember}
                onSelectMarkedRoom={handleSelectMarkedRoom}
              />

              {/* Top Floating Controls: FloorBar */}
              <div className="pointer-events-none absolute left-3 right-3 top-3 flex flex-wrap items-start justify-between gap-2">
                <div className="pointer-events-auto">
                  <FloorBar
                    floor={camera.floor}
                    onChangeFloor={handleJumpToFloor}
                    showAxes={showAxes}
                    onToggleAxes={() => setShowAxes((v) => !v)}
                    depth={camera.prefixPath.length}
                    onResetZoom={() => setCamera(createOverviewCamera(camera.floor))}
                  />
                </div>

                {/* Floating Paint Line Toolbar */}
                <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-slate-800/80 bg-[#070c18]/85 p-1 backdrop-blur-md">
                  {[
                    { id: 'inspect', label: 'Inspect / Pan', icon: MousePointer2 },
                    { id: 'freehand', label: 'Paint Line', icon: Pencil },
                    { id: 'straight', label: 'Straight Line', icon: Slash },
                  ].map((item) => {
                    const Icon = item.icon;
                    const active = tool === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => setTool(item.id as SkyTool)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition ${
                          active
                            ? 'bg-sky-500/25 text-sky-200'
                            : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span className="hidden md:inline">{item.label}</span>
                      </button>
                    );
                  })}

                  {(tool === 'freehand' || tool === 'straight') && (
                    <label className="ml-1 flex items-center gap-1 border-l border-slate-700/80 pl-2 pr-1 text-[10px] text-slate-400">
                      Dots
                      <input
                        type="number"
                        min={5}
                        max={50}
                        value={checkpointCount}
                        onChange={(e) =>
                          setCheckpointCount(
                            Math.max(5, Math.min(50, Number(e.target.value) || 15))
                          )
                        }
                        className="w-11 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono text-[10px] text-slate-100"
                      />
                    </label>
                  )}

                  {activeConstellation && (
                    <>
                      <button
                        onClick={() => handleCreateParallel(activeConstellation)}
                        className="ml-1 inline-flex items-center gap-1 rounded-lg border border-pink-500/40 bg-pink-500/15 px-2.5 py-1.5 text-[11px] font-medium text-pink-200 transition hover:bg-pink-500/25"
                        title="Clone the active constellation shape beside it"
                      >
                        <CopyPlus className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Parallel Line</span>
                      </button>
                      <button
                        onClick={() => setProjectAcrossFloors((v) => !v)}
                        className="rounded-lg border border-slate-700/70 bg-slate-900/70 px-2 py-1.5 text-[10px] text-slate-300 hover:text-white"
                        title="Switch between Exact Floor Only and Project Family Across Floors"
                      >
                        {projectAcrossFloors ? 'Family Projected' : 'Exact Floor'}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Bottom Comparison Strip when a Painted Line exists */}
              {paintedLine && (
                <div className="pointer-events-none absolute bottom-0 left-3 right-3 z-10">
                  <LineCompareStrip
                    line={paintedLine}
                    activeConstellation={activeConstellation}
                    onSelectCheckpoint={(cp: PaintedCheckpoint) => setSelectedRoom(cp.room)}
                    onCheckCheckpoint={(idx) => void handleCheckCheckpoint(idx)}
                    onSaveLine={() => {
                      if (!isLineSaved) {
                        setSavedLines((prev) => [paintedLine, ...prev]);
                        showToast('Saved painted line to Marked Places');
                      }
                    }}
                    onClearLine={() => setPaintedLine(null)}
                    onShiftParallel={
                      paintedLine.mode === 'parallel' ? handleShiftParallel : undefined
                    }
                    isSaved={isLineSaved}
                  />
                </div>
              )}
            </div>

            {/* Slide-Over Inspector Drawer */}
            {selectedRoom && (
              <InspectorDrawer
                room={selectedRoom}
                onClose={() => setSelectedRoom(null)}
                onMutateSequence={(newSeq) => {
                  const next = buildRoomSummaryFromSequence(newSeq, {
                    status: 'hypothetical',
                  });
                  setSelectedRoom(next);
                }}
                onJumpToFloor={handleJumpToFloor}
                existingMark={existingMark}
                onSaveMark={(mark) => {
                  setMarkedRooms((prev) => {
                    const exists = prev.some((m) => m.id === mark.id);
                    return exists
                      ? prev.map((m) => (m.id === mark.id ? mark : m))
                      : [mark, ...prev];
                  });
                  showToast('Saved room to Marked Places');
                }}
                onRemoveMark={(id) => {
                  setMarkedRooms((prev) => prev.filter((m) => m.id !== id));
                  showToast('Removed pin');
                }}
                onCopyShareLink={handleCopyShareLink}
              />
            )}
          </div>
        )}

        {tab === 'constellations' && (
          <ConstellationsView
            constellations={constellations}
            onAddConstellation={(cst) => {
              setConstellations((prev) => [cst, ...prev]);
              showToast(`Loaded ${cst.members.length} stars for ${cst.name}`);
            }}
            onToggleVisibility={(id) =>
              setConstellations((prev) =>
                prev.map((c) => (c.id === id ? { ...c, visible: !c.visible } : c))
              )
            }
            onDeleteConstellation={(id) =>
              setConstellations((prev) => prev.filter((c) => c.id !== id))
            }
            onOpenOnSky={(cst) => {
              setConstellations((prev) =>
                prev.map((c) => (c.id === cst.id ? { ...c, visible: true } : c))
              );
              setTab('sky');
            }}
            onCreateParallel={handleCreateParallel}
          />
        )}

        {tab === 'marked' && (
          <MarkedPlacesView
            markedRooms={markedRooms}
            savedLines={savedLines}
            savedConstellations={constellations}
            onJumpToRoom={handleSelectMarkedRoom}
            onRemoveRoom={(id) => setMarkedRooms((prev) => prev.filter((r) => r.id !== id))}
            onLoadLine={(line) => {
              setPaintedLine(line);
              setCamera(createOverviewCamera(line.floor));
              setTab('sky');
            }}
            onRemoveLine={(id) => setSavedLines((prev) => prev.filter((l) => l.id !== id))}
            onImportState={handleImportState}
          />
        )}

        {/* Quiet Toast Notification */}
        {toast && (
          <div className="pointer-events-none absolute bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full border border-sky-400/30 bg-[#0b1326]/95 px-4 py-1.5 text-xs text-sky-100 shadow-lg backdrop-blur-md">
            {toast}
          </div>
        )}
      </main>
    </div>
  );
}
