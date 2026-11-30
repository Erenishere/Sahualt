"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/context/session-context";
import { backendGet } from "@/services/backend-client";

export type SessionVendor = { vendorId: string; displayName?: string; role: string };

const ACTIVE_VENDOR_STORAGE_KEY = "sahulat-active-vendor-id";
const ACTIVE_VENDOR_EVENT = "sahulat-active-vendor-changed";

export function useActiveVendor() {
  const { session, loading } = useSession();
  const [vendors, setVendors] = useState<SessionVendor[]>([]);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);

  const applySelection = useCallback((list: SessionVendor[], preferredId?: string | null) => {
    if (list.length === 0) {
      setVendorId(null);
      setRole(null);
      return;
    }
    const stored = preferredId ?? (typeof window !== "undefined" ? window.localStorage.getItem(ACTIVE_VENDOR_STORAGE_KEY) : null);
    const chosen = list.find((v) => v.vendorId === stored) ?? list[0];
    setVendorId(chosen?.vendorId ?? null);
    setRole(chosen?.role ?? null);
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!session) {
      setVendors([]);
      setVendorId(null);
      setRole(null);
      return;
    }
    backendGet<{ vendors: SessionVendor[] }>("/api/v1/auth/me")
      .then((me) => {
        setVendors(me.vendors);
        applySelection(me.vendors);
      })
      .catch(() => {
        setVendors(session.vendors);
        applySelection(session.vendors);
      });
  }, [session, loading, applySelection]);

  useEffect(() => {
    function handleSwitch(event: Event) {
      const nextId = (event as CustomEvent<string>).detail;
      applySelection(vendors, nextId);
    }
    window.addEventListener(ACTIVE_VENDOR_EVENT, handleSwitch);
    return () => window.removeEventListener(ACTIVE_VENDOR_EVENT, handleSwitch);
  }, [vendors, applySelection]);

  const selectVendor = useCallback(
    (nextVendorId: string) => {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(ACTIVE_VENDOR_STORAGE_KEY, nextVendorId);
        window.dispatchEvent(new CustomEvent<string>(ACTIVE_VENDOR_EVENT, { detail: nextVendorId }));
      }
      applySelection(vendors, nextVendorId);
    },
    [vendors, applySelection],
  );

  return { vendorId, role, vendors, selectVendor, session, loading };
}
