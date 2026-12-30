# SS14 Mapper

[![CI](https://img.shields.io/github/actions/workflow/status/XxRaay/ss14-mapper/ci.yml?branch=main&label=CI)](.github/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/Node.js-24%20LTS%20%2822.18%2B%29-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![SS14 Repo](https://img.shields.io/badge/SS14%20Repo-Required-1f6feb)](https://github.com/space-wizards/space-station-14)
[![.NET](https://img.shields.io/badge/.NET%20SDK-Not%20Required-6e7681)](#requirements)
[![Platform](https://img.shields.io/badge/OS-Windows%20%7C%20Linux%20%7C%20macOS-555555)](#requirements)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> **Language:** English | [Русский](README.ru.md)

A fast, standalone **web-based map editor for Space Station 14** that loads prototypes, RSI textures, decals, color palettes, space parallax, and Fluent (`.ftl`) localizations **directly from your local SS14 repository** — no asset copying, no compiling the game client, no waiting for server launch.

---

## Requirements

| Requirement | Needed for | Notes |
|---|---|---|
| ![Node.js](https://img.shields.io/badge/Node.js-24%20LTS%20%2822.18%2B%29-339933?logo=node.js&logoColor=white) | Running dev server, build & tests | `npm` comes bundled with Node.js (CI tests on Node 24) |
| ![Git](https://img.shields.io/badge/Git-Recommended-F05032?logo=git&logoColor=white) | Cloning this repo / SS14 | Optional if you download a ZIP archive |
| ![SS14](https://img.shields.io/badge/Space%20Station%2014-Local%20Repo-1f6feb) | Prototypes, textures, decals, `.ftl` | Vanilla or any fork containing `Resources/Prototypes`, `Resources/Textures`, `Resources/Locale` |
| ![Browser](https://img.shields.io/badge/Browser-Chrome%20%7C%20Edge%20%7C%20Firefox%20%7C%20Safari-4285F4) | Editor UI & Canvas rendering | Any modern desktop browser with Canvas 2D & IndexedDB |
| ![.NET](https://img.shields.io/badge/.NET%20SDK-Not%20Required-6e7681) | — | No need to compile or launch the SS14 client/server |

---

## Quick Start

```bash
git clone https://github.com/XxRaay/ss14-mapper.git
cd ss14-mapper
npm install
npm run dev
```

1. Open **`http://localhost:5174`** in your browser (or launch via `start.bat` on Windows / `chmod +x start.sh && ./start.sh` on Linux & macOS).
2. On first launch, the **Setup dialog** opens right over the live SS14 space canvas.
3. Paste the path to your local Space Station 14 repository (for example, `D:\Games\space-station-14` or `/home/user/space-station-14`) and click **Check**.
4. Pick your preferred **locale** (`en-US`, `ru-RU`, or any folder inside `Resources/Locale/`) and switch the **interface language** (`English` / `Русский`).
5. Click **Save & Load** — your path is stored only in gitignored `.ss14.local.json`, and prototypes are cached per locale in `.ss14-cache-<locale>.json`.

> **Tip:** You can also preconfigure via environment variables without editing any files:
> ```bash
> SS14_ROOT=/path/to/space-station-14 SS14_LOCALE=en-US npm run dev
> ```
> Or copy `ss14.config.example.json` to `ss14.config.json`.

---

## Features

- **Direct SS14 Asset Loader** — scans all `Resources/Prototypes/**/*.yml` (vanilla and fork folders), parses RSI `meta.json` slices, Fluent `.ftl` localizations, decals, color palettes, and space parallax on the fly.
- **Familiar SS14 Mapping Windows**:
  - **F5 — Spawn Entities**: virtualized list, search by name/ID/suffix, clickable suffix badges with autocomplete, Erase/Replace modes, placement modes (`SnapgridCenter`, `SnapgridBorder`, `Free`), favorites (`★`).
  - **F6 — Spawn Tiles**: category filter, `1×1` / `3×3` brush, erase to space, favorites (`★`).
  - **F8 — Spawn Decals**: 6-column icon grid, RGBA color picker, real SS14 palettes drawer, snap, angle, Z-index, cleanable toggle, erase, favorites (`★`).
  - **F9 — Mapping Tools**:
    - **Shapes & Flood Fill**: filled/outlined rectangles, Bresenham lines, circles/rings, room flood fill stopping at airtight walls.
    - **Tile Noise & Decal Noise**: weighted multi-item seeded generators with density and rotation modes.
    - **Clipboard**: region select, copy/cut/paste (`Ctrl+C` / `Ctrl+X` / `Ctrl+V`), rotate `90°`, delete (`Del`).
    - **Properties / Components Copy**: pick parameters from any wall, pipe, decal, or tile, apply selectively, or copy YAML snippet.
    - **Layers & Overlays**: toggle entity layers, **Airtight + hull-breach** visualization, **fixgridatmos** overlay, and **PointLight** raycasted wall-shadow lighting (`L`).
    - **Grids**: full multi-grid management and true SS14 **GridSplit** semantics (4-connected island splitting).
- **1:1 Auto-Tiling & Atmos Pipes**:
  - `IconSmooth` (`Corners`, `CardinalFlags`, `Diagonal`) and `CableVisualizer` (`WireVisDirFlags`).
  - `PipeAppearance` with `Primary / Alt1 / Alt2` layers, gas color tinting, flange caps, and auto-shape.
- **Real SS14 Map `.yml` v7 / v6 Export & Import**:
  - Syntax-highlighted YAML preview.
  - Full `Map` (with `MapEntity` and multiple grids) and `Grid` (single active grid, no `MapEntity`) support.
  - Accurate `fixgridatmos` (`GridAtmosphere` v2 with all 9 gas mixtures and `AtmosFixMarker` modes `0..8`).
  - Auto-split disconnected tile islands into separate grids on `Map` export.
- **Large-Map Performance**:
  - 16×16 chunked spatial index, viewport culling, zoom LOD, adaptive shadow raycasting, and autosave to `localStorage`.
- **Bilingual UI (RU / EN) & Locale Switcher**:
  - Switch both interface language and SS14 prototype locale at any time via the Settings gear button.

---

## Controls & Shortcuts

| Shortcut | Action |
|---|---|
| `F5` / `F6` / `F8` / `F9` | Toggle Entities / Tiles / Decals / Tools windows |
| `WASD` / Arrows / Middle-mouse drag / `Space` + LMB | Pan camera |
| Mouse wheel | Zoom in / out |
| `R` / `Q` | Rotate `+90°` / `-90°` |
| `E` | Eyedropper (pick entity, decal, or tile) |
| `G` | Toggle grid |
| `T` | Toggle subfloor (cables & pipes) |
| `L` | Toggle PointLight lighting preview |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` / `Del` | Copy / Cut / Paste / Delete selection |

---

## Configuration Priority

The backend Vite plugin (`server/vite-plugin-ss14.ts`) resolves `ss14Root` and `locale` in order:

1. `.ss14.local.json` *(written by the in-browser Setup / Settings modal; gitignored)*
2. `ss14.config.json` *(tracked default is empty)*
3. Environment variables `SS14_ROOT` and `SS14_LOCALE`

## Scripts

```bash
npm run dev        # Start dev server on http://localhost:5174
npm test           # Run automated test suite (node --test)
npm run typecheck  # TypeScript check (tsc --noEmit)
npm run build      # Production build (dist/)
npm run preview    # Preview built bundle
```

## Contributing

Issues and pull requests are welcome! When reporting a bug, please include your SS14 fork/repository, selected locale, and any console errors using the [bug report template](.github/ISSUE_TEMPLATE/bug_report.md).

## Disclaimer

This is an unofficial community tool. Space Station 14 and its assets remain the property of their respective authors. This repository does **not** bundle any game assets or copyrighted files.

## License

[MIT](LICENSE)
