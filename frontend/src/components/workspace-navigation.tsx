"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";

/** Shares presentation only; each workspace supplies its existing authorized links. */
export function WorkspaceNavigation({ label, children }: { label: string; children: ReactNode }) {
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
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d={open ? "m6 6 12 12M18 6 6 18" : "M4 7h16M4 12h16M4 17h16"} /></svg><span>Menu</span>
    </button>
    <nav id={id} className={`vendor-topbar-nav${open ? " open" : ""}`} aria-label={label}
      onClick={() => setOpen(false)} onKeyDown={event => {
        if (event.key === "Escape") { setOpen(false); toggle.current?.focus(); }
      }}>
      {children}
    </nav>
  </>;
}
