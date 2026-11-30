const MAX_RESPONSE_BYTES = 64 * 1024;
const PILOT_VERSION = "FASHIONCLIP-URDU-RETRIEVAL-PILOT-V1";

export function pilotOrigin(): URL | null {
  if (process.env.NODE_ENV !== "development" || process.env.NEXT_PUBLIC_FASHIONCLIP_PILOT !== "1") return null;
  try {
    const url = new URL(process.env.FASHIONCLIP_PILOT_URL ?? "http://127.0.0.1:8765/");
    if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.pathname !== "/" ||
        url.username || url.password || url.search || url.hash) return null;
    return url;
  } catch {
    return null;
  }
}

export async function readLimitedBody(request: Request, maxBytes: number): Promise<Uint8Array | null> {
  const declared = request.headers.get("content-length");
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

type PilotResult = {
  rank: number;
  productId: string;
  productName: string;
  similarity: number;
  imageUrl: string;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeResult(value: unknown): PilotResult | null {
  if (!isObject(value) || typeof value.rank !== "number" || !Number.isInteger(value.rank) ||
      typeof value.product_id !== "string" ||
      !value.product_id || typeof value.matched_image_id !== "string" ||
      typeof value.similarity !== "number" || !Number.isFinite(value.similarity) ||
      value.similarity < -1 || value.similarity > 1) return null;
  const segments = value.matched_image_id.split("/");
  if (segments.some((part) => !part || part === "." || part === ".." || !/^[\w.-]+$/.test(part))) return null;
  return {
    rank: value.rank,
    productId: value.product_id,
    productName: typeof value.product_name === "string" && value.product_name.trim()
      ? value.product_name.trim().slice(0, 200) : value.product_id,
    similarity: value.similarity,
    imageUrl: `/api/fashionclip-pilot/images/${segments.map(encodeURIComponent).join("/")}`,
  };
}

function normalizeResponse(value: unknown, queryType: "text" | "image") {
  if (!isObject(value) || value.pilot_version !== PILOT_VERSION || value.model !== "fashionclip" ||
      value.query_type !== queryType || value.evaluation_status !== "EXPLORATORY_NOT_BENCHMARKED" ||
      !Array.isArray(value.top_5) || value.top_5.length > 5 ||
      typeof value.latency_ms !== "number" || !Number.isFinite(value.latency_ms)) return null;
  const results = value.top_5.map(normalizeResult);
  if (results.some((item) => item === null)) return null;
  return {
    model: "FashionCLIP",
    queryType,
    query: queryType === "text" && typeof value.query === "string" ? value.query : null,
    latencyMs: value.latency_ms,
    results: results as PilotResult[],
  };
}

export function pilotError(message: string, status: number): Response {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function forwardPilotSearch(
  endpoint: string, body: Uint8Array, contentType: string, queryType: "text" | "image",
): Promise<Response> {
  const origin = pilotOrigin();
  if (!origin) return pilotError("FashionCLIP pilot is disabled.", 404);
  try {
    const upstream = await fetch(new URL(endpoint, origin), {
      method: "POST",
      headers: { "Content-Type": contentType },
      body: Buffer.from(body),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    if (!upstream.ok) {
      const status = [400, 413, 415, 422].includes(upstream.status) ? upstream.status : 503;
      return pilotError(status === 503 ? "FashionCLIP pilot is unavailable." : "Invalid search input.", status);
    }
    if (Number(upstream.headers.get("content-length")) > MAX_RESPONSE_BYTES) {
      return pilotError("FashionCLIP pilot returned an invalid response.", 503);
    }
    const raw = await upstream.text();
    if (raw.length > MAX_RESPONSE_BYTES) return pilotError("FashionCLIP pilot returned an invalid response.", 503);
    const payload = normalizeResponse(JSON.parse(raw) as unknown, queryType);
    if (!payload) return pilotError("FashionCLIP pilot returned an invalid response.", 503);
    return Response.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return pilotError("FashionCLIP pilot is unavailable.", 503);
  }
}
