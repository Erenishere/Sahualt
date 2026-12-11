"use client";

import { Icon } from "./icon";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useLocale } from "@/context/locale-context";

/** Shares presentation only; each workspace supplies its existing authorized links. */
export function WorkspaceNavigation({ label, children }: { label: string; children: ReactNode }) {
  const { t } = useLocale();
  const pathname = usePathname();
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);

  return <>
    <button ref={toggle} className="workspace-menu-toggle" type="button" aria-controls={id}
      aria-expanded={open} aria-label={`${open ? "Close" : "Open"} ${label.toLowerCase()}`}
      onClick={() => setOpen(value => !value)} onKeyDown={event => {
        if (event.key === "Escape") setOpen(false);
      }}>
      <Icon name={open ? "close" : "menu"} /><span>{t("menu")}</span>
    </button>
    <nav id={id} className={`vendor-topbar-nav${open ? " open" : ""}`} aria-label={label}
      onClick={() => setOpen(false)} onKeyDown={event => {
        if (event.key === "Escape") { setOpen(false); toggle.current?.focus(); }
      }}>
      {children}
    </nav>
  </>;
}
