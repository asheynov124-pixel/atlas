"use client";

import { useEffect } from "react";
import { shine } from "@/lib/daylight";

/** The light behind the top of a page. It fills whatever it's in, and runs on under it: see light.css. */
export const Light = () => (
  <div className="light" aria-hidden="true">
    <i className="spill" />
    <i className="air">
      <i className="sun" />
    </i>
    <i className="grain" />
  </div>
);

/** Keeps the light in step with the clock and the device's dark setting. */
export function useDaylight() {
  useEffect(() => {
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const seen = () => document.visibilityState === "visible" && shine();
    shine();
    const t = setInterval(shine, 60_000);
    dark.addEventListener("change", shine);
    document.addEventListener("visibilitychange", seen);
    return () => {
      clearInterval(t);
      dark.removeEventListener("change", shine);
      document.removeEventListener("visibilitychange", seen);
    };
  }, []);
}
