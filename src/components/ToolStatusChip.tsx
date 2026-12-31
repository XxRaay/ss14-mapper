import type {
  ActiveTool,
  ClipboardData,
  DecalProto,
  EntityProto,
  PlacedEntity,
  TileProto,
} from '../types/ss14.ts';
import type { getMessages } from '../i18n.ts';
import { DecalIcon, EntityIcon, TileIcon } from './SpritePreview.tsx';

export interface ToolStatusChipProps {
  t: ReturnType<typeof getMessages>;
  activeTool: ActiveTool;
  selectedEntity: EntityProto | null;
  selectedDecal: DecalProto | null;
  selectedTile: TileProto | null;
  rotation: number;
  decalUseColor: boolean;
  decalColor: string;
  decalAngle: number;
  decalZIndex: number;
  tileBrushSize: number;
  clipboard: ClipboardData | null;
  linkSourceUid: number | null;
  entities: PlacedEntity[];
  entityProtoMap: Map<string, EntityProto>;
}

export function ToolStatusChip({
  t,
  activeTool,
  selectedEntity,
  selectedDecal,
  selectedTile,
  rotation,
  decalUseColor,
  decalColor,
  decalAngle,
  decalZIndex,
  tileBrushSize,
  clipboard,
  linkSourceUid,
  entities,
  entityProtoMap,
}: ToolStatusChipProps) {
  return (
    <div className="fixed bottom-3 right-3 z-30 flex items-center gap-2 px-3 py-1.5 rounded-[3px] bg-[#1b1c22]/90 border border-[#383c54] backdrop-blur-md text-[11px] text-[#cfd4e8] max-w-[90vw]">
      {activeTool === 'entity' && selectedEntity ? (
        <>
          <EntityIcon proto={selectedEntity} size={22} />
          <span className="font-medium text-[#fff5ee] truncate max-w-[200px]">{selectedEntity.name}</span>
          <span className="text-[#8d93b0] hidden sm:inline">· {t.rotLabels[rotation]}</span>
        </>
      ) : activeTool === 'decal' && selectedDecal ? (
        <>
          <DecalIcon
            decal={selectedDecal}
            color={decalUseColor || selectedDecal.defaultCustomColor ? decalColor : '#FFFFFF'}
            size={22}
          />
          <span className="font-medium font-mono-ss14 text-[#fff5ee] truncate max-w-[200px]">{selectedDecal.id}</span>
          <span className="text-[#8d93b0] font-mono-ss14">{decalAngle}° · Z:{decalZIndex}</span>
        </>
      ) : activeTool === 'tile' && selectedTile ? (
        <>
          <TileIcon tile={selectedTile} size={22} />
          <span className="font-medium text-[#fff5ee] truncate max-w-[200px]">{selectedTile.name}</span>
          <span className="text-[#8d93b0] font-mono-ss14">{tileBrushSize}×{tileBrushSize}</span>
        </>
      ) : activeTool === 'erase-decal' ? (
        <span className="text-[#ff9c9c] font-medium">{t.statusEraseDecal}</span>
      ) : activeTool === 'erase-entity' ? (
        <span className="text-[#ff9c9c] font-medium">{t.statusEraseEntity}</span>
      ) : activeTool === 'erase-tile' ? (
        <span className="text-[#ff9c9c] font-medium">{t.statusEraseTile}</span>
      ) : activeTool === 'pick' ? (
        <span className="text-[#91e8a1] font-medium">{t.statusPick}</span>
      ) : activeTool === 'shape' ? (
        <span className="text-[#a8c8ff] font-medium">{t.statusShape}</span>
      ) : activeTool === 'flood-fill' ? (
        <span className="text-[#ffd966] font-medium">{t.statusFlood}</span>
      ) : activeTool === 'tile-noise' ? (
        <span className="text-[#ffd966] font-medium">{t.statusTileNoise}</span>
      ) : activeTool === 'decal-noise' ? (
        <span className="text-[#8dd4ff] font-medium">{t.statusDecalNoise}</span>
      ) : activeTool === 'auto-decal-brush' ? (
        <span className="text-[#8df0b4] font-medium">{t.statusAutoDecalBrush}</span>
      ) : activeTool === 'auto-decal-trim' ? (
        <span className="text-[#ffd966] font-medium">{t.statusAutoDecalTrim}</span>
      ) : activeTool === 'auto-decal-wear' ? (
        <span className="text-[#ffaa70] font-medium">{t.statusAutoDecalWear}</span>
      ) : activeTool === 'select' ? (
        <span className="text-[#ffd966] font-medium">{t.statusSelect}</span>
      ) : activeTool === 'paste' && clipboard ? (
        <span className="text-[#91e8a1] font-medium">{t.statusPaste(clipboard.width, clipboard.height)}</span>
      ) : activeTool === 'comp-copy' ? (
        <span className="text-[#8dd4ff] font-medium">{t.statusCompCopy}</span>
      ) : activeTool === 'comp-apply' ? (
        <span className="text-[#91e8a1] font-medium">{t.statusCompApply}</span>
      ) : activeTool === 'access' ? (
        <span className="text-[#f5c26b] font-medium">{t.statusAccessPick}</span>
      ) : activeTool === 'vv' ? (
        <span className="text-[#ffd966] font-medium">{t.statusVvPick}</span>
      ) : activeTool === 'device-link' ? (
        <span className="text-[#52e6ff] font-medium">
          {linkSourceUid !== null
            ? (() => {
                const ent = entities.find((e) => e.uid === linkSourceUid);
                const proto = ent ? entityProtoMap.get(ent.protoId) : undefined;
                return t.statusLinkPickSink(proto?.name ?? `#${linkSourceUid}`);
              })()
            : t.statusLinkPickSource}
        </span>
      ) : (
        <span className="text-[#9fa4b8]">{t.statusIdle}</span>
      )}
    </div>
  );
}
