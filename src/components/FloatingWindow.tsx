import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface FloatingWindowProps {
  title: string;
  hotkeyLabel?: string;
  closeLabel?: string;
  initialX: number;
  initialY: number;
  initialWidth: number;
  initialHeight: number;
  minWidth?: number;
  minHeight?: number;
  zIndex: number;
  onFocus: () => void;
  onClose: () => void;
  children: React.ReactNode;
}

export function FloatingWindow({
  title,
  hotkeyLabel,
  closeLabel,
  initialX,
  initialY,
  initialWidth,
  initialHeight,
  minWidth = 280,
  minHeight = 280,
  zIndex,
  onFocus,
  onClose,
  children,
}: FloatingWindowProps) {
  const [pos, setPos] = useState({ x: initialX, y: initialY });
  const [size, setSize] = useState({ w: initialWidth, h: initialHeight });
  const dragRef = useRef<{ kind: 'move' | 'resize'; startX: number; startY: number; origX: number; origY: number; origW: number; origH: number } | null>(null);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (d.kind === 'move') {
        const nx = Math.max(0, Math.min(window.innerWidth - 120, d.origX + dx));
        const ny = Math.max(40, Math.min(window.innerHeight - 60, d.origY + dy));
        setPos({ x: nx, y: ny });
      } else {
        const nw = Math.max(minWidth, Math.min(window.innerWidth - d.origX - 8, d.origW + dx));
        const nh = Math.max(minHeight, Math.min(window.innerHeight - d.origY - 8, d.origH + dy));
        setSize({ w: nw, h: nh });
      }
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [minWidth, minHeight]);

  // Clamp position on viewport resize
  useEffect(() => {
    const onResize = () => {
      setPos((p) => ({
        x: Math.max(0, Math.min(window.innerWidth - 160, p.x)),
        y: Math.max(40, Math.min(window.innerHeight - 80, p.y)),
      }));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return (
    <section
      className="ss14-window fixed flex flex-col rounded-[4px] overflow-hidden"
      style={{
        left: pos.x,
        top: pos.y,
        width: size.w,
        height: size.h,
        zIndex,
      }}
      onPointerDown={onFocus}
      aria-label={title}
    >
      {/* SS14 Window Titlebar */}
      <div
        className="ss14-window-header h-9 px-2.5 flex items-center justify-between cursor-grab active:cursor-grabbing shrink-0 select-none"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          e.preventDefault();
          onFocus();
          dragRef.current = {
            kind: 'move',
            startX: e.clientX,
            startY: e.clientY,
            origX: pos.x,
            origY: pos.y,
            origW: size.w,
            origH: size.h,
          };
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-2.5 w-1 rounded-[1px] bg-[#a88b5e] shrink-0" aria-hidden="true" />
          <h2 className="text-[13px] font-semibold tracking-tight text-[#fff5ee] truncate">{title}</h2>
          {hotkeyLabel && (
            <kbd className="font-mono-ss14 text-[10px] leading-none px-1.5 py-0.5 rounded-[2px] bg-[#14151a] border border-[#3d4057] text-[#a88b5e]">
              {hotkeyLabel}
            </kbd>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel ? `${closeLabel}: ${title}` : `Close ${title}`}
          className="h-6 w-6 flex items-center justify-center rounded-[2px] text-[#9fa4b8] hover:text-[#fff5ee] hover:bg-[#ab3232] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a88b5e]"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 flex flex-col bg-[#1b1c22]/95">{children}</div>

      {/* Resize corner handle */}
      <div
        className="w-3.5 h-3.5 absolute right-0 bottom-0 cursor-nwse-resize flex items-end justify-end p-[2px]"
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onFocus();
          dragRef.current = {
            kind: 'resize',
            startX: e.clientX,
            startY: e.clientY,
            origX: pos.x,
            origY: pos.y,
            origW: size.w,
            origH: size.h,
          };
        }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 10 10" className="w-2.5 h-2.5 text-[#686d8a]">
          <path d="M9 1L1 9M9 5L5 9" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </div>
    </section>
  );
}
