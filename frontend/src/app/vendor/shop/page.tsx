import { VendorSettingsPage } from "@/components/vendor-workspace";

export default async function Page({ searchParams }: { searchParams: Promise<{ vendor?: string | string[] }> }) {
  const { vendor } = await searchParams;
  return <VendorSettingsPage targetVendorId={typeof vendor === "string" ? vendor : undefined} />;
}
