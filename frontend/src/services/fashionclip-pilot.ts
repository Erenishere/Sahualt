export type FashionClipPilotResult = {
  rank: number;
  productId: string;
  productName: string;
  similarity: number;
  imageUrl: string;
};

export type FashionClipPilotPage = {
  model: "FashionCLIP";
  queryType: "text" | "image";
  query: string | null;
  latencyMs: number;
  results: FashionClipPilotResult[];
};

async function pilotRequest(path: string, body: BodyInit, contentType: string): Promise<FashionClipPilotPage> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": contentType },
    body,
    cache: "no-store",
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(problem?.error ?? "FashionCLIP search is unavailable.");
  }
  return await response.json() as FashionClipPilotPage;
}

export function searchFashionClipText(query: string): Promise<FashionClipPilotPage> {
  return pilotRequest("/api/fashionclip-pilot/search/text", JSON.stringify({ query }), "application/json");
}

export function searchFashionClipImage(file: File): Promise<FashionClipPilotPage> {
  return pilotRequest("/api/fashionclip-pilot/search/image", file, file.type);
}
