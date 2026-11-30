"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useActiveVendor } from "@/hooks/use-active-vendor";
import { loginUrlFor } from "@/lib/route-policy";

export type VendorGateState =
  | { kind: "loading" }
  | { kind: "unauthenticated" }
  | { kind: "no-vendor" }
  | { kind: "ready"; vendorId: string; role: string };

export function useVendorGate(): VendorGateState {
  const { vendorId, role, loading, session } = useActiveVendor();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !session) {
      const requestedPath = window.location.pathname + window.location.search;
      router.replace(loginUrlFor(requestedPath));
    }
  }, [loading, session, router]);

  if (loading) return { kind: "loading" };
  if (!session) return { kind: "unauthenticated" };
  if (!vendorId) return { kind: "no-vendor" };
  return { kind: "ready", vendorId, role: role ?? "viewer" };
}
