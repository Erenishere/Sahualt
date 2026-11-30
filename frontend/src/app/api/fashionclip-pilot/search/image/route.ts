import { forwardPilotSearch, pilotError, pilotOrigin, readLimitedBody } from "@/lib/fashionclip-pilot-server";

export const runtime = "nodejs";

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const mediaTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function POST(request: Request): Promise<Response> {
  if (!pilotOrigin()) return pilotError("FashionCLIP pilot is disabled.", 404);
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!mediaTypes.has(contentType)) return pilotError("Use JPEG, PNG, or WebP.", 415);
  const bytes = await readLimitedBody(request, MAX_IMAGE_BYTES);
  if (!bytes) return pilotError("Image exceeds the 20 MB limit.", 413);
  if (!bytes.byteLength) return pilotError("Choose an image to search.", 400);
  return forwardPilotSearch("/api/search/image", bytes, contentType, "image");
}
