import { useCallback, useRef, useState } from "react";

export interface PanelPoint {
  x: number;
  y: number;
}

const EDGE_GAP = 8;

export function clampToViewport(point: PanelPoint, width: number, height: number): PanelPoint {
  const maxX = Math.max(EDGE_GAP, window.innerWidth - width - EDGE_GAP);
  const maxY = Math.max(EDGE_GAP, window.innerHeight - height - EDGE_GAP);
  return {
    x: Math.min(Math.max(point.x, EDGE_GAP), maxX),
    y: Math.min(Math.max(point.y, EDGE_GAP), maxY),
  };
}

export function useDraggablePanel(panelRef: React.RefObject<HTMLElement | null>) {
  const [position, setPosition] = useState<PanelPoint | null>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  const place = useCallback(
    (point: PanelPoint) => {
      const rect = panelRef.current?.getBoundingClientRect();
      setPosition(clampToViewport(point, rect?.width ?? 0, rect?.height ?? 0));
    },
    [panelRef],
  );

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
      const rect = panelRef.current?.getBoundingClientRect();
      if (!rect) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    },
    [panelRef],
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (!drag.current) return;
      place({ x: event.clientX - drag.current.dx, y: event.clientY - drag.current.dy });
    },
    [place],
  );

  const onPointerUp = useCallback(() => {
    drag.current = null;
  }, []);

  return { position, place, handleProps: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp } };
}
