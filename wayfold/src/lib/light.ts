// The map's light follows the clock on this device.

export type Light = "dawn" | "day" | "dusk" | "night";

export function lightAt(hour: number): Light {
  if (hour >= 5 && hour < 8) return "dawn";
  if (hour >= 8 && hour < 17) return "day";
  if (hour >= 17 && hour < 20) return "dusk";
  return "night";
}
