import { AGENTS, DIRECTORS, SKILLS, TEMPLATES, WORKFLOWS } from "@/lib/catalog";

export async function GET() {
  return Response.json({ agents: AGENTS, directors: DIRECTORS, skills: SKILLS, templates: TEMPLATES, workflows: WORKFLOWS });
}
