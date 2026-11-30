import { notFound } from "next/navigation";
import { CustomerShop } from "@/components/customer-shop";

type Props = { params: Promise<{ slug: string }> };

export default async function ShopPage({ params }: Props) {
  const { slug } = await params;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 200) notFound();
  const baseUrl = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:5272";
  const response = await fetch(`${baseUrl}/api/v1/stores/${encodeURIComponent(slug)}`, { cache: "no-store" }).catch(() => null);
  if (response?.status === 404) notFound();
  return <CustomerShop initialPath={`/shop/${slug}`} />;
}
