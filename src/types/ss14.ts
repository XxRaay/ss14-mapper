export type SmoothMode = 'Corners' | 'CardinalFlags' | 'Diagonal' | 'NoSprite';

export interface SpriteLayerDef {
  sprite?: string; // e.g. "Structures/Walls/brick.rsi"
  state?: string;
  texture?: string;
  color?: string; // CSS hex or named SS14 color
  scale?: [number, number];
  offset?: [number, number];
  visible?: boolean;
  shader?: string;
  map?: string[];
  rotation?: number; // radians
}

export interface IconSmoothDef {
  mode: SmoothMode;
  key: string | null;
  additionalKeys: string[];
  base: string;
  shader?: string;
  /** Bit/state convention for `Corners` mode:
   * - `'legacy'` (default): CCW=1, DIAG=2, CW=4 (older SS14 / Goob / Frontier)
   * - `'cw1'`: CW=1, DIAG=2, CCW=4 (Corvax / upstream `CornerSpriteSmoothing`)
   * - `'cardinal'`: 0=outer, 1=cw, 2=ccw, 5=inner, 6=fill (Corvax / upstream `CardinalCornerSpriteSmoothing`)
   */
  cornerStyle?: 'legacy' | 'cw1' | 'cardinal';
}

export interface CableVisualizerDef {
  statePrefix: string;
  extraLayerPrefix?: string;
  nodeGroup?: string;
}

export interface PointLightDef {
  color: string; // #RRGGBB
  radius: number; // world units (tiles)
  energy: number;
  softness: number;
  enabled: boolean;
  offset?: [number, number];
}

export interface DevicePortProto {
  id: string;
  name: string;
  description?: string;
  defaultLinks?: string[];
}

export interface AccessLevelProto {
  id: string;
  name: string;
  canAddToIdCard?: boolean;
}

export interface AccessGroupProto {
  id: string;
  tags: string[];
}

export interface EntityProto {
  id: string;
  name: string;
  rawName: string;
  description?: string;
  suffix?: string;
  category: string; // friendly bucket key
  folder: string; // e.g. "Structures/Walls"
  drawDepth: number;
  spritePath?: string; // base rsi path
  spriteState?: string;
  spriteColor?: string;
  spriteScale?: [number, number];
  spriteOffset?: [number, number];
  layers: SpriteLayerDef[];
  iconSprite?: string;
  iconState?: string;
  iconColor?: string;
  iconSmooth?: IconSmoothDef;
  cableVis?: CableVisualizerDef;
  sourcePorts?: string[]; // DeviceLinkSourceComponent.ports
  sinkPorts?: string[]; // DeviceLinkSinkComponent.ports
  hasAccessReader?: boolean;
  defaultAccess?: string[][]; // AccessReaderComponent.access OR-of-ANDs matrix (including ContainerFill DoorElectronics!)
  accessProviderContainer?: string; // e.g. "board" when AccessReader delegates to ContainerFill board
  replacementKey?: string;
  placementMode: string;
  placementSnap: string[];
  subFloorHide: boolean;
  isPipe: boolean;
  pipeDirs?: number; // bitmask at rot 0: N=1, S=2, E=4, W=8
  pipeLayer?: 0 | 1 | 2; // 0=Primary, 1=Secondary (Alt1), 2=Tertiary (Alt2)
  pipeColor?: string; // default color tint for PipeVisualLayers.Pipe
  pipeRsi?: string; // pipe.rsi / pipe_alt1.rsi / pipe_alt2.rsi for pipeConnector
  pipeAltProtos?: [string?, string?, string?]; // [Primary, Secondary, Tertiary]
  noRot: boolean;
  anchored: boolean;
  rotatable: boolean;
  tags: string[];
  airtight?: boolean;
  atmosFixMode?: number; // 0..8 from AtmosFixMarkerComponent
  pointLight?: PointLightDef;
  hideInMenu: boolean;
}

export interface TileProto {
  id: string;
  name: string;
  rawName: string;
  category: string; // 'space' | 'plating' | 'floors' | 'planet' | 'other'
  sprite?: string; // "/Textures/Tiles/steel.png" -> normalized "Tiles/steel.png"
  variants: number;
  isSpace: boolean;
  isSubfloor: boolean;
}

export interface DecalProto {
  id: string;
  category: string; // 'markings' | 'overlay' | 'tiles' | 'stairs' | 'lettering' | 'dirty' | 'flora' | 'crayons' | 'other'
  folder: string;
  tags: string[];
  spritePath?: string; // e.g. "Decals/markings.rsi" or direct png
  spriteState?: string; // e.g. "arrows"
  defaultCustomColor: boolean;
  snapCardinals: boolean;
  defaultCleanable: boolean;
}

export interface ColorPaletteDef {
  id: string;
  name: string;
  colors: Array<{ name: string; hex: string }>;
}

export interface ParallaxPointLayer {
  type: 'points';
  color: string;
  count: number;
  seed: number;
  pointSize: number;
  mask: boolean;
  maskOctaves: number;
  maskPersistence: number;
  maskPower: number;
  maskLacunarity: number;
  maskFrequency: number;
  maskThreshold: number;
  maskSeed: number;
}

export interface ParallaxConfigLayer {
  kind: 'image' | 'generated';
  path?: string;
  id?: string;
  slowness: number;
  scale: [number, number];
  tiled?: boolean;
  controlHomePosition?: [number, number];
  worldHomePosition?: [number, number];
  scrolling?: [number, number];
  pointLayers?: ParallaxPointLayer[];
  clearColor?: string;
  toAlpha?: boolean;
}

export interface ParallaxProto {
  id: string;
  layers: ParallaxConfigLayer[];
}

export type LinkedPortsFormat = 'tuple' | 'object';
export type DecalStorageFormat = 'DecalGrid' | 'DecalChunk';

export interface SS14IndexPayload {
  cacheVersion?: number;
  ss14Root: string;
  locale: string;
  loadedAt: string;
  loadMs: number;
  stats: {
    tiles: number;
    entities: number;
    decals: number;
    palettes: number;
    parallaxes?: number;
    entityFiles: number;
    ftlEntries: number;
    errors: number;
  };
  tiles: TileProto[];
  entities: EntityProto[];
  decals: DecalProto[];
  palettes: ColorPaletteDef[];
  parallax: ParallaxConfigLayer[];
  parallaxes?: ParallaxProto[];
  sourcePorts?: DevicePortProto[];
  sinkPorts?: DevicePortProto[];
  accessLevels?: AccessLevelProto[];
  accessGroups?: AccessGroupProto[];
  linkedPortsFormat?: LinkedPortsFormat;
  decalFormat?: DecalStorageFormat;
}

export interface RsiStateMeta {
  name: string;
  directions?: number;
  delays?: number[][];
}

export interface RsiMeta {
  version?: number;
  size: { x: number; y: number };
  states: RsiStateMeta[];
}

export type PlacementModeOption =
  | 'Default'
  | 'SnapgridCenter'
  | 'SnapgridBorder'
  | 'AlignTileAny'
  | 'AlignSimilar'
  | 'Free';

export interface PlacedTile {
  id: string; // TileProto id
  variant: number;
  flags?: number; // uint8 SS14 tile flags byte (offset +4)
  rotation?: number; // uint8 SS14 tile rotation byte (offset +6, 0..3)
}

export interface PlacedEntity {
  uid: number;
  protoId: string;
  x: number; // world units (tile center is integer x + 0.5, integer y + 0.5; wait: let's use tile coords int for SnapgridCenter, center at (tx, ty) where tile spans [tx-0.5, tx+0.5])
  y: number;
  rotation: number; // 0=South, 1=West, 2=North, 3=East (SS14 cardinal steps * 90deg CW)
  color?: string; // optional override color (used for SS14 Atmos pipes!)
  // Lossless SS14 YAML round-trip metadata (preserved when importing real maps)
  origUid?: number;
  rawRotRad?: number;
  rawComponents?: Record<string, any>[];
  missingComponents?: string[];
}

export interface PlacedDecal {
  uid: number;
  id: string; // DecalProto id
  x: number; // SS14 world coords (tile center = integer x, y)
  y: number;
  color: string; // #RRGGBBAA or #FFFFFF
  angle: number; // degrees CW in screen (or SS14 degrees)
  zIndex: number;
  cleanable: boolean;
}

export interface NoiseTileItem {
  id: string;
  weight: number;
}

export interface NoiseDecalItem {
  id: string;
  weight: number;
}

export interface ClipboardData {
  width: number;
  height: number;
  tiles: Array<{ dx: number; dy: number; tile: PlacedTile }>;
  decals: Array<{ dx: number; dy: number; dec: Omit<PlacedDecal, 'uid' | 'x' | 'y'> }>;
  entities: Array<{ dx: number; dy: number; sourceUid?: number; ent: Omit<PlacedEntity, 'uid' | 'x' | 'y'> }>;
}

export interface CopiedComponentData {
  kind: 'entity' | 'decal' | 'tile';
  protoId: string;
  label: string;
  rotation: number; // entity 0..3 or decal degrees
  color?: string;
  pipeLayer?: 0 | 1 | 2;
  zIndex?: number;
  cleanable?: boolean;
  drawDepth?: number;
  placementMode?: string;
  smoothKey?: string | null;
  smoothMode?: string;
  replacementKey?: string;
  tags?: string[];
  folder?: string;
  variant?: number;
}

export type ToolPanelTab = 'shapes' | 'tile-noise' | 'decal-noise' | 'auto-decal' | 'clipboard' | 'components' | 'layers' | 'grids';

export interface MapGridMeta {
  uid: number;
  name: string;
  offsetX: number;
  offsetY: number;
  isShuttle: boolean;
  hasAtmos: boolean;
  visible: boolean;
}

export interface PreservedChildEntity {
  origUid: number;
  protoId: string;
  rawComponents: Record<string, any>[];
}

export interface SerializedGridData extends MapGridMeta {
  tiles: Map<string, PlacedTile>;
  decals: PlacedDecal[];
  entities: PlacedEntity[];
  // Lossless SS14 YAML round-trip metadata (preserved when importing real maps)
  origUid?: number;
  extraComponents?: Record<string, any>[];
  rawAtmos?: Record<string, any>;
  childEntities?: PreservedChildEntity[];
}

export interface LayerVisibility {
  tiles: boolean;
  decals: boolean;
  walls: boolean;
  windows: boolean;
  doors: boolean;
  power: boolean;
  pipes: boolean;
  furniture: boolean;
  other: boolean;
  airtightOverlay: boolean;
  lightingEnabled: boolean;
  ambientDarkness: number; // 0..0.95
  atmosOverlay: boolean;
}

export type ActiveTool =
  | 'none'
  | 'entity'
  | 'tile'
  | 'decal'
  | 'erase-entity'
  | 'erase-tile'
  | 'erase-decal'
  | 'pick'
  | 'shape'
  | 'flood-fill'
  | 'tile-noise'
  | 'decal-noise'
  | 'auto-decal-brush'
  | 'auto-decal-trim'
  | 'auto-decal-wear'
  | 'select'
  | 'paste'
  | 'comp-copy'
  | 'comp-apply'
  | 'device-link'
  | 'vv'
  | 'access'
  | 'ruler';
