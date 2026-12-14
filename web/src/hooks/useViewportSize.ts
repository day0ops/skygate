import { useEffect, useState } from "react";

/** Current window size in CSS px. */
export interface ViewportSize {
  width: number;
  height: number;
}

function readSize(): ViewportSize {
  return { width: window.innerWidth, height: window.innerHeight };
}

/**
 * Tracks the window size, updating on resize.
 * @returns the current viewport width and height in px
 */
export function useViewportSize(): ViewportSize {
  const [size, setSize] = useState(readSize);

  useEffect(() => {
    const onResize = () => setSize(readSize());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return size;
}
