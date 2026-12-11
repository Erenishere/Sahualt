import type { CatalogSearchPage } from "@/services/marketplace-api";

const storageKey = "sahulat-attachment-search-results-v1";
const maxResults = 5;
const lifetimeMs = 10 * 60 * 1000;

type SavedResult = { key: string; expiresAt: number; page: CatalogSearchPage };
let inMemory: SavedResult[] = [];

function urlKey(params: URLSearchParams): string {
  const sorted = new URLSearchParams(params);
  sorted.sort();
  return sorted.toString();
}

function savedResults(): SavedResult[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "[]") as SavedResult[];
    if (Array.isArray(saved)) return [...inMemory, ...saved.filter(result =>
      typeof result?.key === "string" && typeof result.expiresAt === "number" && Array.isArray(result.page?.items))];
  } catch { /* Browsers can restrict session storage. Keep results usable in the current page. */ }
  return inMemory;
}

export function saveAttachmentResults(params: URLSearchParams, page: CatalogSearchPage): string {
  const resultParams = new URLSearchParams(params);
  resultParams.set("result", crypto.randomUUID());
  const now = Date.now();
  const key = urlKey(resultParams);
  const active = new Map<string, SavedResult>();
  for (const result of savedResults()) {
    if (result.expiresAt > now) active.set(result.key, result);
  }
  inMemory = [{ key, expiresAt: now + lifetimeMs, page }, ...active.values()].slice(0, maxResults);
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(inMemory));
    sessionStorage.removeItem("sahulat-search-cache");
  } catch { /* The in-memory results still support Back and Forward. */ }
  return `/search?${resultParams}`;
}

export function readAttachmentResults(search: string, expectedMode: string): CatalogSearchPage | null {
  const params = new URLSearchParams(search);
  if (!params.has("result")) return null;
  const key = urlKey(params);
  const result = savedResults().find(item => item.key === key && item.expiresAt > Date.now());
  return result?.page?.mode === expectedMode && Array.isArray(result.page.items) ? result.page : null;
}
