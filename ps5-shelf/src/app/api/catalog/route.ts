import { searchCatalog } from "@/lib/catalog";
import { json, requireOwner } from "@/lib/owner";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  return json({ games: searchCatalog(q) });
}
