import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

type Point = { x: number; y: number };

/** A viewport-level bench keeps field scrolling independent of personnel controls. */
export function FloatingPersonnelBench({ open, children }: { open: boolean; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; start: Point; origin: Point } | null>(null);
  const [position, setPosition] = useState<Point | null>(null);
  const [dragging, setDragging] = useState(false);
  const constrain = useCallback((point: Point): Point => {
    const rect = panel.current?.getBoundingClientRect();
    return {
      x: Math.max(8, Math.min(window.innerWidth - (rect?.width ?? 0) - 8, point.x)),
      y: Math.max(8, Math.min(window.innerHeight - (rect?.height ?? 0) - 8, point.y)),
    };
  }, []);
  useLayoutEffect(() => {
    if (!open) return;
    const keepVisible = () => {
      const rect = panel.current?.getBoundingClientRect();
      if (rect) setPosition(constrain({ x: rect.left, y: rect.top }));
    };
    keepVisible();
    window.addEventListener("resize", keepVisible);
    const observer = new ResizeObserver(keepVisible);
    if (panel.current) observer.observe(panel.current);
    return () => { window.removeEventListener("resize", keepVisible); observer.disconnect(); };
  }, [open, constrain]);

  if (!open) return null;
  const stopDrag = () => { drag.current = null; setDragging(false); };
  return createPortal(
    <div ref={panel} className={`field-formation-bench floating-personnel-bench${dragging ? " is-dragging" : ""}`}
      aria-label="Offensive bench" style={position ? { left: position.x, top: position.y, right: "auto", bottom: "auto" } : undefined}>
      <div className="field-formation-bench-header">
        <h4>Bench</h4>
        <button type="button" className="personnel-bench-drag" aria-label="Move personnel bench"
          title="Drag to move the bench, or focus and use the arrow keys"
          onPointerDown={event => {
            if (event.button !== 0 || !panel.current) return;
            event.preventDefault();
            const rect = panel.current.getBoundingClientRect();
            drag.current = { pointer: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin: { x: rect.left, y: rect.top } };
            event.currentTarget.setPointerCapture(event.pointerId);
            setDragging(true);
          }}
          onPointerMove={event => {
            const active = drag.current;
            if (!active || active.pointer !== event.pointerId) return;
            setPosition(constrain({ x: active.origin.x + event.clientX - active.start.x, y: active.origin.y + event.clientY - active.start.y }));
          }}
          onPointerUp={stopDrag} onPointerCancel={stopDrag} onLostPointerCapture={stopDrag}
          onKeyDown={event => {
            const delta: Record<string, Point> = { ArrowLeft: { x: -20, y: 0 }, ArrowRight: { x: 20, y: 0 }, ArrowUp: { x: 0, y: -20 }, ArrowDown: { x: 0, y: 20 } };
            const step = delta[event.key], rect = panel.current?.getBoundingClientRect();
            if (!step || !rect) return;
            event.preventDefault();
            setPosition(constrain({ x: rect.left + step.x, y: rect.top + step.y }));
          }}><span aria-hidden="true">⠿</span> Drag to move</button>
      </div>
      <p className="personnel-bench-help">Pick a bench player to place/swap. Select a fielded player, then click open bench space to remove them.</p>
      <div className="personnel-bench-body">{children}</div>
    </div>, document.querySelector(".broadcast-view:not([hidden]) [data-broadcast-portals]") ?? document.querySelector(".league-app") ?? document.body,
  );
}
