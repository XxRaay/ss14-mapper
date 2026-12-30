import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { DevicePortProto, EntityProto, PlacedEntity } from '../types/ss14.ts';
import {
  computeDefaultLinkPairs,
  formatDeviceAddress,
  getEntityLinkedPairs,
  type PortLinkPair,
} from '../engine/deviceLink.ts';
import { getMessages, type UiLang } from '../i18n.ts';

interface DeviceLinkModalProps {
  uiLang: UiLang;
  sourceEnt: PlacedEntity;
  sinkEnt: PlacedEntity;
  sourceProto: EntityProto;
  sinkProto: EntityProto;
  sourcePortProtos: Map<string, DevicePortProto>;
  sinkPortProtos: Map<string, DevicePortProto>;
  onToggleLink: (sourcePort: string, sinkPort: string) => void;
  onClearLinks: () => void;
  onLinkDefaults: (defaults: PortLinkPair[]) => void;
  onClose: () => void;
}

/**
 * 1:1 replica of SS14's Content.Client/NetworkConfigurator/NetworkConfiguratorLinkMenu.xaml (.cs)
 * ("Network Configurator" / "Net#Link ™"):
 * - Left column: Source port buttons (toggleable, OpenBoth)
 * - Middle column: Cyan (#00FFFF) cubic Bezier curves connecting linked ports
 * - Right column: Sink port buttons (toggleable, OpenBoth)
 * - Bottom row: Clear (negative red) + Link defaults + Done (green)
 * - Footer: Net#Link ™ + FromAddress ➝ ToAddress
 */
export function DeviceLinkModal({
  uiLang,
  sourceEnt,
  sinkEnt,
  sourceProto,
  sinkProto,
  sourcePortProtos,
  sinkPortProtos,
  onToggleLink,
  onClearLinks,
  onLinkDefaults,
  onClose,
}: DeviceLinkModalProps) {
  const t = getMessages(uiLang);
  const [selected, setSelected] = useState<{ side: 'left' | 'right'; id: string } | null>(null);
  const middleRef = useRef<HTMLDivElement>(null);
  const leftBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const rightBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [curves, setCurves] = useState<Array<{ key: string; d: string }>>([]);
  const [svgSize, setSvgSize] = useState<{ w: number; h: number }>({ w: 120, h: 200 });

  const sourcePorts = useMemo(() => {
    const raw = sourceProto.sourcePorts ?? [];
    if (raw.length > 0) return raw;
    // Allow linking any existing saved ports even if proto metadata wasn't listed
    const fromLinks = getEntityLinkedPairs(sourceEnt, sinkEnt).map(([s]) => s);
    return Array.from(new Set(fromLinks));
  }, [sourceProto, sourceEnt, sinkEnt]);

  const sinkPorts = useMemo(() => {
    const raw = sinkProto.sinkPorts ?? [];
    if (raw.length > 0) return raw;
    const fromLinks = getEntityLinkedPairs(sourceEnt, sinkEnt).map(([, k]) => k);
    return Array.from(new Set(fromLinks));
  }, [sinkProto, sourceEnt, sinkEnt]);

  const links = useMemo(
    () => getEntityLinkedPairs(sourceEnt, sinkEnt),
    [sourceEnt, sinkEnt]
  );

  const defaults = useMemo(
    () => computeDefaultLinkPairs(sourcePorts, sinkPorts, sourcePortProtos),
    [sourcePorts, sinkPorts, sourcePortProtos]
  );

  const fromAddress = useMemo(() => formatDeviceAddress(sourceEnt), [sourceEnt]);
  const toAddress = useMemo(() => formatDeviceAddress(sinkEnt), [sinkEnt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Measure button center positions and draw exact SS14 cyan cubic Bezier curves!
  const recomputeCurves = () => {
    const midEl = middleRef.current;
    if (!midEl) return;
    const midRect = midEl.getBoundingClientRect();
    const w = Math.max(40, midRect.width);
    const h = Math.max(40, midRect.height);
    setSvgSize({ w, h });

    const nextCurves: Array<{ key: string; d: string }> = [];
    for (const [srcId, sinkId] of links) {
      const lb = leftBtnRefs.current.get(srcId);
      const rb = rightBtnRefs.current.get(sinkId);
      if (!lb || !rb) continue;
      const lRect = lb.getBoundingClientRect();
      const rRect = rb.getBoundingClientRect();
      const y1 = lRect.top + lRect.height / 2 - midRect.top;
      const y2 = rRect.top + rRect.height / 2 - midRect.top;
      if (Math.abs(y1 - y2) < 0.5) {
        nextCurves.push({ key: `${srcId}->${sinkId}`, d: `M 0 ${y1} L ${w} ${y2}` });
      } else {
        // Exact SS14 control points: (0, y1), (30, y1), (W-30, y2), (W, y2)
        nextCurves.push({
          key: `${srcId}->${sinkId}`,
          d: `M 0 ${y1} C 30 ${y1}, ${w - 30} ${y2}, ${w} ${y2}`,
        });
      }
    }
    setCurves(nextCurves);
  };

  useLayoutEffect(() => {
    recomputeCurves();
  }, [links, sourcePorts, sinkPorts]);

  useEffect(() => {
    const onResize = () => recomputeCurves();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [links, sourcePorts, sinkPorts]);

  const handlePortClick = (side: 'left' | 'right', id: string) => {
    if (selected && selected.side === side && selected.id === id) {
      setSelected(null);
      return;
    }
    if (!selected) {
      setSelected({ side, id });
      return;
    }
    if (selected.side === side) {
      setSelected({ side, id });
      return;
    }
    const leftId = selected.side === 'left' ? selected.id : id;
    const rightId = selected.side === 'left' ? id : selected.id;
    onToggleLink(leftId, rightId);
    setSelected(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.linkerTitle}
        className="w-full max-w-[660px] min-h-[410px] max-h-[86vh] flex flex-col rounded-[4px] overflow-hidden border border-[#52566e] bg-[#25262e] shadow-2xl"
      >
        {/* SS14 FancyWindow Header */}
        <div className="ss14-window-header h-9 px-3 flex items-center justify-between shrink-0">
          <h2 className="text-[13px] font-semibold text-[#fff5ee]">{t.linkerTitle}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeWindowAria}
            className="h-6 w-6 flex items-center justify-center rounded-[2px] text-[#9fa4b8] hover:text-[#fff5ee] hover:bg-[#ab3232] transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Help line (signal-port-selector-help) */}
        <div className="px-3 pt-2 pb-1 text-[11px] text-[#cfd4e6] shrink-0">
          {t.linkerHelp}
        </div>

        {/* Main 3-column dark #202023 panel */}
        <div className="flex-1 min-h-[240px] mx-3 mt-1 rounded-[2px] bg-[#202023] border border-[#3a3d4c] overflow-y-auto ss14-scroll">
          <div className="flex items-stretch min-h-full p-2.5 gap-0">
            {/* Left column: Source Ports */}
            <div className="flex-[0.38] min-w-0 flex flex-col gap-1">
              <div className="pb-1.5 mb-0.5 border-b border-[#343746]">
                <div className="text-[12px] font-semibold text-[#e6b812] truncate">{sourceProto.name}</div>
                <div className="text-[10px] font-mono-ss14 text-[#8d93ad] truncate">
                  {sourceProto.id} #{sourceEnt.uid}
                </div>
              </div>
              {sourcePorts.length === 0 ? (
                <div className="text-[11px] text-[#7a8099] italic py-2">{t.linkerNoSourcePorts}</div>
              ) : (
                sourcePorts.map((portId) => {
                  const meta = sourcePortProtos.get(portId);
                  const isSel = selected?.side === 'left' && selected.id === portId;
                  const isLinked = links.some(([s]) => s === portId);
                  return (
                    <button
                      key={portId}
                      ref={(el) => {
                        if (el) leftBtnRefs.current.set(portId, el);
                        else leftBtnRefs.current.delete(portId);
                      }}
                      type="button"
                      title={meta?.description ? `${meta.description} (${portId})` : portId}
                      aria-pressed={isSel}
                      onClick={() => handlePortClick('left', portId)}
                      className={`w-full min-h-[30px] px-2.5 py-1 text-left text-[12px] border transition-colors rounded-[1px] ${
                        isSel
                          ? 'bg-[#3e6c45] border-[#6ec97c] text-[#fff5ee]'
                          : isLinked
                            ? 'bg-[#2a3b45] hover:bg-[#354c59] border-[#00b8c4] text-[#e6fbff]'
                            : 'bg-[#3a3c48] hover:bg-[#4a4d5c] border-[#4e5263] text-[#eceef7]'
                      }`}
                    >
                      <span className="truncate block">{meta?.name ?? portId}</span>
                    </button>
                  );
                })
              )}
            </div>

            {/* Middle column: Exact SS14 Cyan Bezier Curves */}
            <div ref={middleRef} className="flex-[0.24] min-w-[70px] relative">
              <svg
                width={svgSize.w}
                height={svgSize.h}
                className="w-full h-full block overflow-visible pointer-events-none"
                aria-hidden="true"
              >
                {curves.map((c) => (
                  <path
                    key={c.key}
                    d={c.d}
                    fill="none"
                    stroke="#00FFFF"
                    strokeWidth={2}
                    strokeLinecap="round"
                  />
                ))}
              </svg>
            </div>

            {/* Right column: Sink Ports */}
            <div className="flex-[0.38] min-w-0 flex flex-col gap-1">
              <div className="pb-1.5 mb-0.5 border-b border-[#343746] text-right">
                <div className="text-[12px] font-semibold text-[#52b4e9] truncate">{sinkProto.name}</div>
                <div className="text-[10px] font-mono-ss14 text-[#8d93ad] truncate">
                  {sinkProto.id} #{sinkEnt.uid}
                </div>
              </div>
              {sinkPorts.length === 0 ? (
                <div className="text-[11px] text-[#7a8099] italic py-2 text-right">{t.linkerNoSinkPorts}</div>
              ) : (
                sinkPorts.map((portId) => {
                  const meta = sinkPortProtos.get(portId);
                  const isSel = selected?.side === 'right' && selected.id === portId;
                  const isLinked = links.some(([, k]) => k === portId);
                  return (
                    <button
                      key={portId}
                      ref={(el) => {
                        if (el) rightBtnRefs.current.set(portId, el);
                        else rightBtnRefs.current.delete(portId);
                      }}
                      type="button"
                      title={meta?.description ? `${meta.description} (${portId})` : portId}
                      aria-pressed={isSel}
                      onClick={() => handlePortClick('right', portId)}
                      className={`w-full min-h-[30px] px-2.5 py-1 text-right text-[12px] border transition-colors rounded-[1px] ${
                        isSel
                          ? 'bg-[#3e6c45] border-[#6ec97c] text-[#fff5ee]'
                          : isLinked
                            ? 'bg-[#2a3b45] hover:bg-[#354c59] border-[#00b8c4] text-[#e6fbff]'
                            : 'bg-[#3a3c48] hover:bg-[#4a4d5c] border-[#4e5263] text-[#eceef7]'
                      }`}
                    >
                      <span className="truncate block">{meta?.name ?? portId}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Bottom action row (Clear / Link defaults / Done) */}
        <div className="px-3 py-2 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center">
            <button
              type="button"
              onClick={onClearLinks}
              disabled={links.length === 0}
              className="h-8 px-3 text-[12px] font-medium rounded-l-[2px] border border-[#b54242] bg-[#8f2c2c] hover:bg-[#a83636] disabled:opacity-40 disabled:pointer-events-none text-[#fff5ee] transition-colors"
            >
              {t.linkerClear}
            </button>
            <button
              type="button"
              onClick={() => onLinkDefaults(defaults)}
              disabled={defaults.length === 0}
              className="h-8 px-3 text-[12px] font-medium rounded-r-[2px] border border-l-0 border-[#4e5263] bg-[#3a3c48] hover:bg-[#4a4d5c] disabled:opacity-40 disabled:pointer-events-none text-[#fff5ee] transition-colors"
            >
              {t.linkerDefaults}
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 text-[12px] font-medium rounded-[2px] border border-[#5a9c64] bg-[#3e6c45] hover:bg-[#4a8052] text-[#fff5ee] transition-colors"
          >
            {t.linkerDone}
          </button>
        </div>

        {/* Authentic SS14 Net#Link ™ Footer */}
        <div className="h-7 px-2.5 border-t-2 border-[#5A5A5A] bg-[#1a1b20] flex items-center justify-between text-[11px] font-mono-ss14 text-[#b4bad1] shrink-0">
          <span className="font-semibold tracking-tight text-[#d8dbe8]">Net#Link ™</span>
          <div className="flex items-center gap-1.5 tabular-nums">
            <span className="text-[#ffd966]">{fromAddress}</span>
            <span className="text-[#7c829b]" aria-hidden="true">➝</span>
            <span className="text-[#52d1ff]">{toAddress}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
