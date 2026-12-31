import { useEffect } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type {
  ActiveTool,
  ClipboardData,
  EntityProto,
  LayerVisibility,
  TileProto,
} from '../types/ss14.ts';
import { snapMirrorAxis, type MirrorMode } from '../engine/mirror.ts';
import type { RulerSnap, RulerState } from '../engine/ruler.ts';
import type { CameraState, HoverState } from '../engine/renderer.ts';
import type { VvTarget } from '../components/ViewVariablesWindow.tsx';

const MOVEMENT_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

export interface UseEditorShortcutsArgs {
  camRef: MutableRefObject<CameraState>;
  hoverRef: MutableRefObject<HoverState>;
  hoveredEntityUidRef: MutableRefObject<number | null>;
  selectionRectRef: MutableRefObject<{ x0: number; y0: number; x1: number; y1: number } | null>;
  linkSourceUidRef: MutableRefObject<number | null>;
  rulerRef: MutableRefObject<RulerState | null>;
  rulerDraggingRef: MutableRefObject<boolean>;
  spaceDownRef: MutableRefObject<boolean>;
  keysDownRef: MutableRefObject<Set<string>>;
  nextZRef: MutableRefObject<number>;
  activeToolRef: MutableRefObject<ActiveTool>;
  clipboardRef: MutableRefObject<ClipboardData | null>;
  selectedEntity: EntityProto | null;
  selectedTile: TileProto | null;
  setShowF5: Dispatch<SetStateAction<boolean>>;
  setShowF6: Dispatch<SetStateAction<boolean>>;
  setShowF8: Dispatch<SetStateAction<boolean>>;
  setShowF9: Dispatch<SetStateAction<boolean>>;
  setF5Z: Dispatch<SetStateAction<number>>;
  setF6Z: Dispatch<SetStateAction<number>>;
  setF8Z: Dispatch<SetStateAction<number>>;
  setF9Z: Dispatch<SetStateAction<number>>;
  setActiveTool: Dispatch<SetStateAction<ActiveTool>>;
  setRotation: Dispatch<SetStateAction<number>>;
  setDecalAngle: Dispatch<SetStateAction<number>>;
  setShowGrid: Dispatch<SetStateAction<boolean>>;
  setShowSubfloor: Dispatch<SetStateAction<boolean>>;
  setLayers: Dispatch<SetStateAction<LayerVisibility>>;
  setMirrorAxisX: Dispatch<SetStateAction<number>>;
  setMirrorAxisY: Dispatch<SetStateAction<number>>;
  setMirrorMode: Dispatch<SetStateAction<MirrorMode>>;
  setRulerSnap: Dispatch<SetStateAction<RulerSnap>>;
  setLinkSourceUid: Dispatch<SetStateAction<number | null>>;
  handleUndo: () => void;
  handleRedo: () => void;
  copySelectionToClipboard: () => unknown;
  cutSelectionToClipboard: () => void;
  deleteSelectionContents: () => void;
  rotateClipboard: () => void;
  openVvWindow: (target: VvTarget) => void;
  scheduleRender: () => void;
}

export function useEditorShortcuts({
  camRef,
  hoverRef,
  hoveredEntityUidRef,
  selectionRectRef,
  linkSourceUidRef,
  rulerRef,
  rulerDraggingRef,
  spaceDownRef,
  keysDownRef,
  nextZRef,
  activeToolRef,
  clipboardRef,
  selectedEntity,
  selectedTile,
  setShowF5,
  setShowF6,
  setShowF8,
  setShowF9,
  setF5Z,
  setF6Z,
  setF8Z,
  setF9Z,
  setActiveTool,
  setRotation,
  setDecalAngle,
  setShowGrid,
  setShowSubfloor,
  setLayers,
  setMirrorAxisX,
  setMirrorAxisY,
  setMirrorMode,
  setRulerSnap,
  setLinkSourceUid,
  handleUndo,
  handleRedo,
  copySelectionToClipboard,
  cutSelectionToClipboard,
  deleteSelectionContents,
  rotateClipboard,
  openVvWindow,
  scheduleRender,
}: UseEditorShortcutsArgs): void {
  // Smooth WASD / Arrow panning loop
  useEffect(() => {
    let animId = 0;
    let lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const keys = keysDownRef.current;
      let vx = 0;
      let vy = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) vx -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) vx += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) vy += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) vy -= 1;
      if (vx !== 0 || vy !== 0) {
        const speed = 14 / Math.max(0.4, camRef.current.zoom);
        camRef.current.x += vx * speed * dt;
        camRef.current.y += vy * speed * dt;
        scheduleRender();
      }
      animId = requestAnimationFrame(tick);
    };
    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [camRef, keysDownRef, scheduleRender]);

  // Global keyboard shortcuts + focus-loss key reset (prevents stuck WASD drift after Alt+Tab or Ctrl+S)
  useEffect(() => {
    const clearHeldKeys = () => {
      spaceDownRef.current = false;
      keysDownRef.current.clear();
    };

    const onVisibilityChange = () => {
      if (document.hidden) clearHeldKeys();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );

      if (e.code === 'F5') {
        e.preventDefault();
        setShowF5((v) => {
          const next = !v;
          if (next) setF5Z(nextZRef.current++);
          return next;
        });
        return;
      }
      if (e.code === 'F6') {
        e.preventDefault();
        setShowF6((v) => {
          const next = !v;
          if (next) setF6Z(nextZRef.current++);
          return next;
        });
        return;
      }
      if (e.code === 'F8') {
        e.preventDefault();
        setShowF8((v) => {
          const next = !v;
          if (next) setF8Z(nextZRef.current++);
          return next;
        });
        return;
      }
      if (e.code === 'F9') {
        e.preventDefault();
        setShowF9((v) => {
          const next = !v;
          if (next) setF9Z(nextZRef.current++);
          return next;
        });
        return;
      }

      if (isTyping) return;

      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.code === 'Space') {
          spaceDownRef.current = true;
        }
        if (MOVEMENT_KEYS.has(e.code)) {
          keysDownRef.current.add(e.code);
        }
      }

      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyC' && selectionRectRef.current) {
        e.preventDefault();
        copySelectionToClipboard();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyX' && selectionRectRef.current) {
        e.preventDefault();
        cutSelectionToClipboard();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyV' && clipboardRef.current) {
        e.preventDefault();
        setActiveTool('paste');
        return;
      }
      if (e.code === 'Delete' && selectionRectRef.current) {
        e.preventDefault();
        deleteSelectionContents();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.code === 'KeyR') {
        e.preventDefault();
        if (activeToolRef.current === 'paste') rotateClipboard();
        else if (activeToolRef.current === 'decal') setDecalAngle((a) => (a + 90) % 360);
        else setRotation((r) => (r + 1) % 4);
      } else if (e.code === 'KeyQ') {
        e.preventDefault();
        if (activeToolRef.current === 'decal') setDecalAngle((a) => (a + 270) % 360);
        else setRotation((r) => (r + 3) % 4);
      } else if (e.code === 'KeyG') {
        setShowGrid((g) => !g);
      } else if (e.code === 'KeyT') {
        setShowSubfloor((s) => !s);
      } else if (e.code === 'KeyL') {
        setLayers((prev) => ({ ...prev, lightingEnabled: !prev.lightingEnabled }));
      } else if (e.code === 'KeyE') {
        setActiveTool((prev) => (prev === 'pick' ? (selectedEntity ? 'entity' : selectedTile ? 'tile' : 'none') : 'pick'));
      } else if (e.code === 'KeyM') {
        setActiveTool((prev) => (prev === 'ruler' ? 'none' : 'ruler'));
      } else if (e.code === 'KeyX' && e.shiftKey) {
        setMirrorAxisX(snapMirrorAxis(hoverRef.current.worldX));
        setMirrorMode((prev) => (prev === 'off' ? 'x' : prev));
        scheduleRender();
      } else if (e.code === 'KeyY' && e.shiftKey) {
        setMirrorAxisY(snapMirrorAxis(hoverRef.current.worldY));
        setMirrorMode((prev) => (prev === 'off' ? 'y' : prev));
        scheduleRender();
      } else if (e.code === 'Tab' && activeToolRef.current === 'ruler') {
        e.preventDefault();
        setRulerSnap((prev) => (prev === 'centers' ? 'corners' : prev === 'corners' ? 'free' : 'centers'));
      } else if (e.code === 'KeyU') {
        setActiveTool((prev) => (prev === 'access' ? 'none' : 'access'));
      } else if (e.code === 'KeyV') {
        if (e.shiftKey && hoveredEntityUidRef.current !== null) {
          openVvWindow({ kind: 'entity', uid: hoveredEntityUidRef.current });
        } else {
          setActiveTool((prev) => (prev === 'vv' ? 'none' : 'vv'));
        }
      } else if (e.code === 'KeyJ') {
        setActiveTool((prev) => {
          const next = prev === 'device-link' ? 'none' : 'device-link';
          if (next !== 'device-link') {
            setLinkSourceUid(null);
            linkSourceUidRef.current = null;
          }
          return next;
        });
      } else if (e.code === 'Escape') {
        setActiveTool('none');
        setLinkSourceUid(null);
        linkSourceUidRef.current = null;
        rulerRef.current = null;
        rulerDraggingRef.current = false;
        scheduleRender();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDownRef.current = false;
      keysDownRef.current.delete(e.code);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearHeldKeys);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearHeldKeys);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    handleUndo,
    handleRedo,
    selectedEntity,
    selectedTile,
    copySelectionToClipboard,
    cutSelectionToClipboard,
    deleteSelectionContents,
    rotateClipboard,
    openVvWindow,
    scheduleRender,
    activeToolRef,
    clipboardRef,
    hoverRef,
    hoveredEntityUidRef,
    keysDownRef,
    linkSourceUidRef,
    nextZRef,
    rulerDraggingRef,
    rulerRef,
    selectionRectRef,
    setActiveTool,
    setDecalAngle,
    setF5Z,
    setF6Z,
    setF8Z,
    setF9Z,
    setLayers,
    setLinkSourceUid,
    setMirrorAxisX,
    setMirrorAxisY,
    setMirrorMode,
    setRotation,
    setRulerSnap,
    setShowF5,
    setShowF6,
    setShowF8,
    setShowF9,
    setShowGrid,
    setShowSubfloor,
    spaceDownRef,
  ]);
}
