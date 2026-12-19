import { Constellation, MarkedRoom, PaintedLine } from '../types';

const STORAGE_KEY = 'proteins-of-babel-state-v1';

export interface PersistedState {
  markedRooms: MarkedRoom[];
  savedLines: PaintedLine[];
  savedConstellations: Constellation[];
}

export function loadPersistedState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { markedRooms: [], savedLines: [], savedConstellations: [] };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      markedRooms: Array.isArray(parsed.markedRooms) ? parsed.markedRooms : [],
      savedLines: Array.isArray(parsed.savedLines) ? parsed.savedLines : [],
      savedConstellations: Array.isArray(parsed.savedConstellations)
        ? parsed.savedConstellations
        : [],
    };
  } catch {
    return { markedRooms: [], savedLines: [], savedConstellations: [] };
  }
}

export function savePersistedState(state: PersistedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function exportStateAsJson(state: PersistedState): string {
  return JSON.stringify(
    {
      app: 'Proteins of Babel',
      exportedAt: new Date().toISOString(),
      ...state,
    },
    null,
    2
  );
}

export function parseImportedState(jsonText: string): PersistedState | null {
  try {
    const parsed = JSON.parse(jsonText) as Partial<PersistedState>;
    if (
      !Array.isArray(parsed.markedRooms) &&
      !Array.isArray(parsed.savedLines) &&
      !Array.isArray(parsed.savedConstellations)
    ) {
      return null;
    }
    return {
      markedRooms: Array.isArray(parsed.markedRooms) ? parsed.markedRooms : [],
      savedLines: Array.isArray(parsed.savedLines) ? parsed.savedLines : [],
      savedConstellations: Array.isArray(parsed.savedConstellations)
        ? parsed.savedConstellations
        : [],
    };
  } catch {
    return null;
  }
}
