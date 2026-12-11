import { skillsPack } from "@/lib/skills-server";

export const runtime = "nodejs";

// The skill list (names and one-line blurbs). The passcode lock covers /api, so only you see it.
export function GET() {
  return Response.json({ skills: skillsPack().index }, { headers: { "Cache-Control": "private, no-store" } });
}
