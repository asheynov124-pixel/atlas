// Single-user passcode lock. The cookie holds a hash of the passcode, never the passcode itself.

export const AUTH_COOKIE = "wf_auth";

export async function passcodeToken(passcode: string): Promise<string> {
  const data = new TextEncoder().encode(`wayfold:${passcode}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function isAuthed(cookieValue: string | undefined): Promise<boolean> {
  const passcode = process.env.WAYFOLD_PASSCODE;
  if (!passcode) return false; // fail closed if not configured
  if (!cookieValue) return false;
  return cookieValue === (await passcodeToken(passcode));
}
