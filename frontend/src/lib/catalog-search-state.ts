import type { CatalogSort } from "@/types/marketplace";

export type CatalogSearchState = {
  sort: CatalogSort;
  minimumPrice: string;
  maximumPrice: string;
  attributes: Record<string, string[]>;
};

export function priceFilterError(minimum: string, maximum: string): string | null {
  const valid = (value: string) => !value || (Number.isFinite(Number(value)) && Number(value) > 0 && Number(value) <= 9_999_999_999.99);
  if (!valid(minimum) || !valid(maximum)) return "Enter positive prices within the supported range.";
  if (minimum && maximum && Number(minimum) > Number(maximum)) return "Minimum price must not exceed maximum price.";
  return null;
}

export function readCatalogSearchState(params: URLSearchParams): CatalogSearchState {
  const sort = params.get("sort") || "relevance";
  if (!["relevance", "price_asc", "price_desc", "newest"].includes(sort)) {
    throw new Error("This sorting option is unavailable.");
  }
  const minimumPrice = params.get("minPrice") || "";
  const maximumPrice = params.get("maxPrice") || "";
  const error = priceFilterError(minimumPrice, maximumPrice);
  if (error) throw new Error(error);
  const attributes: Record<string, string[]> = Object.create(null);
  const entries = params.getAll("attribute");
  if (entries.length > 12) throw new Error("Too many attribute filters. Clear filters and try again.");
  for (const entry of entries) {
    const parts = entry.split(":");
    if (parts.length !== 2 || !/^[a-z][a-z0-9_]{0,63}$/.test(parts[0]) || !/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(parts[1])) {
      throw new Error("An attribute filter in this link is invalid. Clear filters and try again.");
    }
    attributes[parts[0]] = [...new Set([...(attributes[parts[0]] || []), parts[1]])];
  }
  return { sort: sort as CatalogSort, minimumPrice, maximumPrice, attributes };
}

export function writeCatalogSearchState(current: URLSearchParams, state: CatalogSearchState, category: string): URLSearchParams {
  const params = new URLSearchParams(current);
  for (const key of ["sort", "minPrice", "maxPrice", "attribute", "after", "inStock", "category"]) params.delete(key);
  if (state.sort !== "relevance") params.set("sort", state.sort);
  if (state.minimumPrice) params.set("minPrice", state.minimumPrice);
  if (state.maximumPrice) params.set("maxPrice", state.maximumPrice);
  if (category) params.set("category", category);
  for (const [key, values] of Object.entries(state.attributes)) {
    for (const value of values) params.append("attribute", `${key}:${value}`);
  }
  return params;
}

export function catalogSearchParams(mode: string, query: string, category: string, vendor: string, state: CatalogSearchState): URLSearchParams {
  const params = new URLSearchParams({ mode });
  if (query) params.set("q", query);
  if (vendor) params.set("vendor", vendor);
  return writeCatalogSearchState(params, state, category);
}
