"use client";

import { useSyncExternalStore } from "react";
import { CHART, LAND, LINES } from "@/lib/chart";
import { lightAt, type Light } from "@/lib/light";

function onTime(tell: () => void) {
  const every = setInterval(tell, 60_000);
  document.addEventListener("visibilitychange", tell);
  return () => {
    clearInterval(every);
    document.removeEventListener("visibilitychange", tell);
  };
}

/** The server can't know your time of day, so the first drawing is always daylight. */
export function useLight(): Light {
  return useSyncExternalStore(onTime, () => lightAt(new Date().getHours()), () => "day");
}

/** The land under every map: a contour chart, coloured by the light on the element around it. */
export function Terrain() {
  return (
    <>
      <svg className="terrain" viewBox={`0 0 ${CHART.w} ${CHART.h}`} preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        {LAND.map((d, i) => (
          <path key={i} d={d} style={{ fill: `var(--t${i + 1})` }} className="shore" />
        ))}
        <path d={LINES} className="contour" />
      </svg>
      <div className="sky" />
    </>
  );
}
