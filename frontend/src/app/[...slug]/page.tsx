import { CustomerShop } from "@/components/customer-shop";
import { redirect, notFound } from "next/navigation";

const routes = new Set([
  "search",
  "ai-search",
  "cart",
  "account",
  "account/notifications",
  "account/saved",
  "account/offers",
  "checkout",
  "orders",
  "login",
  "forgot-password",
  "reset-password",
  "signup",
  "register",
  "profile",
]);
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const productRoute = new RegExp(`^product/${uuid}$`, "i");
const productsRoute = new RegExp(`^products/${uuid}$`, "i");
const offerRoute = new RegExp(`^account/offers/${uuid}$`, "i");
const orderRoute = new RegExp(`^orders/${uuid}(?:/invoice)?$`, "i");
const reviewRoute = new RegExp(`^reviews/${uuid}$`, "i");
const publicReviewRoute = new RegExp(`^products/${uuid}/reviews$`, "i");

type RouteProps = {
  params: Promise<{ slug: string[] }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function CustomerCatchAll({ params, searchParams }: RouteProps) {
  const { slug } = await params;
  const path = slug.join("/");
  if (path === "profile") redirect("/account");
  if (path === "offers" || new RegExp(`^offers/${uuid}$`, "i").test(path)) redirect(`/account/${path}`);
  const isSupported =
    routes.has(path) ||
    productRoute.test(path) ||
    productsRoute.test(path) ||
    offerRoute.test(path) ||
    orderRoute.test(path) ||
    reviewRoute.test(path) ||
    publicReviewRoute.test(path);
  if (!isSupported) notFound();

  const query = new URLSearchParams();
  if (path === "checkout") {
    const search = await searchParams;
    if (typeof search?.vendor === "string") query.set("vendor", search.vendor);
  }
  if (path === "search" || path === "ai-search") {
    const search = await searchParams;
    for (const key of ["q", "mode", "category", "vendor", "source", "typed", "language", "sort", "minPrice", "maxPrice", "attribute", "result", "filters", "attach"]) {
      const value = search?.[key];
      if (typeof value === "string") query.set(key, value);
      else if (key === "attribute" && Array.isArray(value)) value.forEach(entry => query.append(key, entry));
    }
  }
  if (productRoute.test(path) || productsRoute.test(path)) {
    const search = await searchParams;
    if (typeof search?.listingId === "string") query.set("listingId", search.listingId);
  }

  return <CustomerShop initialPath={`/${path}${query.size ? `?${query}` : ""}`} />;
}
