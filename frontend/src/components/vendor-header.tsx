"use client";

import { Icon } from "./icon";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { SahulatBrand } from "@/components/sahulat-brand";
import { WorkspaceNavigation } from "@/components/workspace-navigation";
import { LanguageSwitcher, useLocale } from "@/context/locale-context";
import { useSession } from "@/context/session-context";
import { useActiveVendor } from "@/hooks/use-active-vendor";

export function VendorHeader({ switchingDisabled = false }: { switchingDisabled?: boolean } = {}) {
  const { t } = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const { session, logout } = useSession();
  const { vendorId, vendors, selectVendor } = useActiveVendor();
  const isAdmin = session?.roles?.includes("admin") ?? false;
  const activeStore = vendors.find((v) => v.vendorId === vendorId) ?? vendors[0];
  const links = [
    ["/vendor", t("dashboard"), "dashboard"],
    ["/vendor/catalog", t("catalog"), "catalog"],
    ["/vendor/inventory", t("inventory"), "inventory"],
    ["/vendor/orders", t("vendorOrders"), "orders"],
    ["/vendor/offers", t("vendorOffers"), "offers"],
    ["/vendor/analytics", t("analytics"), "analytics"],
    ["/vendor/assistant", t("assistant"), "assistant"],
    ["/vendor/settings", t("settings"), "settings"],
    ["/vendor/team", t("team"), "team"],
    ["/vendor/invitations", t("invitations"), "mail"],
  ] as const;

  return (
    <header className="topbar vendor-topbar">
      <SahulatBrand className="brand" href="/" descriptor={t("vendorWorkspace")} />
      {vendors.length > 1 ? (
        <label className="workspace-store-switcher">
          <span className="sr-only">Active vendor store</span>
          <select
            aria-label="Active vendor store"
            value={vendorId ?? ""}
            disabled={switchingDisabled}
            onChange={event => {
              selectVendor(event.target.value);
              if (/^\/vendor\/[^/]+\/products\//.test(pathname)) router.push("/vendor/catalog");
            }}
          >
            {vendors.map((v) => (
              <option key={v.vendorId} value={v.vendorId}>
                {v.displayName ?? `Store ${v.vendorId.slice(0, 8)}`} ({v.role})
              </option>
            ))}
          </select>
        </label>
      ) : <span className="vendor-topbar-label">
        {activeStore && <><strong>{activeStore.displayName ?? `Store ${activeStore.vendorId.slice(0, 8)}`}</strong><span className="workspace-role">{activeStore.role}</span></>}
      </span>}
      <LanguageSwitcher />
      <WorkspaceNavigation label="Vendor navigation">
        {links.filter(([href]) => {
          if (href === "/vendor/team") return activeStore?.role === "owner";
          if (href === "/vendor/analytics") return activeStore?.role === "owner" || activeStore?.role === "manager";
          if (href === "/vendor/orders" || href === "/vendor/offers") return activeStore?.role !== "viewer";
          return true;
        }).map(([href, label, icon]) => (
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
            <Icon name={icon} />{label}
          </Link>
        ))}
        {isAdmin && <Link href="/admin"><Icon name="dashboard" />{t("admin")}</Link>}
        <Link href="/"><Icon name="shop" />{t("shop")}</Link>
        {session && (
          <button
            type="button"
            onClick={() => void logout().then(() => router.push("/login"))}
          >
            <Icon name="signOut" />{t("signOut")}
          </button>
        )}
      </WorkspaceNavigation>
    </header>
  );
}
