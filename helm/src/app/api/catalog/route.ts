import { AGENTS, DIRECTORS, SKILLS, TEMPLATES, WORKFLOWS } from "@/lib/catalog";
import { localRequest } from "@/lib/guard";

export async function GET(request: Request) {
  const blocked = localRequest(request);
  if (blocked) return blocked;
  return Response.json({ agents: AGENTS, directors: DIRECTORS, skills: SKILLS, templates: TEMPLATES, workflows: WORKFLOWS });
}
