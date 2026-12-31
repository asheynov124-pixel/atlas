// The light at the top of every page follows the time of day where you are.

export type Light = "dawn" | "noon" | "dusk" | "night";

export const lightAt = (hour: number): Light => (hour < 5 || hour >= 20 ? "night" : hour < 10 ? "dawn" : hour < 16 ? "noon" : "dusk");

/** The colour at the very top, which an iPhone also puts behind the clock. The same as --sky in light.css. */
export const TOP: Record<Light, string> = { dawn: "#0a2048", noon: "#003f7a", dusk: "#17143a", night: "#070f22" };

/** Set the light. A device set to dark always has the night. */
export function shine() {
  const light = window.matchMedia("(prefers-color-scheme: dark)").matches ? "night" : lightAt(new Date().getHours());
  document.documentElement.dataset.light = light;
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) if (m.getAttribute("content") !== TOP[light]) m.setAttribute("content", TOP[light]);
}

/** The same before the first paint: the server can't know what time it is where you are. Written out, as a build renames things. */
export const SHINE = `(()=>{const h=new Date().getHours(),l=matchMedia("(prefers-color-scheme: dark)").matches||h<5||h>=20?"night":h<10?"dawn":h<16?"noon":"dusk";document.documentElement.dataset.light=l;for(const m of document.querySelectorAll('meta[name="theme-color"]'))m.content=${JSON.stringify(TOP)}[l]})()`;
