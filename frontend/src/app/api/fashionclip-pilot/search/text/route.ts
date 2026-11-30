import { forwardPilotSearch, pilotError, pilotOrigin, readLimitedBody } from "@/lib/fashionclip-pilot-server";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  if (!pilotOrigin()) return pilotError("FashionCLIP pilot is disabled.", 404);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return pilotError("Use JSON for text search.", 415);
  }
  const bytes = await readLimitedBody(request, 2048);
  if (!bytes) return pilotError("Search request is too large.", 413);
  try {
    const body = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    if (typeof body !== "object" || body === null || Array.isArray(body) ||
        Object.keys(body).length !== 1 || !("query" in body) ||
        typeof body.query !== "string" || !body.query.trim() || body.query.length > 500) {
      return pilotError("Enter a query of up to 500 characters.", 400);
    }
    return forwardPilotSearch(
      "/api/search/text", new TextEncoder().encode(JSON.stringify({ query: body.query.trim() })),
      "application/json", "text",
    );
  } catch {
    return pilotError("Invalid text search request.", 400);
  }
}
