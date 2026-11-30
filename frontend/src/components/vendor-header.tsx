"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { SahulatBrand } from "@/components/sahulat-brand";
import { WorkspaceNavigation } from "@/components/workspace-navigation";
import { useSession } from "@/context/session-context";
import { useActiveVendor } from "@/hooks/use-active-vendor";

export function VendorHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { session, logout } = useSession();
  const { vendorId, vendors, selectVendor } = useActiveVendor();
  const isAdmin = session?.roles?.includes("admin") ?? false;
  const activeStore = vendors.find((v) => v.vendorId === vendorId) ?? vendors[0];
  const links = [
    ["/vendor", "Dashboard"],
    ["/vendor/catalog", "Catalog & products"],
    ["/vendor/inventory", "Inventory"],
    ["/vendor/orders", "Orders"],
    ["/vendor/offers", "Offers & negotiation"],
    ["/vendor/analytics", "Analytics"],
    ["/vendor/assistant", "Business assistant"],
    ["/vendor/settings", "Store settings"],
    ["/vendor/team", "Team"],
    ["/vendor/invitations", "Invitations"],
  ] as const;

  return (
    <header className="topbar vendor-topbar">
      <SahulatBrand className="brand" href="/" descriptor="ATELIER STUDIO" />
      <span className="vendor-topbar-label">
        Atelier workspace
        {activeStore && vendors.length === 1 && (
          <strong style={{ marginLeft: "8px", color: "#fff", fontWeight: 700 }}>
            · {activeStore.displayName ?? `Store ${activeStore.vendorId.slice(0, 8)}`} ({activeStore.role})
          </strong>
        )}
      </span>
      {vendors.length > 1 && (
        <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#d5e0db" }}>
          <span>Store:</span>
          <select
            aria-label="Active vendor store"
            value={vendorId ?? ""}
            onChange={(e) => selectVendor(e.target.value)}
            style={{
              padding: "5px 8px",
              borderRadius: "6px",
              border: "1px solid rgba(255,255,255,.24)",
              background: "#17382e",
              color: "#fff",
              fontSize: "12px",
              fontWeight: 700,
            }}
          >
            {vendors.map((v) => (
              <option key={v.vendorId} value={v.vendorId}>
                {v.displayName ?? `Store ${v.vendorId.slice(0, 8)}`} ({v.role})
              </option>
            ))}
          </select>
        </label>
      )}
      <WorkspaceNavigation label="Vendor navigation">
        {links.filter(([href]) => {
          if (href === "/vendor/team") return activeStore?.role === "owner";
          if (href === "/vendor/analytics") return activeStore?.role === "owner" || activeStore?.role === "manager";
          if (href === "/vendor/orders" || href === "/vendor/offers") return activeStore?.role !== "viewer";
          return true;
        }).map(([href, label]) => (
          <Link
            key={href}
            href={href}
            aria-current={
              pathname === href ||
              (href === "/vendor/catalog" && pathname.startsWith("/vendor/") && (pathname.includes("/products/") || pathname === "/vendor/products/new"))
                ? "page"
                : undefined
            }
          >
            {label}
          </Link>
        ))}
        {isAdmin && <Link href="/admin">Admin</Link>}
        <Link href="/">Shop</Link>
        {session && (
          <button
            type="button"
            style={{
              padding: "8px 11px",
              border: "1px solid rgba(255,255,255,.22)",
              borderRadius: "8px",
              background: "transparent",
              color: "#d5e0db",
              fontSize: "12px",
              fontWeight: 700,
            }}
            onClick={() => void logout().then(() => router.push("/login"))}
          >
            Sign out
          </button>
        )}
      </WorkspaceNavigation>
    </header>
  );
}
