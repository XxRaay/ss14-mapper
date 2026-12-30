# SS14 Маппер

[![CI](https://img.shields.io/github/actions/workflow/status/XxRaay/ss14-mapper/ci.yml?branch=main&label=CI)](.github/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/Node.js-24%20LTS%20%2822.18%2B%29-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![SS14 Repo](https://img.shields.io/badge/SS14%20Repo-Обязателен-1f6feb)](https://github.com/space-wizards/space-station-14)
[![Проверенные форки](https://img.shields.io/badge/Форки-23%20%7C%206771%2F6778%20карт-2ea043)](#проверенные-форки)
[![.NET](https://img.shields.io/badge/.NET%20SDK-Не%20нужен-6e7681)](#требования)
[![Platform](https://img.shields.io/badge/ОС-Windows%20%7C%20Linux%20%7C%20macOS-555555)](#требования)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> **Язык:** [English](README.md) | Русский

Быстрый **веб-редактор карт для Space Station 14**, который загружает прототипы, RSI-текстуры, декали, палитры, космический параллакс и локализации (`.ftl`) **напрямую из вашей локальной папки SS14** — без копирования ассетов, компиляции клиента и запуска игрового сервера.

<p align="center">
  <img src="docs/media/modes.gif" alt="Обзор режимов SS14 Mapper: обычный вид, свет, подпол T-Ray, декали и атмос" width="100%" />
</p>

---

## Требования

| Что нужно | Зачем | Примечание |
|---|---|---|
| ![Node.js](https://img.shields.io/badge/Node.js-24%20LTS%20%2822.18%2B%29-339933?logo=node.js&logoColor=white) | Запуск dev-сервера, сборка и тесты | `npm` ставится вместе с Node.js (в CI используется Node 24) |
| ![Git](https://img.shields.io/badge/Git-Рекомендуется-F05032?logo=git&logoColor=white) | Клонирование репозитория / SS14 | Необязателен, если скачать ZIP-архив |
| ![SS14](https://img.shields.io/badge/Space%20Station%2014-Локальный%20репозиторий-1f6feb) | Прототипы, текстуры, декали, `.ftl` | Ванилла или любой форк с папками `Resources/Prototypes`, `Resources/Textures`, `Resources/Locale` |
| ![Браузер](https://img.shields.io/badge/Браузер-Chrome%20%7C%20Edge%20%7C%20Firefox%20%7C%20Safari-4285F4) | Интерфейс и рендер на Canvas | Любой современный десктопный браузер с Canvas 2D и IndexedDB |
| ![.NET](https://img.shields.io/badge/.NET%20SDK-Не%20нужен-6e7681) | — | Компилировать и запускать клиент/сервер SS14 не требуется |

---

## Быстрый старт

```bash
git clone https://github.com/XxRaay/ss14-mapper.git
cd ss14-mapper
npm install
npm run dev
```

1. Откройте **`http://localhost:5174`** в браузере (или запустите `start.bat` на Windows / `chmod +x start.sh && ./start.sh` на Linux и macOS).
2. При первом запуске поверх живого космоса откроется **окно подключения репозитория**.
3. Вставьте путь к вашей локальной папке Space Station 14 (например, `D:\Games\space-station-14` или `/home/user/space-station-14`) и нажмите **Проверить**.
4. Выберите нужную **локаль** прототипов (`ru-RU`, `en-US` или любую другую папку из `Resources/Locale/`) и **язык интерфейса** (`Русский` / `English`).
5. Нажмите **Сохранить и загрузить** — путь сохраняется локально в `.ss14.local.json` (в `.gitignore`), а индекс кэшируется отдельно для каждой локали в `.ss14-cache-<локаль>.json`.

> **Совет:** путь и локаль можно также задать через переменные окружения:
> ```bash
> SS14_ROOT=/path/to/space-station-14 SS14_LOCALE=ru-RU npm run dev
> ```
> Либо скопировать `ss14.config.example.json` в `ss14.config.json`.

---

## Скриншоты

| Сущности и тайлы (`F5` / `F6`) | Декали, инструменты и атмос (`F8` / `F9`) |
| :---: | :---: |
| ![Сущности и тайлы](docs/media/hero.png) | ![Декали, инструменты и оверлеи Airtight/Atmos](docs/media/decals-tools.png) |

| Рендер карты в изображение (PNG / WebP / JPEG) | Экспорт / импорт SS14 `.yml` v7 |
| :---: | :---: |
| ![Окно рендера карты](docs/media/render-modal.png) | ![Окно экспорта YAML v7](docs/media/yaml-modal.png) |

| Динамический свет `PointLight` (`L`) | Подпол / T-Ray: кабели и трубы (`T`) |
| :---: | :---: |
| ![Анимация переключения освещения](docs/media/lighting-toggle.gif) | ![Режим подпола T-Ray](docs/media/subfloor.png) |

---

## Возможности

- **Прямая загрузка ресурсов SS14** — сканирует все `Resources/Prototypes/**/*.yml` (включая папки форков), разбирает RSI `meta.json`, переводы `.ftl`, декали, палитры и параллакс космоса.
- **Привычные окна маппинга SS14**:
  - **F5 — Спавн сущностей**: виртуализированный список, поиск по имени / ID / суффиксу, кликабельные суффиксы с автодополнением, ластик/замена, режимы размещения (`SnapgridCenter`, `SnapgridBorder`, `Free`), избранное (`★`).
  - **F6 — Спавн тайлов**: категории, кисть `1×1` / `3×3`, стирание в космос, избранное (`★`).
  - **F8 — Спавн декалей**: сетка 6 колонок, выбор цвета и прозрачности, палитры SS14, привязка, угол, Z-индекс, «чистится», ластик, избранное (`★`).
  - **F9 — Инструменты**:
    - **Формы и заливка**: прямоугольники (заливка и контур), линии, круги/окружности, заливка замкнутой комнаты тайлом (`flood fill`).
    - **Шум из тайлов и декалей**: генераторы по весам, плотности, сиду и режимам поворота.
    - **Буфер обмена**: выделение области, копировать/вырезать/вставить (`Ctrl+C` / `Ctrl+X` / `Ctrl+V`), поворот на `90°`, удаление (`Del`).
    - **Копирование компонентов**: снятие параметров со стены/трубы/декали/тайла, выборочное применение и копирование YAML-сниппета.
    - **Слои и оверлеи**: видимость слоёв, **Airtight + дыры в космос**, **fixgridatmos**-оверлей и **рендер света `PointLight`** с тенями от стен (`L`).
    - **Гриды**: мульти-грид и честная логика **GridSplit** (разделение несвязанных островов тайлов на отдельные гриды).
- **1:1 автосоединение и трубы**:
  - `IconSmooth` (классические `Corners` / `CardinalFlags` / `Diagonal` и новые апстримные / Corvax `CornerSpriteSmoothing` / `CardinalCornerSpriteSmoothing`) и `CableVisualizer` (`WireVisDirFlags`).
  - Атмос-трубы со слоями `Primary / Alt1 / Alt2`, окраской по газу, фланцами и режимом **Автоформа**.
- **Экспорт и импорт реальных карт SS14 (`.yml` v7 / v6)**:
  - Предпросмотр YAML с подсветкой синтаксиса.
  - Поддержка обоих форматов декалей (`DecalGrid` и апстримных `ChunkEntity` + `DecalChunk`) и обоих форматов связей `DeviceLinkSource.linkedPorts` (tuple и `{ source, sink }`).
  - Поддержка `Map` (с `MapEntity` и несколькими гридами) и `Grid` (один активный грид без `MapEntity`).
  - Точный `fixgridatmos` (`GridAtmosphere` v2, все 9 газовых смесей и маркеры `AtmosFixMarker` `0..8`).
  - Автоматическое разделение несвязанных островов тайлов на отдельные гриды при экспорте `Map`.
- **Оптимизация для больших карт**:
  - Пространственный индекс чанками `16×16`, отсечение по экрану, LOD при отдалении, адаптивные лучи теней и автосохранение в `localStorage`.
- **Перевод RU / EN и выбор локали**:
  - Переключение языка интерфейса и локали прототипов SS14 в любой момент через кнопку настроек (шестерёнка в шапке).

---

## Проверенные форки

Массовая проверка совместимости на **23 популярных форках SS14**: загружено **6 771 / 6 778 карт** (`99.90%`), **6 766 / 6 766 успешных round-trip** (экспорт → повторный импорт, `0` расхождений и `0` падений; ещё 5 — пустые карты без `MapGrid`) на **13.9 млн тайлов**, **19.3 млн сущностей** и **5.4 млн декалей** (`emptyBase: 0` на всех 23 форках):

| Форк | Репозиторий | Индекс (`тайлы / сущности / декали`) | Стены | Карты OK / Всего | RT OK | Форматы | Примечания |
|---|---|---|---:|---:|---:|---|---|
| **WizDen (upstream)** | `space-wizards/space-station-14` | `129 / 9 493 / 750` | 137 | **217 / 217** | 217 | `v7, v6` | `DecalChunk` + `DecalGrid`, сглаживание `cw1` / `cardinal` |
| **Corvax** | `space-syndicate/space-station-14` | `159 / 9 870 / 786` | 138 | **287 / 287** | 287 | `v7, v6` | `DecalChunk` + `DecalGrid`, сглаживание `cw1` / `cardinal` |
| **Harmony** | `ss14-harmony/ss14-harmony` | `131 / 10 006 / 758` | 137 | **264 / 264** | 264 | `v7, v6` | `DecalChunk` + `DecalGrid`, сглаживание `cw1` / `cardinal` |
| **Hullrot** | `Sector-Crescent/Hullrot` | `330 / 17 394 / 898` | 568 | **516 / 516** | 515 | `v6, v7` | 1 пустая тестовая карта без `MapGrid` |
| **RMC-14** | `RMC-14/RMC-14` | `2 251 / 23 569 / 1 166` | 1 446 | **428 / 428** | 428 | `v7, v6` | `DecalGrid` + `DecalChunk` |
| **Impstation** | `impstation/imp-station-14` | `256 / 13 882 / 892` | 229 | **389 / 389** | 389 | `v7, v6` | — |
| **Backmen** | `Rxup/space-station-14` | `196 / 13 049 / 742` | 208 | **375 / 375** | 375 | `v7` | — |
| **Delta-V** | `DeltaV-Station/Delta-v` | `318 / 13 519 / 810` | 251 | **360 / 360** | 360 | `v7, v6` | — |
| **Sunrise** | `makura-games/sunrise-station` | `226 / 15 300 / 1 001` | 247 | **359 / 359** | 359 | `v7, v6, v5` | `DecalChunk` + `DecalGrid`, 1 прототип пропущен (`!Remove`) |
| **Starlight** | `ss14Starlight/space-station-14` | `276 / 17 200 / 1 215` | 270 | **356 / 356** | 356 | `v7, v6` | 10 кастомных прототипов пропущено (`!Append` / `!Remove` / `!PartialOnly`) |
| **Orion Station** | `AtaraxiaSpaceFoundation/Orion-Station-14` | `381 / 15 501 / 931` | 268 | **304 / 304** | 304 | `v7, v6` | — |
| **Goob Station** | `Goob-Station/Goob-Station` | `389 / 15 621 / 735` | 279 | **302 / 302** | 302 | `v7, v6` | — |
| **White Dream** | `WWhiteDreamProject/wwdpublic` | `342 / 14 078 / 1 014` | 386 | **275 / 275** | 275 | `v6, v7` | — |
| **Einstein Engines** | `Simple-Station/Einstein-Engines` | `287 / 12 782 / 918` | 364 | **249 / 249** | 249 | `v6, v7` | — |
| **Funky Station** | `funky-station/funky-station` | `149 / 11 295 / 995` | 219 | **235 / 235** | 235 | `v7, v6` | — |
| **Cosmatic Drift** | `cosmatic-drift-14/cosmatic-drift` | `129 / 9 910 / 911` | 138 | **220 / 220** | 220 | `v7, v6` | `DecalChunk` + `DecalGrid` |
| **Estacao Pirata** | `Day-OS/estacao-pirata-14` | `137 / 8 765 / 647` | 165 | **178 / 178** | 176 | `v6, v3, v2` | 2 карты без `MapGrid` |
| **STALKER 14** | `MORS0960/stalker-14` | `173 / 12 830 / 884` | 267 | **161 / 161** | 161 | `v6` | 1 прототип пропущен (`books.yml` indentation) |
| **Nyanotrasen** | `Nyanotrasen/Nyanotrasen` | `98 / 6 059 / 521` | 68 | **105 / 105** | 105 | `v5` | Предупреждения на старых `v5` чанках (4 байта/тайл) |
| **Frontier Station** | `new-frontiers-14/frontier-station-14` | `177 / 15 816 / 722` | 590 | **386 / 387** | 386 | `v7, v6` | 1 битая карта в репо (`Test/test_teg.yml`, дубль YAML-ключа) |
| **Corvax Frontier** | `Corvax-Frontier/corvax-frontier-14` | `137 / 10 942 / 680` | 317 | **288 / 289** | 288 | `v6, v5` | 1 битая карта (`Test/test_teg.yml`), 2 старых `v5` предупреждения |
| **Monolith** | `Monolith-Station/Monolith` | `237 / 18 609 / 918` | 695 | **288 / 289** | 286 | `v6, v7` | 1 битая карта (`Test/test_teg.yml`), 2 пустые карты без `MapGrid` |
| **Imperial Space** | `imperial-space/SS14-public` | `209 / 13 840 / 897` | 241 | **229 / 233** | 229 | `v7, v6` | 4 карты в репо содержат неразрешённые git-конфликты |

> Все 7 пропущенных карт из 6 778 — это реально битые YAML-файлы внутри самих репозиториев (неразрешённые маркеры `<<<<<<< HEAD` или дублирующийся ключ `type: Transform`), а не ошибки редактора.

---

## Горячие клавиши

| Клавиша | Действие |
|---|---|
| `F5` / `F6` / `F8` / `F9` | Открыть / закрыть окна Сущностей / Тайлов / Декалей / Инструментов |
| `WASD` / стрелки / СКМ / `Space` + ЛКМ | Перемещение камеры |
| Колесо мыши | Масштаб |
| `R` / `Q` | Поворот `+90°` / `-90°` |
| `E` | Пипетка (сущность, декаль или тайл) |
| `G` | Сетка |
| `T` | Подпол (кабели и трубы) |
| `L` | Рендер света `PointLight` |
| `Ctrl+Z` / `Ctrl+Y` | Отмена / повтор |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` / `Del` | Копировать / вырезать / вставить / удалить выделение |

---

## Команды

```bash
npm run dev        # Запуск dev-сервера на http://localhost:5174
npm test           # Запуск автотестов (node --test)
npm run typecheck  # Проверка типов (tsc --noEmit)
npm run build      # Продакшен-сборка (dist/)
npm run preview    # Просмотр собранного бандла
```

## Дисклеймер

Это неофициальный инструмент сообщества. Space Station 14 и её ассеты принадлежат их авторам. Данный репозиторий **не содержит** игровых файлов.

## Лицензия

[MIT](LICENSE)
