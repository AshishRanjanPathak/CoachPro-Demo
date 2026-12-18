"use client";

import { useEffect, useState } from "react";

export interface VisualViewportModalBox {
  maxHeightPx: number | null;
  topOffsetPx: number;
  keyboardOpen: boolean;
}

/**
 * Tracks mobile `window.visualViewport` so modals shrink cleanly inside Safari/Chrome
 * dynamic toolbars and shift clear of on-screen virtual keyboards on narrow viewports (<640px).
 */
export function useVisualViewportModalBox(open: boolean): VisualViewportModalBox {
  const [viewportBox, setViewportBox] = useState<VisualViewportModalBox>({
    maxHeightPx: null,
    topOffsetPx: 8,
    keyboardOpen: false,
  });

  useEffect(() => {
    if (!open || typeof window === "undefined") return;

    const updateViewport = () => {
      const vv = window.visualViewport;
      const vw = window.innerWidth;
      if (!vv || vw >= 640) {
        setViewportBox({ maxHeightPx: null, topOffsetPx: 8, keyboardOpen: false });
        return;
      }

      const layoutHeight = window.innerHeight || vv.height;
      const keyboardOpen = vv.height < layoutHeight * 0.78;
      const available = Math.max(260, Math.floor(vv.height - 16));
      const topOffset = Math.max(8, Math.round((vv.offsetTop || 0) + 8));

      setViewportBox({
        maxHeightPx: keyboardOpen ? available : Math.floor(vv.height * 0.92),
        topOffsetPx: topOffset,
        keyboardOpen,
      });
    };

    const rafId = window.requestAnimationFrame(updateViewport);
    const vv = window.visualViewport;
    vv?.addEventListener("resize", updateViewport);
    vv?.addEventListener("scroll", updateViewport);
    window.addEventListener("resize", updateViewport);

    return () => {
      window.cancelAnimationFrame(rafId);
      vv?.removeEventListener("resize", updateViewport);
      vv?.removeEventListener("scroll", updateViewport);
      window.removeEventListener("resize", updateViewport);
    };
  }, [open]);

  return viewportBox;
}
