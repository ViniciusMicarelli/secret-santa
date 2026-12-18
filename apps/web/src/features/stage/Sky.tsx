import { useEffect, useRef } from "react";
import { createSky, type Sky } from "./fx";

// The night: deep blue, three layers of snow and golden lights, drawn on one canvas behind everything.
// `speed` is how fast the snow falls (1 is calm); `still` draws a single frame.
export function NightSky({
  speed = 1,
  still,
}: {
  speed?: number;
  still: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sky = useRef<Sky | null>(null);
  useEffect(() => {
    sky.current = createSky(canvas.current!, still);
    return () => sky.current?.destroy();
  }, [still]);
  useEffect(() => {
    sky.current?.speed(speed);
  }, [speed]);
  return <canvas className="st-sky" ref={canvas} aria-hidden="true" />;
}
