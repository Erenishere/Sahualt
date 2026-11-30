import { pilotError, pilotOrigin } from "@/lib/fashionclip-pilot-server";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ imageId: string[] }> }): Promise<Response> {
  const origin = pilotOrigin();
  if (!origin) return pilotError("FashionCLIP pilot is disabled.", 404);
  const { imageId } = await params;
  if (!imageId.length || imageId.some((part) => !part || part === "." || part === ".." || !/^[\w.-]+$/.test(part))) {
    return pilotError("Invalid image ID.", 400);
  }
  try {
    const path = `/api/images/${imageId.map(encodeURIComponent).join("/")}`;
    const upstream = await fetch(new URL(path, origin), { cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!upstream.ok) return pilotError("Image is unavailable.", upstream.status === 404 ? 404 : 503);
    const contentType = upstream.headers.get("content-type")?.split(";")[0] ?? "";
    if (!["image/jpeg", "image/png", "image/webp"].includes(contentType) ||
        Number(upstream.headers.get("content-length")) > 20 * 1024 * 1024) {
      return pilotError("Invalid gallery image.", 503);
    }
    const bytes = await upstream.arrayBuffer();
    if (bytes.byteLength > 20 * 1024 * 1024) return pilotError("Invalid gallery image.", 503);
    return new Response(bytes, { headers: { "Content-Type": contentType, "Cache-Control": "no-store" } });
  } catch {
    return pilotError("Image is unavailable.", 503);
  }
}
