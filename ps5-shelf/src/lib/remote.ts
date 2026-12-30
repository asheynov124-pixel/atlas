export const REMOTE_PLAY_LINKS = {
  hub: "https://remoteplay.dl.playstation.net/remoteplay/lang/en/index.html",
  windows: "https://remoteplay.dl.playstation.net/remoteplay/lang/en/1100001.html",
  mac: "https://remoteplay.dl.playstation.net/remoteplay/lang/en/1100002.html",
  mobile: "https://www.playstation.com/en-us/support/games/playstation-remote-play-on-mobile-devices/",
  pcMac: "https://www.playstation.com/en-us/support/games/playstation-remote-play-on-pc-and-mac/",
  ios: "https://apps.apple.com/app/ps-remote-play/id1436192460",
  android: "https://play.google.com/store/apps/details?id=com.playstation.remoteplay",
} as const;

export const CONNECT_STEPS = [
  {
    id: "console",
    title: "Prepare the PS5",
    detail:
      "On the console, open Settings → System → Remote Play and turn on Enable Remote Play. Then open Settings → System → Power Saving → Features Available in Rest Mode, and turn on Stay Connected to the Internet and Enable Turning On PS5 from Network.",
  },
  {
    id: "account",
    title: "Use the same PlayStation account",
    detail:
      "Sign in to PS Remote Play with the same account that is signed in on the console. If it has been a long time since that account signed in on the PS5, connect once while you are near the console.",
  },
  {
    id: "network",
    title: "Use a fast connection",
    detail:
      "Sony recommends at least 5 Mbps up and down, and 15 Mbps for a steadier picture. Rest mode keeps the console reachable when you are away from home.",
  },
  {
    id: "launch",
    title: "Start Remote Play",
    detail:
      "Open PS Remote Play on this device, sign in, and choose PS5. The app finds the console on your account and streams it. Plug a DualSense into the computer if you are playing from a PC or Mac.",
  },
] as const;

export type ConsoleProfile = {
  nickname: string;
  onlineId: string;
  restModeReady: boolean;
  remotePlayEnabled: boolean;
  notes: string;
};

export function parseConsoleInput(body: Record<string, unknown>): ConsoleProfile | string {
  const nickname =
    typeof body.nickname === "string" ? body.nickname.trim().replace(/\s+/g, " ").slice(0, 40) : "";
  if (nickname === "") return "Give the console a name.";
  const onlineId =
    typeof body.onlineId === "string" ? body.onlineId.trim().replace(/\s+/g, "").slice(0, 16) : "";
  if (onlineId !== "" && !/^[A-Za-z0-9_-]+$/.test(onlineId)) {
    return "Online ID can only use letters, numbers, hyphens, and underscores.";
  }
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : "";
  return {
    nickname,
    onlineId,
    restModeReady: Boolean(body.restModeReady),
    remotePlayEnabled: Boolean(body.remotePlayEnabled),
    notes,
  };
}

export function readyToConnect(profile: ConsoleProfile): boolean {
  return profile.remotePlayEnabled && profile.restModeReady;
}

export const DEVICES = ["phone", "tablet", "windows", "mac", "other"] as const;
export type Device = (typeof DEVICES)[number];

export function isDevice(value: unknown): value is Device {
  return typeof value === "string" && (DEVICES as readonly string[]).includes(value);
}

export function clampMinutes(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(24 * 60, Math.round(n));
}
