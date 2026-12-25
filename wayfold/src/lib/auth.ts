import { createHash, scrypt, timingSafeEqual } from "node:crypto";

// Single-user passcode lock. The cookie holds a key made from the passcode, never the passcode itself.

export const AUTH_COOKIE = "wf_auth";

const SHORT = 16;

// Letter case and stray spaces don't count: phone keyboards add both.
const tidy = (passcode: string) => passcode.trim().toLowerCase();

/** The passcode this server is set up with, or "" if there is none. */
export const setPasscode = () => tidy(process.env.WAYFOLD_PASSCODE ?? "");

let made: { from: string; token: Promise<string> } | null = null;

/** The cookie value for a passcode. Slow to work out on purpose, so each server instance does it once. */
export function passcodeToken(passcode: string): Promise<string> {
  const code = tidy(passcode);
  // A secret only the server knows goes in too, when there is one.
  const secret = process.env.WAYFOLD_SKILLS_KEY || process.env.AI_GATEWAY_API_KEY || process.env.ANTHROPIC_API_KEY || "";
  const from = JSON.stringify([code, secret]);
  if (made?.from === from) return made.token;
  const token = new Promise<string>((resolve, reject) => {
    scrypt(code, `wayfold:v2:${secret}`, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 2 ** 27 }, (err, key) => (err ? reject(err) : resolve(key.toString("hex"))));
  });
  if (code === setPasscode()) {
    made = { from, token };
    token.catch(() => (made = null)); // try again next time
    if (code && code.length < SHORT) console.warn(`WAYFOLD_PASSCODE is short, so it is easier to guess. Use ${SHORT} characters or more, such as four or five random words.`);
  }
  return token;
}

/** Compare without giving away, by timing, how much of it was right. */
function same(a: string, b: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(a), digest(b));
}

export function isPasscode(guess: string): boolean {
  const code = setPasscode();
  return !!code && same(tidy(guess), code);
}

export async function isAuthed(cookieValue: string | undefined): Promise<boolean> {
  const code = setPasscode();
  if (!code || !cookieValue) return false; // fail closed if not configured
  return same(cookieValue, await passcodeToken(code));
}
