# SS14 Mapper

[![CI](https://img.shields.io/github/actions/workflow/status/XxRaay/ss14-mapper/ci.yml?branch=main&label=CI)](.github/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/Node.js-24%20LTS%20%2822.18%2B%29-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![SS14 Repo](https://img.shields.io/badge/SS14%20Repo-Required-1f6feb)](https://github.com/space-wizards/space-station-14)
[![Tested Forks](https://img.shields.io/badge/Tested%20Forks-23%20%7C%206771%2F6778%20maps-2ea043)](#tested-forks)
[![.NET](https://img.shields.io/badge/.NET%20SDK-Not%20Required-6e7681)](#requirements)
[![Platform](https://img.shields.io/badge/OS-Windows%20%7C%20Linux%20%7C%20macOS-555555)](#requirements)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> **Language:** English | [Русский](README.ru.md)

A fast, standalone **web-based map editor for Space Station 14** that loads prototypes, RSI textures, decals, color palettes, space parallax, and Fluent (`.ftl`) localizations **directly from your local SS14 repository** — no asset copying, no compiling the game client, no waiting for server launch.

<p align="center">
  <img src="docs/media/modes.gif" alt="SS14 Mapper animated showcase: Normal, Lighting, Subfloor T-Ray, and Decals & Atmos" width="100%" />
</p>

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

## Screenshots

| Spawn Entities & Tiles (`F5` / `F6`) | Decals, Tools & Atmos (`F8` / `F9`) |
| :---: | :---: |
| ![Spawn Entities and Tiles](docs/media/hero.png) | ![Decals, Tools, Airtight and Atmos overlays](docs/media/decals-tools.png) |

| Map Image Renderer (PNG / WebP / JPEG) | SS14 Map `.yml` v7 Export / Import |
| :---: | :---: |
| ![Render Map to Image modal](docs/media/render-modal.png) | ![YAML v7 Export modal](docs/media/yaml-modal.png) |

| Real-Time `PointLight` Shadows (`L`) | Subfloor / T-Ray Cables & Pipes (`T`) |
| :---: | :---: |
| ![Lighting toggle animation](docs/media/lighting-toggle.gif) | ![Subfloor T-Ray view](docs/media/subfloor.png) |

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
  - `IconSmooth` (legacy `Corners` / `CardinalFlags` / `Diagonal` and upstream/Corvax `CornerSpriteSmoothing` / `CardinalCornerSpriteSmoothing`) and `CableVisualizer` (`WireVisDirFlags`).
  - `PipeAppearance` with `Primary / Alt1 / Alt2` layers, gas color tinting, flange caps, and auto-shape.
- **Real SS14 Map `.yml` v7 / v6 Export & Import**:
  - Syntax-highlighted YAML preview.
  - Supports both `DecalGrid` and upstream `ChunkEntity` + `DecalChunk` formats, as well as both tuple and `{ source, sink }` `DeviceLinkSource.linkedPorts` formats.
  - Full `Map` (with `MapEntity` and multiple grids) and `Grid` (single active grid, no `MapEntity`) support.
  - Accurate `fixgridatmos` (`GridAtmosphere` v2 with all 9 gas mixtures and `AtmosFixMarker` modes `0..8`).
  - Auto-split disconnected tile islands into separate grids on `Map` export.
- **Large-Map Performance**:
  - 16×16 chunked spatial index, viewport culling, zoom LOD, adaptive shadow raycasting, and autosave to `localStorage`.
- **Bilingual UI (RU / EN) & Locale Switcher**:
  - Switch both interface language and SS14 prototype locale at any time via the Settings gear button.

---

## Tested Forks

Bulk compatibility check run locally against **23 popular SS14 repositories** — **6,771 / 6,778 maps** imported cleanly (`99.90%`), with **6,766 / 6,766 lossless round-trips** (export → re-import, `0` mismatches, `0` failures; the other 5 are empty maps without `MapGrid`) across **13.9M tiles**, **19.3M entities**, and **5.4M decals** (`emptyBase: 0` on all 23 forks):

| Fork | Repository | Index (`tiles / entities / decals`) | Walls | Maps OK / Total | Round-Trip OK | Formats | Notes |
|---|---|---|---:|---:|---:|---|---|
| **WizDen (upstream)** | `space-wizards/space-station-14` | `129 / 9,493 / 750` | 137 | **217 / 217** | 217 | `v7, v6` | `DecalChunk` + `DecalGrid`, `cw1` / `cardinal` smoothing |
| **Corvax** | `space-syndicate/space-station-14` | `159 / 9,870 / 786` | 138 | **287 / 287** | 287 | `v7, v6` | `DecalChunk` + `DecalGrid`, `cw1` / `cardinal` smoothing |
| **Harmony** | `ss14-harmony/ss14-harmony` | `131 / 10,006 / 758` | 137 | **264 / 264** | 264 | `v7, v6` | `DecalChunk` + `DecalGrid`, `cw1` / `cardinal` smoothing |
| **Hullrot** | `Sector-Crescent/Hullrot` | `330 / 17,394 / 898` | 568 | **516 / 516** | 515 | `v6, v7` | 1 empty test map without `MapGrid` |
| **RMC-14** | `RMC-14/RMC-14` | `2,251 / 23,569 / 1,166` | 1,446 | **428 / 428** | 428 | `v7, v6` | `DecalGrid` + `DecalChunk` |
| **Impstation** | `impstation/imp-station-14` | `256 / 13,882 / 892` | 229 | **389 / 389** | 389 | `v7, v6` | — |
| **Backmen** | `Rxup/space-station-14` | `196 / 13,049 / 742` | 208 | **375 / 375** | 375 | `v7` | — |
| **Delta-V** | `DeltaV-Station/Delta-v` | `318 / 13,519 / 810` | 251 | **360 / 360** | 360 | `v7, v6` | — |
| **Sunrise** | `makura-games/sunrise-station` | `226 / 15,300 / 1,001` | 247 | **359 / 359** | 359 | `v7, v6, v5` | `DecalChunk` + `DecalGrid`, 1 proto skipped (`!Remove`) |
| **Starlight** | `ss14Starlight/space-station-14` | `276 / 17,200 / 1,215` | 270 | **356 / 356** | 356 | `v7, v6` | 10 non-map protos skipped (`!Append` / `!Remove` / `!PartialOnly`) |
| **Orion Station** | `AtaraxiaSpaceFoundation/Orion-Station-14` | `381 / 15,501 / 931` | 268 | **304 / 304** | 304 | `v7, v6` | — |
| **Goob Station** | `Goob-Station/Goob-Station` | `389 / 15,621 / 735` | 279 | **302 / 302** | 302 | `v7, v6` | — |
| **White Dream** | `WWhiteDreamProject/wwdpublic` | `342 / 14,078 / 1,014` | 386 | **275 / 275** | 275 | `v6, v7` | — |
| **Einstein Engines** | `Simple-Station/Einstein-Engines` | `287 / 12,782 / 918` | 364 | **249 / 249** | 249 | `v6, v7` | — |
| **Funky Station** | `funky-station/funky-station` | `149 / 11,295 / 995` | 219 | **235 / 235** | 235 | `v7, v6` | — |
| **Cosmatic Drift** | `cosmatic-drift-14/cosmatic-drift` | `129 / 9,910 / 911` | 138 | **220 / 220** | 220 | `v7, v6` | `DecalChunk` + `DecalGrid` |
| **Estacao Pirata** | `Day-OS/estacao-pirata-14` | `137 / 8,765 / 647` | 165 | **178 / 178** | 176 | `v6, v3, v2` | 2 maps without `MapGrid` |
| **STALKER 14** | `MORS0960/stalker-14` | `173 / 12,830 / 884` | 267 | **161 / 161** | 161 | `v6` | 1 proto skipped (`books.yml` indentation) |
| **Nyanotrasen** | `Nyanotrasen/Nyanotrasen` | `98 / 6,059 / 521` | 68 | **105 / 105** | 105 | `v5` | Legacy `v5` 4-byte/tile chunk warnings |
| **Frontier Station** | `new-frontiers-14/frontier-station-14` | `177 / 15,816 / 722` | 590 | **386 / 387** | 386 | `v7, v6` | 1 broken upstream map (`Test/test_teg.yml`, duplicate YAML key) |
| **Corvax Frontier** | `Corvax-Frontier/corvax-frontier-14` | `137 / 10,942 / 680` | 317 | **288 / 289** | 288 | `v6, v5` | 1 broken map (`Test/test_teg.yml`), 2 legacy `v5` chunk warnings |
| **Monolith** | `Monolith-Station/Monolith` | `237 / 18,609 / 918` | 695 | **288 / 289** | 286 | `v6, v7` | 1 broken map (`Test/test_teg.yml`), 2 empty maps without `MapGrid` |
| **Imperial Space** | `imperial-space/SS14-public` | `209 / 13,840 / 897` | 241 | **229 / 233** | 229 | `v7, v6` | 4 maps in repo contain unresolved git merge conflict markers |

> All 7 skipped maps across 6,778 files are malformed YAML files committed in those upstream repos (unresolved `<<<<<<< HEAD` markers or duplicate `type: Transform` keys), not editor failures.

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
