# Proteins of Babel

**Proteins of Babel** is a zero-backend, interactive web observatory that places every possible protein sequence at a permanent, non-overlapping coordinate inside a deep-field fractal sky.

- **Live App (GitHub Pages):** `https://hrideshmukh25-maker.github.io/proteins-of-babel/`
- **Data Sources:** Live browser queries to [UniProtKB](https://www.uniprot.org/), [RCSB PDB](https://www.rcsb.org/), interactive 3D crystal structures via [3Dmol.js](https://3dmol.csb.pitt.edu/), and copy-ready handoff to [AlphaFold Server](https://alphafoldserver.com/).
- **No backend. No API keys. No pre-baked organism datasets.**

## How the Sky Works

Each **Floor** represents one exact protein length from **20** to **34,350** amino acids (opening on **Floor 360**, where human MAPK1 and MAPK14 sit).

Every floor lives inside a single permanent square using a **Chemistry-First Fractal**:

1. **Whole-Protein Chemistry Grid (Outer 16 × 16):**
   - **Left → Right (Water-Affinity):** Mean Kyte-Doolittle hydropathy from `-4.5` (water-loving) to `+4.5` (water-repelling).
   - **Bottom → Top (Electrical Charge):** Net charge per residue at neutral pH (`7.4`), computed using EMBOSS pKa values.
2. **Nested Letter Grid (Inner 4 × 5 Fractal):**
   - Inside every cell sits the exact same permanently locked 4 × 5 tile grid for the 20 standard amino acids:
     - Row 0: `I, V, L, F, M`
     - Row 1: `A, G, P, C, W`
     - Row 2: `S, T, N, Q, Y`
     - Row 3: `H, K, R, D, E`
   - Zooming splits each tile into 20 smaller rooms again and again, all the way down to the exact length of the floor—using integer tile paths so deep zooming never blurs or drifts.
3. **Honest Reachability:** Before drawing a tile, the engine checks in constant time whether any full-length sequence starting with those letters can physically hit that cell's water-affinity and charge. Unreachable rooms dim naturally into the dark sky.

## Features

- **Deep-Field Interactive Sky:** Smooth wheel zoom, drag pan, toggleable outer-edge coordinate ticks, and a fast non-linear Floor scrubber (`20–34,350`).
- **Live UniProt Constellations:** Search any protein family, gene, or keyword (such as `MAP kinase`, `Globin`, or `Ion channel`), filter to **Reviewed Only** and **X-Ray Crystallography Only**, and connect retrieved proteins into glowing constellation lines.
- **Paint Line & Parallel Copy Tools:** Sketch freehand or straight lines across the sky—or clone a constellation's shape right beside it—to sample hypothetical rooms and compare them against the nearest real star (sky distance, floor gap, and quick letter overlap).
- **Room Inspector & 3D Crystal Viewer:** Click any dot to inspect readable physical properties, step one letter at a time, run live **RCSB PDB** sequence matching, and explore X-ray crystal structures in 3D with `3dmol`.
- **Marked Places & AlphaFold Handoff:** Pin and label *any* room (real or hypothetical) in `localStorage` with JSON export/import backup. Queue interesting hypothetical sequences for **AlphaFold Server** with automatic 5,000-aa window slicing when needed.

## Local Development

```bash
npm install
npm test
npm run dev
```

To build for production:

```bash
npm run build
npm run preview
```

## Credits

- **UniProtKB REST API** — live protein family & accession metadata
- **RCSB PDB Search & Data APIs** — live sequence matching, experimental method metadata, and `.cif` structure files
- **3Dmol.js** — in-browser interactive 3D molecular visualization
- **AlphaFold Server** — external structure prediction handoff (Google account required, non-commercial use, 30 jobs/day, max 5,000 amino acids/tokens per job)

## License

MIT — see [LICENSE](./LICENSE).
