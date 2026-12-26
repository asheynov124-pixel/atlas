import { skillsPack } from "@/lib/skills-server";

export const runtime = "nodejs";

// The skill list (names and one-line blurbs), and the name a new device calls you by. The passcode lock covers /api, so only you see it.
export function GET() {
  return Response.json({ skills: skillsPack().index, name: process.env.WAYFOLD_NAME ?? "" }, { headers: { "Cache-Control": "private, no-store" } });
}
