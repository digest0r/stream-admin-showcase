import { type CSSProperties, type RefObject, useLayoutEffect, useState } from "react";

const OVERLAY_MAX_HEIGHT = 280;
const OVERLAY_MIN_ROOM = 160;

/**
 * Fixed-position style that keeps an overlay under `anchor` while `open` (above it when the viewport has too little
 * room below), following scrolling and resizing. Fixed so the overlay is not clipped by the table's horizontal scroll box
 * and does not change the row's height.
 */
export function useBelow(anchor: RefObject<HTMLElement | null>, open: boolean): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties>();

  useLayoutEffect(() => {
    if (!open) return setStyle(undefined);

    const place = () => {
      const box = anchor.current?.getBoundingClientRect();
      if (!box) return;

      const below = window.innerHeight - box.bottom;
      const flip = below < OVERLAY_MIN_ROOM && box.top > below;
      const edge = flip ? { bottom: window.innerHeight - box.top } : { top: box.bottom };
      const room = (flip ? box.top : below) - 8;

      setStyle({
        position: "fixed",
        left: box.left,
        width: box.width,
        maxHeight: Math.min(OVERLAY_MAX_HEIGHT, room),
        ...edge,
      });
    };

    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);

    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [anchor, open]);

  return style;
}
