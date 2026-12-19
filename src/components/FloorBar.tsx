import React from 'react';
import { Eye, EyeOff, RotateCcw } from 'lucide-react';
import { MAX_FLOOR, MIN_FLOOR, clampFloor } from '../engine/fractal';

interface FloorBarProps {
  floor: number;
  onChangeFloor: (floor: number) => void;
  showAxes: boolean;
  onToggleAxes: () => void;
  depth: number;
  onResetZoom: () => void;
}

/** Non-linear mapping giving extra slider room to floors 20–1000 */
function floorToSlider(floor: number): number {
  const f = clampFloor(floor);
  if (f <= 1000) {
    return ((f - MIN_FLOOR) / (1000 - MIN_FLOOR)) * 600;
  }
  const t = Math.log(f / 1000) / Math.log(MAX_FLOOR / 1000);
  return 600 + t * 400;
}

function sliderToFloor(val: number): number {
  if (val <= 600) {
    return Math.round(MIN_FLOOR + (val / 600) * (1000 - MIN_FLOOR));
  }
  const t = (val - 600) / 400;
  return clampFloor(Math.round(1000 * Math.pow(MAX_FLOOR / 1000, t)));
}

export const FloorBar: React.FC<FloorBarProps> = ({
  floor,
  onChangeFloor,
  showAxes,
  onToggleAxes,
  depth,
  onResetZoom,
}) => {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800/80 bg-[#070c18]/85 px-3 py-2 backdrop-blur-md">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
          Floor
        </span>
        <input
          type="number"
          min={MIN_FLOOR}
          max={MAX_FLOOR}
          value={floor}
          aria-label="Amino acid length floor"
          onChange={(e) => {
            const v = Number(e.target.value);
            if (!Number.isNaN(v) && v >= 1) onChangeFloor(clampFloor(v));
          }}
          className="w-20 rounded-md border border-slate-700/80 bg-slate-900/90 px-2 py-1 font-mono text-xs text-sky-200 focus:border-sky-400 focus:outline-none"
        />
        <span className="hidden text-[11px] text-slate-500 sm:inline">aa</span>
      </div>

      <input
        type="range"
        min={0}
        max={1000}
        value={floorToSlider(floor)}
        aria-label="Floor scrubber"
        onChange={(e) => onChangeFloor(sliderToFloor(Number(e.target.value)))}
        className="babel-slider h-4 w-32 sm:w-44"
      />

      <div className="hidden h-4 w-px bg-slate-800 sm:block" />

      <div className="flex items-center gap-2 text-[11px] text-slate-400">
        <span>
          Zoom Depth <strong className="font-mono text-slate-200">{depth}</strong>
        </span>
        <button
          onClick={onResetZoom}
          title="Reset view to full floor"
          className="inline-flex items-center gap-1 rounded-md border border-slate-700/70 bg-slate-900/60 px-2 py-1 text-[11px] text-slate-300 transition hover:border-sky-400/50 hover:text-white"
        >
          <RotateCcw className="h-3 w-3" />
          Reset View
        </button>
        <button
          onClick={onToggleAxes}
          title={showAxes ? 'Hide outer axis ticks' : 'Show outer axis ticks'}
          className="inline-flex items-center gap-1 rounded-md border border-slate-700/70 bg-slate-900/60 px-2 py-1 text-[11px] text-slate-300 transition hover:border-sky-400/50 hover:text-white"
        >
          {showAxes ? <Eye className="h-3 w-3 text-sky-300" /> : <EyeOff className="h-3 w-3" />}
          Axes
        </button>
      </div>
    </div>
  );
};
